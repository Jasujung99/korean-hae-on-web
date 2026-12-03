import { Hono } from "hono";
import { createAccountRoutes, type AccountsDeps } from "./accounts/routes.ts";
import { toPublicConfig, type LearnConfig } from "./config.ts";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function applyDocumentHeaders(c: { header: (name: string, value: string) => void }) {
  c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("X-Frame-Options", "DENY");
  c.header("X-Content-Type-Options", "nosniff");
}

function isJsonContentType(value: string | undefined): boolean {
  const mediaType = value?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return mediaType === "application/json";
}

export function createLearnApp(
  config: LearnConfig,
  audio: { readDistribution?: (id: string) => Uint8Array | null } = {},
  accounts: AccountsDeps | null = null,
) {
  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    applyDocumentHeaders(c);
  });

  app.use("/api/*", async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      const allowed = config.origin ? [config.origin, ...(config.devOrigins ?? [])] : [];
      if (!origin || !allowed.includes(origin)) {
        return c.json({ error: "forbidden" }, 403);
      }
      if (!isJsonContentType(c.req.header("content-type"))) {
        return c.json({ error: "unsupported_media_type" }, 415);
      }
    }
    await next();
    if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
  });

  app.get("/robots.txt", (c) => c.text("User-agent: *\nDisallow: /\n"));

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      service: "learn",
      stage: accounts ? 4 : 1,
      persistence: accounts ? "database" : "none",
      session: accounts ? "device-cookie" : "not-issued",
    }),
  );

  app.get("/api/config", (c) => c.json(toPublicConfig(config)));

  // 계정이 있는 앱에서는 계정 라우트가 먼저 /api/audio/:id의 접속 확인을 한다(연결된 학습자·로그인한 교사만). 그래서 이 위에 둔다.
  if (accounts) {
    app.route("/api", createAccountRoutes(accounts));
  }

  app.get("/api/audio/:id", (c) => {
    const bytes = audio.readDistribution?.(c.req.param("id")) ?? null;
    if (!bytes || bytes.length === 0) {
      return c.json({ error: "audio_not_ready", display: "아직 준비 중" }, 404);
    }
    return c.body(bytes.slice().buffer, 200, { "content-type": "audio/wav" });
  });

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

  app.onError((error, c) => {
    console.error("learn api error");
    if (process.env.NODE_ENV !== "production" && error instanceof Error) {
      console.error(error.name, error.message.slice(0, 120));
    }
    applyDocumentHeaders(c);
    return c.json({ error: "internal" }, 500);
  });

  return app;
}
