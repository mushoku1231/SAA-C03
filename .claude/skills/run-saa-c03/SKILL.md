---
name: run-saa-c03
description: Build, run, debug, test, and screenshot the SAA-C03 study app (Express + Vite + React, port 3000). Use when asked to start/run/debug the dev server, run its tests, build it, or take a screenshot of the study screen / curriculum browser.
---

このアプリは Express（`server.ts`）が Vite を middleware モードで内包し、単一プロセス・単一ポート（3000）でフロントエンド(React)とAPIの両方を配信する構成です。エージェントはヘッドレスコンテナ内でブラウザウィンドウを開けないため、「動かして触る」には
`.claude/skills/run-saa-c03/driver.mjs`（Playwright製の簡易 chromium-cli 相当ドライバ）を使ってヘッドレスChromiumを操作します。

すべてのパスはリポジトリルート（`<repo>/`）からの相対パスです。

## Prerequisites

```bash
node --version   # v18.20.4 で動作確認済み（Playwrightは既定で Node>=20 を要求するため後述の対応が必要）
```

Chromiumドライバ用に、初回のみ以下を実行（ヘッドレスChromiumが要求するOS共有ライブラリ・フォント・Xvfb一式を導入）：

```bash
npx playwright install-deps chromium
```

## Setup

```bash
npm install
```

**既知の不具合（毎回発生しうる）**: このコンテナのnpm(9.2.0)は `@tailwindcss/oxide` のようなプラットフォーム別optional dependencyを正しく解決できないことがある。`npm install` 後に以下で発覚する:

```
Error: Cannot find module '@tailwindcss/oxide-linux-x64-gnu'
```

対処（`npm install`直後に毎回実行して問題ない。既にあれば数秒で終わる）:

```bash
npm install --no-save --include=optional @tailwindcss/oxide-linux-x64-gnu@4.3.3
```

（バージョン番号は `package-lock.json` 内の `@tailwindcss/oxide` のバージョンに合わせる。ズレていたら `npm ls @tailwindcss/oxide` で確認。）

ブラウザ操作ドライバ用に Playwright を追加（**Node 20+ 要求のため最新版はNode18環境でCLIが起動を拒否する。1.5x未満の互換バージョンをピン留めする**）:

```bash
npm install --no-save playwright@1.48.0
npx playwright install chromium
```

環境変数は必須ではない（`GEMINI_API_KEY` 未設定でもサーバ起動・画面表示・ローカルDBは動作する。AI生成系APIを叩く時だけ必要）。使う場合は `.env.example` を `.env` にコピーして設定。

## Build

```bash
npm run build
# → dist/index.html, dist/assets/*, dist/server.cjs (本番用バンドル。動作確認済み)
```

## Run (agent path)

サーバーをバックグラウンド起動し、ポートの応答を待つ:

```bash
node --import tsx server.ts > /tmp/saa-c03-server.log 2>&1 &
timeout 20 bash -c 'until curl -sf http://localhost:3000 >/dev/null; do sleep 0.5; done'
```

準備完了のログ行: `Server running on http://localhost:3000`（この文字列はVS Codeの`serverReadyAction`検知パターンにも使用— 下記参照）。

ドライバでフロントエンドを操作する（コマンドをヒアドキュメントでstdinに流す。`chromium-cli`が入っていないコンテナ用の自作の最小実装）:

```bash
node .claude/skills/run-saa-c03/driver.mjs <<'EOF'
nav http://localhost:3000
wait-for text=今日の学習
screenshot study-home
click text=カリキュラムを見る
wait-for text=B1: SAA-C03 250セッション完全マスタエクスプローラー
screenshot curriculum-open
console --errors
quit
EOF
```

スクリーンショットは `/tmp/saa-c03-screenshots/<name>.png` に保存される（`SAA_C03_SCREENSHOT_DIR` 環境変数で変更可）。

| コマンド | 内容 |
|---|---|
| `nav <url>` | ページ遷移 |
| `wait-for text=<文字列>` / `wait-for <CSSセレクタ>` | 要素が見えるまで待機(15s) |
| `click text=<文字列>` / `click <CSSセレクタ>` | 最初にマッチした要素をクリック |
| `fill <セレクタ> <値...>` | inputに入力 |
| `press <キー>` | キーボード入力（例: `Enter`） |
| `screenshot [名前]` | フルページのPNG保存（`screenshot.png`にも上書きコピー） |
| `console --errors` | それまでに収集したconsole error / pageerrorを表示 |
| `eval <JS式>` | `page.evaluate`実行 |
| `quit` | ブラウザを閉じて終了 |

APIだけを直接叩いて確認したい場合（フロントエンドを介さない層）:

```bash
curl -s http://localhost:3000/api/exportAllData | head -c 300
```

停止:

```bash
fuser -k 3000/tcp   # このコンテナに lsof は無い。fuser で代替
```

## VS Code でのデバッグ (人間の開発者向け)

**`.vscode/launch.json` は `.gitignore` 済み（マシンローカル）**。ブラウザの実行ファイルパスがマシンごとに違い（Windows は Edge、ChromeOS Crostini は `/usr/bin/google-chrome`）、共有すると必ずどちらかで起動しないため。新しいマシンでは下記の構成を各自で作る。`.vscode/tasks.json` は環境に依らないので追跡している。

