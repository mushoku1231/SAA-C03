/**
 * Structural validation for a generated multiple-choice question.
 *
 * Lives here rather than in server.ts so it can be unit-tested: importing
 * server.ts starts an HTTP listener at module load.
 */
export const MCQ_CHOICE_COUNT = 4;

export interface ValidatedMCQ {
  question: string;
  choices: string[];
  correctAnswer: number;
}

/**
 * Deliberately not a discriminated union: server.ts compiles with `strict`
 * off, where narrowing on an `ok: true | false` discriminant does not apply,
 * so `reason` has to be present on both outcomes.
 */
export interface MCQValidation {
  ok: boolean;
  value: ValidatedMCQ | null;
  reason: string;
}

/**
 * Gate a multiple-choice question coming from an AI response.
 *
 * Malformed questions are rejected outright rather than repaired. The previous
 * `typeof q.correctAnswer === "number" ? q.correctAnswer : 0` quietly turned an
 * out-of-range or missing answer into "choice 0 is correct", which persists a
 * question whose recorded answer is wrong -- worse than dropping it, because
 * the learner is then graded against it and told they were wrong.
 *
 * Reasons are Japanese because they are fed back into the retry prompt
 * alongside the other rejection notes.
 */
export function validateMCQ(raw: any): MCQValidation {
  const reject = (reason: string): MCQValidation => ({ ok: false, value: null, reason });

  if (!raw || typeof raw !== "object") {
    return reject("問題オブジェクトが不正です");
  }
  const question = typeof raw.question === "string" ? raw.question.trim() : "";
  if (!question) {
    return reject("設問文が空です");
  }
  if (!Array.isArray(raw.choices)) {
    return reject("choices が配列ではありません");
  }
  if (raw.choices.length !== MCQ_CHOICE_COUNT) {
    return reject(`選択肢が${MCQ_CHOICE_COUNT}個ではありません (${raw.choices.length}個)`);
  }
  const choices: string[] = [];
  for (let i = 0; i < raw.choices.length; i++) {
    const c = raw.choices[i];
    if (typeof c !== "string" || !c.trim()) {
      return reject(`選択肢${i + 1}が空または文字列ではありません`);
    }
    choices.push(c);
  }
  const answer = raw.correctAnswer;
  if (typeof answer !== "number" || !Number.isInteger(answer)) {
    return reject(`correctAnswer が整数ではありません (${JSON.stringify(answer)})`);
  }
  if (answer < 0 || answer >= choices.length) {
    return reject(`correctAnswer が範囲外です (${answer}: 0〜${choices.length - 1} が有効)`);
  }
  return { ok: true, value: { question, choices, correctAnswer: answer }, reason: "" };
}
