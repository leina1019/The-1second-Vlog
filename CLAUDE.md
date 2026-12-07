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
- 既知のバグを E2E で記録するときは「【既知のバグ】」と付けて `test.fail()` にする（直すと「予期せず成功」で落ちるので、そこで外す）

## 書き出しの仕組み（`src/lib/exportVideo.ts`）

- クリップごとに「Canvas でフレーム描画 → JPEG → ffmpeg で生の H.264 にエンコード → JPEG 削除」。メモリに載るのは常に1クリップ分
- 元動画は WORKERFS でマウントして読む（ffmpeg のメモリにコピーしない）
- 映像（H.264 Annex B）と音声（PCM s16le）はクリップごとに取り出し、JS でバイト列のまま連結してから最後に mp4 にまとめる
  - ffmpeg.wasm の concat デマクサ（`-f concat`）は使わない。20クリップ程度でタブがクラッシュした
- フレーム数・音声サンプル数は累積時間から計算しているので、クリップが増えても長さ・音ズレが積み重ならない

## 今後の課題

- 実機（iPhone Safari / Android Chrome）での確認がまだ。特に動画の読み込み（`loadeddata` が来るか）とメモリ
- 書き出しは 60fps。この環境で 20クリップ（17秒）に約1分かかる。スマホでは数倍かかる見込み（30fps にすれば約半分）
- プレビューは無音（`muted`）。書き出した動画には音が入る
- 出力は 16:9 横長固定。縦動画は上下が切れる（縦 9:16 出力を足すかは仕様判断）
