# CLAUDE.md

The 1s Vlog. — 複数の動画を1秒ずつ切り出して繋げ、1本の mp4 にするブラウザ完結型の Web アプリ。
ユーザーは主にスマホ（iPhone / Android）から使う想定。会話・コメント・UI 文言は日本語。

## スタック

- React 19 + TypeScript（strict）+ Vite 8 + Tailwind CSS v4
- 動画処理: Canvas 2D でフレームを描画 → ffmpeg.wasm（`@ffmpeg/ffmpeg` + 自前配信の `@ffmpeg/core`、シングルスレッド版）で mp4 にエンコード
- 並べ替え: dnd-kit / アニメーション: motion / アイコン: lucide-react
- デプロイ: Vercel（`vercel.json`）

## コマンド

- `npm run check` — 型チェック + lint + ビルド。コードを変えたら必ず通す
- `npm run test:e2e` — Playwright（本番ビルドを `vite preview` で起動して実行。ffmpeg が必要）
- `npm run dev` — 開発サーバー（:3000）

## 注意点

- `@ffmpeg/ffmpeg` と `@ffmpeg/util` は `vite.config.ts` の `optimizeDeps.exclude` から外さないこと（外すと dev で Worker が起動せず書き出しが止まる）
- ffmpeg のコアは `@ffmpeg/core?url` / `@ffmpeg/core/wasm?url` で読み込む。CDN（unpkg 等）に戻さない
- COOP/COEP ヘッダーは `vite.config.ts` と `vercel.json` の両方で設定している。変えるときは両方そろえる
- Playwright 付属の Chromium は H.264 を再生できないので、E2E の動画は WebM（`scripts/make-fixtures.mjs` で生成）
- E2E で「【既知のバグ】」と付いたテストは `test.fail()` で、バグを直すと「予期せず成功」で落ちる。直したら `test.fail()` を外す
- `eslint.config.js` で一部の react-hooks ルールを一時的に warn にしている。プレビュー/書き出し処理を直したら error に戻す

## 既知のバグ（未修正・優先順）

1. 読めない動画が1つあるとアップロード全体が止まる（`App.tsx` の duration 取得に onerror がない）
2. 1秒未満の動画を含むと書き出しがプレビューより短くなる。クリップ数が増えると音ズレも蓄積（AAC を `-c copy` で連結 + `-shortest`）
3. 元動画をまるごと ffmpeg のメモリに書き込み、最後まで消さない → 長い動画・iPhone でメモリ不足の恐れ。エラー時もフレーム画像が残る
4. `VideoPreview` の useEffect クリーンアップが毎回すべての動画の blob URL を revoke しているのに要素を使い回している（削除したクリップの要素も残り続ける）
5. 動画の読み込み失敗時に「Preparing Media」が消えない
6. 再生が常に0秒から始まる／一時停止中のシークで1つ前のフレームが描画される
7. 共有シートをキャンセルしてもダウンロードされ「保存完了」と出る。`navigator.canShare` 未定義のブラウザで例外
8. エンコード中の進捗バーが動かない（`exportPhase` の古いクロージャ）
9. 動画の読み込み中（Preparing Media）でも「動画を作成する」ボタンが押せるが、押しても何も起きない（`handleMainAction` が `!isReady` で黙って return）
10. 縦動画のサムネイルが潰れる・スライダー操作のたびにサムネイルを作り直す
