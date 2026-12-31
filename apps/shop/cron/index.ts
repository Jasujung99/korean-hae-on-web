// 못 보낸 메일 다시 보내기, 기한 지난 주문 취소, 보관 기간이 끝난 기록 지우기를 판매 서버에 시킨다.
export default {
  async scheduled(_event: unknown, env: { SHOP_SITE: string; SHOP_KEEP_SECRET: string }): Promise<void> {
    const response = await fetch(`${env.SHOP_SITE}/api/keep`, { method: "POST", headers: { Authorization: `Bearer ${env.SHOP_KEEP_SECRET}` } });
    if (!response.ok) throw new Error(`정리 실패: HTTP ${response.status}`);
  },
};
