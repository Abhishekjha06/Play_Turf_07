import { Buffer } from "node:buffer";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import { savedTeam } from "../components/src/cricket/team-catalogue.ts";
import { inviteImageSize } from "../components/src/scoreroom/invitation.shared.mjs";
import { passportRate } from "../components/src/scoreroom/passport-format.shared.mjs";

const fontFamily = "Barlow Condensed";
let wasmReady;
let branding;
const renderedInvites = new Map();
const imageCacheLimit = 16;

async function assetBytes(fetchAsset, path) {
  const response = await fetchAsset(path);
  if (!response.ok) throw new Error(`Invitation asset unavailable: ${path}`);
  return new Uint8Array(await response.arrayBuffer());
}

const pngSource = (bytes) => bytes && `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
const escapeXml = (value) => String(value).replace(/[\u0000-\u001f\u007f]/g, " ")
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

async function loadBranding(fetchAsset) {
  if (branding) return branding;
  const [font, brand] = await Promise.all([
    assetBytes(fetchAsset, "/assets/fonts/BarlowCondensed-Bold.ttf"),
    assetBytes(fetchAsset, "/assets/scoreroom-playturf.png").then(pngSource),
  ]);
  branding = { font, brand };
  return branding;
}

function label(value, x, y, { size = 28, color = "#eaf9f7", align = "start", maxWidth = 0, spacing = 0 } = {}) {
  const characters = Array.from(value).length;
  const fontSize = maxWidth ? Math.min(size, Math.floor(maxWidth / Math.max(1, characters * 0.63))) : size;
  return `<text x="${x}" y="${y}" fill="${color}" text-anchor="${align}" font-size="${fontSize}" letter-spacing="${spacing}">${escapeXml(value)}</text>`;
}

function lines(value, limit) {
  const text = value.trim().replace(/\s+/g, " ");
  if (Array.from(text).length <= limit) return [text];
  const prefix = Array.from(text).slice(0, limit).join("");
  const space = prefix.lastIndexOf(" ");
  const cut = space > prefix.length / 2 ? space : prefix.length;
  const next = Array.from(text.slice(cut).trim());
  return [text.slice(0, cut), next.length <= limit ? next.join("") : next.slice(0, limit - 1).join("") + "…"];
}

function teamCard(team, crest, x) {
  const center = x + 111;
  return `<rect x="${x}" y="187" width="222" height="291" rx="23" fill="#0b1c20" stroke="#295354" stroke-width="2"/>
    <circle cx="${center}" cy="296" r="78" fill="#102a2b" stroke="#275253"/>
    ${crest
      ? `<clipPath id="crest-${x}"><circle cx="${center}" cy="296" r="68"/></clipPath>
        <image x="${center - 68}" y="228" width="136" height="136" href="${crest}" clip-path="url(#crest-${x})"/>`
      : `<path d="M ${center - 38} 264 l 38 -14 l 38 14 v 31 c 0 23 -16 39 -38 50 c -22 -11 -38 -27 -38 -50 z" fill="#1c4544" stroke="#6ccead" stroke-width="3"/>
        ${label(Array.from(team).slice(0, 2).join("").toUpperCase(), center, 306, { size: 28, align: "middle", maxWidth: 50 })}`}
    ${lines(team, 21).map((line, index) => label(line, center, 414 + index * 33, { size: 33, align: "middle", maxWidth: 188 })).join("")}`;
}

function invitationSvg(invite, brand, crestA, crestB) {
  const { width, height } = inviteImageSize;
  const { match } = invite;
  const mint = "#83f3c5";
  const soft = "#a8c9c6";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <linearGradient id="pitch" x2="1" y2="1">
        <stop stop-color="#071114"/><stop offset="1" stop-color="#173c3d"/>
      </linearGradient>
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 H 0 V 40" fill="none" stroke="#9ffbd7" opacity=".09"/>
      </pattern>
    </defs>
    <rect width="1200" height="630" fill="url(#pitch)"/>
    <path d="M 760 0 H 1200 V 630 H 438 Z" fill="url(#grid)"/>
    <path d="M 733 -20 L 401 650 M 751 -20 L 419 650 M 1190 -20 L 856 650" fill="none" stroke="#81efc3" stroke-opacity=".16" stroke-width="2"/>
    <rect x="26" y="26" width="1148" height="578" rx="27" fill="none" stroke="#36736d" stroke-width="2"/>
    <rect x="68" y="59" width="60" height="60" rx="14" fill="#0c2024" stroke="#3b7e76"/>
    ${brand ? `<image x="72" y="63" width="52" height="52" href="${brand}"/>` : ""}
    <g font-family="${fontFamily}" font-weight="bold">
      ${label("PlayTurf", 144, 102, { size: 39 })}
      <rect x="933" y="66" width="192" height="48" rx="24" fill="#123132" stroke="#4cad96"/>
      ${label(invite.visibility.toUpperCase(), 1029, 98, { color: mint, align: "middle", size: 23, spacing: 2 })}
      ${label("SCOREROOM", 68, 233, { size: 79 })}
      ${label("INVITATION", 68, 311, { size: 79, color: mint })}
      ${match
        ? `${lines(match.name, 37).map((line, index) => label(line, 71, 369 + index * 34, { color: soft, size: 33, maxWidth: 480 })).join("")}
          ${label(`${match.format} CRICKET  /  ${match.overs} OVERS PER SIDE`, 72, 454, { color: mint, size: 24, spacing: 1 })}`
        : `${label("A private cricket match", 72, 378, { size: 35, color: soft })}
          ${label("Sign in to join with your invite.", 72, 422, { size: 28, color: soft })}`}
      <rect x="68" y="500" width="227" height="62" rx="12" fill="${mint}"/>
      ${label("JOIN MATCH", 91, 540, { size: 30, color: "#071c18", spacing: 1 })}
      <path d="M 251 531 h 18 m -7 -7 l 7 7 l -7 7" fill="none" stroke="#071c18" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      ${match
        ? `${teamCard(match.teamA, crestA, 616)}
          ${teamCard(match.teamB, crestB, 903)}
          <circle cx="870" cy="317" r="25" fill="#143737" stroke="#73c5ad"/>
          ${label("VS", 870, 325, { size: 25, color: mint, align: "middle" })}
          ${match.host ? label(`Hosted by ${match.host}`, 870, 546, { size: 24, color: soft, align: "middle", maxWidth: 486 }) : ""}`
        : `<circle cx="873" cy="329" r="167" fill="#122c2f" stroke="#428474" stroke-width="2"/>
          <circle cx="873" cy="329" r="142" fill="none" stroke="#4f9281" stroke-dasharray="7 10"/>
          <path d="M 779 397 H 968 M 774 262 H 969 M 808 247 L 785 411 M 938 247 L 963 411" fill="none" stroke="#428474" stroke-width="3"/>
          <g fill="none" stroke="${mint}" stroke-width="10" stroke-linecap="round">
            <path d="M 840 369 V 293 M 873 369 V 293 M 906 369 V 293 M 830 282 H 866 M 879 282 H 914"/>
          </g>`}
    </g>
  </svg>`;
}

