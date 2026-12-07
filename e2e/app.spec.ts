import { expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import path from "node:path";

const fixture = (name: string) => path.resolve(import.meta.dirname, "fixtures", name);

/** ページ上の未処理エラーを集める */
function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function upload(page: Page, names: string[]) {
  await page.locator('input[type="file"]').setInputFiles(names.map(fixture));
  await expect(page.getByRole("heading", { name: /Clips/ })).toContainText(`(${names.length})`);
  // 読み込みが終わるまでは作成ボタンが押せない
  await expect(page.getByRole("button", { name: "動画を作成する" })).toBeEnabled({ timeout: 15_000 });
}

async function exportAndDownload(page: Page, file: string) {
  await page.getByRole("button", { name: "動画を作成する" }).click();
  const saveButton = page.getByRole("button", { name: "動画を保存する" });
  await expect(saveButton).toBeVisible({ timeout: 90_000 });
  const downloadPromise = page.waitForEvent("download");
  await saveButton.click();
  await (await downloadPromise).saveAs(file);
}

test.describe("初期表示", () => {
  test("エラーなく表示され、クリップ0件の状態になる", async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto("/");
    await expect(page.locator("header h1")).toContainText("The 1s Vlog");
    await expect(page.getByRole("heading", { name: /Clips/ })).toContainText("(0)");
    await expect(page.getByText("クリップがありません")).toBeVisible();
    await expect(page.getByRole("button", { name: "動画を作成する" })).toBeDisabled();
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test("タイトル設定でスタイルを切り替えられる", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Title Settings/ }).click();
    await page.getByPlaceholder("Vlogのタイトルを入力...").fill("My Vlog Test");
    for (const label of ["None", "Simple", "Minimal", "Camcorder", "Cinematic", "Magazine"]) {
      await expect(page.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    await page.getByRole("button", { name: "Cinematic", exact: true }).click();
    await expect(page.getByRole("button", { name: /Title Settings/ })).toContainText("My Vlog Test");
  });
});

test.describe("クリップの追加", () => {
  test("複数の動画を追加すると、件数と合計秒数が表示される", async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm"]);
    await expect(page.getByRole("heading", { name: /Clips/ })).toContainText("(2)");
    await expect(page.getByText("2.0s", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "動画を作成する" })).toBeEnabled();
    expect(errors).toEqual([]);
  });

  test("壊れたファイルが混ざっていても、正常な動画は追加され、エラーが表示される", async ({ page }) => {
    await page.goto("/");
    await page.locator('input[type="file"]').setInputFiles([fixture("broken.mp4"), fixture("landscape_audio.webm")]);
    await expect(page.getByRole("heading", { name: /Clips/ })).toContainText("(1)", { timeout: 15_000 });
    await expect(page.getByRole("alert")).toContainText("broken.mp4");
  });

  test("1秒未満の動画は、その長さだけ使われる", async ({ page }) => {
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "short_0.5s.webm"]);
    await expect(page.getByText("1.5s", { exact: true })).toBeVisible();
  });

  test("クリップを削除すると件数と合計秒数が減る", async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm"]);
    await page.locator("button:has(svg.lucide-trash-2)").first().click();
    await expect(page.getByRole("heading", { name: /Clips/ })).toContainText("(1)");
    await expect(page.getByText("1.0s", { exact: true })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe("書き出し", () => {
  test("動画を作成して mp4 を保存できる（映像・音声ともプレビューと同じ長さ）", async ({ page }, testInfo) => {
    test.skip(!hasFfprobe(), "ffprobe が必要");
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm", "short_0.5s.webm"]);
    await expect(page.getByText("2.5s", { exact: true })).toBeVisible();
    const file = testInfo.outputPath("out.mp4");
    await exportAndDownload(page, file);

    const streams = probeStreams(file);
    expect(streams.video).toBeCloseTo(2.5, 1);
    expect(streams.audio).toBeCloseTo(2.5, 1);
  });

  test("クリップが多くても（12本）クラッシュせずに書き出せる", async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    test.skip(!hasFfprobe(), "ffprobe が必要");
    await page.goto("/");
    const names = Array.from({ length: 12 }, (_, i) => (i % 2 === 0 ? "landscape_audio.webm" : "portrait_noaudio.webm"));
    await upload(page, names);
    const file = testInfo.outputPath("out.mp4");
    await page.getByRole("button", { name: "動画を作成する" }).click();
    const saveButton = page.getByRole("button", { name: "動画を保存する" });
    await expect(saveButton).toBeVisible({ timeout: 200_000 });
    const downloadPromise = page.waitForEvent("download");
    await saveButton.click();
    await (await downloadPromise).saveAs(file);
    const streams = probeStreams(file);
    expect(streams.video).toBeCloseTo(12, 1);
    expect(streams.audio).toBeCloseTo(12, 1);
  });

  test("書き出し後にクリップを変えると、保存ボタンが作成ボタンに戻る", async ({ page }) => {
    await page.goto("/");
    await upload(page, ["landscape_audio.webm"]);
    await page.getByRole("button", { name: "動画を作成する" }).click();
    await expect(page.getByRole("button", { name: "動画を保存する" })).toBeVisible({ timeout: 90_000 });
    await page.locator('input[type="file"]').setInputFiles([fixture("portrait_noaudio.webm")]);
    await expect(page.getByRole("heading", { name: /Clips/ })).toContainText("(2)");
    await expect(page.getByRole("button", { name: "動画を作成する" })).toBeVisible();
  });
});

test.describe("プレビュー再生", () => {
  test("シークした位置から再生が始まる", async ({ page }) => {
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm", "landscape_audio.webm"]);
    await expect(page.getByText("3.0s", { exact: true })).toBeVisible();
    const seek = page.locator('input[type="range"]').first();
    await seek.fill("2");
    await page.getByRole("button", { name: "再生", exact: true }).click();
    await page.waitForTimeout(300);
    const shown = parseFloat((await page.locator(".font-mono span").first().textContent()) ?? "0");
    expect(shown).toBeGreaterThanOrEqual(2);
  });
});

function hasFfprobe() {
  return spawnSync("ffprobe", ["-version"]).status === 0;
}

/** 映像・音声ストリームそれぞれの長さ（秒） */
function probeStreams(file: string): { video: number; audio: number } {
  const r = spawnSync(
    "ffprobe",
    ["-v", "error", "-show_entries", "stream=codec_type,duration", "-of", "csv=p=0", file],
    { encoding: "utf8" },
  );
  const result = { video: NaN, audio: NaN };
  for (const line of r.stdout.trim().split("\n")) {
    const [type, duration] = line.split(",");
    if (type === "video" || type === "audio") result[type] = parseFloat(duration);
  }
  return result;
}
