// 콘텐츠 화면의 '해온 듣기 초대'. 받는 사람마다 링크를 하나 만들어 보낸다.
// 링크 하나에 한 달 12,000자 한도와 저장한 목소리가 묶인다. 링크 원문은 만들 때 한 번만 보여 준다.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { ListenInviteView, ListenInvitesView } from "../../../server/listen-invites.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";

function formatWhen(iso: string | null): string {
  if (!iso) return "아직 안 씀";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul" }).format(date);
}

const number = (value: number) => value.toLocaleString("ko-KR");

type Issued = { label: string; url: string; renewed: boolean };

function IssuedLink({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="acct-issued" role="status">
      <p>
        <b>{issued.label}</b> 님의 듣기 링크예요. 평소 쓰는 메신저로 보내 주세요. 여러 기기에서 열 수 있고, 끊기 전까지 쓸 수 있어요.
        {issued.renewed ? " 예전 링크와 그 링크로 연 기기는 이제 끊겼어요. 쓴 양과 저장한 목소리는 그대로예요." : ""} 이 링크는 지금 한 번만 보여
        줘요.
      </p>
      <input className="acct-link" readOnly value={issued.url} onFocus={(event) => event.currentTarget.select()} aria-label="듣기 링크" />
      <div className="row">
        <button type="button" className="primary" onClick={() => void copy()}>
          {copied ? "복사했어요" : "링크 복사"}
        </button>
        <button type="button" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

function InviteRow({ row, onIssued, onChanged }: { row: ListenInviteView; onIssued: (issued: Issued) => void; onChanged: () => void }) {
  const [asking, setAsking] = useState<"rotate" | "revoke" | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = row.status === "active";
  const ratio = row.monthlyChars > 0 ? Math.min(1, row.usedChars / row.monthlyChars) : 1;

  const run = async (kind: "rotate" | "revoke") => {
    setBusy(true);
    setFailed(false);
    try {
      if (kind === "rotate") {
        const { url } = await teacherApi.rotateListenInvite(row.id);
        onIssued({ label: row.label, url, renewed: true });
      } else {
        await teacherApi.revokeListenInvite(row.id);
      }
      setAsking(null);
      onChanged();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr className={active ? undefined : "lsn-off"}>
      <th scope="row">{row.label}</th>
      <td>
        <span className="lsn-used">
          {number(row.usedChars)} / {number(row.monthlyChars)}자
        </span>
        <span className="lsn-meter" aria-hidden="true">
          <i style={{ width: `${Math.round(ratio * 100)}%` }} />
        </span>
      </td>
      <td>{formatWhen(row.lastUsedAt)}</td>
      <td>{active ? "쓰는 중" : "끊음"}</td>
      <td className="lsn-actions">
        {active && !asking ? (
          <>
            <button type="button" className="tc-ul" onClick={() => setAsking("rotate")}>
              새 링크
            </button>
            <button type="button" className="tc-ul" onClick={() => setAsking("revoke")}>
              끊기
            </button>
          </>
        ) : null}
        {active && asking ? (
          <span className="lsn-ask" role="group" aria-label={asking === "rotate" ? "새 링크 만들기 확인" : "끊기 확인"}>
            <span>{asking === "rotate" ? "예전 링크는 끊겨요." : "이 링크로는 더 못 들어요."}</span>
            <button type="button" className="primary" disabled={busy} onClick={() => void run(asking)}>
              {asking === "rotate" ? "새 링크 만들기" : "끊기"}
            </button>
            <button type="button" disabled={busy} onClick={() => setAsking(null)}>
              취소
            </button>
          </span>
        ) : null}
        {failed ? <span className="acct-error">하지 못했어요. 다시 눌러 주세요.</span> : null}
      </td>
    </tr>
  );
}

export function ListenInvites() {
  const [view, setView] = useState<ListenInvitesView | null>(null);
  const [failed, setFailed] = useState(false);
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [addFailed, setAddFailed] = useState<false | "failed" | "too_many">(false);
  const [issued, setIssued] = useState<Issued | null>(null);

  const load = useCallback(() => {
    teacherApi
      .listenInvites()
      .then((next) => {
        setView(next);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    const name = label.trim();
    if (!name) return;
    setBusy(true);
    setAddFailed(false);
    try {
      const result = await teacherApi.addListenInvite(name);
      setIssued({ label: result.invite.label, url: result.url, renewed: false });
      setLabel("");
      load();
    } catch (error) {
      setAddFailed(error instanceof PreviewApiError && error.code === "too_many_invites" ? "too_many" : "failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tc-section lsn-section" aria-labelledby="listen-invites-title">
      <h3 id="listen-invites-title">
        해온 듣기 초대 <small>글을 넣으면 이어서 읽어 주는 곳 · 링크 하나에 한 달 12,000자</small>
      </h3>
      <p className="co-sub">받는 사람마다 링크를 하나씩 만들어 보내 주세요. 한도와 저장한 목소리는 링크에 묶여요. 달이 바뀌면 한도가 다시 채워져요.</p>

      {failed ? (
        <p className="acct-error" role="alert">
          듣기 초대를 불러오지 못했어요.{" "}
          <button type="button" className="tc-ul" onClick={load}>
            다시 불러오기
          </button>
        </p>
      ) : null}
      {view && !view.enabled ? (
        <p className="co-sub" role="status">
          {view.reason === "no_origin"
            ? "듣기 앱 주소가 정해지지 않아 꺼 두었어요."
            : "듣기 표가 아직 데이터베이스에 없어요. 마이그레이션을 적용하면 열려요."}
        </p>
      ) : null}

      {view?.enabled ? (
        <>
          <form className="lsn-add" onSubmit={(event) => void add(event)} noValidate>
            <label className="acct-field">
              <span>받는 사람</span>
              <input value={label} maxLength={40} onChange={(event) => setLabel(event.target.value)} placeholder="이름이나 별명" />
            </label>
            <button type="submit" className="primary" disabled={busy || !label.trim()}>
              링크 만들기
            </button>
          </form>
          {addFailed ? (
            <p className="acct-error">
              {addFailed === "too_many"
                ? "열어 둔 링크가 30개예요. 쓰지 않는 링크를 끊은 뒤 만들어 주세요."
                : "링크를 만들지 못했어요. 다시 눌러 주세요."}
            </p>
          ) : null}
          {issued ? <IssuedLink issued={issued} onClose={() => setIssued(null)} /> : null}

          {view.invites.length === 0 ? (
            <p className="co-sub">아직 만든 링크가 없어요.</p>
          ) : (
            <div className="lsn-table-wrap">
              <table className="lsn-table">
                <thead>
                  <tr>
                    <th scope="col">받는 사람</th>
                    <th scope="col">이번 달</th>
                    <th scope="col">마지막으로 쓴 때</th>
                    <th scope="col">상태</th>
                    <th scope="col" aria-label="할 일" />
                  </tr>
                </thead>
                <tbody>
                  {view.invites.map((row) => (
                    <InviteRow key={row.id} row={row} onIssued={setIssued} onChanged={load} />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
