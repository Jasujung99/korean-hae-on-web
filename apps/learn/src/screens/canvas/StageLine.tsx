// 홈 03 새 단어 아래에 펼치는 단계 줄(시안 C4). 동그라미: ✓ 마침 / 굵은 테 지금 / 흐린 번호 다음.
import { Link } from "react-router";
import { useCoreStages, wordsPath, type StageNo } from "./stages";

export function StageLine({ id }: { id: string }) {
  const core = useCoreStages();
  const current: StageNo = core?.stage1Done ? 2 : 1;
  const stages = core?.rows;

  if (!stages) {
    return (
      <div id={id} className="c-stage-line is-loading">
        <p className="c-label">단계를 불러오고 있어요…</p>
      </div>
    );
  }

  return (
    <ol id={id} className="c-stage-line" aria-label="새 단어 단계">
      {stages.map((stage) => {
        const state = stage.no < current ? "done" : stage.no === current ? "now" : stage.open ? "open" : "later";
        const note =
          state === "done" ? "마침" : state === "now" ? "지금 볼 차례" : state === "open" ? "열려 있어요" : null;
        const body = (
          <>
            <span className={`c-stage-dot is-${state}`} aria-hidden="true">
              {state === "done" ? (
                <svg viewBox="0 0 12 12">
                  <path d="M2.5 6.2 5 8.6 9.6 3.6" />
                </svg>
              ) : (
                stage.no
              )}
            </span>
            <span>
              <strong>
                <b>{stage.no}단계</b> · {stage.name}
              </strong>
              <small>
                {stage.count}개{note ? ` · ${note}` : ""}
              </small>
              {state === "now" && stage.samples.length > 0 ? (
                <span className="c-stage-words">{stage.samples.join(" · ")} …</span>
              ) : null}
            </span>
          </>
        );
        return (
          <li key={stage.no} className={`is-${state}`}>
            {stage.open ? (
              <Link to={wordsPath(stage.no)} aria-current={state === "now" ? "step" : undefined}>
                {body}
                <span className="c-stage-go">{state === "done" ? "다시 보기" : "보기 ›"}</span>
              </Link>
            ) : (
              <span className="c-stage-row">{body}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
