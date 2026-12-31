// 메일 한 통을 HTML과 글자만 있는 본문으로 함께 만든다. 같은 내용을 두 번 적지 않는다.
// 메일 앱마다 되는 것이 달라 표와 인라인 스타일만 쓰고, 글꼴은 받는 기기에 있는 것을 쓴다.

type Part = string | { text: string; url: string } | { en: string } | { bold: string };
/** 문자열은 모두 그대로 보이게 바꿔 넣는다. 줄바꿈은 줄바꿈으로 나온다. */
export type Inline = Part | Part[];
export type Block =
  | { type: "title"; text: string; en?: string }
  | { type: "text"; body: Inline; tone?: "small" | "quiet" }
  | { type: "button"; text: string; url: string; quiet?: boolean }
  | { type: "heading"; text: string; en?: string }
  | { type: "rows"; rows: ReadonlyArray<readonly [string, Inline]>; small?: boolean; first?: number }
  | { type: "list"; items: Inline[] }
  | { type: "box"; look: "lavender" | "sage" | "line"; blocks: Block[] };
export type Section = Block[];

const INK = "#262502";
const MUTED = "#5a5956";
const SANS = "'Apple SD Gothic Neo','Malgun Gothic',Arial,sans-serif";
const SERIF = "Georgia,'Times New Roman',serif";
const LOOK = { lavender: "background:#eee6f0", sage: "background:#eeefde", line: "border:1px solid #b6b4b2" };

const escape = (text: string) => text.replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);
const parts = (body: Inline) => (Array.isArray(body) ? body : [body]);
const link = (url: string, text: string, style = "") => `<a href="${escape(url)}" style="color:${INK};text-decoration:underline;overflow-wrap:anywhere${style}">${escape(text)}</a>`;
const en = (text: string, px: number) => `<span lang="en" style="font-family:${SERIF};font-size:${px}px;font-weight:400;color:${MUTED}">${escape(text)}</span>`;

const html = (body: Inline) => parts(body).map((part) => {
  if (typeof part === "string") return escape(part).replaceAll("\n", "<br>");
  if ("url" in part) return link(part.url, part.text);
  return "en" in part ? en(part.en, 15) : `<strong>${escape(part.bold)}</strong>`;
}).join("");
const plain = (body: Inline) => parts(body).map((part) => {
  if (typeof part === "string") return part;
  if ("url" in part) return part.url.replace(/^mailto:/, "") === part.text || part.url === part.text ? part.text : `${part.text} (${part.url})`;
  return "en" in part ? part.en : part.bold;
}).join("");

function blockHtml(block: Block, ko: boolean): string {
  const base = ko ? { size: 16, line: 26 } : { size: 17, line: 27 };
  switch (block.type) {
    case "title":
      return ko
        ? `<h1 style="margin:0;font-size:27px;line-height:38px;font-weight:700">${escape(block.text)}</h1>${block.en ? `<p style="margin:4px 0 0">${en(block.en, 18)}</p>` : ""}`
        : `<h1 style="margin:0;font-family:${SERIF};font-size:32px;line-height:40px;font-weight:400">${escape(block.text)}</h1>`;
    case "text": {
      const small = ko ? "font-size:14px;line-height:23px" : "font-size:15px;line-height:24px";
      return `<p style="margin:0;${block.tone ? small : `font-size:${base.size}px;line-height:${base.line}px`}${block.tone === "quiet" ? `;color:${MUTED}` : ""}">${html(block.body)}</p>`;
    }
    case "button": {
      // 아웃룩은 링크의 안쪽 여백을 버려서 표의 칸에 색을 넣는다.
      const [back, front, line] = block.quiet ? ["#fefcf3", INK, "#9f9e99"] : ["#4c4f2c", "#fefcf3", "#4c4f2c"];
      return `<table role="presentation" class="b" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="${back}" align="center" style="border:1px solid ${line};border-radius:999px;background:${back}"><a href="${escape(block.url)}" style="display:block;padding:${block.quiet ? 11 : 14}px 28px;border-radius:999px;color:${front};font-family:${SANS};font-size:${block.quiet ? 15 : 17}px;line-height:24px;font-weight:700;text-decoration:none">${escape(block.text)}</a></td></tr></table>`;
    }
    case "heading":
      return ko
        ? `<h2 style="margin:0;font-size:17px;line-height:26px;font-weight:700">${escape(block.text)}${block.en ? `&ensp;${en(block.en, 16)}` : ""}</h2>`
        : `<h2 style="margin:0;font-family:${SERIF};font-size:20px;line-height:28px;font-weight:700">${escape(block.text)}</h2>`;
    case "rows": {
      const first = block.first ?? 30;
      const size = block.small ? "font-size:14px;line-height:23px" : "font-size:15px;line-height:24px";
      const cells = block.rows.map(([name, value], index) => {
        const cell = `padding:11px 0;border-top:1px solid ${index ? "#b6b4b2" : INK};vertical-align:top;text-align:left;${size}`;
        return `<tr><th scope="row" width="${first}%" style="${cell};padding-right:14px;font-weight:700">${escape(name).replaceAll("\n", "<br>")}</th><td width="${100 - first}%" style="${cell};overflow-wrap:anywhere">${html(value) || "&nbsp;"}</td></tr>`;
      });
      return `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;table-layout:fixed;color:${INK}">${cells.join("")}</table>`;
    }
    case "list":
      return `<ul style="margin:0;padding:0 0 0 18px;font-size:14px;line-height:23px">${block.items.map((item) => `<li>${html(item)}</li>`).join("")}</ul>`;
    case "box":
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:18px 20px;border-radius:12px;${LOOK[block.look]};color:${INK}">${stack(block.blocks, 8, ko)}</td></tr></table>`;
  }
}

