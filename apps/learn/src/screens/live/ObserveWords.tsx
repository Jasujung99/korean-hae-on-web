// 교사 관찰 '단어 카드' 갈래(07–09). 시안 O2: 단계 다섯 칸 → 낱말 지도(칸 색 = 연 횟수) → 누르면 자세히.
import { useState, type ReactNode } from "react";
import type { WordActivityView } from "../../../server/preview/contract.ts";
import { STAGE_NAMES, type StageNo } from "../canvas/stages";

const FEW_ITEMS = 10;
type Card = WordActivityView["cards"][number];
const KIND_LABEL: Record<WordActivityView["audioErrors"][number]["kind"], string> = {
  word: "단어",
  example: "예문",
  partner: "짝 낱말",
};

function stageName(no: number): string {
  return STAGE_NAMES[no as StageNo] ?? "";
}

function shade(views: number): string {
  if (views === 0) return "";
  if (views <= 2) return "is-few";
  if (views <= 5) return "is-some";
  return "is-many";
}

function sinceLabel(day: string): string {
  const [, month, date] = day.split("-");
  return `${Number(month)}월 ${Number(date)}일`;
}

function Bookmark() {
  return (
    <svg className="tc-saved" viewBox="0 0 10 12" width="9" height="11" aria-hidden="true">
      <path d="M1 1h8v10L5 8 1 11z" />
    </svg>
  );
}

function Section({ num, title, note, tag, children }: { num: string; title: string; note?: string; tag?: string; children: ReactNode }) {
  return (
    <section className="tc-section">
      <h3>
        <span className="tc-num">{num}</span>
        <span>{title}</span>
        {tag ? <span className="tc-tag">{tag}</span> : null}
        {note ? <small>{note}</small> : null}
      </h3>
      {children}
    </section>
  );
}

