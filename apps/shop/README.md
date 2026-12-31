# 해온 자료 판매 (apps/shop)

자료(PDF)를 나이스페이 포스타트(원)와 패들(달러)로 파는 앱. 비교용으로 포트원(KG이니시스·나이스정보통신) 연결도 남아 있다. 주소는 `https://shop.haeonkorean.com`. 공개 주소에는 상품·주문·규정 화면만 있고 결제는 닫혀 있다(서버도 올리지 않음). 결제는 내 컴퓨터에서 테스트만 확인한다.

## 흐름

1. 화면이 상품 id와 구매자 정보를 보낸다. 가격은 서버가 `shared/products.ts`에서 정한다.
2. 화면이 포트원 결제창을 연다(`src/pay.ts`). 휴대폰은 `/done?paymentId=…`로 돌아온다.
3. 서버가 포트원에 직접 물어 주문 번호·금액·통화·상점·채널이 모두 맞을 때만 결제됨으로 바꾼다(`server/judge.ts`). 화면이 알려 준 결과는 안내에만 쓴다.
4. 결제된 주문만 파일을 준다. 주문한 브라우저(HttpOnly 쿠키, 30일)이거나, 주문 확인 메일의 링크(`/files/…`, `/en/files/…`, 결제한 날부터 1년)로 들어온 때다.
5. 결제됨·환불됨으로 바뀌면 메일을 보낸다. 메일이 늦거나 실패해도 결제 화면에서 바로 파일을 받는다.

포스타트는 2~3번이 다르다. 결제창은 카드 인증까지만 하고, 그 결과가 `/api/nicepay/return`으로 온다. 서버가 서명과 금액을 확인한 뒤 승인을 요청해야 결제가 끝난다(`server/nicepay.ts`). 승인 답을 못 받으면 망취소로 되돌린다.

실제 결제 채널(LIVE)은 일부러 막아 두었다. 열 때는 `server/judge.ts`와 `shared/api.ts`의 `PayMode`를 함께 바꾼다.

## 주문 메일

보내는 곳은 호스팅어 메일 API(`noreply@haeonkorean.com`)이고, 답장 받을 주소를 따로 정할 수 없어 모든 메일에 문의 주소를 적는다. 글은 `server/mail/messages.ts`, 모양은 `server/mail/layout.ts`에 있다. 원화는 주문 확인과 환불 안내, 달러는 받기 링크만 보낸다(영수증과 환불 메일은 패들이 보낸다).

보낼 메일은 주문이 결제됨·환불됨으로 바뀔 때 DB 트리거가 `shop_mails`에 함께 만든다. 서버는 그 줄을 '보내는 중'으로 바꾸고 나서 보내므로, 화면의 확인과 결제 알림이 겹쳐도 한 번만 나간다(`server/mail/mailroom.ts`).

| 상태 | 뜻 | 저절로 다시 보내기 |
|---|---|---|
| `ready` 보내기 전, `sending` 보내는 중 | | 2분 넘게 '보내는 중'이면 '결과 모름'으로 본다 |
| `accepted` 접수됨 | 호스팅어가 204로 답함. 도착했다는 뜻은 아니다 | 안 함 |
| `failed` 실패 | 보내지 않은 것이 확실함(4xx) | 429는 `Retry-After`대로, 401·403·404는 한 시간마다, 사흘까지. 나머지는 안 함 |
| `unknown` 결과 모름 | 시간 초과, 5xx, 끊김. 갔을 수도 있다 | 안 함. 1분 뒤 보낸 편지함에서 주문 번호를 찾아, 있으면 '접수됨'으로 바꾼다 |
| `skipped` | 보내기 전에 환불됨 | |

- 구매자는 결제 화면에서 '메일 다시 보내기'를 1분에 한 번, 세 번까지 누를 수 있다. 다시 보내면 새 링크가 생기고 앞의 링크도 그대로 열린다. 링크는 해시만 저장한다(`shop_links`).
- 저절로 다시 보내지 않는 실패, 키 문제, 30분 넘게 밀린 메일, 보낸 편지함에도 없는 '결과 모름'은 관리자에게 한 번 알린다. 호스팅어가 멈춰도 닿도록 구글 Apps Script(`alert/Code.gs`)로 보내고, 알림이 실패하면 닿을 때까지 다시 알린다. 알림에는 주문 번호만 있다.
- 다시 보내기와 알림은 `mailroom.sweep()`이 한다. 내 컴퓨터에서는 30초마다 돈다. 서버를 올릴 때는 Cron Trigger로 몇 분마다 부른다.

