# クラウド移行 M1〜M2 詳細設計

対象は **M1（足場）** と **M2（進捗サイクルのクラウド化）** の2段階。
M2 完了時点で「端末を変えても学習が続く」状態になり、そこで止めても
`server.ts` と共存できます。

- 前提作業: [firebase-setup.md](./firebase-setup.md)
- 見積もり: M1 25〜35h / M2 35〜50h（合計 60〜85h）

---

## 0. 先に決めた設計方針

### 0-1. 関数トポロジは「ハイブリッド」

| | 採用 | 理由 |
|---|---|---|
| 17関数を個別に並べる | ✕ | ボイラープレート17回。クライアントの28箇所の fetch 先を全部書き換える必要がある |
| Express 丸ごと1関数 | △ | 移植は最安だが、全体を最悪ケース（540秒 / 1GiB）に合わせることになる |
| **ハイブリッド** | **○** | 軽い処理を Express 1関数（`api`）に載せ、AI を叩く重い処理だけ独立関数にする |

M1/M2 の範囲では **`api`（Express、60秒 / 512MiB）1本だけ**を作ります。
AI 系の重い関数は M4 の話なので、この段階では登場しません。

これにより **クライアントの呼び出し先は `/api/*` のまま**にできます。
Hosting の rewrite で `/api/**` を `api` 関数へ向けます。

```jsonc
// firebase.json に追加
"hosting": {
  "public": "dist",
  "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
  "rewrites": [
    { "source": "/api/**", "function": "api" },
    { "source": "**", "destination": "/index.html" }
  ]
}
```

### 0-2. データストアは抽象化してから差し替える

`server.ts` は5つのメモリストアを直接触っています
（`inMemoryKnowledge` 27箇所、`inMemoryProgress` 11、`inMemoryLogs` 10、
`inMemoryAiModels` 10、`inMemoryDailyQueue` 6）。

ここを一気に Firestore 呼び出しへ書き換えるとレビュー不能になるので、
**先にリポジトリ層を挟み、実装を2つ持てるようにします。**

```
src/shared/store/
├── types.ts          # Store インターフェース（progress / logs / knowledge / queue）
├── jsonStore.ts      # 既存の JSON ファイル実装（server.ts から移設）
└── firestoreStore.ts # Firestore 実装（M2 で progress/logs/queue のみ実装）
```

利点:
- 差し替えを環境変数1つ（`STORE=json|firestore`）で切り替えられる
- **同じ vitest を両実装に対して流せる**（契約テスト）
- M2 の途中で問題が出たら json に戻せる

### 0-3. 読み取り課金は「集計ドキュメント」で最初から潰す

無対策だと起動1回で約 2,271 reads（`generateSessionQueue` がログを全走査するため）。
**後から入れると全部書き直しになるので M2 で最初から入れます。**

詳細は §3-3。

---

## 1. Firestore データモデル

```
users/{uid}
├── knowledge/{knowledgeId}        # M3。M1/M2 では触らない
├── questions/{questionId}         # M4
├── progress/{sessionId}           # ★M2
├── study_logs/{logId}             # ★M2
├── state/dailyQueue               # ★M2（単一ドキュメント）
├── state/summary                  # ★M2（集計。§3-3）
└── settings/ai                    # M3（現 inMemoryAiModels）

meta/serviceStats/services/{id}    # M4
quota/{uid}                        # M4
```

### 1-1. `users/{uid}/progress/{sessionId}`

