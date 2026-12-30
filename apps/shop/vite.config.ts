import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { readBusiness } from "./server/config.ts";
import { shopApiPlugin } from "./server/dev-plugin.ts";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const designSystem = fileURLToPath(new URL("../../src/design-system", import.meta.url));

export default defineConfig(({ command }) => ({
  define: {
    // 사업자 정보 파일이 없으면 배포본은 만들지 않고, 내 컴퓨터에서는 빈칸으로 보인다.
    __BUSINESS__: JSON.stringify(readBusiness(process.env, command === "build")),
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
