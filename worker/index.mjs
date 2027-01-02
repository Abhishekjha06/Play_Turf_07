import content from "../api/agent-content.json";
import seoConfig from "../api/seo-config.json";
import { createEmailOtpHandler } from "../api/email-otp.mjs";
import { handleResendEmailEvents } from "../api/resend-email-events.mjs";
import assetHeaders from "../components/public/_headers";
import { readBody } from "../server/email-webhooks.mjs";
import createSeoHandler from "../server/serve-seo.cjs";
import handleWelcomeEmail from "../server/welcome-email.mjs";
import welcomeTemplate from "../supabase/templates/welcome.html";
import { inviteImagePath } from "../components/src/scoreroom/invitation.shared.mjs";
import { renderPassportImage, renderScoreRoomImage } from "./scoreroom-invite-image.mjs";
import { passportImagePath } from "../components/src/scoreroom/passport-format.shared.mjs";

// Reuse the global static-asset rules for Worker-generated responses.
const globalHeaders = assetHeaders.match(/^\/\*\r?\n((?:[ \t]+[^\r\n]+\r?\n)+)/m)?.[1] || "";
const securityHeaders = globalHeaders.split(/\r?\n/)
  .map(line => line.trim())
  .filter(line => line && !line.startsWith("#"))
  .map(line => [line.slice(0, line.indexOf(":")), line.slice(line.indexOf(":") + 1).trim()]);

function nodeRequest(request, url) {
  return {
    method: request.method,
    url: url.pathname + url.search,
    headers: { ...Object.fromEntries(request.headers), host: url.host },
    socket: { remoteAddress: request.headers.get("CF-Connecting-IP") },
    async *[Symbol.asyncIterator]() {
      if (request.body) yield* request.body;
    },
  };
}

async function respond(request, req, handler) {
  const headers = new Headers(securityHeaders);
  headers.set("Cache-Control", "no-store");
  let response;
  const res = {
    statusCode: 200,
    setHeader(name, value) {
      headers.set(name, value);
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.setHeader("Content-Type", "application/json; charset=utf-8");
      this.end(JSON.stringify(body));
    },
    end(body) {
      response = new Response(request.method === "HEAD" ? null : body, {
        status: this.statusCode,
        headers,
      });
    },
  };
  await handler(req, res);
  return response;
}

const handlers = new Map([
  ["/api/email-otp", async (req, res, env) => {
    if (req.method === "POST") {
      try {
        req.body = JSON.parse(await readBody(req));
      } catch {
        req.body = null;
      }
    }
    return createEmailOtpHandler(env)(req, res);
  }],
  ["/api/resend-email-events", handleResendEmailEvents],
  ["/api/welcome-email", (req, res, env) => handleWelcomeEmail(req, res, env, () => welcomeTemplate)],
]);

const sitemapCache = {};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const req = nodeRequest(request, url);

    if (/^\/api(?:\/|$)/i.test(pathname)) {
      const handler = handlers.get(pathname);
      return respond(request, req, handler
        ? (req, res) => handler(req, res, env)
        : (_req, res) => {
            res.setHeader("Cache-Control", "no-store");
            res.status(404).json({ error: "not_found" });
          });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    // Existing files are served directly by Workers Assets. Missing files
    // and dotfiles should never fall through to the SPA.
    if (pathname !== "/index.html" && pathname !== "/sitemap.xml" && pathname !== inviteImagePath && pathname !== passportImagePath && !pathname.startsWith("/sitemaps/") &&
        (/^\/assets(?:\/|$)/.test(pathname) || /(?:\/\.|\.[^/]+$)/.test(pathname))) {
      return new Response(null, { status: 404, headers: { "X-Robots-Tag": "noindex" } });
    }

    if (pathname !== "/" && !url.pathname.endsWith("/") && !/\.[^/]+$/.test(pathname)) {
      url.pathname += "/";
      return Response.redirect(url.href, 308);
    }

    const serve = createSeoHandler({
      content,
      seoConfig,
      env,
      preview: url.hostname !== new URL(seoConfig.origin).hostname,
      sitemapCache,
      coalesceSitemaps: false,
      renderScoreRoomImage: (invite) => renderScoreRoomImage(invite, (path) => env.ASSETS.fetch(new URL(path, url))),
      renderPassportImage: (passport) => renderPassportImage(passport, (path) => env.ASSETS.fetch(new URL(path, url))),
      async getIndexHtml() {
        const response = await env.ASSETS.fetch(new URL("/index.html", url));
        if (!response.ok) throw new Error(`SPA asset unavailable (${response.status})`);
        return response.text();
      },
    });
    return respond(request, req, serve);
  },
};
