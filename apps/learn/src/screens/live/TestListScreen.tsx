// 시험 목록(/teach/test). 하나를 고르면 그 시험의 듣고 채점하기·시험지·정답·해설지로 간다.
import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { PUBLIC_EXAMS } from "../../../content/public-exams.ts";
import type { TestSummary } from "../../../server/content/listening-tests.ts";
import { teacherApi } from "../../preview/api";
import { ScreenTitle } from "../../ui";

const describe = (row: TestSummary): string =>
  row.problem
    ? "시험 파일을 읽지 못했어요."
    : [
        `${row.questions}문항`,
        row.listening === row.questions ? "모두 듣기" : `듣기 ${row.listening}, 읽기·쓰기 ${row.questions - row.listening}`,
        row.minutes ? `약 ${row.minutes}분` : "",
      ]
        .filter(Boolean)
        .join(" · ");

export function TestListScreen() {
  const [params] = useSearchParams();
  const view = params.get("view");
  const [tests, setTests] = useState<TestSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (view) return;
    let alive = true;
    teacherApi
      .listeningTests()
      .then((next) => alive && setTests(next.tests))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [view]);

  // 목록이 생기기 전 주소(/teach/test?view=paper)는 시험 1의 시험지와 해설지였다.
  if (view) return <Navigate to={`/teach/test/jcj-dictation-01?view=${encodeURIComponent(view)}`} replace />;

  return (
    <div className="lt">
      <ScreenTitle title="시험" />
      <h2 className="tc-title">시험</h2>
      {tests ? (
        tests.length > 0 ? (
          <ul className="lt-list">
            {tests.map((row) => (
              <li key={row.id}>
                <Link to={`/teach/test/${row.id}`}>
                  <strong>{row.title}</strong>
                  <span className="tc-label">{describe(row)}</span>
                </Link>
                {PUBLIC_EXAMS[row.id] ? (
                  <Link className="ea-pill" to={`/teach/test/${row.id}/activity`}>
                    공개 시험 활동 보기
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="tc-label">아직 올린 시험이 없어요.</p>
        )
      ) : (
        <p className="tc-label">{failed ? "시험 목록을 불러오지 못했어요. 새로 고쳐 주세요." : "시험 목록을 여는 중이에요…"}</p>
      )}
    </div>
  );
}
