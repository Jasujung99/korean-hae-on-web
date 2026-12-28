// 공개 시험(apps/exam, exam.haeonkorean.com)으로도 낸 시험. 키는 교사 화면의 시험 id다.
// 문제와 정답은 넣지 않는다. 이 저장소는 공개다.
export type ExamZone = { from: number; to: number };

export type PublicExam = {
  /** 활동 기록(D1 haeon-exam)에 적히는 시험 id */
  exam: string;
  title: string;
  /** 스스로 채점하는 글쓰기를 뺀 만점 */
  fullScore: number;
  minutes: number;
  /** 듣기의 마지막 문항 */
  listeningTo: number;
  /** PC에서 한 번에 펼쳐지는 쪽. 휴대폰 기록도 같은 구간으로 모은다. */
  zones: ExamZone[];
};

export const PUBLIC_EXAMS: Partial<Record<string, PublicExam>> = {
  "jcj-test-02": {
    exam: "jcj-2",
    title: "ㅈ·ㅊ·ㅉ 듣기 시험 2",
    fullScore: 92,
    minutes: 60,
    listeningTo: 8,
    zones: [
      { from: 1, to: 4 },
      { from: 5, to: 8 },
      { from: 9, to: 12 },
      { from: 13, to: 16 },
      { from: 17, to: 18 },
      { from: 19, to: 21 },
      { from: 22, to: 25 },
    ],
  },
};

/** 주소에서 온 id로 찾는다. constructor처럼 모든 객체에 있는 이름은 시험이 아니다. */
export const publicExam = (id: string): PublicExam | undefined => (Object.hasOwn(PUBLIC_EXAMS, id) ? PUBLIC_EXAMS[id] : undefined);