내 컴퓨터에서는 메일을 보내지 않고 `http://127.0.0.1:4178/api/dev/mails`에서 내용만 본다. 이메일을 `fail@`, `busy@`, `unknown@`으로 시작하게 적으면 그 실패를 흉내 낸다. `SHOP_SEND_MAIL=1`이면 진짜로 보낸다.

| 환경 변수 | `SHOP_KEYS_DIR` 폴더의 파일 | |
|---|---|---|
| `SHOP_MAIL_API_KEY` | `hostinger_mail_api_key.txt` | 호스팅어 메일 API 키(noreply@만). 받은 메일을 읽고 지울 수도 있는 키라 서버에만 둔다 |
| `SHOP_ALERT_URL` | `shop_alert_url.txt` | `alert/Code.gs`를 웹 앱으로 배포한 주소. 없으면 알리지 않고 '알려야 함'으로 남긴다 |
| `SHOP_BUSINESS` | `shop_business.json` | 메일에 적는 판매자 정보(화면과 같은 파일) |

달러 주문의 이메일은 저장하지 않고 보낼 때마다 패들에 묻는다. 패들 API 키에 `customer.read` 권한이 더 있어야 한다.

## 로컬

```sh
npm ci
npm run dev        # http://127.0.0.1:4178
npm run typecheck
npm test
```

키가 없으면 가짜 결제창으로 돈다(돈이 나가지 않음). 포트원 테스트 채널로 돌리려면 나이스를 뺀 셋을 모두 준다.

| 환경 변수 | `SHOP_KEYS_DIR` 폴더의 파일 | 포트원 콘솔 |
|---|---|---|
| `SHOP_PORTONE_STORE_ID` | `portone_store_id.txt` | Store ID |
| `SHOP_PORTONE_CHANNEL_KEY` | `portone_channel_key.txt` | 테스트 채널(KG이니시스 일반결제, INIpayTest)의 채널 키 |
| `SHOP_PORTONE_NICE_CHANNEL_KEY` (없어도 됨) | `portone_nice_channel_key.txt` | 테스트 채널(나이스정보통신 V2, iamport00m)의 채널 키. 있으면 결제사 선택 칸이 나온다 |
| `SHOP_PORTONE_API_SECRET` | `portone_api_secret.txt` | V2 API Secret |

나이스페이 포스타트는 포트원과 상관없이 아래 키로 켠다. 시크릿 키가 없으면 결제창과 카드 인증까지만 된다. TEST 상점은 돈이 나가지 않는다. 이 키가 있으면 포트원 쪽 결제사는 주문 화면에 나오지 않는다. 주문할 때 휴대폰 번호를 받지 않으므로, 번호가 꼭 필요한 KG이니시스 PC 결제창은 포스타트 키 없이 켜도 열리지 않는다.

| 환경 변수 | `SHOP_KEYS_DIR` 폴더의 파일 | 포스타트 관리자 > TEST 상점 > 개발정보 |
|---|---|---|
| `SHOP_NICEPAY_CLIENT_KEY` | `nicepay_client_key.txt` | 클라이언트 키 (`S2_`, Server 승인) |
| `SHOP_NICEPAY_SECRET_KEY` (승인할 때) | `nicepay_secret_key.txt` | 시크릿 키 (Basic 인증) |

결제는 **한국 카드**(원)와 **해외 카드·PayPal**(패들, 달러) 두 갈래이고, 주소가 말·가격·결제·규정을 함께 정한다. `/`, `/checkout`, `/done`, `/terms`, `/refund`, `/privacy`는 한국어와 원, 앞에 `/en`을 붙인 주소는 영어와 달러다. 화면 위의 "한국어 · 원 / English · US$"로 바꾼다.

해외에서 첫 화면(`/`)으로 들어오면 `functions/index.ts`가 `/en`으로 보낸다. 나라는 Cloudflare의 `request.cf.country`로 알고 저장하지 않으며, 모르면 해외로 본다. `/?lang=ko`이거나 가게 안에서 누른 링크면 한국어 화면에 둔다. 다른 주소는 나라와 상관없이 그대로 열린다. 이 함수는 배포한 곳에서만 돌아서, 내 컴퓨터에서는 `/en`을 직접 연다.

