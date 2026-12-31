// /api/* 를 맡는 Cloudflare Pages Function.
import { createCloudShop, type CloudEnv } from "../../server/cloud.ts";

type Context = { request: Request; env: CloudEnv; waitUntil: (work: Promise<unknown>) => void };
let shop: ReturnType<typeof createCloudShop> | undefined;

export const onRequest = ({ request, env, waitUntil }: Context): Response | Promise<Response> => {
  try {
    shop ??= createCloudShop(env);
  } catch (error) {
    console.error(`[shop] 설정 오류: ${error instanceof Error ? error.message : "unknown"}`);
    return Response.json({ error: "server" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
  return shop.fetch(request, env, { waitUntil, passThroughOnException() {}, props: {} });
};
