// 학습자 자세히 화면의 선생님 메모. 날짜별로 쌓이고 새것이 위에 온다. 학습자에게는 보이지 않는다.
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { TeacherNoteView } from "../../../server/preview/contract.ts";
import { teacherApi } from "../../preview/api";

const NOTE_MAX = 2000;

function noteDay(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}. ${date.getMonth() + 1}. ${date.getDate()}.`;
}

type LoadState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; notes: TeacherNoteView[] };

export function TeacherNotes({ learnerId }: { learnerId: string }) {
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // 쓰기 요청이 끝났을 때 다른 학습자 화면으로 넘어가 있으면 결과를 버린다.
  const current = useRef(learnerId);
  const sending = useRef(false);

  useEffect(() => {
    let alive = true;
    current.current = learnerId;
    setState({ kind: "loading" });
    setDraft("");
    setEditing(null);
    setMessage(null);
    teacherApi
      .notes(learnerId)
      .then((result) => alive && setState({ kind: "ready", notes: result.notes }))
      .catch(() => alive && setState({ kind: "error" }));
    return () => {
      alive = false;
    };
  }, [learnerId, reloadKey]);

  const ready = state.kind === "ready";
  const notes = ready ? state.notes : [];

  /** 요청 하나만 보내고, 같은 학습자 화면일 때만 목록에 반영한다. */
  const send = async (work: () => Promise<TeacherNoteView>, apply: (notes: TeacherNoteView[], note: TeacherNoteView) => TeacherNoteView[]) => {
    if (sending.current) return false;
    const target = learnerId;
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const note = await work();
      if (current.current !== target) return false;
      setState((prev) => (prev.kind === "ready" ? { kind: "ready", notes: apply(prev.notes, note) } : prev));
      return true;
    } catch {
      if (current.current === target) setMessage("메모를 저장하지 못했어요. 다시 시도해 주세요.");
      return false;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const add = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    const body = draft.trim();
    if (!body) {
      setMessage("메모를 적어 주세요");
      return;
    }
    const target = learnerId;
    const done = await send(
      async () => (await teacherApi.addNote(target, body)).note,
      (list, note) => [note, ...list],
    );
    if (done) setDraft("");
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const body = editing.body.trim();
    if (!body) {
      setMessage("메모를 적어 주세요");
      return;
    }
    const target = learnerId;
    const noteId = editing.id;
    const done = await send(
      async () => (await teacherApi.updateNote(target, noteId, body)).note,
      (list, note) => list.map((row) => (row.id === note.id ? note : row)),
    );
    if (done) setEditing(null);
  };

  return (
    <section className="tc-notes" aria-labelledby="teacher-notes-title">
      <div className="tc-notes-head">
        <h3 id="teacher-notes-title">선생님 메모</h3>
        <small>학습자에게 보이지 않아요</small>
      </div>
      <form className="tc-notes-add" onSubmit={(event) => void add(event)} noValidate>
        <textarea
          aria-label="새 메모"
          placeholder="새 메모"
          value={draft}
          maxLength={NOTE_MAX}
          rows={2}
          disabled={busy || !ready}
          onChange={(event) => {
            setDraft(event.target.value);
            if (message) setMessage(null);
          }}
        />
        <button type="submit" disabled={busy || !ready}>
          메모 추가
        </button>
      </form>
      {message ? (
        <p className="tc-notes-message" role="alert">
          {message}
        </p>
      ) : null}
      {state.kind === "loading" ? <p className="tc-notes-empty">메모를 불러오는 중…</p> : null}
      {state.kind === "error" ? (
        <p className="tc-notes-empty" role="alert">
          메모를 불러오지 못했어요.{" "}
          <button type="button" className="tc-notes-link" onClick={() => setReloadKey((key) => key + 1)}>
            다시 불러오기
          </button>
        </p>
      ) : null}
      {state.kind === "ready" && notes.length === 0 ? <p className="tc-notes-empty">아직 메모가 없어요.</p> : null}
      {notes.length > 0 ? (
        <ol className="tc-notes-list">
          {notes.map((note) =>
            editing?.id === note.id ? (
              <li key={note.id}>
                <form className="tc-notes-edit" onSubmit={(event) => void saveEdit(event)} noValidate>
                  <time dateTime={note.createdAt}>{noteDay(note.createdAt)}</time>
                  <textarea
                    aria-label={`${noteDay(note.createdAt)} 메모 수정`}
                    value={editing.body}
                    maxLength={NOTE_MAX}
                    rows={3}
                    disabled={busy}
                    autoFocus
                    onChange={(event) => setEditing({ id: note.id, body: event.target.value })}
                  />
                  <span className="tc-notes-actions">
                    <button type="submit" className="tc-notes-link" disabled={busy}>
                      저장
                    </button>
                    <button type="button" className="tc-notes-link" disabled={busy} onClick={() => setEditing(null)}>
                      취소
                    </button>
                  </span>
                </form>
              </li>
            ) : (
              <li key={note.id}>
                <time dateTime={note.createdAt}>{noteDay(note.createdAt)}</time>
                <p>{note.body}</p>
                <span className="tc-notes-actions">
                  <button
                    type="button"
                    className="tc-notes-link"
                    disabled={busy || editing !== null}
                    onClick={() => {
                      setMessage(null);
                      setEditing({ id: note.id, body: note.body });
                    }}
                  >
                    수정
                  </button>
                </span>
              </li>
            ),
          )}
        </ol>
      ) : null}
    </section>
  );
}
