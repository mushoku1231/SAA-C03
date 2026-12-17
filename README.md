# SAA-C03 15分学習 & ナレッジ精錬アプリ

AWS SAA-C03 の学習を「1セッション15分 × 250回」で回すための個人用アプリです。
セッションごとに AI が解説資料と4択問題を生成し、解いた結果で統計を更新し、
低正答率の問題は解説を自動改善します。

**起動:**

```bash
npm install
npm run dev          # http://localhost:3000
```

AI 機能を使うには API キーが必要です（未設定でも起動し、定型のフォールバック
内容で動作します）。`.env.example` を `.env` にコピーして設定してください。

---

## 1. 構成

```
.
├── server.ts                  # Express API + Vite dev middleware (:3000)。実質のバックエンド
├── src/
│   ├── App.tsx                # 画面のほぼ全体
│   ├── components/            # 15コンポーネント
│   ├── shared/                # ★ server / client / functions が共有するロジック
│   │   ├── curriculum.ts      #   250セッションの正典
│   │   ├── thresholds.ts      #   重複判定などの閾値の正典
│   │   ├── date.ts            #   JST の日付境界
│   │   ├── embedding.ts       #   埋め込み生成方式と比較可否
│   │   ├── similarity.ts      #   コサイン類似度・重複判定
│   │   ├── mcq.ts             #   生成問題の構造検証
│   │   ├── stats.ts           #   正答率・平均時間
│   │   ├── activity.ts        #   ヒートマップ・ストリーク
│   │   └── validators.ts      #   Zod スキーマ・選択肢シャッフル
│   ├── data/curriculumData.ts # shared/curriculum.ts の再エクスポート（互換用）
│   └── types.ts               # 画面側の型と SAA_TAGS
├── functions/                 # Cloud Functions v2 (未デプロイ。§5参照)
├── scripts/reembed.ts         # 既存データの埋め込み再生成
├── test/                      # vitest (125テスト)
├── data/knowledge_db.json     # ローカルの永続ストア (gitignore)
├── firebase.json              # Firestore ルール / インデックス / Functions のデプロイ設定
├── firestore.rules
└── firestore.indexes.json
```

**ローカル運用が本体で、`functions/` はまだデプロイされていません。**
アプリが叩いているのは `server.ts` の Express API です。

---

