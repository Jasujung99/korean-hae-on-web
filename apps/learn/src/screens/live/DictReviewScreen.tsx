// 사전 검수(/teach/dict): 정적 사전 자료에서 승인 전이라 학습자 단어 카드에 안 나가는 사전 풀이를 모아 보여 준다.
// 낱말마다 한국어기초사전·표준국어대사전에서 몇 번 뜻을 가져왔는지, 뜻풀이와 사전 예문을 한 표에 나란히 두고
// 선생님이 그대로 승인하거나 다른 뜻을 골라 승인한다. 승인한 풀이는 '학습자에게 내보내기' 때 학습자 화면에 나간다.
import { useCallback, useEffect, useState } from "react";
import type {
  DictApproveInput,
  DictCandidateHeadView,
  DictCandidatesView,
  DictPickView,
  DictReviewRowView,
  DictReviewView,
} from "../../../server/preview/contract.ts";
import { teacherApi } from "../../preview/api";
import { ScreenTitle } from "../../ui";
import { ReleaseBar } from "./ContentOpsScreen";
import { DICT_LICENSE } from "./DictInline";

type DictKey = "krdict" | "stdict";

const DICT_NAMES: Record<DictKey, string> = { krdict: "한국어기초사전", stdict: "표준국어대사전" };

const LANG_NAMES = { ru: "러시아어", en: "영어", es: "스페인어", fr: "프랑스어" } as const;
const TRANSLATION_LANGS = ["ru", "en", "es", "fr"] as const;

function formatWhen(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul" }).format(date);
}

const pickValue = (pick: { code: number; sense: number } | null) => (pick ? `${pick.code}:${pick.sense}` : "none");

function parsePickValue(value: string): { code: number; sense: number } | null {
  if (value === "none") return null;
  const [code, sense] = value.split(":").map(Number);
  return code && sense ? { code, sense } : null;
}

/** 지금 가져온 뜻으로 승인할 때 보낼 번호. 표준국어대사전 뜻 번호를 모르면(후보 없음) 서버가 정적 자료의 뜻을 그대로 쓴다. */
function currentInput(row: DictReviewRowView): DictApproveInput {
  return {
    krdict: row.krdict ? { code: row.krdict.targetCode, sense: row.krdict.senseOrder ?? 1 } : null,
    stdict: row.stdict ? { code: row.stdict.targetCode, sense: row.stdict.senseOrder ?? 1 } : null,
  };
}

function SenseCell({ pick }: { pick: DictPickView }) {
  return (
    <>
      <span className="dr-sense-main">
        <strong>{pick.headword}</strong> · {pick.senseLabel}
        {pick.senseCount ? <small> ({pick.senseCount}개 중)</small> : null}
      </span>
      <span className="dr-sub">
        {[pick.pos, pick.grade].filter(Boolean).join(" · ") || "품사 없음"}
        {pick.origin ? ` · ${pick.origin}` : ""}
      </span>
      <span className="dr-sub">
        사전 번호 {pick.targetCode} ·{" "}
        <a className="dr-link" href={pick.href} target="_blank" rel="noopener" aria-label={`${pick.headword} 사전 화면 새 창으로 열기`}>
          사전에서 보기<span aria-hidden="true"> ↗</span>
        </a>
      </span>
    </>
  );
}

