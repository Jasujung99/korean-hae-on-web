type Business = import("../shared/business.ts").Business;
declare const __BUSINESS__: Business;
/** 거짓이면 결제를 받지 않고, 서버(API)도 부르지 않는다. */
declare const __SHOP_OPEN__: boolean;
