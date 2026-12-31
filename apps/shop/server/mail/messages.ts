// 메일의 글: 입금 안내, 주문 확인, 환불 안내(한국어·원), 파일 받는 링크(영어·달러), 새 주문 알림(원장님께).
// 주문 확인 메일은 전자상거래법의 계약내용 서면이라 표의 항목을 빼지 않는다. 규정(src/content)을 고치면 여기도 맞춘다.
import type { BankAccount } from "../../shared/api.ts";
import type { Business } from "../../shared/business.ts";
import { day, deadline, moment } from "../../shared/dates.ts";
import { money } from "../../shared/products.ts";
import { BANK, methodOf, type Order } from "../orders.ts";
import type { Letter } from "./hostinger.ts";
import { layout, type Block, type Inline } from "./layout.ts";
import type { Writer } from "./mailroom.ts";

type Options = { site: string; business: Business; /** 카드 결제를 맡은 회사. 모르면 "" */ cardBy: (order: Order) => string; /** 입금받을 계좌. 계좌이체 주문을 받을 때만 */ account?: BankAccount };
const mailto = (address: string): Exclude<Inline, unknown[]> => ({ text: address, url: `mailto:${address}` });

/** 새 주문 알림. 구글(Gmail)을 거치므로 구매자 정보는 넣지 않고, 링크로 연 화면에서 보여 준다. */
export function createNotice({ site, business }: Pick<Options, "site" | "business">): (order: Order, token: string) => Letter {
  return (order, token) => {
    const amount = money(order.amount, order.currency);
    const subject = `[상점] 새 주문 ${amount}`;
    const sections: Block[][] = [
      [
        { type: "title", text: "새 주문이 들어왔어요." },
        { type: "text", body: "아래 화면에서 입금자 이름을 보고, 은행 앱에 그 이름과 금액으로 입금됐는지 봐 주세요. 입금을 보았으면 그 화면에서 입금 확인을 눌러 주세요." },
        { type: "button", text: "주문 확인 화면 열기", url: `${site}/owner/${token}` },
        { type: "text", tone: "quiet", body: "이 링크로 주문을 처리할 수 있으니 다른 사람에게 보내지 마세요." },
      ],
      [{ type: "rows", rows: [["금액", amount], ["상품", order.name], ["주문한 때", moment(order.createdAt)], ...(order.dueAt ? [["입금 기한", deadline(order.dueAt)] as const] : []), ["주문 번호", order.id]] }],
    ];
    return { to: business.email, sender: "해온 상점 알림", subject, ...layout({ language: "ko", site, subject, preview: "입금됐는지 확인해 주세요.", sections, links: [], foot: [] }) };
  };
}

