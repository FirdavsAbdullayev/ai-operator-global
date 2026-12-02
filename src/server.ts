import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

function ensureDotEnvLoaded() {
  try {
    const filePath = resolve(process.cwd(), ".env");
    if (!existsSync(filePath)) return;
    const raw = readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      if (process.env[key] && process.env[key] !== "") continue;
      let value = trimmed.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (value !== "") {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore missing/unreadable .env in production
  }
}

ensureDotEnvLoaded();

if (!process.env["VITEST"] && typeof window === "undefined") {
  void import("./lib/telegram-bot.server")
    .then((m) => m.ensureTelegramBotStarted())
    .catch(() => {});
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      if (!process.env["VITEST"]) {
        const forwardedProto = request.headers.get("x-forwarded-proto");
        const forwardedHost =
          request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
        const cleanHost = forwardedHost.split(",")[0]?.trim() ?? "";
        const isCloudHttpsHost = /\.(run\.app|lovable\.app|vercel\.app|netlify\.app)$/i.test(
          cleanHost,
        );
        const headerOrigin = request.headers.get("origin") || request.headers.get("referer") || "";
        const observedUrl =
          (forwardedProto === "https" || isCloudHttpsHost) && cleanHost
            ? `https://${cleanHost}`
            : headerOrigin.startsWith("https://")
              ? headerOrigin
              : request.url;
        void import("./lib/telegram-bot.server")
          .then((m) => {
            m.registerObservedPublicOrigin(observedUrl);
            m.ensureTelegramBotStarted();
          })
          .catch(() => {});
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
