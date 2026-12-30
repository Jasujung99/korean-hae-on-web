// 사업자 정보의 모양. 값은 공개 저장소에 두지 않고 shop_business.json에서 읽는다(server/config.ts).
export const businessNames = ["company", "owner", "number", "mailOrder", "address", "phone", "email", "hosting", "ownerEn", "addressEn"] as const;
export type Business = Record<(typeof businessNames)[number], string>;