function initializeRenderer() {
  wasmReady ??= initWasm(wasm).catch((error) => {
    wasmReady = undefined;
    throw error;
  });
  return wasmReady;
}

export async function renderScoreRoomImage(invite, fetchAsset) {
  // The Worker resolves visibility again before consulting this cache.
  const key = "invite:" + JSON.stringify(invite.match);
  const cached = renderedInvites.get(key);
  if (cached) return cached;
  const teamCrest = async (name) => {
    const path = savedTeam(name).identity?.logo;
    return path ? assetBytes(fetchAsset, path).then(pngSource).catch(() => null) : null;
  };
  const [{ font, brand }, , crestA, crestB] = await Promise.all([
    loadBranding(fetchAsset),
    initializeRenderer(),
    invite.match && teamCrest(invite.match.teamA),
    invite.match && teamCrest(invite.match.teamB),
  ]);
  return drawPng(key, invitationSvg(invite, brand, crestA, crestB), font);
}

function drawPng(key, svg, font) {
  const drawing = new Resvg(svg, {
    font: { fontBuffers: [font], defaultFontFamily: fontFamily },
  });
  try {
    const image = drawing.render();
    try {
      const bytes = image.asPng();
      if (renderedInvites.size >= imageCacheLimit) renderedInvites.delete(renderedInvites.keys().next().value);
      renderedInvites.set(key, bytes);
      return bytes;
    } finally {
      image.free();
    }
  } finally {
    drawing.free();
  }
}