상품 페이지의 구매 단추는 `/order`(계좌이체)와 `/en/order`(페이팔)로 간다. 두 화면(`src/Order.tsx`, `src/en/Order.tsx`)은 아직 모양만 있고 칸과 단추가 막혀 있다. 규정도 이 두 방법에 맞춰 적었다. 예전 `/checkout`(카드)과 `/en/checkout`(패들)은 고치지 않고 링크 없이 남겨 두었다.

영어 화면은 `src/en`, 영어 규정은 `src/content/en`에 있다. 환불 기한은 달러 주문이 결제한 날부터 14일, 원화 주문이 파일 받는 메일이 온 날부터 7일이다. 한쪽 규정을 고치면 다른 쪽도 맞는지 본다. 패들 시험용(sandbox)은 셋을 모두 줘야 영어 주문이 열린다. PayPal은 패들 Checkout settings > Payment methods에서 켠다(원화 가격에는 나오지 않는다). 실제 판매용 키는 받지 않는다.

| 환경 변수 | `SHOP_KEYS_DIR` 폴더의 파일 | 패들 시험용 화면 |
|---|---|---|
| `SHOP_PADDLE_CLIENT_TOKEN` | `paddle_client_token.txt` | Client-side token (`test_`) |
| `SHOP_PADDLE_API_KEY` | `paddle_api_key.txt` | API key (`pdl_sdbx_apikey_`), 권한 `transaction.write`·`adjustment.read`·`customer.read`(주문 메일) |
| `SHOP_PADDLE_PRICE_ID` | `paddle_price_id.txt` | 한 번 결제 US$12 가격의 ID (`pri_`), 세금 포함(tax inclusive), 수량 제한은 최소 1·최대 1. `shared/products.ts`의 `usdCents`와 같아야 한다 |

주문은 기본으로 메모리에만 있다. `SHOP_USE_DB=1`이면 Supabase(`shop_orders`)에 테스트 주문으로 저장한다(`supabase_url.txt`, `supabase_secret_key.txt`). 운영 DB이므로 마이그레이션 `20261226000000_shop_orders.sql`과 `20261226010000_shop_orders_paddle.sql`, `20261229000000_shop_orders_no_phone.sql`, `20261230000000_shop_mails.sql`을 차례로 먼저 적용한다.

API Secret은 저장소·화면·기록에 남기지 않는다.

## 배포

Cloudflare Pages `haeon-shop`. main에 병합해도 저절로 올라가지 않고 손으로 올린다.

```sh
SHOP_KEYS_DIR=<키 폴더> npm run build   # shop_business.json이 없으면 멈춘다
wrangler pages deploy --branch main     # apps/shop에서. wrangler는 apps/exam에 설치된 것을 쓴다
```

- 저장소가 공개라서 사업자 정보(상호, 대표자, 등록번호, 신고번호, 주소, 전화, 이메일)는 코드에 적지 않는다. 키 폴더의 `shop_business.json`에서 읽어 배포본에 넣는다. 영어 화면의 대표자와 주소는 `ownerEn`, `addressEn`이다. 통신판매업 신고번호가 나오면 그 파일의 `mailOrder`를 고치고 다시 올린다.
- 상품 글은 `src/content/workbook.json`, 규정은 `src/content/*.html`. 규정의 시행일은 2027년 1월 4일로 적혀 있다(판매를 여는 날에 맞춰 고친다).
- 상품 그림(`src/assets`)은 A4 PDF의 쪽을 그대로 쓰거나 잘라 만든 것이다. `p??` 여덟 장은 환불을 제한하는 근거인 미리보기라 빼지 않는다. 자른 조각은 `strokes-*` 5쪽, `word-*` 22쪽, `sound` 24쪽, `part-*` 3·14·24·28·31쪽이다. 워크북을 고치면 같은 쪽을 다시 자른다.
- 결제를 여는 스위치는 `vite.config.ts`의 `__SHOP_OPEN__`. 서버(Worker)와 아래 할 일을 마친 뒤에만 바꾼다.

## 테스트 결제에서 조심할 것

