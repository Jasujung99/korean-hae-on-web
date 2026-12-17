// 듣기 앱 경계 검사: 화면 코드는 TTS 키·외부 TTS 주소·DB를 모르고, 어디서도 브라우저 저장소를 쓰지 않는다.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const listenRoot = join(repoRoot, "apps/listen");

function walk(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    if (entry === "node_modules" || entry === "dist" || entry === ".preview-data" || entry === ".wrangler") continue;
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) files.push(...walk(path));
    else files.push(path);
  }
  return files;
}

const isTest = (path: string) => /\.test\.tsx?$/.test(path);

describe("listen app boundary", () => {
  const scanned = walk(listenRoot).filter((path) => /\.(ts|tsx|css|mjs|html|json|toml)$/.test(path) && !path.endsWith("package-lock.json"));
  const code = scanned.filter((path) => !isTest(path)).map((path) => readFileSync(path, "utf8"));
  // 브라우저 번들에 들어가는 곳: src/, shared/, index.html
  const inBrowser = (path: string) => path.includes(`${sep}src${sep}`) || path.includes(`${sep}shared${sep}`) || path.endsWith(`${sep}index.html`);
  const client = scanned.filter((path) => inBrowser(path) && !isTest(path)).map((path) => readFileSync(path, "utf8")).join("\n");

  it("keeps keys, the TTS host and the DB out of the browser code", () => {
    expect(client).not.toMatch(/GEMINI_API_KEY|generativelanguage|gemini/i);
    expect(client).not.toMatch(/supabase|LISTEN_DB_|LISTEN_SESSION_SECRET|sb_secret_|sb_publishable_/i);
    expect(client).not.toMatch(/import\.meta\.env/);
  });

  it("never uses browser storage and never hard-codes a key", () => {
    const all = code.join("\n");
    expect(all).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|service_role/i);
    expect(all).not.toMatch(/AIza[0-9A-Za-z_-]{10,}/);
    expect(all).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}|sb_publishable_[A-Za-z0-9_-]{8,}/);
  });

  it("is left out of the homepage build and has its own deploy workflow", () => {
    const hostinger = readFileSync(join(repoRoot, ".github/workflows/hostinger-deploy.yml"), "utf8");
    const ignore = hostinger.slice(hostinger.indexOf("paths-ignore:"), hostinger.indexOf("workflow_dispatch:"));
    expect(ignore).toContain('"apps/listen/**"');
    expect(ignore).toContain('".github/workflows/listen-deploy.yml"');
    expect(hostinger.slice(hostinger.indexOf("jobs:"))).not.toContain("apps/listen");

    const deploy = readFileSync(join(repoRoot, ".github/workflows/listen-deploy.yml"), "utf8");
    expect(deploy).toContain('- "apps/listen/**"');
    expect(deploy).toContain("working-directory: apps/listen");
    expect(deploy).toContain("https://listen.haeonkorean.com/api/health");

    const rootPackage = readFileSync(join(repoRoot, "package.json"), "utf8");
    expect(rootPackage).not.toContain("apps/listen");
  });
});
