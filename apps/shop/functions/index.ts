// 첫 화면("/")에만 도는 Cloudflare Pages Function. 나머지 주소는 정적 파일 그대로 나간다.
import { englishEntry } from "../shared/entry.ts";

type Context = { request: Request & { cf?: { country?: string | null } }; next: () => Promise<Response> };

export const onRequest = ({ request, next }: Context): Response | Promise<Response> => {
  const to = englishEntry(request, request.cf?.country);
  return to ? new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store" } }) : next();
};