function Translations({ translations }: { translations: DictPickView["translations"] }) {
  if (!translations) return null;
  // 러시아어·영어는 없으면 "없음"으로 보이고, 스페인어·프랑스어는 자료에 없으면 숨긴다(아직 다시 받기 전인 자료가 있다).
  const rows = TRANSLATION_LANGS.map((lang) => ({ lang, row: translations[lang] ?? null })).filter(({ lang, row }) => row || lang === "ru" || lang === "en");
  return (
    <ul className="dr-trans" aria-label="학습자 카드의 내 언어 풀이">
      {rows.map(({ lang, row }) => (
        <li key={lang}>
          <span className="dr-trans-lang">{LANG_NAMES[lang]}</span>{" "}
          {row ? (
            <span lang={lang}>
              {row.word ? <b>{row.word}</b> : null}
              {row.word && row.definition ? " — " : null}
              {row.definition}
            </span>
          ) : (
            <span className="dr-none">없음</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Examples({ examples, cardFirst }: { examples: string[]; cardFirst: boolean }) {
  if (examples.length === 0) return <span className="dr-none">사전 예문 없음</span>;
  return (
    <ol className="dr-examples">
      {examples.map((text, index) => (
        <li key={`${index}-${text}`}>
          {text}
          {cardFirst && index === 0 ? <span className="dr-tag">카드에 보임</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** 두 사전에서 가져온 뜻을 한 표로: 사전 · 가져온 뜻 · 뜻풀이 · 사전 예문 */
function PickTable({ row }: { row: DictReviewRowView }) {
  const lines: Array<{ key: DictKey; pick: DictPickView | null }> = [
    { key: "krdict", pick: row.krdict },
    { key: "stdict", pick: row.stdict },
  ];
  return (
    <div className="dr-table-wrap">
      <table className="dr-table">
        <thead>
          <tr>
            <th scope="col">사전</th>
            <th scope="col">가져온 뜻</th>
            <th scope="col">뜻풀이</th>
            <th scope="col">사전 예문</th>
          </tr>
        </thead>
        <tbody>
          {lines.map(({ key, pick }) => (
            <tr key={key}>
              <th scope="row">
                {DICT_NAMES[key]}
                <span className="dr-sub">{key === "krdict" ? "카드에 풀이로 보임" : "카드에 바로가기로만"}</span>
              </th>
              {pick ? (
                <>
                  <td data-label="가져온 뜻">
                    <SenseCell pick={pick} />
                  </td>
                  <td data-label="뜻풀이">
                    <span className="dr-def">{pick.definition}</span>
                    <Translations translations={pick.translations} />
                  </td>
                  <td data-label="사전 예문">
                    <Examples examples={pick.examples} cardFirst={key === "krdict"} />
                  </td>
                </>
              ) : (
                <td colSpan={3} className="dr-none">
                  가져온 뜻이 없어요{key === "krdict" ? " · 학습자 카드에 '한국어기초사전에는 이 낱말 풀이가 없어요'로 보여요." : "."}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CandidateGroup({
  dict,
  word,
  heads,
  value,
  onChange,
}: {
  dict: DictKey;
  word: string;
  heads: DictCandidateHeadView[];
  value: string;
  onChange: (value: string) => void;
}) {
  const name = `${dict}-${word}`;
  return (
    <fieldset className="dr-choose-group">
      <legend>{DICT_NAMES[dict]}에서 고르기</legend>
      {heads.length === 0 ? <p className="dr-none">이 사전에는 '{word}' 표제어가 없어요.</p> : null}
      {heads.map((head) => (
        <div key={head.targetCode} className="dr-choose-head">
          <p className="dr-choose-title">
            <strong>{head.headword}</strong> · {[head.pos, head.grade].filter(Boolean).join(" · ") || "품사 없음"}
            {head.origin ? ` · ${head.origin}` : ""} · 뜻 {head.senseCount}개
            {head.senses.length < head.senseCount ? ` (앞 ${head.senses.length}개만)` : ""} ·{" "}
            <a className="dr-link" href={head.href} target="_blank" rel="noopener" aria-label={`${head.headword} 사전 화면 새 창으로 열기`}>
              사전에서 보기<span aria-hidden="true"> ↗</span>
            </a>
          </p>
          {head.senses.map((sense) => {
            const optionValue = `${head.targetCode}:${sense.order}`;
            return (
              <label key={optionValue} className={value === optionValue ? "dr-option is-on" : "dr-option"}>
                <input type="radio" name={name} value={optionValue} checked={value === optionValue} onChange={() => onChange(optionValue)} />
                <span className="dr-option-body">
                  <span>
                    <b>{sense.label}</b> {sense.definition}
                  </span>
                  {sense.examples.length > 0 ? <span className="dr-sub">예문: {sense.examples.join(" / ")}</span> : null}
                  {sense.translations ? (
                    <span className="dr-sub">
                      {TRANSLATION_LANGS.filter((lang) => lang === "ru" || lang === "en" || sense.translations?.[lang])
                        .map((lang) => {
                          const row = sense.translations?.[lang];
                          return `${LANG_NAMES[lang]} ${row?.word || row?.definition || "없음"}`;
                        })
                        .join(" · ")}
                    </span>
                  ) : null}
                </span>
              </label>
            );
          })}
        </div>
      ))}
      <label className={value === "none" ? "dr-option is-on" : "dr-option"}>
        <input type="radio" name={name} value="none" checked={value === "none"} onChange={() => onChange("none")} />
        <span className="dr-option-body">{DICT_NAMES[dict]} 풀이 없이</span>
      </label>
    </fieldset>
  );
}

function Chooser({
  row,
  candidates,
  busy,
  writable,
  onApprove,
  onClose,
}: {
  row: DictReviewRowView;
  candidates: DictCandidatesView;
  busy: boolean;
  writable: boolean;
  onApprove: (input: DictApproveInput) => void;
  onClose: () => void;
}) {
  const start = row.state === "stale" ? { krdict: null, stdict: null } : currentInput(row);
  const [kr, setKr] = useState(pickValue(start.krdict));
  const [st, setSt] = useState(pickValue(start.stdict));
  const input: DictApproveInput = { krdict: parsePickValue(kr), stdict: parsePickValue(st) };
  const label = (dict: DictKey, value: string) => {
    const pick = parsePickValue(value);
    if (!pick) return `${DICT_NAMES[dict]} 없음`;
    const head = candidates[dict].find((item) => item.targetCode === pick.code);
    const sense = head?.senses.find((item) => item.order === pick.sense);
    return `${DICT_NAMES[dict]} ${head?.headword ?? pick.code} ${sense?.label ?? `${pick.sense}번 뜻`}`;
  };
  return (
    <div className="dr-choose" role="region" aria-label={`${row.word} 다른 뜻 고르기`}>
      <div className="dr-choose-grid">
        <CandidateGroup dict="krdict" word={row.word} heads={candidates.krdict} value={kr} onChange={setKr} />
        <CandidateGroup dict="stdict" word={row.word} heads={candidates.stdict} value={st} onChange={setSt} />
      </div>
      <div className="dr-choose-foot">
        <p>
          고른 뜻: {label("krdict", kr)} · {label("stdict", st)}
        </p>
        <div className="dr-actions">
          <button
            type="button"
            className="co-release-primary"
            disabled={busy || !writable || (!input.krdict && !input.stdict)}
            onClick={() => onApprove(input)}
          >
            {busy ? "저장하는 중…" : "고른 뜻으로 승인"}
          </button>
          <button type="button" className="tc-ul" disabled={busy} onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}

function DictItem({
  row,
  candidates,
  busy,
  writable,
  onApprove,
  onReopen,
}: {
  row: DictReviewRowView;
  candidates: DictCandidatesView | null;
  busy: boolean;
  writable: boolean;
  onApprove: (row: DictReviewRowView, input: DictApproveInput) => Promise<boolean>;
  onReopen: (row: DictReviewRowView) => void;
}) {
  const [choosing, setChoosing] = useState(false);
  const approved = row.state === "approved";
  const canApproveAsIs = row.state === "pending" && Boolean(row.krdict || row.stdict);
  return (
    <li className={`dr-item is-${row.state}`}>
      <div className="dr-item-head">
        <div className="dr-item-title">
          <h4>
            {row.word} <small>{row.pos || "품사 없음"}</small>
          </h4>
          <span className="dr-sub">
            {row.groupLabel} · {row.stageLabel}
          </span>
          {row.itemStatus === "draft" ? <span className="tc-pill">단어 승인 전</span> : null}
          {approved ? (
            <span className={row.published ? "dr-state is-published" : "dr-state is-waiting"}>
              {row.published ? "학습자에게 나감" : "승인함 · 내보내기 전"}
            </span>
          ) : null}
          {row.state === "stale" ? <span className="dr-state is-stale">낱말이 바뀜 · 다시 승인 필요</span> : null}
        </div>
        <div className="dr-actions">
          {canApproveAsIs ? (
            <button type="button" className="co-release-primary" disabled={busy || !writable} onClick={() => void onApprove(row, currentInput(row))}>
              {busy ? "저장하는 중…" : "이대로 승인"}
            </button>
          ) : null}
          {candidates ? (
            <button type="button" aria-expanded={choosing} disabled={busy} onClick={() => setChoosing((value) => !value)}>
              {approved ? "다른 뜻으로 바꾸기" : "다른 뜻 고르기"}
            </button>
          ) : null}
          {approved || row.state === "stale" ? (
            <button type="button" className="tc-ul" disabled={busy || !writable} onClick={() => onReopen(row)}>
              승인 취소
            </button>
          ) : null}
        </div>
      </div>

      <dl className="dr-ours">
        <div>
          <dt>우리 뜻</dt>
          <dd>{row.gloss || <span className="dr-none">없음</span>}</dd>
        </div>
        {row.scene ? (
          <div>
            <dt>장면</dt>
            <dd>{row.scene}</dd>
          </div>
        ) : null}
        <div>
          <dt>우리 예문</dt>
          <dd>
            {row.examples.length === 0 ? (
              <span className="dr-none">없음</span>
            ) : (
              <ol className="dr-examples">
                {row.examples.map((text, index) => (
                  <li key={`${index}-${text}`}>{text}</li>
                ))}
              </ol>
            )}
          </dd>
        </div>
      </dl>

      <PickTable row={row} />

      {row.reviewNote ? (
        <p className="dr-note">
          <span>{approved ? "처음 검수 까닭" : "검수 까닭"}</span> {row.reviewNote}
        </p>
      ) : null}
      {approved && row.decidedAt ? <p className="dr-sub">승인: {formatWhen(row.decidedAt)}</p> : null}

      {choosing && candidates ? (
        <Chooser
          row={row}
          candidates={candidates}
          busy={busy}
          writable={writable}
          onClose={() => setChoosing(false)}
          onApprove={(input) =>
            void onApprove(row, input).then((ok) => {
              if (ok) setChoosing(false);
            })
          }
        />
      ) : null}
    </li>
  );
}

export function DictReviewScreen() {
  const [view, setView] = useState<DictReviewView | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<{ kind: "done" | "error"; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setView(await teacherApi.dictReview());
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // 승인 알림은 화면 위에 붙어 보이다가 잠시 뒤 사라진다(오류는 닫을 때까지 둔다).
  useEffect(() => {
    if (status?.kind !== "done") return;
    const timer = window.setTimeout(() => setStatus(null), 8000);
    return () => window.clearTimeout(timer);
  }, [status]);

  const approve = async (row: DictReviewRowView, input: DictApproveInput): Promise<boolean> => {
    setBusyId(row.itemId);
    setStatus(null);
    try {
      await teacherApi.approveDict(row.itemId, input);
      await load();
      setStatus({ kind: "done", text: `'${row.word}' 사전 풀이를 승인했어요. 아래 '학습자에게 내보내기'를 눌러야 학습자 화면에 나가요.` });
      return true;
    } catch {
      setStatus({ kind: "error", text: `'${row.word}' 승인을 저장하지 못했어요. 다시 시도해 주세요.` });
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const reopen = async (row: DictReviewRowView) => {
    setBusyId(row.itemId);
    setStatus(null);
    try {
      await teacherApi.reopenDict(row.itemId);
      await load();
      setStatus({
        kind: "done",
        text: row.published
          ? `'${row.word}' 승인을 취소했어요. 다음 내보내기 때 학습자 화면에서 빠져요.`
          : `'${row.word}' 승인을 취소했어요.`,
      });
    } catch {
      setStatus({ kind: "error", text: `'${row.word}' 승인 취소를 저장하지 못했어요. 다시 시도해 주세요.` });
    } finally {
      setBusyId(null);
    }
  };

  const pending = view?.rows.filter((row) => row.state !== "approved") ?? [];
  const approved = view?.rows.filter((row) => row.state === "approved") ?? [];
  const renderItems = (rows: DictReviewRowView[]) => (
    <ul className="dr-list">
      {rows.map((row) => (
        <DictItem
          key={row.itemId}
          row={row}
          candidates={row.candidatesKey ? (view?.candidates[row.candidatesKey] ?? null) : null}
          busy={busyId === row.itemId}
          writable={Boolean(view?.writable)}
          onApprove={approve}
          onReopen={(target) => void reopen(target)}
        />
      ))}
    </ul>
  );

  return (
    <div className="tc-page dr-page">
      <ScreenTitle title="사전 검수" />
      <div className="tc-head">
        <div>
          <p className="tc-label">선생님 화면 · 단어 카드의 사전 풀이</p>
          <h2 className="tc-title">사전 검수</h2>
        </div>
        {view && !view.writable ? <p className="tc-label">읽기 전용 · 승인 저장소 준비 전</p> : null}
      </div>
      <div className="tc-rule" />

      <div className="dr-intro">
        <p>
          승인 전이라 학습자 단어 카드에 안 나가는 사전 풀이예요. 두 사전에서 몇 번 뜻을 가져왔는지와 사전 예문을 보고, 맞으면 승인하세요. 다른
          뜻이 맞으면 '다른 뜻 고르기'에서 고를 수 있어요.
        </p>
        <p>
          학습자 카드에는 <b>한국어기초사전</b>의 뜻풀이·첫 예문·러시아어/영어 풀이가 보이고, <b>표준국어대사전</b>은 바로가기 링크로만 보여요.
          승인한 풀이는 맨 아래 '학습자에게 내보내기'를 눌러야 학습자 화면에 나가요.
        </p>
      </div>

      {loadError ? (
        <p className="acct-error" role="alert">
          사전 검수 목록을 불러오지 못했어요. 새로 고침해 주세요.
        </p>
      ) : null}
      {!view && !loadError ? <p className="tc-empty">불러오는 중…</p> : null}

      {view ? (
        <>
          <p className="dr-counts">
            검수 대기 <b>{view.counts.pending}</b> · 승인했지만 아직 안 나간 것 <b>{view.counts.approvedUnpublished}</b> · 승인해서 나간 것{" "}
            <b>{view.counts.approvedPublished}</b> · 이미 학습자에게 보이는 것 <b>{view.counts.alreadyVisible}</b>
            {view.counts.missing > 0 ? (
              <>
                {" "}
                · 사전 자료 없음 <b>{view.counts.missing}</b>
              </>
            ) : null}
          </p>
          {!view.writable ? (
            <p className="dr-note" role="note">
              승인을 저장할 곳(DB 표)이 아직 준비되지 않아 지금은 보기만 할 수 있어요.
            </p>
          ) : null}
          {status ? (
            <p className={`dr-status ${status.kind === "done" ? "is-done" : "is-error"}`} role={status.kind === "done" ? "status" : "alert"}>
              <span>{status.text}</span>
              <button type="button" className="tc-ul" onClick={() => setStatus(null)}>
                닫기
              </button>
            </p>
          ) : null}

          <section className="tc-section" aria-labelledby="dr-pending-title">
            <h3 id="dr-pending-title">
              검수 대기 <small>{pending.length}개 · 학습자 카드에 안 보임</small>
            </h3>
            {pending.length === 0 ? <p className="tc-empty">검수할 사전 풀이가 없어요.</p> : renderItems(pending)}
          </section>

          {approved.length > 0 ? (
            <section className="tc-section" aria-labelledby="dr-approved-title">
              <h3 id="dr-approved-title">
                승인함 <small>{approved.length}개 · 이 화면에서 승인한 것</small>
              </h3>
              {renderItems(approved)}
            </section>
          ) : null}

          {view.missing.length > 0 ? (
            <section className="tc-section" aria-labelledby="dr-missing-title">
              <h3 id="dr-missing-title">
                사전 자료 없음 <small>{view.missing.length}개 · 사전 자료를 다시 받아야 해요(npm run dict:fetch)</small>
              </h3>
              <ul className="dr-missing">
                {view.missing.map((row) => (
                  <li key={row.itemId}>
                    <b>{row.word}</b> <span className="dr-sub">{row.groupLabel} · {row.stageLabel}</span> — {row.reason}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {view.release && view.writable ? (
            <ReleaseBar release={view.release} pendingLabel="콘텐츠 검수 대기" onPublished={() => void load()} />
          ) : null}

          <p className="dr-credit">
            사전 자료 출처: 국립국어원 한국어기초사전 · 표준국어대사전 ·{" "}
            <a className="dr-link" href={DICT_LICENSE.url} target="_blank" rel="noopener">
              {DICT_LICENSE.short}
            </a>
          </p>
        </>
      ) : null}
    </div>
  );
}
