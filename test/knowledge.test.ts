/**
 * SAA-C03 ナレッジベース - 重複チェックユニットテスト
 *
 * 目的:
 *  - コサイン類似度計算の正確性を確認
 *  - 類似度 >= SIMILARITY_BLOCK で duplicate: true (保存ブロック) となるか検証
 *  - 類似度 SIMILARITY_WARN 〜 SIMILARITY_BLOCK で 警告あり・duplicate: false となるか検証
 *  - 類似度 < SIMILARITY_WARN で 正常保存 (warning: null) となるか検証
 *
 * 注意: 閾値はハードコードせず実装から導出する。
 *  - ブロック閾値は functions/src/config/thresholds.ts の THRESHOLDS.SIMILARITY_BLOCK を直接import。
 *  - 警告閾値は functions/src/index.ts の checkDeduplication 内にマジックナンバーとして
 *    直接書かれており(現状 0.75)、定数化されていないため下記 SIMILARITY_WARN に写している。
 *    実装側を変更した場合はここも合わせて更新する必要がある。
 */

import { cosineSimilarity, checkDeduplication } from "../functions/src/index";
import { THRESHOLDS } from "../functions/src/config/thresholds";

/** checkDeduplication 内の警告下限(実装がマジックナンバーのため写し) */
const SIMILARITY_WARN = 0.75;

const BLOCK = THRESHOLDS.SIMILARITY_BLOCK;

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`[TEST FAILED] ${message}`);
  }
}

/**
 * 基準ベクトル [1, 0, 0, 0] に対して、コサイン類似度がちょうど target になる
 * 単位ベクトルを作る: [t, sqrt(1 - t^2), 0, 0]
 * (閾値を変えてもテストの意図が崩れないよう、ベクトルを閾値から生成する)
 */
function vectorWithSimilarity(target: number): number[] {
  return [target, Math.sqrt(1 - target * target), 0, 0];
}

function runTests() {
  console.log("=== SAA-C03 重複チェック ユニットテスト開始 ===");
  console.log(`  (閾値: ブロック >= ${BLOCK} / 警告 >= ${SIMILARITY_WARN})`);

  // 基準ベクトル (unit vector or standard vector)
  const vecA = [1, 0, 0, 0];

  // テスト1: 同一ベクトルのコサイン類似度は 1.0
  const simIdentical = cosineSimilarity(vecA, vecA);
  assert(Math.abs(simIdentical - 1.0) < 0.0001, `同一ベクトルの類似度は1.0であるべき (Actual: ${simIdentical})`);
  console.log("✓ Test 1: 同一ベクトル類似度 1.0 検証成功");

  // テスト2: 類似度 >= BLOCK のケース (重複ブロック)
  // 境界の丸め誤差でテストが不安定になるのを避けるため、閾値より十分高い値を使う
  const vecHighSim = vectorWithSimilarity(BLOCK + (1 - BLOCK) / 2);
  const scoreHigh = cosineSimilarity(vecA, vecHighSim);
  console.log(`  - 高類似度 (Expected >= ${BLOCK}): ${scoreHigh.toFixed(4)}`);
  assert(scoreHigh >= BLOCK, `テスト前提: 生成ベクトルの類似度がブロック閾値以上であるべき (Actual: ${scoreHigh})`);

  const resultHigh = checkDeduplication(vecHighSim, [
    { id: "Q-2026-0001", embedding: vecA }
  ]);

  assert(resultHigh.duplicate === true, `類似度${BLOCK}以上で duplicate: true となるべき (Score: ${scoreHigh})`);
  assert(resultHigh.similarId === "Q-2026-0001", "類似IDが Q-2026-0001 であるべき");
  console.log(`✓ Test 2: 類似度 >= ${BLOCK} の重複ブロック検証成功`);

  // テスト3: 類似度 SIMILARITY_WARN 〜 BLOCK のケース (警告付き保存)
  // 警告帯の中央を使い、両側の境界から距離をとる
  const vecMidSim = vectorWithSimilarity((SIMILARITY_WARN + BLOCK) / 2);
  const scoreMid = cosineSimilarity(vecA, vecMidSim);
  console.log(`  - 中類似度 (Expected ${SIMILARITY_WARN}..${BLOCK}): ${scoreMid.toFixed(4)}`);
  assert(
    scoreMid >= SIMILARITY_WARN && scoreMid < BLOCK,
    `テスト前提: 生成ベクトルの類似度が警告帯に入るべき (Actual: ${scoreMid})`
  );

  const resultMid = checkDeduplication(vecMidSim, [
    { id: "Q-2026-0002", embedding: vecA }
  ]);

  assert(resultMid.duplicate === false, `類似度${SIMILARITY_WARN}-${BLOCK}では duplicate: false となるべき (Score: ${scoreMid})`);
  assert(resultMid.warning !== null, `類似度${SIMILARITY_WARN}-${BLOCK}では warningメッセージが存在するべき`);
  assert(resultMid.similarId === "Q-2026-0002", "類似IDが Q-2026-0002 であるべき");
  console.log(`✓ Test 3: 類似度 ${SIMILARITY_WARN}〜${BLOCK} の警告付き保存検証成功`);

  // テスト4: 類似度 < SIMILARITY_WARN のケース (正常保存)
  const vecLowSim = vectorWithSimilarity(SIMILARITY_WARN * 0.8);
  const scoreLow = cosineSimilarity(vecA, vecLowSim);
  console.log(`  - 低類似度 (Expected < ${SIMILARITY_WARN}): ${scoreLow.toFixed(4)}`);
  assert(scoreLow < SIMILARITY_WARN, `テスト前提: 生成ベクトルの類似度が警告閾値未満であるべき (Actual: ${scoreLow})`);

  const resultLow = checkDeduplication(vecLowSim, [
    { id: "Q-2026-0003", embedding: vecA }
  ]);

  assert(resultLow.duplicate === false, `類似度<${SIMILARITY_WARN}では duplicate: false であるべき (Score: ${scoreLow})`);
  assert(resultLow.warning === null, `類似度<${SIMILARITY_WARN}では warning: null であるべき`);
  console.log(`✓ Test 4: 類似度 < ${SIMILARITY_WARN} の正常保存検証成功`);

  console.log("\n==========================================");
  console.log(" 🎉 全4テスト正常合格 (Phase 1 & Phase 2 重複チェック検証完了)");
  console.log("==========================================\n");
}

runTests();
