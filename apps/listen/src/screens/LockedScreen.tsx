// 초대 링크 없이 왔거나, 링크가 끊겼을 때.
import { Header } from "./Header.tsx";

const TEXT = {
  no_link: { title: "초대 링크로 들어와 주세요.", body: "해온에서 받은 링크를 다시 눌러 주세요. 한 번 연 기기는 다음부터 링크 없이 들어와요." },
  link_gone: { title: "이 링크는 더 쓸 수 없어요.", body: "링크가 끊겼거나 새 링크로 바뀌었어요. 해온에 새 링크를 부탁해 주세요." },
  error: { title: "들어가지 못했어요.", body: "잠깐 연결이 끊겼을 수 있어요. 다시 시도해 주세요." },
} as const;

export function LockedScreen({ reason, onRetry }: { reason: keyof typeof TEXT; onRetry: () => void }) {
  const text = TEXT[reason];
  return (
    <div className="ls-page">
      <Header />
      <main className="ls-locked">
        <h1 className="ls-title">{text.title}</h1>
        <p className="ls-muted">{text.body}</p>
        {reason === "error" ? (
          <button type="button" className="ls-btn" onClick={onRetry}>
            다시 시도
          </button>
        ) : null}
      </main>
    </div>
  );
}
