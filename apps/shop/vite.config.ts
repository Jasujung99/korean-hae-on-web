import { fileURLToPath, URL } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { shopApiPlugin } from "./server/dev-plugin.ts";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const designSystem = fileURLToPath(new URL("../../src/design-system", import.meta.url));

/**
 * 화면 아래에 적는 사업자 정보. 저장소가 공개라서 여기 적지 않고 SHOP_KEYS_DIR의 shop_business.json에서 읽는다.
 * 배포본은 이 파일이 없으면 만들지 않는다. 내 컴퓨터에서는 빈칸으로 보인다.
 */
function readBusiness(building: boolean) {
  const path = process.env.SHOP_KEYS_DIR ? join(process.env.SHOP_KEYS_DIR.trim(), "shop_business.json") : "";
  const names = ["company", "owner", "number", "mailOrder", "address", "phone", "email", "hosting", "ownerEn", "addressEn"];
  const found: Record<string, string> = path && existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const missing = names.filter((name) => !found[name]);
  if (building && missing.length) throw new Error(`사업자 정보가 없어요(SHOP_KEYS_DIR의 shop_business.json): ${missing.join(", ")}`);
  return Object.fromEntries(names.map((name) => [name, found[name] ?? "(사업자 정보 파일 없음)"]));
}

export default defineConfig(({ command }) => ({
  define: {
    __BUSINESS__: JSON.stringify(readBusiness(command === "build")),
    // 배포본은 결제를 닫아 둔다. 계약·신고·주문 메일이 갖춰지고 서버를 함께 올릴 때 연다.
    __SHOP_OPEN__: JSON.stringify(command === "serve"),
  },
  // 화면 번들에 환경 변수를 넣지 않는다(비밀값이 VITE_ 이름으로 새는 것을 막는다).
  envPrefix: "SHOP_CLIENT_NEVER_",
  plugins: [react(), shopApiPlugin()],
  resolve: { alias: { "@design": designSystem } },
  server: { host: "127.0.0.1", port: 4178, strictPort: true, cors: false, fs: { allow: [repoRoot] } },
  build: { outDir: "dist/client", emptyOutDir: true },
}));
