# The 1s Vlog.

複数の動画を1秒ずつ切り取って繋げる、ミニマルなVlog作成Webアプリ。
動画の処理はすべてブラウザ内（Canvas + ffmpeg.wasm）で行い、サーバーには何もアップロードしない。

## 必要なもの

- Node.js 22.12 以上
- E2E テストを動かす場合のみ: `ffmpeg`（テスト用動画の生成に使う）

## 使い方

```bash
npm install
npm run dev        # http://localhost:3000
```

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバー（ポート 3000） |
| `npm run build` | 本番ビルド（`dist/`） |
| `npm run preview` | 本番ビルドの確認（ポート 4173） |
| `npm run typecheck` | 型チェック（strict） |
| `npm run lint` | ESLint |
| `npm run check` | 型チェック + lint + ビルドをまとめて実行 |
| `npm run test:e2e` | Playwright の E2E テスト（ビルドして preview に対して実行） |
| `npm run fixtures` | E2E 用のテスト動画を `e2e/fixtures/` に生成 |

初めて E2E テストを動かすときは `npx playwright install chromium` でブラウザを入れる。

## デプロイ

Vercel にそのままデプロイできる（`vercel.json` で COOP/COEP ヘッダーを付与）。
ffmpeg のコア（約32MB の wasm）は `@ffmpeg/core` からビルドに同梱されるため、外部 CDN には依存しない。

## 構成

```
src/
  App.tsx                    画面全体・クリップの状態管理
  components/VideoPreview.tsx プレビュー再生と動画の書き出し（ffmpeg.wasm）
  components/ClipTimeline.tsx クリップ一覧（ドラッグで並べ替え）
  components/ClipItem.tsx     各クリップ（サムネイル・開始位置スライダー）
  components/VideoUploader.tsx 動画の追加
  types.ts                   型定義・タイトルスタイル一覧
e2e/                         Playwright の E2E テスト
scripts/make-fixtures.mjs    テスト用動画の生成
```
