# 해온 자료 판매 (apps/shop)

자료(PDF)를 파는 앱. 주소는 `https://shop.haeonkorean.com`이다. 국내는 계좌이체(원), 국외는 페이팔(달러)로 받는다. 카드 결제를 시험하던 코드(포트원, 나이스페이 포스타트, 패들)는 `/checkout`과 `/en/checkout`에 링크 없이 남아 있고, 운영 서버에서는 돌지 않는다.

주소가 말·가격·결제·규정을 함께 정한다. `/`, `/order`, `/done`, `/terms`, `/refund`, `/privacy`는 한국어와 원, 앞에 `/en`을 붙인 주소는 영어와 달러다. 해외에서 첫 화면(`/`)으로 들어오면 `functions/index.ts`가 `/en`으로 보낸다. 나라는 Cloudflare의 `request.cf.country`로 알고 저장하지 않으며, 모르면 해외로 본다. `/?lang=ko`이거나 가게 안에서 누른 링크면 한국어 화면에 둔다. 이 함수는 배포한 곳에서만 돌아서, 내 컴퓨터에서는 `/en`을 직접 연다.

## 주문이 지나가는 길

가격은 늘 서버가 `shared/products.ts`에서 정한다. 화면이 보낸 금액은 받지 않는다.

### 계좌이체 (`/order`)

1. 이름, 입금자 이름, 이메일을 받아 주문을 만들고 `/order/guide`에서 보낼 계좌를 보여 준다. 같은 내용을 메일로도 보낸다.
2. 원장님 Gmail로 새 주문 알림이 간다. 알림에는 금액, 기한, 주문 번호와 확인 링크(`/owner/…`)만 있고, 구매자 정보는 링크를 열어야 보인다.
3. 통장에서 입금을 보고 그 화면에서 '입금 확인'을 누르면 파일 받는 메일이 나간다. 열어 둔 입금 안내 화면도 파일 화면으로 바뀐다.
4. 3일째 밤 11시 59분까지 입금하지 않으면 저절로 취소된다. 그 뒤에 입금해도 '입금 확인'을 누를 수 있다.
5. 환불은 원장님이 손님 계좌로 직접 보낸 다음 같은 화면에서 '환불 완료'를 누른다. 환불 메일이 나가고 파일이 막힌다.

### 페이팔 (`/en/order`)

1. 이메일을 받아 서버가 페이팔 주문(Orders v2)을 만든다. 단추와 결제창은 페이팔의 JS SDK v6가 맡는다.
2. 구매자가 승인하면 서버가 돈을 받고(capture), 금액·통화·주문 번호가 모두 맞을 때만 결제됨으로 바꾼다(`server/paypal.ts`). 승인만 하고 화면을 닫으면 돈을 받지 않는다.
3. 결제 알림(`/api/webhooks/paypal`)은 "다시 물어보라"는 신호로만 쓴다. 내용은 믿지 않고 페이팔에 직접 묻는다. 그래서 서명 확인에 쓰는 웹훅 ID가 없어도 된다.
4. 환불은 페이팔 화면에서 한다. 전액 환불이면 파일이 막히고, 일부 환불은 막지 않는다. 영수증과 환불 메일은 페이팔이 보낸다.

한국에서 만든 페이팔 계정으로는 한국 판매자에게 낼 수 없다. 화면이 그 경우 계좌이체로 안내한다.

### 파일

결제된 주문만 받는다. 주문한 브라우저(HttpOnly 쿠키, 30일)이거나 메일의 링크(`/files/…`, `/en/files/…`, 입금이나 결제를 확인한 날부터 1년)로 들어온 때다. 링크는 해시만 저장한다. 처음 받기 시작한 때를 주문에 남긴다(단순 변심 환불을 가르는 기준).

### 저절로 되는 일

`cron/`의 작은 Worker가 5분마다 `/api/keep`을 부른다(`server/keeper.ts`).

- 입금 기한이 지난 주문 취소
- 돈은 나갔는데 화면이 닫혀 답을 못 받은 페이팔 결제 확인
- 못 보낸 메일 다시 보내기, 원장님께 알리기
- 보관 기간이 끝난 주문 지우기: 결제하지 않은 주문은 30일, 돈이 오간 주문은 5년. `noreply@`의 보낸 편지함에서도 지운다.

### 주문 수 제한

접속 주소마다 한 시간에 30건(메모리에만 두고 저장하지 않는다), 하루에 같은 이메일로 계좌이체 5건·페이팔 20건, 모두 200건까지 받는다(`server/app.ts`). 하루 동안 구매자에게 나간 메일이 60통을 넘으면 계좌는 화면으로만 알리고, 파일 받는 메일 몫을 남긴다.

## 주문 메일

보내는 곳은 호스팅어 메일 API(`noreply@haeonkorean.com`, 하루 100통)이고, 답장 받을 주소를 따로 정할 수 없어 모든 메일에 문의 주소를 적는다. 글은 `server/mail/messages.ts`, 모양은 `server/mail/layout.ts`에 있다.