- KG이니시스 테스트 결제는 실제로 출금되고 매일 23:00~23:50에 자동 취소된다. 간편결제는 자동 취소되지 않을 수 있어 직접 환불한다. KG이니시스는 KB국민·카카오뱅크, 나이스는 KB국민·NH농협 카드가 안 된다.

## 결제를 열기 전에 할 것

- 계좌이체(`/order`): 입금자 이름 저장, 입금 안내 화면과 메일, 원장님 새 주문 알림과 확인 화면, 3일 뒤 자동 취소, 주문 메일의 결제·환불 문구. 계좌는 저장소에 적지 않고 키 폴더에서 읽는다. 새 주문 알림에 입금자 이름을 넣으면 개인정보처리방침의 맡긴 곳에 Google을 더한다.
- 페이팔(`/en/order`): JS SDK 단추, 서버에서 금액과 결제 완료 확인, 받기 화면과 메일의 패들 문구 바꾸기, 샌드박스 시험. 카드 단추가 한국 판매자 계정에서 나오는지 실제 계정으로 확인하고, 나올 때만 카드로도 된다고 적는다.
- 해외 판매: 패들 계정 확인과 도메인 심사를 마치고, 해외 접속이 `/en`으로 가는지 실제 주소에서 확인한다.
- 포스타트: 실제 판매용 키(`R2_`)와 주소(`api.nicepay.co.kr`)는 일부러 막아 두었다(`server/config.ts`, `server/nicepay.ts`). 열 때 함께 바꾸고, 개발정보의 웹훅에 `https://<주소>/api/webhooks/nicepay`를 넣는다. TEST 상점의 승인 답은 임의 값이므로 실제 상점에서 소액 결제와 취소를 꼭 다시 확인한다.
- 결제 알림 등록(포트원을 쓸 때만): 포트원 콘솔 [결제알림(Webhook) 관리]의 V2 테스트에 `https://<주소>/api/webhooks/portone`(버전 2024-04-25, JSON)을 넣고, 시크릿을 `SHOP_PORTONE_WEBHOOK_SECRET`(파일 `portone_webhook_secret.txt`)으로 준다. 포트원이 닿을 수 있는 공개 주소가 있어야 한다.
- 환불: KG이니시스·나이스는 결제사 화면이 아니라 포트원 관리자콘솔에서 취소한다. 결제사 화면에서 취소하면 포트원에 반영되지 않아 자료가 막히지 않는다. 세 결제사 모두 전액 환불일 때만 자료를 막고, 일부 환불은 막지 않는다.
- 패들 알림 등록: 패들 Events > Notifications > New destination에 `https://<주소>/api/webhooks/paddle`과 이벤트 `transaction.completed`·`adjustment.created`·`adjustment.updated`를 넣고, 시크릿(`pdl_ntfset_`)을 `SHOP_PADDLE_WEBHOOK_SECRET`(파일 `paddle_webhook_secret.txt`)으로 준다. 환불액 합계가 결제액에 닿으면 자료 받기를 막는다. 일부 환불은 막지 않는다.
- 주문 메일(계약 내용을 적은 메일은 법에서 요구한다): 만들어 두었고 아직 켜지 않았다. 마이그레이션 적용, `SHOP_SEND_MAIL=1`과 키, `sweep()`을 부르는 Cron, 관리자 알림 배포, 패들 키의 `customer.read`가 필요하다. 메일의 로고(`/mail-logo.png`)와 링크는 사이트를 다시 올려야 열린다. 네이버·지메일에서 진짜 한 통을 받아 모양을 본다.
- 결제하지 않은 주문의 이름·이메일을 30일 뒤 지우기. 5년이 지난 주문을 지울 때 `noreply@`의 보낸 편지함도 함께 지우기.
- 파일을 처음 받은 때를 주문에 남기기(단순 변심 환불을 가르는 기준).
- 통신판매업 신고번호, 확정한 결제사를 개인정보처리방침에 맞추기. 주문 메일은 호스팅어로 보낸다고 적었으니, 바꾸면 두 말의 방침을 함께 고친다.
- 파일: 공개 저장소의 `hangeul_worksheet_1.pdf`를 테스트로 쓴다. 팔 파일은 저장소에 넣지 않고 비공개 R2에 둔다.
- 주문 요청 수 제한.
