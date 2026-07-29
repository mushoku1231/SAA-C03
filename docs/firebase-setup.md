# Firebase セットアップ手順書

クラウド移行 M1 を始めるために必要な、コンソール側の準備手順です。
**この文書の作業はすべて人間が行います**（ブラウザ操作と対話コマンドのため）。

所要時間の目安: 30〜45分。

---

## 事前に用意するもの

- Google アカウント
- **クレジットカード**（Blaze プランの登録に必須。実費はほぼ無料枠内ですが登録自体は避けられません）
- Google AI Studio の API キー（Gemini 用。未取得なら手順6で取得）

---

## 1. Firebase プロジェクトを作る

1. https://console.firebase.google.com を開く
2. 「プロジェクトを追加」
3. プロジェクト名を入力（例: `saa-c03-study`）
   - 表示名とは別に **プロジェクト ID**（例: `saa-c03-study-a1b2c`）が発行されます。**この ID を控えてください**。以降のコマンドで使います
4. Google アナリティクスは **無効で構いません**（個人利用のため）

---

## 2. Blaze プラン（従量課金）にアップグレード

Cloud Functions のデプロイに必須です。無料の Spark プランでは
Functions をデプロイできず、OpenRouter など Google 以外への外向き HTTP も
ブロックされます。

1. 左下の「Spark プラン」→「アップグレード」
2. 請求先アカウントを作成（カード登録）
3. **アップグレード直後に必ず予算アラートを設定してください**（次の手順）

### 予算アラート（必須）

Firebase には「上限を超えたら自動停止」という機能がありません。
アラートが実質的な防波堤になります。

1. https://console.cloud.google.com/billing を開く
2. 該当の請求先アカウント →「予算とアラート」→「予算を作成」
3. 対象を上記の Firebase プロジェクトに限定
4. 予算額を設定（例: **月 500円**）
5. しきい値 50% / 90% / 100% でメール通知を有効化

> 個人1人の利用なら実費はほぼ無料枠内に収まる見込みですが、
> 「思っていたのと違う使われ方」を早期に検知するための保険です。

---

## 3. Firestore を有効化する

1. Firebase コンソール →「構築」→「Firestore Database」→「データベースの作成」
2. モードは **本番環境モード**（テストモードは30日で全開放になるため使わない）
3. **ロケーションは `asia-northeast1`（東京）を選択**

> ⚠️ **ロケーションは後から変更できません。** 作り直すにはプロジェクトごと
> 作り直す必要があります。ここだけは慎重に選んでください。

セキュリティルールはリポジトリの `firestore.rules` を後でデプロイするので、
コンソール上での編集は不要です。

---

## 4. Authentication を有効化する

このアプリには現在ログイン機能がありません。M1 で追加します。

1. Firebase コンソール →「構築」→「Authentication」→「始める」
2. 「Sign-in method」タブ →「Google」を選択 →「有効にする」
3. プロジェクトのサポートメールを選択して保存

> Google サインインを推奨します。メール／パスワードだとパスワード再設定
> フローまで作り込む必要があり、1人で使うには過剰です。

---

## 5. ウェブアプリを登録して設定値を取得する

1. Firebase コンソール →「プロジェクトの概要」の歯車 →「プロジェクトの設定」
2. 「マイアプリ」→ ウェブアイコン `</>` を選択
3. アプリのニックネーム（例: `saa-c03-web`）を入力。Hosting のチェックは不要
4. 表示される `firebaseConfig` の値を控える

```js
const firebaseConfig = {
  apiKey: "AIza...",              // ← 控える
  authDomain: "xxx.firebaseapp.com",  // ← 控える
  projectId: "xxx",               // ← 控える
  storageBucket: "...",
  messagingSenderId: "...",
  appId: "1:...:web:..."          // ← 控える
};
```

> この `apiKey` は**秘密情報ではありません**。クライアントに埋め込む前提の
> 識別子で、アクセス制御は Firestore ルールと Authentication が行います。
> （Gemini の API キーとは性質がまったく違うので混同しないでください）

---

## 6. Gemini API キーを取得する（未取得の場合）

1. https://aistudio.google.com/apikey を開く
2. 「Create API key」→ 上記の Firebase プロジェクトを選択
3. 発行されたキーを控える