## 2. コマンド

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバ起動 (http://localhost:3000) |
| `npm run check` | **型検査2種 + テストを一括実行。CI と同じ内容** |
| `npm test` | vitest |
| `npm run test:watch` | vitest ウォッチ |
| `npm run lint` | アプリ側の型検査 |
| `npm run lint:functions` | **Cloud Functions 側の型検査（別 tsconfig なので必須）** |
| `npm run build` | 本番ビルド (`dist/`) |
| `npm run reembed` | 既存ナレッジの埋め込みを実 API で再生成（§4） |

> `npm run lint` は `functions/` を対象外にしています。**両方回さないと
> functions のビルド破壊に気づけません。** `npm run check` か CI を使ってください。

---

## 3. ナレッジ蓄積の流れ

```
[1] 生成      AI がシナリオ問題(4択 + 解説 + TrapNote)を生成
              -> src/shared/mcq.ts の validateMCQ で構造検証。
                 correctAnswer が範囲外なら 0 に丸めず拒否する
[2] Embedding src/shared/embedding.ts の getEmbedding で768次元化
              -> GEMINI_API_KEY があれば text-embedding-004、無ければローカルの
                 決定的ダミー。どちらで作ったかを embeddingKind に記録する
[3] 重複判定  同一 uid・タグ内の既存ナレッジとコサイン類似度を計算
              -> embeddingKind が違う相手とは比較しない (null を返す)
              -> 閾値は src/shared/thresholds.ts が唯一の定義
[4] 保存      data/knowledge_db.json (tmp -> rename のアトミック書き込み + .bak)
[5] 精錬      解答結果で統計更新。正答率<0.5 かつ試行>=2 等で解説を自動改善
```

### 重複判定の閾値

`src/shared/thresholds.ts` の `SIMILARITY_BLOCK` / `SIMILARITY_WARN` が唯一の
定義です。**この README に数値は書きません**（かつて README・server・functions
が三者三様の値を主張していたため）。

### 埋め込みについての注意

API キー未設定時のダミーは**位置ハッシュであり意味ベクトルではありません**。
同一テキストは同一ベクトルになるので完全重複は検出できますが、言い換えは
検出できません。これが API キー無しでの重複判定の正直な限界です。

---

## 4. API

### ローカル Express (`server.ts`) — 実際にアプリが使うもの

| メソッド | パス | 説明 |
|---|---|---|
| POST | `/api/generateKnowledge` | 問題生成 + Embedding |
| POST | `/api/saveKnowledge` | 重複判定して保存 |
| POST | `/api/searchKnowledge` | 検索 + 類似度/正答率ソート |
| POST | `/api/refineKnowledge` | 統計更新 + 低正答率時の解説改善 |
| POST | `/api/deleteKnowledge` | ナレッジ削除 |
| POST | `/api/saveProgress` / `/api/getProgress` | 学習進捗 |
| POST | `/api/generateSessionQueue` | 本日のキュー + ヒートマップ + ストリーク |
| POST | `/api/generate-session-guide` | セッション解説資料の生成/取得 |
| POST | `/api/getOrCreateSessionQuiz` | セッション3問クイズ |
| DELETE | `/api/deleteSessionQuiz` | クイズ削除 |
| POST | `/api/prepareDailyContent` | 本日のキュー分の解説・クイズを一括生成（即時応答・処理はサーバ側で継続） |
| GET | `/api/prepareDailyContentStatus` | 一括生成の進行状況と AI 利用枠の残り |
| POST | `/api/cancelPrepareDailyContent` | 一括生成の中断要求 |
| POST | `/api/generateMilestoneTest` | マイルストーンテスト |
| GET | `/api/exportAllData` / POST `/api/importAllData` | バックアップ / 復元 |
| GET | `/api/aiModels` / POST `/api/saveAiModel` | AIモデル履歴 |
| POST | `/api/checkAiStatus` | AI キーの疎通確認 |

### 合言葉（サイト全体の保護）

`server.ts` は画面と `/api` のすべてを HTTP Basic 認証で守ります（判定は
`server/basicAuth.ts`）。合言葉は環境変数 `APP_PASSWORD` で渡し、ユーザ名は何でも
かまいません。

- 公開するホスト（Render など）では **必ず `APP_PASSWORD` を設定** してください。
  本番 (`NODE_ENV=production`) で未設定だと、開けっぱなしで動かないよう全リクエストを
  503 で止めます
- ローカル開発で未設定なら合言葉なしで動きます
- 同じ送信元から10回続けて間違えると15分間ロックします
- 合言葉はコード・リポジトリ・`.env.example` に書かないでください

### Cloud Functions (`functions/src/index.ts`) — 未デプロイ

`generateKnowledge` / `saveKnowledge` / `searchKnowledge` / `refineKnowledge` /
`saveProgress` / `getProgress` の6本。

---

## 5. Firebase デプロイ

**デプロイ前に読んでください。**

- `.firebaserc` はリポジトリに含めていません。`firebase use --add` で設定します
- 認証は Firebase ID トークン必須です（`functions/src/auth.ts`）。uid は
  トークンからのみ取得し、リクエストボディの uid は無視します
- CORS は `ALLOWED_ORIGINS`（カンマ区切り）で明示指定します。**未設定なら
  クロスオリジン呼び出しは拒否されます**

```bash
firebase login
firebase use --add

# Gemini API キー
firebase functions:secrets:set GEMINI_API_KEY

# ルールとインデックス
firebase deploy --only firestore

# Functions (predeploy で自動ビルド)
firebase deploy --only functions
```

`functions/` のビルド出力は `functions/lib/functions/src/index.js` です
（`src/shared/` を参照するため `rootDir` がリポジトリルートになっています。
理由は `functions/tsconfig.json` のコメント参照）。

---

## 6. データモデル

### `users/{uid}/knowledge/{knowledgeId}` / ローカルでは `data/knowledge_db.json`

```typescript
interface Knowledge {
  id: string;
  uid: string;
  type?: "problem" | "guide";
  question: string;
  choices: string[];          // 常に4つ (validateMCQ が保証)
  correctAnswer: number;      // 0..3。ガイドは -1
  explanation: string;
  trapNote: string;
  domain: "D1" | "D2" | "D3" | "D4";
  tags: string[];             // T01〜T14
  difficulty: 1 | 2 | 3;
  sourceSession: string;      // S022 等
  embedding: number[];        // 768次元
  embeddingKind?: string;     // "text-embedding-004" | 未設定(=dummy)
  stats: {
    attempts: number;
    correctCount?: number;    // 分子を整数で保持する (下記)
    totalTimeSec?: number;
    correctRate: number;      // correctCount / attempts の表示用
    avgTimeSec: number;       // totalTimeSec / attempts の表示用
    lastAsked: string;
    confidenceHistory: ("◎" | "○" | "△")[];  // 直近5回
  };
  quality: { version: number; upvotes: number; downvotes: number; autoScore: number };
  guide?: SessionGuide;       // type === "guide" のとき
  createdAt: string;
  updatedAt: string;
}
```

`correctRate` / `avgTimeSec` は**導出値**です。更新は必ず整数の分子
（`correctCount` / `totalTimeSec`）から行います。丸めた値から再計算すると
試行を重ねるほど誤差が累積し、解説自動改善のトリガ（正答率 < 0.5）が
誤動作するためです。`correctCount` を持たない旧ドキュメントは初回更新時に
`round(correctRate * attempts)` から復元されます。

---

## 7. 開発上の注意

- **日付は必ず `src/shared/date.ts` を使う。** サーバとクライアントで別実装に
  すると JST 0〜9時にだけ食い違い、復習フェーズが消えます
- **セッション情報は `src/shared/curriculum.ts` から取る。** 二重定義すると
  「キューが言う内容」と「画面・AIプロンプトの内容」がずれます
- **`data/knowledge_db.json` が壊れているとサーバは起動を拒否します。**
  seed で上書きせず `.bak` からの復旧を促すためです
- **OpenRouter への呼び出しは `openRouterThrottle` を通す。** 無料枠は
  20リクエスト/分・50リクエスト/日（アカウント単位・UTC 0時リセット）で、
  「今日の分をまとめて作成」は一度に10〜20本投げます。枠は
  `OPENROUTER_RPM` / `OPENROUTER_DAILY_LIMIT` で上書きできます
  （クレジット購入済みアカウントは1日1000本）
- テストは `npm run check` で回してください。`test/consistency.test.ts` は
  上記のような「片方だけ直す修正」による再発を検出します