| 메일 | 언제 | 받는 사람 |
|---|---|---|
| `guide` 입금 안내 | 계좌이체 주문이 들어올 때 | 구매자 |
| `notice` 새 주문 알림 | 계좌이체 주문이 들어올 때 | 원장님 Gmail(Apps Script). 두 번 안 되면 `annyeong@` 메일함 |
| `order` 주문 확인과 파일 받는 링크 | 결제됨으로 바뀔 때 | 구매자 |
| `refund` 환불 안내 | 원화 주문이 환불됨으로 바뀔 때 | 구매자 |

보낼 메일은 DB 트리거가 `shop_mails`에 함께 만든다. 서버는 그 줄을 '보내는 중'으로 바꾸고 나서 보내므로, 화면의 확인과 결제 알림이 겹쳐도 한 번만 나간다(`server/mail/mailroom.ts`).

| 상태 | 뜻 | 저절로 다시 보내기 |
|---|---|---|
| `ready` 보내기 전, `sending` 보내는 중 | | 2분 넘게 '보내는 중'이면 '결과 모름'으로 본다 |
| `accepted` 접수됨 | 호스팅어가 204로 답함. 도착했다는 뜻은 아니다 | 안 함 |
| `failed` 실패 | 보내지 않은 것이 확실함(4xx) | 429는 `Retry-After`대로, 401·403·404는 한 시간마다, 사흘까지. 나머지는 안 함 |
| `unknown` 결과 모름 | 시간 초과, 5xx, 끊김. 갔을 수도 있다 | 안 함. 1분 뒤 보낸 편지함에서 주문 번호를 찾아, 있으면 '접수됨'으로 바꾼다 |
| `skipped` | 보내기 전에 상태가 바뀌어 보낼 까닭이 없어짐 | |

- 구매자는 화면에서 '메일 다시 보내기'를 1분에 한 번, 세 번까지 누를 수 있다. 원장님 화면에도 같은 단추가 있다. 다시 보내면 새 링크가 생기고 앞의 링크도 그대로 열린다.
- 저절로 다시 보내지 않는 실패, 키 문제, 30분 넘게 밀린 메일, 보낸 편지함에도 없는 '결과 모름'은 원장님 Gmail로 한 번 알린다(`alert/Code.gs`). 알림이 실패하면 닿을 때까지 다시 알린다.

## 내 컴퓨터에서

```sh
npm ci
npm run dev        # http://127.0.0.1:4178
npm run typecheck
npm test
```

주문은 메모리에만 있고 계좌는 가짜(○○은행)다. 메일은 보내지 않고 `/api/dev/mails`에서 내용만 보며, 새 주문 알림은 서버를 켠 창에 찍힌다. 이메일을 `fail@`, `busy@`, `unknown@`으로 시작하게 적으면 그 실패를 흉내 낸다. 파일은 공개 저장소의 `hangeul_worksheet_1.pdf`가 대신 나온다.

키는 환경 변수나 `SHOP_KEYS_DIR` 폴더의 파일로 준다. 저장소·화면·기록에 남기지 않는다.

| 환경 변수 | 파일 | |
|---|---|---|
| `SHOP_BUSINESS` | `shop_business.json` | 화면과 메일에 적는 사업자 정보. 배포본을 만들 때 꼭 있어야 한다 |
| `SHOP_PAYPAL_CLIENT_ID`, `SHOP_PAYPAL_SECRET` | `paypal_sandbox_client_id.txt`, `paypal_sandbox_secret.txt` | 페이팔 시험용 앱의 키. 있으면 `/en/order`가 열린다 |
| `SHOP_USE_DB=1` | `supabase_url.txt`, `supabase_secret_key.txt` | 운영 DB에 시험 주문(`environment='test'`)으로 저장한다 |
| `SHOP_SEND_MAIL=1` | `hostinger_mail_api_key.txt` | 메일을 진짜로 보낸다. 받은 메일을 읽고 지울 수도 있는 키라 서버에만 둔다 |
| `SHOP_OPEN=none` | | 주문이 닫힌 화면을 본다 |

예전 카드 결제 시험은 `portone_*.txt`, `nicepay_*.txt`, `paddle_*.txt`로 켠다(`server/config.ts`). 키가 없으면 가짜 결제창이 열린다. KG이니시스 테스트 결제는 실제로 출금되고 매일 밤 11시~11시 50분에 자동 취소된다.

## 올리기

Cloudflare Pages `haeon-shop`. main에 병합해도 저절로 올라가지 않고, `apps/shop`에서 손으로 올린다. `wrangler`는 `apps/exam`에 설치된 것을 쓴다.

```sh
SHOP_KEYS_DIR=<키 폴더> npm run build
wrangler pages deploy --branch main
```

주문을 여닫는 스위치는 `wrangler.toml`의 `SHOP_OPEN`이다. `bank`, `bank,paypal`로 열고 `none`으로 닫는다. 바꾸면 다시 올려야 한다. 닫아도 이미 받은 주문의 확인, 파일 받기, 환불, 정리는 그대로 된다.

### 처음 한 번 하는 것

