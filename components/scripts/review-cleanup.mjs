import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("../../", import.meta.url)));
const template = readFileSync(new URL("./review-cleanup.html", import.meta.url), "utf8");
const token = randomBytes(24).toString("hex");
const host = "127.0.0.1";

const overlays = [
  "components/src/home/HeroCarousel.tsx",
  "components/src/home/TournamentHeroCarousel.tsx",
  "components/src/offers/OfferCard.tsx",
  "components/src/pages/Offers.tsx",
  "components/src/open-games/OpenGameCard.tsx",
];
const overlayLine = /^[ \t]*(?:\{\/\* Token-driven (?:scrim|overlay)[^\r\n]*\*\/\}\r?\n[ \t]*)?<div className="absolute inset-0 bg-gradient-overlay" \/>\r?\n/gm;
const receiptAudit = "components/scripts/theme-token-audit.mjs";

const candidates = [
  {
    id: "logos", title: "Unused logo originals",
    description: "Two identical PNGs and an unused JPG. The app imports the WebP logo.",
    files: ["play-turf-logo.png", "playturf-logo-mark.png", "playturf-logo-full.jpg"]
      .map((file) => `components/src/assets/${file}`),
  },
  {
    id: "coin-images", title: "Unused public coin images",
    description: "Vite copies these files into every build. The coin-toss modal imports its own heads and tails images. Check external links to the old public URLs before applying.",
    files: ["components/public/assets/heads.webp", "components/public/assets/tails.webp", "components/public/toss-icon.webp"],
    public: true,
  },
  {
    id: "receipt-art", title: "Unused receipt artwork",
    description: "The current receipt has no reference to this image.",
    files: ["assets/play-turf-receipt-assets.webp"],
  },
  {
    id: "receipts", title: "Unused receipt components",
    description: "The app has no imports for these components. Removes their entries from the theme audit too.",
    files: ["components/src/booking/HostBookingReceipt.tsx", "components/src/booking/JoinGameReceipt.tsx"],
    edits: [{ file: receiptAudit, pattern: /^  "booking\/(?:HostBookingReceipt|JoinGameReceipt)\.tsx"(?:: \{[^\r\n]*})?,\r?\n/gm, count: 4 }],
  },
  {
    id: "starter-css", title: "Unused starter styles",
    description: "The Vite starter stylesheet has no imports. The app loads index.css.",
    files: ["components/App.css"],
  },
  {
    id: "bundle-report", title: "Generated bundle analysis report",
    description: "An old local analysis report. A Vite build in analyze mode can regenerate it.",
    files: ["components/bundle-stats.html"],
    ignoredReference: "components/vite.config.ts",
  },
  {
    id: "overlays", title: "Gradient overlays on photos",
    description: "Optional visual change. Removes five dark overlays for brighter photos and potentially lower text contrast. Source savings are only a few hundred bytes.",
    files: [],
    edits: overlays.map((file) => ({ file, pattern: overlayLine, count: 1 })),
  },
];

function git(args, options = {}) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true, ...options });
}

function readCurrent(file) {
  const path = join(root, file);
  if (!existsSync(path)) return null;
  if (!lstatSync(path).isFile() || relative(root, realpathSync(path)).replaceAll("\\", "/") !== file) {
    throw new Error(`“${file}” must be a regular file at its original path.`);
  }
  return readFileSync(path);
}

function plan(candidate) {
  const changes = [];
  for (const file of candidate.files) {
    const before = readCurrent(file);
    if (before) changes.push({ file, before, after: null });
  }
  for (const { file, pattern, count } of candidate.edits ?? []) {
    const before = readCurrent(file);
    if (!before) throw new Error(`Missing source file “${file}”.`);
    const source = before.toString("utf8");
    const matches = [...source.matchAll(pattern)].length;
    if (matches === 0 && candidate.files.length && !changes.length) continue;
    if (matches === 0 && candidate.id === "overlays" && !source.includes("bg-gradient-overlay")) continue;
    if (matches !== count) throw new Error(`The cleanup no longer matches “${file}”.`);
    changes.push({ file, before, after: Buffer.from(source.replace(pattern, "")) });
  }
  return changes;
}

