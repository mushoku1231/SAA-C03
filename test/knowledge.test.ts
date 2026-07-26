/**
 * SAA-C03 ナレッジベース - 重複チェックユニットテスト
 * 
 * 目的:
 *  - コサイン類似度計算の正確性を確認
 *  - 類似度 >= 0.92 で duplicate: true (保存ブロック) となるか検証
 *  - 類似度 0.85 〜 0.92 で 警告あり・duplicate: false となるか検証
 *  - 類似度 < 0.85 で 正常保存 (warning: null) となるか検証
 */

import { cosineSimilarity, checkDeduplication } from "../functions/src/index";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`[TEST FAILED] ${message}`);
  }
}

function runTests() {
  console.log("=== SAA-C03 重複チェック ユニットテスト開始 ===");

  // 基準ベクトル (unit vector or standard vector)
  const vecA = [1, 0, 0, 0];

  // テスト1: 同一ベクトルのコサイン類似度は 1.0
  const simIdentical = cosineSimilarity(vecA, vecA);
  assert(Math.abs(simIdentical - 1.0) < 0.0001, `同一ベクトルの類似度は1.0であるべき (Actual: ${simIdentical})`);
  console.log("✓ Test 1: 同一ベクトル類似度 1.0 検証成功");

  // テスト2: 類似度 >= 0.92 のケース (重複ブロック)
  // [1, 0, 0, 0] と [0.95, 0.3122, 0, 0] のコサイン類似度 = 0.95
  const vecHighSim = [0.95, 0.3122, 0, 0];
  const scoreHigh = cosineSimilarity(vecA, vecHighSim);
  console.log(`  - 高類似度 (Expected >= 0.92): ${scoreHigh.toFixed(4)}`);
  
  const resultHigh = checkDeduplication(vecHighSim, [
    { id: "Q-2026-0001", embedding: vecA }
  ]);

  assert(resultHigh.duplicate === true, `類似度0.92以上で duplicate: true となるべき (Score: ${scoreHigh})`);
  assert(resultHigh.similarId === "Q-2026-0001", "類似IDが Q-2026-0001 であるべき");
  console.log("✓ Test 2: 類似度 >= 0.92 の重複ブロック検証成功");

  // テスト3: 類似度 0.85 〜 0.92 のケース (警告付き保存)
  // [1, 0, 0, 0] と [0.88, 0.4749, 0, 0] のコサイン類似度 = 0.88
  const vecMidSim = [0.88, 0.4749, 0, 0];
  const scoreMid = cosineSimilarity(vecA, vecMidSim);
  console.log(`  - 中類似度 (Expected 0.85..0.92): ${scoreMid.toFixed(4)}`);

  const resultMid = checkDeduplication(vecMidSim, [
    { id: "Q-2026-0002", embedding: vecA }
  ]);

  assert(resultMid.duplicate === false, `類似度0.85-0.92では duplicate: false となるべき (Score: ${scoreMid})`);
  assert(resultMid.warning !== null, "類似度0.85-0.92では warningメッセージが存在するべき");
  assert(resultMid.similarId === "Q-2026-0002", "類似IDが Q-2026-0002 であるべき");
  console.log("✓ Test 3: 類似度 0.85〜0.92 の警告付き保存検証成功");

  // テスト4: 類似度 < 0.85 のケース (正常保存)
  // [1, 0, 0, 0] と [0.5, 0.866, 0, 0] のコサイン類似度 = 0.50
  const vecLowSim = [0.5, 0.866, 0, 0];
  const scoreLow = cosineSimilarity(vecA, vecLowSim);
  console.log(`  - 低類似度 (Expected < 0.85): ${scoreLow.toFixed(4)}`);

  const resultLow = checkDeduplication(vecLowSim, [
    { id: "Q-2026-0003", embedding: vecA }
  ]);

  assert(resultLow.duplicate === false, `類似度<0.85では duplicate: false であるべき (Score: ${scoreLow})`);
  assert(resultLow.warning === null, "類似度<0.85では warning: null であるべき");
  console.log("✓ Test 4: 類似度 < 0.85 の正常保存検証成功");

  console.log("\n==========================================");
  console.log(" 🎉 全4テスト正常合格 (Phase 1 & Phase 2 重複チェック検証完了)");
  console.log("==========================================\n");
}

runTests();