> こちらは**秘密情報です**。`.env` と Secret Manager にのみ置き、
> クライアントには絶対に埋め込みません。

---

## 7. Firebase CLI を導入してログインする

```powershell
npm install -g firebase-tools

firebase login
# → ブラウザが開くので Google アカウントで承認

cd C:\Users\mk54402\SAA-C03
firebase use --add
# → 手順1のプロジェクトを選択
# → エイリアスを聞かれたら "default" と入力
```

`firebase use --add` が成功すると `.firebaserc` が生成されます。

### 確認

```powershell
firebase projects:list     # プロジェクトが見えること
firebase use               # default が選択されていること
```

---

## 8. ローカルの .env を更新する

```
OPENROUTER_API_KEY=sk-or-v1-...        # 持っていれば
OPENROUTER_MODEL=google/gemma-4-31b-it:free
GEMINI_API_KEY=AIza...                 # 手順6のキー
```

### 動作確認

```powershell
npm run dev
```

画面の「AI設定」から疎通確認するか、別のターミナルで:

```powershell
Invoke-WebRequest http://localhost:3000/api/checkAiStatus -Method POST `
  -ContentType "application/json" -Body '{}' -UseBasicParsing | Select-Object -ExpandProperty Content
```

**ここで実際にどのモデルが応答するかを確認してください。**
コード中のモデル名（`gemini-2.0-flash` 系 / `gemini-3.6-flash`）が
現在も有効かは、実際に叩かないと分かりません。

---

## 9. 既存データを実埋め込みに揃える（推奨）

現在のローカルデータ8件はすべて `embeddingKind` 未設定（= ダミー埋め込み）です。
このままクラウドへ移すと、クラウド側で生成される実埋め込みのドキュメントとは
**永久に比較されません**（意図した安全策です。詳細は CLAUDE.md #4）。

```powershell
npm run reembed -- --dry    # 対象を確認
npm run reembed             # 実行（.reembed-backup を自動取得）
```

---

## 10. Secret を設定する（M1 の実装後）

Functions から AI API を呼ぶためのキーを Secret Manager に登録します。
**実装が入ってから実行してください**（先に設定しても害はありません）。

```powershell
firebase functions:secrets:set GEMINI_API_KEY
firebase functions:secrets:set OPENROUTER_API_KEY
```

また CORS 許可オリジンの設定が必要です。未設定だとクロスオリジン呼び出しが
**すべて拒否されます**（`functions/src/auth.ts` の `allowedOrigins()`）。

```powershell
# Hosting を使う場合の例
firebase functions:config:set   # ← v2 では非推奨。環境変数で設定します
```

M1 の実装時に `firebase.json` / Functions 定義側で
`ALLOWED_ORIGINS=https://<project-id>.web.app,http://localhost:3000`
を設定します。

---

## 完了チェックリスト

- [ ] Firebase プロジェクト作成、**プロジェクト ID を控えた**
- [ ] Blaze プランにアップグレード
- [ ] **予算アラートを設定した**
- [ ] Firestore を `asia-northeast1` で作成
- [ ] Authentication で Google サインインを有効化
- [ ] ウェブアプリを登録、**firebaseConfig の4項目を控えた**
- [ ] Gemini API キーを取得
- [ ] `firebase login` と `firebase use --add`（`.firebaserc` が生成された）
- [ ] `.env` を更新し、`checkAiStatus` で**実際に応答するモデルを確認した**
- [ ] `npm run reembed` を実行した

---

## 私に渡していただきたい情報

M1 の実装を始めるにあたり、以下を教えてください。

| 項目 | 用途 | 秘密情報か |
|---|---|---|
| プロジェクト ID | `.firebaserc`、Functions の URL | いいえ |
| `firebaseConfig` の4項目<br>(`apiKey` / `authDomain` / `projectId` / `appId`) | クライアントの Firebase 初期化 | **いいえ**（クライアントに埋め込む前提） |
| `checkAiStatus` の結果 | 有効なモデル名の確定 | いいえ |

**Gemini / OpenRouter の API キーは渡さないでください。** `.env` と
Secret Manager にだけ置き、私はコードからは環境変数として参照するだけです。