const stack = (blocks: Block[], gap: number, ko: boolean) => blocks.map((block, index) => (index ? `<div style="padding-top:${gap}px">${blockHtml(block, ko)}</div>` : blockHtml(block, ko))).join("\n");

function blockText(block: Block): string {
  switch (block.type) {
    case "title": return [block.text, block.en].filter(Boolean).join("\n");
    case "text": return plain(block.body);
    case "button": return `${block.text}\n${block.url}`;
    case "heading": return `[${block.text}]`;
    case "rows": return block.rows.map(([name, value]) => `${name.replaceAll("\n", " ")}: ${plain(value).replaceAll("\n", " ")}`.trim()).join("\n");
    case "list": return block.items.map((item) => `- ${plain(item)}`).join("\n");
    case "box": return block.blocks.map(blockText).join("\n");
  }
}

export function layout(options: { language: "ko" | "en"; subject: string; /** 메일 목록에서 제목 옆에 보이는 글 */ preview: string; site: string; sections: Section[]; links: ReadonlyArray<{ text: string; url: string }>; foot: Inline[] }): { html: string; text: string } {
  const { language, site, sections, links, foot } = options;
  const ko = language === "ko";
  const font = `font-family:${ko ? SANS : SERIF};color:${INK}${ko ? ";word-break:keep-all" : ""};overflow-wrap:break-word`;
  const logo = `<a href="${site}${ko ? "/" : "/en"}"><img src="${site}/mail-logo.png" alt="${ko ? "해온 haeon" : "haeon"}" width="87" height="32" border="0" style="display:block;width:87px;height:32px;color:${INK};font-size:18px"></a>`;
  const body = sections.map((section, index) => `<div style="padding-top:${index ? 36 : 20}px">${stack(section, 14, ko)}</div>`).join("\n");
  const footer = `<div style="padding-top:36px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-top:14px;border-top:1px solid #9f9e99;font-size:13px;line-height:21px;color:${MUTED}">${links.length ? `<p style="margin:0;font-size:14px;line-height:34px">${links.map((item) => link(item.url, item.text)).join("&emsp; ")}</p>` : ""}${foot.map((line) => `<p style="margin:8px 0 0">${html(line)}</p>`).join("")}<p lang="en" style="margin:8px 0 0;font-family:${SERIF};font-size:15px;line-height:23px">At ease. As yourself.</p></td></tr></table></div>`;
  return {
    html: `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${escape(options.subject)}</title>
<style>@media (max-width:480px){.p{padding-left:20px!important;padding-right:20px!important}.b{width:100%!important}}</style></head>
<body style="margin:0;padding:0;background:#fefcf3">
<div style="display:none;max-height:0;overflow:hidden">${escape(options.preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#fefcf3" style="background:#fefcf3"><tr><td align="center">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px"><tr><td class="p" align="left" style="padding:32px 40px 44px;${font}">
${logo}
${body}
${footer}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`,
    text: [...sections.map((section) => section.map(blockText).join("\n\n")), ...(foot.length ? ["--", links.map((item) => `${item.text}: ${item.url}`).join("\n"), ...foot.map(plain)] : [])].join("\n\n"),
  };
}
