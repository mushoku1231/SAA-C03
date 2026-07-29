/**
 * Generated-question validators, shared by the Express server and the Cloud
 * Functions implementation.
 *
 * Moved out of `functions/` so `server.ts` can apply the same Zod schema it
 * always should have: the server used to accept AI output unchecked while this
 * module sat unused next to a Functions entry point that never called half of
 * it.
 */
import { z } from "zod";
import { THRESHOLDS } from "./thresholds";

export const MCQSchema = z.object({
  question: z.string().min(20),
  choices: z.array(z.string()).length(4),
  correctAnswer: z.number().min(0).max(3),
  explanation: z.string().min(20),
  trapNote: z.string().optional(),
});

export type MCQType = z.infer<typeof MCQSchema>;

/**
 * Counts words or word-like tokens in a choice string.
 */
export function countWords(str: string): number {
  if (!str) return 0;
  // If Japanese or mixed without space, count Kanji/Kana tokens or fallback length
  const asciiWords = str.trim().split(/\s+/).filter(Boolean);
  if (asciiWords.length >= 10) {
    return asciiWords.length;
  }
  // Japanese characters heuristic: ~1.5 - 2 chars per word
  return Math.round(str.length / 2);
}

/**
 * Validates choice length is within target word count range.
 */
export function validateChoiceLength(choice: string): boolean {
  const words = countWords(choice);
  return words >= THRESHOLDS.CHOICE_WORDS_MIN && words <= THRESHOLDS.CHOICE_WORDS_MAX;
}

/**
 * Ensures the correct answer is NOT strictly the longest choice.
 */
export function validateNotLongest(choices: string[], correctAnswerIndex: number): boolean {
  if (!choices || choices.length < 4 || correctAnswerIndex < 0 || correctAnswerIndex >= choices.length) {
    return false;
  }
  const correctLen = choices[correctAnswerIndex].length;
  const maxLen = Math.max(...choices.map((c) => c.length));
  // If correct choice is the strictly unique longest choice, fail validation
  const longestCount = choices.filter((c) => c.length === maxLen).length;
  if (correctLen === maxLen && longestCount === 1) {
    return false; // Correct choice is strictly longest
  }
  return true;
}

/**
 * Jaccard similarity based on word/character sets to ensure choices share similar terminology/category
 */
export function getJaccardSimilarity(str1: string, str2: string): number {
  const set1 = new Set(str1.toLowerCase().split(/\s+|[、。・/]/).filter(Boolean));
  const set2 = new Set(str2.toLowerCase().split(/\s+|[、。・/]/).filter(Boolean));
  if (set1.size === 0 || set2.size === 0) return 0;
  
  let intersection = 0;
  set1.forEach((val) => {
    if (set2.has(val)) intersection++;
  });
  const union = new Set([...set1, ...set2]).size;
  return union === 0 ? 0 : intersection / union;
}

export function validateSameCategory(choices: string[]): boolean {
  if (!choices || choices.length < 2) return false;
  let totalSim = 0;
  let count = 0;
  for (let i = 0; i < choices.length; i++) {
    for (let j = i + 1; j < choices.length; j++) {
      totalSim += getJaccardSimilarity(choices[i], choices[j]);
      count++;
    }
  }
  const avgSim = count > 0 ? totalSim / count : 0;
  return avgSim >= THRESHOLDS.JACCARD_CATEGORY_MIN;
}

/**
 * Shuffles choices array while preserving correct answer index mapping.
 */
export function shuffleWithAnswer<T>(choices: T[], originalCorrectIndex: number): { choices: T[]; correctAnswer: number } {
  const indexed = choices.map((choice, index) => ({ choice, index }));
  for (let i = indexed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indexed[i], indexed[j]] = [indexed[j], indexed[i]];
  }
  const newChoices = indexed.map((item) => item.choice);
  const newCorrectIndex = indexed.findIndex((item) => item.index === originalCorrectIndex);
  return { choices: newChoices, correctAnswer: newCorrectIndex };
}