1. DB: `apps/learn/supabase/migrations`의 `shop_` 파일 다섯 개(`20261226000000`부터 `20261231000000`까지). `db push`는 아직 적용하지 않은 파일을 모두 올리므로, 이력에 없는 `20261221120000_phoneme_sound_readings.sql`을 뺀 사본에서 한다.
2. 파일 보관함(R2): 버킷 `haeon-shop-files`에 `hangul-workbook/a4.pdf`, `hangul-workbook/letter.pdf`. 공개 주소를 붙이지 않는다. 파는 PDF는 저장소에 넣지 않는다.
3. 비밀값: 아래를 `wrangler pages secret put <이름> --project-name haeon-shop`으로 넣는다. 하나라도 빠지면 서버가 시작하지 않는다(페이팔 키 두 개는 둘 다 없어도 된다). 비밀값은 다음 배포부터 쓰인다.
   `SHOP_DB_SECRET_KEY`, `SHOP_MAIL_API_KEY`, `SHOP_ALERT_URL`, `SHOP_BUSINESS`, `SHOP_ACCOUNT`, `SHOP_KEEP_SECRET`(32자 이상), `SHOP_PAYPAL_CLIENT_ID`, `SHOP_PAYPAL_SECRET`
4. 정리 Worker: `cron/`에서 `wrangler deploy`한 뒤 `wrangler secret put SHOP_KEEP_SECRET`으로 같은 값을 넣는다.
5. 페이팔 알림: 페이팔 개발자 화면의 Live 앱 `haeon shop`에 웹훅 `https://shop.haeonkorean.com/api/webhooks/paypal`을 등록한다. 이벤트는 `PAYMENT.CAPTURE.`로 시작하는 것 모두. 같은 화면의 `MyApp_Ko_fi`는 Ko-fi가 쓰는 앱이니 건드리지 않는다.

### 시험용 배포

`wrangler pages deploy --branch test`로 올리면 `https://test.haeon-shop.pages.dev`에서 `wrangler.toml`의 `[env.preview]` 설정으로 돈다. 비밀값은 `--env preview`로 따로 넣고, 계좌는 가짜를, 버킷(`haeon-shop-files-test`)에는 견본을 둔다. 페이팔 시험용 계정은 누구나 만들 수 있어서 파는 PDF를 두면 안 된다. 시험이 끝나면 배포와 시험 주문을 지운다.

### 잘못됐을 때

- 주문만 멈추기: `SHOP_OPEN`을 `none`으로 바꾸고 다시 올린다.
- 화면과 서버를 되돌리기: Cloudflare의 Deployments에서 앞 배포를 골라 Rollback. 서버가 없던 배포(2026-12-31의 `ab95b2f`까지)로 되돌리면 이미 보낸 파일 링크와 원장님 화면도 열리지 않으니, 주문을 받은 뒤에는 `SHOP_OPEN`으로 닫는다.
- 메일이 안 나갈 때: 원장님 Gmail에 알림이 온다. 구매자는 주문한 브라우저에서 바로 받을 수 있고, 원장님 화면의 '메일 다시 보내기'로 다시 보낸다.

## 고칠 때

- 저장소가 공개라서 사업자 정보와 계좌는 코드에 적지 않는다. 사업자 정보는 키 폴더의 `shop_business.json`에서 읽어 배포본에 넣고, 서버에는 비밀값 `SHOP_BUSINESS`로 준다. 고치면 둘 다 바꾼다. 영어 화면의 대표자와 주소는 `ownerEn`, `addressEn`이다.
- `mailOrder`(통신판매업 신고번호)는 간이과세자이면 "신고 면제(간이과세자)"로 적는다([면제 기준 고시](https://www.law.go.kr/행정규칙/통신판매업신고면제기준에대한고시) 제2조). 일반과세자로 바뀌고 한 해 거래가 50회를 넘으면 신고하고 번호를 적는다.
- 상품 글은 `src/content/workbook.json`, 규정은 `src/content/*.html`과 `src/content/en/*.html`이다. 한쪽 말의 규정을 고치면 다른 쪽도 맞는지 본다. 환불 기한은 원화 주문이 파일 받는 메일이 온 날부터 7일, 달러 주문이 결제한 날부터 14일이다.
- 상품 그림(`src/assets`)은 A4 PDF의 쪽을 그대로 쓰거나 잘라 만든 것이다. `p??` 여덟 장은 환불을 제한하는 근거인 미리보기라 빼지 않는다. 자른 조각은 `strokes-*` 5쪽, `word-*` 22쪽, `sound` 24쪽, `part-*` 3·14·24·28·31쪽이다. 워크북을 고치면 같은 쪽을 다시 자른다.

## 남은 것

- 페이팔: 실제 계정으로 결제와 환불을 한 번씩 해 보지 않았다(시험용 환경에서는 카드 결제, 메일, 파일, 환불 알림까지 확인했다).
- 카드 결제를 다시 붙일 때: 포스타트의 실제 판매용 키(`R2_`)와 주소, 포트원의 실제 결제 채널은 일부러 막아 두었다(`server/config.ts`, `server/nicepay.ts`, `server/judge.ts`). 카드사 심사에는 통신판매업 신고번호가 필요하다.