現在のキーは `${uid}_${sessionId}`（[server.ts:1092](../server.ts#L1092)）。
uid はパスに移るので、**ドキュメント ID は `sessionId` 単体**にします。

```ts
{
  sessionId: string;        // "S001"（ドキュメントIDと同じ。クエリ結果で使うため冗長に持つ）
  status: "done" | "△" | "incomplete";
  confidence: "◎" | "○" | "△";
  timeSpentSec: number;
  lastPhase: string;
  attempts: number;
  notes: string;
  next_review: string;      // ISO文字列。Timestamp ではない（§4-1）
  createdAt: string;        // ISO
  updatedAt: string;        // ISO
}
```

`uid` フィールドは持ちません（パスに含まれるため冗長）。

### 1-2. `users/{uid}/study_logs/{logId}`

**ドキュメント ID は既存の `log.id` をそのまま使います。**
これにより `set()` が冪等になり、`importAllData` の重複排除ロジック
（[server.ts:2069](../server.ts#L2069)）が**不要になります**。

```ts
{
  sessionId: string;
  status: string;
  confidence: string;
  timeSpentSec: number;
  phase: string;
  timestamp: string;        // ISO文字列
  dateJst: string;          // ★"YYYY-MM-DD"。非正規化（§1-4）
}
```

### 1-3. `users/{uid}/state/dailyQueue`

```ts
{
  queueDate: string;        // JST "YYYY-MM-DD"
  targetPace: "standard" | "light" | "heavy";
  items: SessionQueueItem[];
  generatedAt: string;      // ISO
}
```

### 1-4. `dateJst` 非正規化がなぜ必須か

ヒートマップは60日分の日別カウントが要ります。`timestamp` が ISO 文字列だと
「JST の直近60日」を範囲クエリで切れません（UTC と JST は9時間ずれるため、
文字列比較が日境界をまたぐ）。

そこで**書き込み時に `src/shared/date.ts` の `toJstDateString()` で
`dateJst` を計算して持たせます**。読み取りは

```ts
.where("dateJst", ">=", recentJstDates(60)[0])
```

で済みます。

> **これは CLAUDE.md #1（定義を二重に持たない）に抵触しません。**
> `dateJst` は `timestamp` から `src/shared/date.ts` の同じ関数で導出した
> キャッシュであり、別実装ではありません。§5 で「両者が一致すること」を
> テストで固定します。

### 1-5. `users/{uid}/state/summary`（集計ドキュメント）

```ts
{
  // 直近60日の日別ログ件数。キーは JST "YYYY-MM-DD"
  dailyCounts: Record<string, number>;
  // sessionId -> 学習状態。generateSessionQueue の全走査を置き換える
  sessions: Record<string, { status: string; confidence: string; updatedAt: string }>;
  updatedAt: string;
}
```

`saveProgress` のトランザクションで progress / study_log と**同時に**更新します。

---

## 2. M1: 足場（25〜35h）

**ゴール: 実アカウントでサインインし、クラウド上の自分の進捗が読める。**
書き込みはまだローカル Express。

### M1-1. Firebase クライアント SDK の導入（2〜3h）

```
npm install firebase
```

```
src/lib/firebase.ts     # initializeApp / getAuth のシングルトン
```

`firebaseConfig` は `VITE_FIREBASE_*` 環境変数から読みます
（`apiKey` は秘密情報ではありませんが、プロジェクトごとに変わるため）。

```
# .env に追加
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_APP_ID=
```

`.env.example` も同様に更新します。

### M1-2. 認証状態の導入（8〜12h）— **最も影響が広い**

現在 [App.tsx:135](../src/App.tsx#L135) の `CURRENT_USER` は**常に存在する定数**です。
これを `onAuthStateChanged` に置き換えると、**「uid が未確定」という状態が
初めて登場します。**

```ts
type AuthState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; uid: string; displayName: string; email: string };
```

影響範囲:

| 箇所 | 現状 | 対応 |
|---|---|---|
| [App.tsx:984-987](../src/App.tsx#L984-L987) | マウント時に `fetchUserProgress` / `fetchDailyQueue` | `status === "signedIn"` を依存に加え、それ以外では走らせない |
| [App.tsx:1331](../src/App.tsx#L1331) | `fetchKnowledge` の effect | 同上 |
| `currentUser.uid` を使う全箇所 | 常に文字列 | 型で「signedIn のときだけ存在」を表現する |

**設計判断: `<AuthGate>` で包む。**

```tsx
// main.tsx
<AuthGate>
  <App />              {/* App は uid が確定している前提で書ける */}
</AuthGate>
```

`AuthGate` が `loading` ならスピナー、`signedOut` ならサインイン画面を出し、
`signedIn` のときだけ `App` を描画します。**これにより `App.tsx` 内の
分岐を増やさずに済みます**（3,000行のファイルに条件分岐を撒くのは避ける）。

サインイン画面は Google サインインボタン1つ。`signInWithPopup` を使います。

### M1-3. `apiFetch()` への集約（6〜10h）

現在 fetch が **28箇所**（App.tsx 23 + AiSettingsModal 3 + RandomQuizModal 2）に
手書きされ、`uid` を手でボディに詰め、ヘッダも
[getAiHeaders()](../src/App.tsx#L218) と生の `Content-Type` が混在しています。

```ts
// src/lib/api.ts
export async function apiFetch<T>(
  path: string,
  init?: { body?: unknown; method?: string; ai?: boolean; signal?: AbortSignal }
): Promise<T>
```

責務:
- ID トークンを `Authorization: Bearer` で付与（`getIdToken()`。SDK が自動更新）
- `Content-Type` と AI ヘッダの付与
- `res.ok` 判定と `{error}` の取り出し（E-7 の `describeApiError` をここへ移設）
- **`uid` はボディに入れない**（サーバがトークンから取る）

> ここで初めて「28箇所の fetch ラッパ化」をやります。E-7 の時点では
> 「触る面積が広い割に目的に遠回り」として見送りましたが、認証トークンを
> 全リクエストに付ける必要が出たことで、今回は集約が本筋になります。

### M1-4. データ移行スクリプト（4〜6h）

```
scripts/migrate-to-firestore.ts
```

```powershell
npm run migrate:firestore -- --dry    # 件数と対象を表示するだけ
npm run migrate:firestore             # 実行
```

- 入力: `data/knowledge_db.json`
- 出力: Firestore（`progress` / `study_logs` / `state/dailyQueue`）
- **`study_logs` には書き込み時に `dateJst` を付与**
- **実行前に `npm run reembed` の完了を確認**（未実施なら警告して停止）
- 冪等: ドキュメント ID を元データの id にするので、再実行しても重複しない

実データは progress 1件 / logs 2件なので実行自体は一瞬です。
工数は「正しく書く」側にあります。

### M1-5. Firestore ルールの拡張とテスト（3〜5h）

`state/*` のルールが**現在ありません**。追加しないと default deny に落ちます
（D-8 で `progress` / `study_logs` が全滅していたのと同じ事故）。

```
match /users/{uid}/state/{docId} {
  allow read: if isOwner(uid);
  allow write: if false;      // Admin SDK 経由のみ
}
```

`@firebase/rules-unit-testing` + エミュレータでルールのテストを追加します。

### M1-6. `api` 関数のスケルトンと `getProgress` の疎通（3〜5h）

```ts
// functions/src/api.ts
import express from "express";
import { onRequest } from "firebase-functions/v2/https";

const app = express();
app.use(express.json({ limit: "1mb" }));
app.use(requireAuth);            // 全ルートで verifyIdToken（auth.ts を再利用）
app.post("/api/getProgress", ...);

export const api = onRequest({ region: "asia-northeast1", timeoutSeconds: 60, memory: "512MiB" }, app);
```

M1 では `getProgress` **1本だけ**を実装してデプロイし、疎通を確認します。
クライアントは環境変数で「読み取りだけクラウド、書き込みはローカル」に
切り替えられるようにします。

### M1 完了条件

- [ ] Google サインインでログインでき、リロードしても維持される
- [ ] `getProgress` がクラウドから自分の進捗を返す
- [ ] トークン無しで叩くと 401 が返る
- [ ] 別アカウントでサインインすると空の進捗が返る（uid 分離の確認）
- [ ] `npm run check` が通る

---

## 3. M2: 進捗サイクルのクラウド化（35〜50h）

**ゴール: 15分学習サイクルが完全にクラウドで回り、端末を変えても続く。**

### M3-0 ではなく M2 でやる理由

`saveProgress` / `getProgress` / `generateSessionQueue` の3本は
**集計ドキュメントを共有する**ため、分割すると整合性が壊れます。
まとめて1つのマイルストーンにします。

### M2-1. ストア抽象化（8〜12h）

§0-2 の `src/shared/store/`。まず**契約テスト**を書きます。

```ts
// test/store-contract.test.ts
describe.each([
  ["json", () => new JsonStore(tmpFile())],
  ["firestore", () => new FirestoreStore(emulatorDb())],
])("%s store", (_name, make) => {
  it("progress を書いて読める", ...)
  it("同じ log.id を2回書いても1件", ...)
  it("dateJst が timestamp と一致する", ...)
});
```

**同じテストが両実装で通ることを保証**してから差し替えます。

### M2-2. `saveProgress` のトランザクション化（6〜10h）

3つの書き込みを原子的に行います。

```ts
await db.runTransaction(async (tx) => {
  const summaryRef = summaryDoc(db, uid);
  const summary = await tx.get(summaryRef);       // ← read は write より先（Firestore の制約）

  tx.set(progressDoc(db, uid, sessionId), progressData, { merge: true });
  tx.set(studyLogDoc(db, uid, logId), { ...logItem, dateJst });
  tx.set(summaryRef, nextSummary(summary.data(), logItem, progressData), { merge: true });
});
```

`nextSummary()` は**純関数**として `src/shared/summary.ts` に置き、単体テストします。

- `dailyCounts[dateJst]` をインクリメント
- 60日より古いキーを削除（ドキュメントの無限成長を防ぐ）
- `sessions[sessionId]` を更新

### M2-3. `generateSessionQueue` の再設計（12〜20h）— **M2 の山場**

現状の I/O:

| 行 | 処理 | Firestore なら |
|---|---|---|
| [server.ts:1174-1179](../server.ts#L1174-L1179) | 進捗を全走査 | P reads（P ≤ 250） |
| [server.ts:1278](../server.ts#L1278) | **ログを全走査** | L reads（上限なし） |
| [server.ts:1188](../server.ts#L1188) | dailyQueue キャッシュ | 1 read |

これを **summary ドキュメント1本 + dailyQueue 1本 = 2 reads** に置き換えます。

```ts
const summary = await summaryDoc(db, uid).get();      // 1 read
const cached  = await dailyQueueDoc(db, uid).get();   // 1 read

// 以降はすべてメモリ内。ALL_250_SESSIONS はコード内定数なので DB アクセス無し
const progressMap = summary.data()?.sessions ?? {};
const logDates = expandDailyCounts(summary.data()?.dailyCounts ?? {});
const { heatMapData, streakCount } =
  computeHeatmapAndStreak(logDates, recentJstDates(60));   // 既存の純関数をそのまま再利用
```

`expandDailyCounts()` は `{ "2026-07-28": 2 }` を `["2026-07-28", "2026-07-28"]` に
展開する純関数（`computeHeatmapAndStreak` の引数形に合わせるため）。
`src/shared/summary.ts` に置いて単体テストします。

**呼び出し頻度も下げます。** 現在 [App.tsx:984-986](../src/App.tsx#L984-L986)、
[:770](../src/App.tsx#L770)、[:1231](../src/App.tsx#L1231)、[:1515](../src/App.tsx#L1515)
の4箇所から呼ばれ、進捗保存のたびに再取得しています。
`saveProgress` のレスポンスに更新後のキューを含めれば、
**保存後の再フェッチが不要**になります。

### M2-4. summary の再構築コマンド（4〜6h）

集計ドキュメントは**壊れたら直せる必要があります**。

```powershell
npm run rebuild-summary          # study_logs と progress から summary を再構築
```

これがないと、集計がずれたときに手の打ちようがなくなります。
移行スクリプト（M1-4）もこれを呼ぶ形にします。

### M2-5. localStorage 自動復元の撤去（4〜6h）

[App.tsx:905-925](../src/App.tsx#L905-L925) と [:1281-1315](../src/App.tsx#L1281-L1315) は
「サーバが0件なら localStorage を再アップロード」という挙動です。

**クラウド + 実アカウントでは危険です。** 別アカウントでサインインした直後は
当然0件なので、**前のユーザのキャッシュを流し込みます。**
（E-4 で単一ユーザー化して塞いだ混線経路が、実アカウント導入で復活します）

対応: **自動復元を撤去し、手動の「バックアップから復元」のみにします。**
サーバ側が Firestore で永続化される以上、この保険は事故の主因でしかありません。

### M2-6. `toWire()` — Timestamp 境界の防御（3〜5h）

§4-1 のリスクへの対処。Functions のレスポンス境界で
Firestore の `Timestamp` を ISO 文字列に正規化する層を1つ置きます。

```ts
// functions/src/wire.ts
export function toWire<T>(value: T): T   // Timestamp -> ISO 文字列に再帰変換
```

**設計としては「そもそも Timestamp を書かない」方針**（§1-1 で ISO 文字列に
統一）ですが、`FieldValue.serverTimestamp()` を使いたくなる箇所が将来出るため、
出口に防御を1枚置きます。

### M2 完了条件

- [ ] サインインしてキューが表示され、学習し、進捗を保存できる
- [ ] 別端末（またはシークレットウィンドウ）で同じアカウントに入ると**進捗が続いている**
- [ ] ヒートマップとストリークが正しい（捏造なし、JST 境界も正しい）
- [ ] `generateSessionQueue` の Firestore reads が **2** であることを実測
- [ ] `npm run rebuild-summary` で集計を再構築できる
- [ ] `npm run check` と契約テストが通る

---

## 4. リスクと対策

移行で壊れやすいのは、**今回直したばかりの不変条件**です。
以下はすべて実コードで存在を確認済み。

### 4-1. 【高】Timestamp で画面が落ちる

[functions/src/index.ts:768](../functions/src/index.ts#L768) が `Timestamp.now()` で書き、
[:806-813](../functions/src/index.ts#L806-L813) がそのまま `res.json()` します。
クライアントには `{_seconds, _nanoseconds}` が届きます。

[App.tsx:455](../src/App.tsx#L455) は `toJstDateString(log.timestamp)` を呼びます。
オブジェクトを渡すと `new Date(obj).getTime()` が `NaN` になり、
`new Date(NaN).toISOString()` が **RangeError を投げます**。
しかも `useMemo` の中なので**レンダリングごと落ちます**。

実測で確認済み: `THROWS: RangeError - Invalid time value`

**対策**: §1-1 で ISO 文字列に統一 + §M2-6 の `toWire()`。

### 4-2. 【高】丸め誤差回避（B-5）が消える

[functions/src/index.ts:608](../functions/src/index.ts#L608):

```ts
const oldCorrectCount = Math.round((oldStats.correctRate || 0) * (oldStats.attempts || 0));
```

**CLAUDE.md #3 が明示的に禁じた実装そのもの**です（1/3 正答 ×300回で
0.33 → 0.46 に乖離した件）。[:445-451](../functions/src/index.ts#L445-L451) の
`saveKnowledge` も `correctCount` を書きません。

**対策**: `src/shared/stats.ts` の `updateStats()` / `readStatsNumerators()` に
差し替え。**M3 の作業ですが、M2 の `saveProgress` を書く時点で
「functions 側は古い」と認識しておく必要があります。**

### 4-3. 【高】embeddingKind による比較可否（C-1）が消える

functions 内に `embeddingKind` / `comparableSimilarity` の使用が **0件**。
[index.ts:541](../functions/src/index.ts#L541) は生の `cosineSimilarity`、
[:444](../functions/src/index.ts#L444) は `embedding` を書くが `embeddingKind` を書きません。

M3 の範囲ですが、**移行前に既存8件を `npm run reembed` で実埋め込みに
揃えておかないと**、クラウド側の新規データと永久に比較不能になります。

### 4-4. 【中】捏造データ排除（B-4）が消える

[functions/src/index.ts:437](../functions/src/index.ts#L437):

```ts
correctAnswer: typeof problem.correctAnswer === "number" ? problem.correctAnswer : 0,
```

`test/consistency.test.ts` が server.ts について**まさに禁止しているパターン**です。
移植ではなく削除の作業。

### 4-5. 【中】rateLimiter が UTC 日付

[functions/src/rateLimiter.ts:12](../functions/src/rateLimiter.ts#L12) が
`now.toISOString().split("T")[0]` で、日次クォータのリセットが **JST 9:00** に起きます。
`src/shared/date.ts` の `todayJst()` に差し替え。

### 4-6. 【中】既存テストが移行で壊れる

| テスト | 依存 | 影響 |
|---|---|---|
| [consistency.test.ts:24](../test/consistency.test.ts#L24) | `readCode("server.ts")` | ハイブリッド方式なら **server.ts が残るので影響なし**。ただし検査対象を functions 側にも広げる必要がある |
| [functions-auth.test.ts:41-43](../test/functions-auth.test.ts#L41-L43) | `authenticate()` の呼び出し回数 == handler 数 | `api` 関数（Express）はミドルウェアで一括認証するため前提が崩れる。**「全ルートが requireAuth を通る」検査に書き換える** |

### 4-7. 【中】ヒートマップの部分データ

60日分のログを取り切れなかったときに部分データでストリークを出すと、
**それ自体が捏造**です（B-2 で撤去したものと同じ性質）。

**対策**: 取得失敗は「空」ではなく**エラーとして扱い**、E-7 の `notifyError`
で表示します。「0日」と「取得できていない」を区別します。

---

## 5. テスト計画

| 種別 | 対象 | 新規/既存 |
|---|---|---|
| 契約テスト | `JsonStore` と `FirestoreStore` が同じ振る舞い | 新規 |
| 単体 | `nextSummary()` / `expandDailyCounts()` | 新規 |
| 単体 | `dateJst` が `toJstDateString(timestamp)` と一致 | 新規 |
| ルール | `@firebase/rules-unit-testing` で他人の uid にアクセスできないこと | 新規 |
| 統合 | エミュレータで saveProgress → generateSessionQueue の往復 | 新規 |
| 回帰 | 既存125テスト | 既存（`functions-auth.test.ts` のみ書き換え） |
| 静的 | `toWire()` を通さずに `res.json()` していないこと | 新規 |

CI に Firestore エミュレータのジョブを追加します。

---

## 6. 段階的な切り替え

M1/M2 の間、**ローカル Express は動き続けます**。切り替えは環境変数で:

```
VITE_API_BASE=local      # /api/* -> localhost:3000（既定）
VITE_API_BASE=cloud      # /api/* -> Hosting rewrite -> api 関数
```

ロールバックは環境変数を戻すだけ。データは Firestore に残るので、
再度切り替えれば続きから使えます。

---

## 7. M2 完了時点で残るもの

| | 状態 |
|---|---|
| 進捗・キュー・ヒートマップ | **クラウド** |
| ナレッジ CRUD・検索 | ローカル Express（M3） |
| AI 生成（ガイド・クイズ・問題） | ローカル Express（M4） |
| エクスポート／インポート | ローカル Express（M5） |

つまり **M2 完了時点では「自宅PCで生成、外出先で学習」という運用**になります。
スマホからキュー消化と進捗記録はできますが、新しい問題の生成には
自宅PCで `npm run dev` が必要です。

これで十分と判断すれば M2 で止められます。