async function googlePhoto(picture) {
  if (!picture || !/^https:\/\/lh\d+\.googleusercontent\.com\/[^\s]+$/.test(picture)) return null;
  try {
    const response = await fetch(picture, {
      headers: { Accept: "image/jpeg, image/png" }, redirect: "error", signal: AbortSignal.timeout(1500),
    });
    const mime = response.headers.get("Content-Type");
    if (!response.ok || !["image/jpeg", "image/png"].includes(mime) || !response.body) return null;
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 512 * 1024) return null;
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return `data:${mime};base64,${Buffer.concat(chunks, length).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function renderPassportImage(player, fetchAsset) {
  const key = "passport:" + JSON.stringify(player);
  const cached = renderedInvites.get(key);
  if (cached) return cached;
  const [{ font, brand }, , photo] = await Promise.all([
    loadBranding(fetchAsset), initializeRenderer(), googlePhoto(player?.picture),
  ]);
  const stats = player?.stats;
  const metrics = [
    ["MATCHES", stats?.matches], ["RUNS", stats?.runs],
    ["STRIKE RATE", stats && passportRate(stats.runs, stats.balls, 100)], ["WICKETS", stats?.wickets],
  ];
  const image = photo || brand;
  const width = inviteImageSize.width;
  const height = inviteImageSize.height;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs><linearGradient id="panel" x2="1" y2="1"><stop stop-color="#091617"/><stop offset="1" stop-color="#153b3b"/></linearGradient>
      <clipPath id="photo"><circle cx="936" cy="239" r="140"/></clipPath></defs>
    <rect width="${width}" height="${height}" fill="url(#panel)"/>
    <path d="M800 0 L495 630 M825 0 L520 630 M1190 0 L890 630" stroke="#346965" stroke-width="2"/>
    <rect x="26" y="26" width="1148" height="578" rx="27" fill="none" stroke="#36736d" stroke-width="2"/>
    <circle cx="936" cy="239" r="156" fill="#102829" stroke="#70c6aa" stroke-width="2"/>
    ${image ? `<image x="796" y="99" width="280" height="280" href="${image}" clip-path="url(#photo)"/>` : ""}
    <g font-family="${fontFamily}" font-weight="bold">
      ${label("PLAYTURF  /  PLAYER PASSPORT", 68, 111, { size: 32, color: "#83f3c5", spacing: 2 })}
      ${lines(player?.name || "Player Passport", 29).map((line, index) => label(line, 68, 219 + index * 66, { size: 72, maxWidth: 686 })).join("")}
      ${label(player ? (player.role || "Player") : "PlayTurf Cricket", 68, 352, { size: 34, color: "#a8c9c6" })}
      ${metrics.map(([name, value], index) => {
        const x = 68 + index * 272;
        return `<rect x="${x}" y="431" width="250" height="118" rx="16" fill="#0b2224" stroke="#3b7e76"/>
          ${label(name, x + 22, 468, { size: 22, color: "#a8c9c6", spacing: 1 })}
          ${label(String(value ?? "—"), x + 22, 525, { size: 48, color: "#83f3c5" })}`;
      }).join("")}
    </g>
  </svg>`;
  return drawPng(key, svg, font);
}