export function ObserveWords({ words }: { words: WordActivityView }) {
  const current = words.stages.find((stage) => stage.seen < stage.total)?.no ?? 1;
  const [stage, setStage] = useState<number>(current);
  const inStage = words.cards.filter((card) => card.stage === stage);
  const [picked, setPicked] = useState<string | null>(null);
  const chosen: Card | undefined = inStage.find((card) => card.id === picked) ?? inStage.find((card) => card.views > 0) ?? inStage[0];
  const since = sinceLabel(words.playsSince);

  return (
    <>
      <Section num="07" title="단계별 본 카드" note="학습 리포트와 같은 셈 · 한 번이라도 연 카드">
        <div className="tc-stage-cols">
          {words.stages.map((row) => {
            const full = row.total > 0 && row.seen === row.total;
            const now = row.no === current && !full;
            return (
              <div key={row.no} className={`tc-stage-col${full ? " is-full" : ""}${now ? " is-now" : ""}`}>
                <b>{row.no}단계</b>
                <span className="tc-stage-name">{stageName(row.no)}</span>
                <p className="tc-stage-count">
                  <strong>{row.seen}</strong> <small>/ {row.total}</small>
                </p>
                <span className="tc-stage-bar" role="img" aria-label={`${row.no}단계, ${row.total}장 가운데 ${row.seen}장 봄`}>
                  <i
                    style={{
                      width: `${row.total ? Math.round((row.seen / row.total) * 100) : 0}%`,
                    }}
                  />
                </span>
                <span className="tc-label">{full ? "모두 봤어요" : `${now ? "지금 차례 · " : ""}다음 ‘${row.next ?? ""}’`}</span>
              </div>
            );
          })}
        </div>
      </Section>

      <Section num="08" title="낱말 지도" note="칸 색 = 카드를 연 횟수 · 낱말을 누르면 아래에 자세히">
        <div className="tc-stage-pills" role="group" aria-label="단계 고르기">
          {words.stages.map((row) => (
            <button
              key={row.no}
              type="button"
              aria-pressed={stage === row.no}
              onClick={() => {
                setStage(row.no);
                setPicked(null);
              }}
            >
              {row.no}단계{" "}
              <em>
                {row.seen}/{row.total}
              </em>
            </button>
          ))}
        </div>
        <div className="tc-word-map" role="group" aria-label={`${stage}단계 낱말`}>
          {inStage.map((card) => (
            <button
              key={card.id}
              type="button"
              className={shade(card.views)}
              aria-pressed={chosen?.id === card.id}
              aria-label={`${card.word}, 카드 ${card.views}번 엶${card.saved ? ", 내 말에 저장" : ""}`}
              onClick={() => setPicked(card.id)}
            >
              {card.word}
              {card.saved ? <Bookmark /> : null}
            </button>
          ))}
        </div>
        <p className="tc-map-legend">
          <span>
            <i className="tc-swatch" />안 열었음
          </span>
          <span>
            <i className="tc-swatch is-few" />
            1–2번
          </span>
          <span>
            <i className="tc-swatch is-some" />
            3–5번
          </span>
          <span>
            <i className="tc-swatch is-many" />
            6번 이상
          </span>
          <span>
            <Bookmark />내 말에 저장
          </span>
        </p>
        {chosen ? (
          <div className="tc-word-detail" aria-live="polite">
            <div>
              <h4>{chosen.word}</h4>
              <span className="tc-label">
                {chosen.stage}단계 · {stageName(chosen.stage)}
              </span>
            </div>
            {chosen.views > 0 ? (
              <dl>
                <div>
                  <dt>카드 연 횟수</dt>
                  <dd>
                    {chosen.views}
                    <small>번</small>
                  </dd>
                </div>
                <div>
                  <dt>단어 듣기</dt>
                  <dd>
                    {chosen.wordPlays}
                    <small>번</small>
                  </dd>
                </div>
                <div>
                  <dt>예문 듣기</dt>
                  <dd>
                    {chosen.examplePlays}
                    <small>번</small>
                  </dd>
                </div>
                <div>
                  <dt>짝 낱말 듣기</dt>
                  <dd>
                    {chosen.partnerPlays}
                    <small>번</small>
                  </dd>
                </div>
                <div>
                  <dt>사전 풀이 펼침</dt>
                  <dd>
                    {chosen.dictOpens}
                    <small>번</small>
                  </dd>
                </div>
                <div>
                  <dt>내 말</dt>
                  <dd className="tc-dd-text">{chosen.saved ? "저장함" : "저장 안 함"}</dd>
                </div>
              </dl>
            ) : (
              <p className="tc-empty">아직 이 카드를 연 적이 없어요.</p>
            )}
          </div>
        ) : null}
        <p className="tc-label">단어 듣기 · 예문 듣기 · 짝 낱말 듣기는 {since} 기록부터 세요.</p>
      </Section>

      <Section num="09" title="목소리와 음원">
        <div className="tc-two">
          <div>
            <h4 className="tc-sub">목소리별 첫 응답</h4>
            {words.voices.length > 0 ? (
              <ul className="tc-list">
                {words.voices.map((row) => (
                  <li key={row.voice}>
                    <span>{row.voice}</span>
                    <span className="num">
                      {row.correct} / {row.total}
                      {row.total < FEW_ITEMS ? <span className="tc-none"> 응답 적음</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tc-empty">아직 듣고 고르기 응답이 없어요.</p>
            )}
            <p className="tc-label">
              듣고 고르기 첫 응답을 들은 목소리로 나눴어요. 응답이 {FEW_ITEMS}
              개보다 적은 목소리는 견주지 않아요.
            </p>
          </div>
          <div>
            <h4 className="tc-sub">음원이 없거나 재생되지 않은 소리</h4>
            {words.audioErrors.length > 0 ? (
              <ul className="tc-list">
                {words.audioErrors.map((row) => (
                  <li key={`${row.word}:${row.kind}:${row.label}`}>
                    <span>
                      {row.word} · {KIND_LABEL[row.kind]}
                    </span>
                    <span className="num">{row.count}번</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tc-empty">단어 카드에서 재생이 안 된 소리가 없어요.</p>
            )}
            <p className="tc-label">{since} 기록부터 세요.</p>
          </div>
        </div>
      </Section>
    </>
  );
}
