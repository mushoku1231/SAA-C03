# CLAUDE.md

このファイルは、このリポジトリで作業するときに知っておくべき「コードを読んだ
だけでは分からないこと」をまとめたものです。README は使い方、ここは落とし穴。

## このアプリの正体

- **実体はローカル運用の Express + JSON ファイル DB です。** `server.ts`
  (約2,000行) が全ての API を持ち、データは `data/knowledge_db.json` 1ファイル
  に入ります
- `functions/` に Cloud Functions v2 の別実装がありますが**まだデプロイされて
  いません**。将来デプロイする方針です
- 利用者は1人です。`CURRENT_USER` (`src/App.tsx`) に固定されています

## 検証コマンド

```bash
npm run check   # lint + lint:functions + test。これを通すこと
```

**`npm run lint` だけでは不十分です。** ルート tsconfig は `functions/` を
`exclude` しているため、functions 側のビルド破壊を検出できません。実際に
`functions/src/index.ts` の型エラーが長期間見逃されていました。

## 触るときに壊しやすいところ

### 1. 定義を二重に持たない

`src/shared/` が正典です。ここにあるものを別の場所で再定義すると、必ず片方
だけ直す修正が起きます。過去に全部やらかしています。

| モジュール | 過去の事故 |
|---|---|
| `curriculum.ts` | server が3テーマ、client が5テーマでローテーションし、S005 以降でセッションの内容が食い違っていた |
| `thresholds.ts` | server 0.92/0.85、functions 0.82/0.75、README がさらに別を主張 |
| `date.ts` | server が JST、heatmap と client が UTC。JST 0〜9時だけ復習フェーズが消えた |
| `similarity.ts` | `functions/src/index.ts` に置かれていたため、テストが本番モジュール全体を評価し、`sampler.ts` と循環インポートしていた |

`src/types.ts` の `SAA_TAGS` は**ラベルだけ**で、実体は
`src/shared/curriculum.ts` の `THEME_TEMPLATES` です。両者は9タグでずれていた
ことがあります（「T05: Route53 / CDN」なのに中身は RDS）。

### 2. データを捏造しない

この種の「親切」が繰り返し埋め込まれていました。すべて撤去済みです。

- ヒートマップの空白日をダミー値で埋める
- ストリークが履歴ゼロのとき 5 を返す
- 「復習達成率 94.2%」を計算式なしで表示する
- 未学習セッションを「復習・自信度○」としてキューに注入する
- 不正な `correctAnswer` を 0 に丸めて「選択肢0が正解」として保存する

学習アプリで実績を偽ると機能ごと有害になります。**空なら空として表示します。**

### 3. 統計は分子を整数で持つ

`correctRate` / `avgTimeSec` は導出値です。更新は `correctCount` /
`totalTimeSec` から行います。丸めた値から再計算すると誤差が累積し、1/3 正答を
300回で真値 0.33 に対し 0.46 まで乖離しました（解説自動改善のトリガが誤動作
する差です）。

### 4. 埋め込みは生成方式を記録する

`embeddingKind` が違うベクトル同士の類似度は**ノイズであって弱い信号では
ありません**。`comparableSimilarity()` は比較不能なとき `0` ではなく `null`
を返します。この区別を潰さないでください。

かつて保存はダミー、検索は実 API という非対称があり、重複判定は一度も
発動していませんでした。

### 5. setState の updater に副作用を書かない

React 19 の StrictMode は updater を二重呼び出しします。タイマーの
`setSecondsLeft` 内で遷移処理を呼んでいたため、アラーム・進捗 POST・通知・
AI 生成がすべて開発時に2回走っていました。

### 6. エラーを握り潰さない

`console.error` だけで済ませると、ガイド取得失敗時に**中身が空のモーダル**が
開いたり、一覧取得失敗時に前回の内容が最新のように見えたりします。
`notifyError()` を使ってください。

### 7. Express のルートを二重登録しない

先勝ちなので、後から書いた高機能版が丸ごとデッドコードになります。実際に
`/api/importAllData` のログ重複排除が無効化されていました。
`test/consistency.test.ts` が検出します。

## 環境

- **開発機は Windows です。** `rm -rf` や `/tmp`、`fuser` を前提にしない
  でください。`npm run clean` は Node の `fs.rmSync` を使っています
- `.claude/skills/run-saa-c03/driver.mjs` は Linux 前提のまま残っています
  (未修正)
- lockfile が `bun.lock` と `package-lock.json` の**二重管理**です。スクリプト
  と CI は npm 前提です (未統一)

## 未対応で残っている既知の問題

- **E-3**: タイマーが `setInterval` の減算方式なので、バックグラウンドタブで
  実時間とずれます（15分が30分以上になる）。`secondsLeft` が App ルートの
  state なので毎秒アプリ全体が再レンダーします
- **E-6**: `RandomQuizModal` のリセット依存が件数なので、演習中に件数が変わると
  スコアが 0 に戻ります
- **E-14**: 全モーダルに Esc・フォーカストラップ・`role="dialog"` がありません
- **F-6**: ルートの tsconfig は `strict` が off です。判別可能ユニオンの絞り込みが
  効かないため、`src/shared/mcq.ts` は `reason` を両方の分岐に持たせています
- **F-10**: `server.ts` は約2,000行の単一ファイルです
