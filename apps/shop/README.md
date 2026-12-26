# 해온 자료 판매 (apps/shop)

자료(PDF)를 포트원 + KG이니시스로 파는 앱. 주소는 `https://shop.haeonkorean.com` 예정이고, 지금은 내 컴퓨터에서 테스트 결제만 확인한다. 배포 설정은 아직 없다.

## 흐름

1. 화면이 상품 id와 구매자 정보를 보낸다. 가격은 서버가 `shared/products.ts`에서 정한다.
2. 화면이 포트원 결제창을 연다(`src/pay.ts`). 휴대폰은 `/done?paymentId=…`로 돌아온다.
3. 서버가 포트원에 직접 물어 주문 번호·금액·통화·상점·채널이 모두 맞을 때만 결제됨으로 바꾼다(`server/judge.ts`). 화면이 알려 준 결과는 안내에만 쓴다.
4. 결제된 주문만, 주문한 브라우저(HttpOnly 쿠키)에만 파일을 준다.

실제 결제 채널(LIVE)은 일부러 막아 두었다. 열 때는 `server/judge.ts`와 `shared/api.ts`의 `PayMode`를 함께 바꾼다.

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

패들 시험용(sandbox)은 셋을 모두 주면 선택 칸에 나온다. 실제 판매용 키는 받지 않는다.

| 환경 변수 | `SHOP_KEYS_DIR` 폴더의 파일 | 패들 시험용 화면 |
|---|---|---|
| `SHOP_PADDLE_CLIENT_TOKEN` | `paddle_client_token.txt` | Client-side token (`test_`) |
| `SHOP_PADDLE_API_KEY` | `paddle_api_key.txt` | API key (`pdl_sdbx_apikey_`), 권한 `transaction.write`·`adjustment.read` |
| `SHOP_PADDLE_PRICE_ID` | `paddle_price_id.txt` | 한 번 결제 US$5.00 가격의 ID (`pri_`), 수량 제한은 최소 1·최대 1. `shared/products.ts`의 `usdCents`와 같아야 한다 |

API Secret은 저장소·화면·기록에 남기지 않는다.

## 테스트 결제에서 조심할 것

- KG이니시스 테스트 결제는 실제로 출금되고 매일 23:00~23:50에 자동 취소된다. 간편결제는 자동 취소되지 않을 수 있어 직접 환불한다. KG이니시스는 KB국민·카카오뱅크, 나이스는 KB국민·NH농협 카드가 안 된다.
- 구매자 이메일은 문서대로 `@`와 `.` 말고는 막았다. 실제 결제창이 `-`나 `_`를 받는지 확인되면 `shared/buyer.ts`를 푼다.

## 배포 전에 할 것

- 주문 저장: 지금은 메모리라 서버를 다시 켜면 사라진다. Supabase 판을 만든다.
- 결제 알림(웹훅): 결제 뒤 화면을 닫아도 주문이 맞춰지게 한다.
- 파일: 공개 저장소의 `hangeul_worksheet_1.pdf`를 테스트로 쓴다. 팔 파일은 저장소에 넣지 않고 비공개 R2에 둔다.
- 주문을 만든 브라우저가 아니어도 자료를 받을 방법(이메일 등), 주문 요청 수 제한.
- 약관·개인정보처리방침·환불 규정·사업자 정보. 카드사 심사에도 필요하다.
