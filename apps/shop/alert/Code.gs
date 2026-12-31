// 주문 메일을 보내지 못했을 때, 이 스크립트를 만든 사람의 Gmail로 알린다. (apps/shop/server/alert.ts가 부른다)
// script.google.com에 붙여 넣고 웹 앱으로 배포한다: 실행 사용자는 나, 액세스 권한은 모든 사용자.
// 배포 주소는 아는 사람만 쓸 수 있는 비밀값이다. 키 폴더의 shop_alert_url.txt에만 둔다.
function doPost(event) {
  const { title, text } = JSON.parse(event.postData.contents);
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), String(title).slice(0, 200), String(text).slice(0, 4000));
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}