export function createWriter({ site, business, cardBy, account }: Options): Writer {
  const { email, phone } = business;
  const ko = {
    language: "ko" as const, site,
    links: [{ text: "이용약관", url: `${site}/terms` }, { text: "환불 규정", url: `${site}/refund` }, { text: "개인정보처리방침", url: `${site}/privacy` }],
  };
  const koOnly: Inline = ["이 메일에 바로 답장하면 해온이 보지 못해요. ", mailto(email), "으로 보내 주세요."];
  const seller = `${business.company} · 대표자 ${business.owner} · 사업자등록번호 ${business.number}\n${business.address}\n전화 ${phone} · ${email}`;
  const card = (order: Order) => (cardBy(order) ? ` (${cardBy(order)})` : "");

  function guide(order: Order, to: string): Letter {
    if (!account || !order.dueAt) throw new Error("입금받을 계좌가 없음");
    const amount = money(order.amount, order.currency);
    const subject = `[해온한국어] ${amount}을 입금해 주세요`;
    const sections: Block[][] = [
      [
        { type: "title", text: `${amount}을 입금해 주세요.`, en: "Please transfer the payment." },
        { type: "text", body: [`${order.buyer?.name ?? ""} 님, 주문을 받았어요. 아래 계좌로 `, { bold: deadline(order.dueAt) }, "까지 보내 주세요. 입금을 확인하면 파일 받는 링크를 이 주소로 보내드려요."] },
      ],
      [{ type: "box", look: "sage", blocks: [
        { type: "heading", text: "보낼 곳", en: "Transfer to" },
        { type: "rows", rows: [["은행", account.bank], ["계좌번호", { bold: account.number }], ["예금주", account.holder], ["금액", { bold: amount }], ["입금자 이름", order.payer ?? ""]] },
      ] }],
      [
        { type: "text", body: "보통 하루 안, 늦어도 3영업일 안에 확인해요." },
        { type: "text", body: ["다른 이름으로 보냈거나 현금영수증이 필요하면 ", mailto(email), "으로 주문 번호와 함께 알려 주세요."] },
        { type: "text", body: "마음이 바뀌었다면 입금하지 않아도 돼요. 기한이 지나면 주문이 저절로 취소돼요." },
      ],
      [
        { type: "heading", text: "주문 내용", en: "Your order" },
        { type: "rows", rows: [["주문 번호", order.id], ["상품", `${order.name}\nPDF 2개 (A4, Letter), 각 33쪽`], ["주문한 날", day(order.createdAt)]] },
      ],
    ];
    return { to, sender: "해온한국어", subject, ...layout({ ...ko, subject, preview: "보낼 계좌와 금액, 기한이 들어 있어요.", sections, foot: [koOnly, seller] }) };
  }

  function order(order: Order, to: string, token: string): Letter {
    const bank = order.channelKey === BANK;
    const paid = order.paidAt ?? order.createdAt;
    const url = `${site}/files/${token}`;
    const subject = `[해온한국어] ${order.name} 주문 확인`;
    const until = day(paid, { years: 1 });
    const form: Array<[string, string]> = [["주문 번호", order.id], ["이름", order.buyer?.name ?? ""], ["주문할 때 적은 이메일", to], ["상품", order.name], ...(bank ? [["환불받을 계좌\n(은행, 계좌번호, 예금주)", ""] as [string, string]] : []), ["신청 내용", "위 주문을 취소하고 환불받겠습니다."], ["이유\n(안 적어도 돼요)", ""], ["신청한 날", ""]];
    const request = `mailto:${email}?subject=${encodeURIComponent(`환불 신청 ${order.id}`)}&body=${encodeURIComponent(form.map(([name, value]) => `${name.replace("\n", " ")}: ${value}`).join("\r\n"))}`;
    const sections: Block[][] = [
      [
        { type: "title", text: bank ? "입금을 확인했어요." : "결제가 끝났어요.", en: "Your files are ready." },
        { type: "text", body: `${order.buyer?.name ?? ""} 님, 고맙습니다. 아래 단추를 누르면 파일 받는 화면이 열려요. 프린터에 넣는 종이에 맞춰 A4나 Letter를 고르세요. 둘 다 받아도 돼요.` },
        { type: "button", text: "파일 받는 화면 열기", url },
        { type: "text", tone: "quiet", body: `${until}까지 어느 기기에서나 열 수 있어요. 링크가 있으면 누구나 파일을 받을 수 있으니 다른 사람에게 보내지 마세요.` },
        { type: "text", tone: "quiet", body: ["단추가 눌리지 않으면 이 주소를 브라우저에 붙여 넣으세요.\n", { text: url, url }] },
      ],
      [{ type: "box", look: "lavender", blocks: [
        { type: "text", body: { bold: "받기 전에 확인해 주세요" } },
        { type: "text", body: "A4와 Letter 중 하나라도 받기 시작하면 단순 변심으로는 환불되지 않아요. 이 메일이나 받는 화면을 여는 것은 괜찮아요." },
        { type: "text", body: { en: "Once a download starts, we can’t refund a change of mind." } },
      ] }],
      [{ type: "box", look: "sage", blocks: [
        { type: "heading", text: "주문 내용", en: "Your order" },
        { type: "rows", rows: [["주문 번호", order.id], ["상품", order.name], ["결제 금액", money(order.amount, order.currency)], ["결제 방법", bank ? "계좌이체" : `카드${card(order)}`], [bank ? "입금 확인한 날" : "결제한 날", day(paid)], ["다시 받기", `${until}까지\n(${bank ? "입금을 확인한" : "결제한"} 날부터 1년)`]] },
      ] }],
      [
        { type: "heading", text: "상품" },
        { type: "rows", small: true, rows: [
          ["파일", "PDF 2개예요. A4와 Letter, 각 33쪽이고 약 4.6MB예요. 내용은 같고 종이 크기만 달라요."],
          ["받는 방법", "받는 화면에서 바로 내려받아요. 배송은 없어요."],
          ["필요한 것", "PDF를 여는 프로그램이나 웹 브라우저, 프린터"],
          ["이용 범위", "혼자 공부하거나 직접 맡은 한 학급에서 필요한 만큼 인쇄해 쓸 수 있어요."],
        ] },
      ],
      [
        { type: "heading", text: "환불" },
        { type: "rows", small: true, rows: [
          ["받기 전", bank ? "이 메일이 온 날부터 7일 안에 신청하면 모두 돌려드려요." : `결제한 날부터 7일(${day(paid, { days: 7 })}까지) 안에 신청하면 모두 돌려드려요. 이 메일을 결제한 날보다 늦게 받았다면 받은 날부터 7일을 세요.`],
          ["받기 시작한 뒤", "단순 변심으로는 환불되지 않아요."],
          ["문제가 있거나 설명과 다를 때", "받은 뒤에도 모두 돌려드려요. 받은 날부터 3개월 안에, 그리고 문제를 안 날부터 30일 안에 신청해 주세요."],
          ["돌려드리는 때", `신청한 날부터 3영업일 안에 ${bank ? "알려 주신 계좌로 보내드려요" : "카드 결제를 취소하거나 카드사에 취소를 요청해요"}. 더 늦으면 늦은 날만큼 연 15%의 지연배상금을 더해 드려요. 환불한 뒤에는 파일을 다시 받을 수 없어요.`],
          ["미성년자", "보호자의 동의 없이 주문했다면 본인이나 보호자가 주문을 취소할 수 있어요."],
        ] },
      ],
      [
        { type: "heading", text: "환불 신청서" },
        { type: "text", tone: "small", body: ["단추를 누르면 신청서가 채워진 메일이 열려요. ", mailto(email), `으로 직접 쓰거나 전화 ${phone}로 신청해도 돼요.`] },
        { type: "button", quiet: true, text: "환불 신청 메일 쓰기", url: request },
        { type: "box", look: "line", blocks: [{ type: "rows", small: true, first: 34, rows: form }] },
      ],
      [
        { type: "heading", text: "판매자" },
        { type: "rows", small: true, first: 34, rows: [["상호", business.company], ["대표자", business.owner], ["사업자등록번호", business.number], ["통신판매업 신고번호", business.mailOrder], ["주소", business.address], ["전화", phone], ["이메일", mailto(email)]] },
      ],
      [
        { type: "heading", text: "문의와 분쟁" },
        { type: "text", tone: "small", body: ["문의는 ", mailto(email), "으로 보내 주세요. 3영업일 안에 답해요. 의견이 서로 맞지 않으면 아래 기관의 도움을 받을 수 있어요."] },
        { type: "list", items: ["소비자상담센터: 국번 없이 1372", "콘텐츠분쟁조정위원회: 1588-2594, www.kcdrc.kr", "전자문서·전자거래분쟁조정위원회: 국번 없이 118, www.ecmc.or.kr"] },
      ],
    ];
    return { to, sender: "해온한국어", subject, ...layout({ ...ko, subject, preview: "파일 받는 링크와 주문 내용을 보내드려요.", sections, foot: [koOnly] }) };
  }

  function refund(order: Order, to: string, at: Date): Letter {
    const bank = order.channelKey === BANK;
    const amount = money(order.amount, order.currency);
    const subject = `[해온한국어] ${amount}을 환불했어요`;
    const sections: Block[][] = [
      [
        { type: "title", text: `${amount}을 환불했어요.`, en: "We’ve refunded your order." },
        { type: "text", body: `${order.buyer?.name ?? ""} 님, ${bank ? `${order.name} 주문을 취소하고 알려 주신 계좌로 ${amount}을 보냈어요.` : `${order.name}의 카드 결제를 모두 취소했어요. 카드사에서 취소를 확인하기까지 며칠 더 걸릴 수 있어요.`}` },
      ],
      [{ type: "box", look: "sage", blocks: [
        { type: "heading", text: "환불 내용", en: "Your refund" },
        { type: "rows", rows: [["주문 번호", order.id], ["상품", order.name], ["환불 금액", `${amount} (전액)`], ["환불 방법", bank ? "계좌이체" : `카드 결제 취소${card(order)}`], [bank ? "입금 확인한 날" : "결제한 날", day(order.paidAt ?? order.createdAt)], ["환불한 날", day(at)]] },
      ] }],
      [
        { type: "text", body: "주문 확인 메일의 링크로는 이제 파일을 받을 수 없어요." },
        { type: "text", body: [`${bank ? "통장에 돈이 들어오지 않았거나" : "며칠이 지나도 카드 취소가 보이지 않거나"} 환불을 신청한 적이 없다면 `, mailto(email), "으로 알려 주세요. 3영업일 안에 답해요."] },
      ],
    ];
    return { to, sender: "해온한국어", subject, ...layout({ ...ko, subject, preview: bank ? "알려 주신 계좌로 보냈어요." : "카드 취소는 며칠 뒤에 보일 수 있어요.", sections, foot: [koOnly, seller] }) };
  }

  function files(order: Order, to: string, token: string): Letter {
    const paypal = methodOf(order) === "paypal";
    const paid = order.paidAt ?? order.createdAt;
    const url = `${site}/en/files/${token}`;
    const subject = "Your Hangul Writing Workbook is ready to download";
    const sections: Block[][] = [
      [
        { type: "title", text: "Your files are ready." },
        { type: "text", body: "Thank you for your order. Open your download page and choose the file that fits your printer paper, A4 or US Letter. You can take both." },
        { type: "button", text: "Open your download page", url },
        { type: "text", tone: "quiet", body: `The page works on any device until ${day(paid, { years: 1 }, "en")}, one year from the day you paid. Anyone with this link can download your files, so please don’t share it.` },
        { type: "text", tone: "quiet", body: ["If the button doesn’t work, paste this address into your browser:\n", { text: url, url }] },
      ],
      [{ type: "box", look: "lavender", blocks: [
        { type: "text", body: { bold: "Before you download" } },
        { type: "text", body: [`Once a download starts, ${paypal ? "we can’t refund a change of mind" : "a refund for a change of mind isn’t guaranteed"}. Opening this email or the download page doesn’t count as a download. `, { text: "Refund policy", url: `${site}/en/refund` }] },
      ] }],
      [{ type: "box", look: "sage", blocks: [
        { type: "heading", text: "Your order" },
        { type: "rows", rows: [["Order number", order.id], ["Item", "Hangul Writing Workbook"], ["Files", "Two PDFs, A4 and US Letter, 33 pages each"], ["Total", `${money(order.amount, order.currency)}${paypal ? "" : ", tax included"}`], ...(paypal ? [["Paid with", "PayPal"] as const] : []), ["Paid on", day(paid, {}, "en")]] },
      ] }],
      [
        { type: "heading", text: "Need help?" },
        { type: "text", body: ["If a file doesn’t open or isn’t as described, email your order number to ", mailto(email), ". We’ll answer within 3 business days, and you can get a refund even after downloading."] },
        { type: "text", body: paypal
          ? "PayPal emails your payment receipt separately. For a refund, write to the same address with your order number. We’ll return the money to the PayPal account or card you paid with."
          : ["Paddle.com is the Merchant of Record for your order and emails your receipt separately. For questions about the payment, go to ", { text: "paddle.net", url: "https://paddle.net" }, "."] },
      ],
    ];
    return { to, sender: "haeon", subject, ...layout({
      language: "en", site, subject, preview: "Open your download page and choose A4 or US Letter.", sections,
      links: [{ text: "Terms and conditions", url: `${site}/en/terms` }, { text: "Refund policy", url: `${site}/en/refund` }, { text: "Privacy policy", url: `${site}/en/privacy` }],
      foot: [["We don’t see replies to this email. Please write to ", mailto(email), "."], `haeon is run by Haeum Korean (${business.company.split(" (")[0]}), owner ${business.ownerEn}.\n${business.addressEn}`],
    }) };
  }

  return (item, kind, { to, token, at }) => (kind === "guide" ? guide(item, to) : kind === "refund" ? refund(item, to, at) : item.currency === "USD" ? files(item, to, token) : order(item, to, token));
}
