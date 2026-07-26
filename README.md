# SAA-C03 ナレッジベース蓄積機能 - バックエンドセットアップ & 仕様書

Google AI Studio + Cloud Functions for Firebase (v2) + Firestore Vector Search による、AWS SAA-C03学習問題の自動生成・Embedding化・重複排除・蓄積・検索・精錬システムです。

---

## 1. ナレッジ蓄積の5ステップ

本システムは以下の5ステップで「自分専用のSAA-C03問題集」を自動構築します：

```
[Step 1] 生成 (generateKnowledge)
   └── Gemini 3.6 Flash がSAA-C03本番形式シナリオ問題(4択 + 詳細解説 + TrapNote)を生成
[Step 2] Embedding化 (text-embedding-004)
   └── 設問文 + 解説 + TrapNote + タグ + ドメインを768次元ベクトルに変換
[Step 3] 重複チェック (saveKnowledge)
   └── 同一ユーザー・タグ内既存ナレッジとコサイン類似度計算
       - ≥ 0.92 : 保存ブロック (duplicate: true)
       - 0.85〜0.92 : 警告付き保存 (warning)
       - < 0.85 : 自動保存
[Step 4] 保存 (saveKnowledge)
   └── Firestore `users/{uid}/knowledge/{knowledgeId}` に保存
[Step 5] 精錬 (refineKnowledge)
   └── 解いた結果(正誤・時間・自信度)で統計更新。正答率<0.5 & 試行≥2等でGeminiが解説を自動改善
```

---

## 2. ディレクトリ構成

```
.
├── functions/
│   ├── src/
│   │   └── index.ts          # Cloud Functions v2 4大API実装
│   ├── package.json          # Node.js 20 & Firebase Admin / GenAI 依存関係
│   └── tsconfig.json         # TypeScript設定
├── test/
│   └── knowledge.test.ts     # 重複チェック(コサイン類似度)ユニットテスト
├── firestore.rules           # セキュリティルール (embedding書き込み保護)
├── firestore.indexes.json     # Firestore Vector Search インデックス定義
└── README.md                 # 本ドキュメント
```

---

## 3. 実装されている 4つの API

| API | メソッド | エンドポイント | 説明 |
|---|---|---|---|
| **問題生成** | `POST` | `/generateKnowledge` | Geminiで問題生成 ＋ text-embedding-004でベクトル化 |
| **ナレッジ保存** | `POST` | `/saveKnowledge` | タグ重複チェック (コサイン類似度) 後にFirestoreへ保存 |
| **ナレッジ検索** | `POST` | `/searchKnowledge` | クエリのベクトル化 ＋ フィルタ検索 ＋ 類似度/正答率順ソート |
| **ナレッジ精錬** | `POST` | `/refineKnowledge` | 試行結果の統計更新 ＋ 低正答率時にGemini解説自動改善 |

---

## 4. ローカルセットアップ & テスト手順

### (1) 依存関係のインストール

```bash
# ルート依存関係
npm install

# Functions依存関係
cd functions
npm install
cd ..
```

### (2) ユニットテストの実行

重複排除ロジック（コサイン類似度および閾値判定 0.92 / 0.85）のテストを実行します：

```bash
npx tsx test/knowledge.test.ts
```

---

## 5. Firebase デプロイ手順

### (1) Firebase CLIログイン ＆ プロジェクト設定

```bash
firebase login
firebase use --add <YOUR_FIREBASE_PROJECT_ID>
```

### (2) 環境変数の設定 (Gemini API Key)

Cloud Functions に Gemini API Key を設定します：

```bash
firebase functions:secrets:set GEMINI_API_KEY
```

### (3) Security Rules & Indexes & Functions デプロイ

```bash
# セキュリティルールとインデックスのデプロイ
firebase deploy --only firestore

# Cloud Functions のデプロイ
firebase deploy --only functions
```

---

## 6. データモデル仕様 (Firestore)

### Collection: `users/{uid}/knowledge/{knowledgeId}`

```typescript
interface Knowledge {
  id: string;                 // Q-2026-XXXX 形式
  question: string;           // 設問文
  choices: string[];          // 4択選択肢
  correctAnswer: number;      // 0~3
  explanation: string;        // なぜ正解か / 他が不正解か
  trapNote: string;           // 間違えやすい罠・対比表
  domain: "D1" | "D2" | "D3" | "D4"; // SAAドメイン配定
  tags: string[];             // T01〜T14 (最大2つ)
  difficulty: 1 | 2 | 3;      // 1:基本, 2:本番レベル, 3:難問
  sourceSession: string;      // S022 等
  embedding: number[];        // 768次元 Vector
  stats: {
    attempts: number;         // 試行回数
    correctRate: number;      // 0.0 ~ 1.0
    avgTimeSec: number;       // 平均解答秒数
    lastAsked: Timestamp;     // 最終出題日時
    confidenceHistory: ("◎" | "○" | "△")[]; // 直近5回
  };
  quality: {
    version: number;          // 精錬バージョン
    upvotes: number;
    downvotes: number;
    autoScore: number;        // 自動品質スコア (0.0~1.0)
  };
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### Subcollection: `users/{uid}/knowledge/{knowledgeId}/history/{version}`

旧バージョンの `explanation`, `trapNote`, `quality`, `stats` をバックアップ保存します。