構成（F5 で選択）:

- **「サーバーをデバッグ (server.ts)」** — `node --import tsx server.ts` をVS Codeのデバッガ配下で起動し、`server.ts`（Express APIルート）にブレークポイントを張れる。起動ログの `Server running on http://localhost:3000` を`serverReadyAction`が検知し、ブラウザ側のデバッグセッションも開始する（フルスタックデバッグがこれ1つで完結）。`.env` を `envFile` で読み込む。**別のサーバーが port 3000 を掴んでいると EADDRINUSE で落ちる**ので先に止める。
- **「ブラウザをデバッグ (Chrome)」** — 既に `npm run dev` を手動起動済みの時に、ブラウザ側（React/TSXソース）にだけブレークポイントを張りたい場合用。上のサーバー構成からも `serverReadyAction: { action: "startDebugging" }` 経由で呼ばれる。
- **「テストをデバッグ (開いているファイル)」/「(すべて)」** — `node_modules/vitest/vitest.mjs` を `program` にして起動する。**テストファイルを `tsx` で直接実行してはいけない**（`Vitest failed to access its internal state` で必ず落ちる）。ワーカー内のブレークポイントは `autoAttachChildProcesses: true` と `--no-file-parallelism` で効かせる。
- **「実行中のサーバーにアタッチ (port 9229)」** — `node --inspect --import tsx server.ts` で起動済みのプロセスに後から繋ぐ。

ChromeOS Crostini (Debian 12) での確認済みの前提: `/usr/bin/google-chrome` が入っており、`--no-sandbox` 無しで起動する。GUI は Crostini が `DISPLAY=:0` / Wayland を渡すのでそのまま開く（起動ログに出る `drmGetDevices2()` / `UPower` の ERROR は GPU・電源サービスが無いだけの無害なノイズ）。

`.vscode/tasks.json` にもタスクを用意済み: `dev: サーバー起動` / `lint: 型チェック`（既定のビルドタスク = Ctrl+Shift+B）/ `test: ユニットテスト`（既定のテストタスク）/ `build: 本番バンドル`。

`envFile` の指定があるため **`.env` が存在しないとサーバー構成の起動が失敗する**。無ければ `.env.example` をコピーして作る（中身は空のままでも起動する）。

## Run (human path)

```bash
npm run dev
# → tsx server.ts が port 3000 で起動。ブラウザで http://localhost:3000 を開く。Ctrl-C で停止。
```

ヘッドレスコンテナではブラウザが開けないため、人間の開発者向け。エージェントは上記の driver.mjs 経由を使うこと。

## Test

```bash
npx tsx test/knowledge.test.ts
# → 重複検知ロジック(コサイン類似度 0.92/0.85 閾値)の4テストが全て✓で合格

npx tsc --noEmit
# → 型エラーなしで正常終了（出力なし）
```

---

## Gotchas

- **`@tailwindcss/oxide-linux-x64-gnu` が見つからない** — npm 9.2.0のoptional dependencies解決バグ。`node_modules`を消してもキャッシュにより再現することがある。`npm install --no-save --include=optional @tailwindcss/oxide-linux-x64-gnu@<version>` で直接インストールするのが最も確実。
- **`npx playwright install` がNode 18で即座に失敗する** — Playwright CLIは`node --version`を見て `Node.js 20 or higher` を要求し、有無を言わさず終了する。回避策は最新版を使わず `playwright@1.48.0` のようにNode18対応版をピン留めしてインストールすること（`engines`が`>=18`のバージョンを`npm view playwright@<ver> engines`で確認できる）。
- **`lsof` が入っていない** — ポート占有プロセスの特定・終了には `fuser -k 3000/tcp` か `ss -ltnp` を使う。
- **Windows開発機では `fuser`/`ss`/`lsof` がどれも無い** — ポート3000を掴んでいるプロセスは
  `netstat -ano | findstr :3000` でPIDを調べ、`taskkill /PID <pid> /F` で終了する
  （PowerShellなら `Get-NetTCPConnection -LocalPort 3000` → `Stop-Process -Id <pid> -Force`）。
- **`npm run dev` は`&`でバックグラウンド化しても`$!`はnpmラッパーのPID** — SIGTERMがサーバー本体まで届かないことがある。エージェントからは `node --import tsx server.ts` を直接バックグラウンド起動する方が、停止時の制御がしやすい（`fuser -k 3000/tcp`で確実に止められる）。
- **`GEMINI_API_KEY` 未設定でも画面表示・タイマー・ローカルDBは全部動く** — AI生成/精錬系のAPI呼び出し(`/api/generateKnowledge`等)を叩かない限りエラーにならない。UIのスモークテストに鍵は不要。

## Troubleshooting

- **`Error: Cannot find native binding` (`@tailwindcss/oxide/index.js`)**: 上記Gotchasの通り、対象プラットフォームパッケージを`--include=optional`で明示インストール。
- **`Playwright requires Node.js 20 or higher. Please update your version of Node.js.`**: `playwright@1.48.0`などNode18対応版を明示バージョン指定でインストールしてから`npx playwright install chromium`を実行する。
- **`lsof: command not found`**: `fuser -k <port>/tcp` を使う。