function verifyReferences(candidate, changes) {
  const deletedFiles = changes.filter(({ after }) => after === null).map(({ file }) => file);
  if (!deletedFiles.length) return;
  const patterns = deletedFiles.map((file) => {
    const name = candidate.public ? file.replace("components/public", "") : basename(file, file.endsWith(".tsx") ? ".tsx" : undefined);
    const literal = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return candidate.public ? `(^|[^@])${literal}` : literal;
  });
  const excluded = [...changes.map(({ file }) => file), candidate.ignoredReference].filter(Boolean);
  const args = ["grep", "--untracked", "-I", "-l", "-i", "-E", ...patterns.flatMap((pattern) => ["-e", pattern]), "--", ".",
    ":(exclude,glob)**/*.md", ":(exclude,glob)**/*.txt", ":(exclude)components/bundle-stats.html",
    ":(exclude)components/scripts/review-cleanup.mjs",
    ...excluded.map((file) => `:(exclude,literal)${file}`)];
  let references;
  try {
    references = git(args).trim();
  } catch (error) {
    if (error.status === 1) return;
    throw error;
  }
  if (references) throw new Error(`“${candidate.title}” is referenced by ${references.split(/\r?\n/).join(", ")}.`);
}

function apply(selected) {
  const changes = [];
  for (const candidate of selected) {
    const group = plan(candidate);
    verifyReferences(candidate, group);
    changes.push(...group);
  }
  const files = changes.map(({ file }) => file);
  if (!files.length) return 0;

  git(["ls-files", "--error-unmatch", "--", ...files]);
  const changed = git(["status", "--porcelain", "--", ...files]).trim();
  if (changed) throw new Error(`Review your existing changes first. Git reports ${changed.split(/\r?\n/).join(", ")}.`);

  const applied = [];
  try {
    for (const change of changes) {
      const { file, before, after } = change;
      if (!readCurrent(file)?.equals(before)) throw new Error(`“${file}” changed during review.`);
      const path = join(root, file);
      if (after === null) {
        unlinkSync(path);
        applied.push(change);
      } else {
        applied.push(change);
        writeFileSync(path, after);
      }
    }
  } catch (error) {
    for (const { file, before } of applied.reverse()) writeFileSync(join(root, file), before);
    throw error;
  }
  return files.length;
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function render(message = "", failed = false) {
  const cards = candidates.map((candidate) => {
    let changes = [];
    let note = "";
    try {
      changes = plan(candidate);
      if (!changes.length) note = "Already absent";
    } catch (error) {
      note = error.message;
    }
    const bytes = changes.reduce((sum, { before, after }) => sum + before.length - (after?.length ?? 0), 0);
    const paths = [...candidate.files, ...(candidate.edits ?? []).map(({ file }) => file)];
    return `<article>
      <label><input type="checkbox" name="item" value="${candidate.id}" data-bytes="${bytes}"
        data-build="${candidate.public ? bytes : 0}" ${changes.length ? "" : "disabled"}>
        <span>${candidate.title}</span><output>${bytes ? `${(bytes / 1024).toLocaleString("en-US", { maximumFractionDigits: 1 })} KiB` : ""}</output>
      </label>
      <p>${candidate.description}</p>
      ${note ? `<p class="note">${escapeHtml(note)}</p>` : ""}
      <details><summary>${paths.length} ${paths.length === 1 ? "file" : "files"}</summary><ul>
        ${paths.map((file) => `<li><code>${escapeHtml(file)}</code></li>`).join("")}
      </ul></details>
    </article>`;
  }).join("");

  return template.replace(/\{\{(TOKEN|CARDS|MESSAGE)\}\}/g, (_, key) => ({
    TOKEN: token,
    CARDS: cards,
    MESSAGE: message ? `<p class="message${failed ? " error" : ""}" role="${failed ? "alert" : "status"}">${escapeHtml(message)}</p>` : "",
  })[key]);
}

const server = createServer(async (request, response) => {
  const address = `${host}:${server.address().port}`;
  const origin = `http://${address}`;
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  response.setHeader("Content-Type", "text/html; charset=utf-8");

  if (request.headers.host !== address || request.url !== "/") {
    response.writeHead(404).end();
    return;
  }
  if (request.method === "GET") {
    response.end(render());
    return;
  }
  if (request.method !== "POST" || request.headers.origin !== origin ||
      !request.headers["content-type"]?.startsWith("application/x-www-form-urlencoded")) {
    response.writeHead(403).end();
    return;
  }

  try {
    let body = "";
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 4096) throw new Error("The selection is too large.");
    }
    const form = new URLSearchParams(body);
    const ids = new Set(form.getAll("item"));
    const selected = candidates.filter(({ id }) => ids.has(id));
    if (form.get("token") !== token || selected.length !== ids.size || !selected.length) {
      response.writeHead(400).end(render("Select checklist items on this page before applying.", true));
      return;
    }
    const count = apply(selected);
    response.end(render(count ? `Applied changes to ${count} ${count === 1 ? "file" : "files"}. Review git diff and rebuild.` : "The selected cleanup is already applied."));
  } catch (error) {
    response.writeHead(409).end(render(error.message, true));
  }
});

server.listen(0, host, () => {
  console.log(`Open the cleanup checklist at http://${host}:${server.address().port}/`);
});
