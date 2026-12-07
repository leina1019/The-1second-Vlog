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
  // TODO: 読み込み中（Preparing Media）は作成ボタンを押しても無反応になるバグがある。直したらこの待機は不要
  await expect(page.getByText("Preparing Media")).toBeHidden({ timeout: 15_000 });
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

  test("【既知のバグ】壊れたファイルが混ざっていても、正常な動画は追加される", async ({ page }) => {
    test.fail(true, "現状は読めないファイルがあるとアップロード全体が止まる");
    await page.goto("/");
    await page.locator('input[type="file"]').setInputFiles([fixture("broken.mp4"), fixture("landscape_audio.webm")]);
    await expect(page.getByRole("heading", { name: /Clips/ })).toContainText("(1)", { timeout: 5_000 });
  });
});

test.describe("書き出し", () => {
  test("動画を作成して mp4 を保存できる", async ({ page }, testInfo) => {
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm"]);
    await page.getByRole("button", { name: "動画を作成する" }).click();
    const saveButton = page.getByRole("button", { name: "動画を保存する" });
    await expect(saveButton).toBeVisible({ timeout: 90_000 });

    const downloadPromise = page.waitForEvent("download");
    await saveButton.click();
    const file = testInfo.outputPath("out.mp4");
    await (await downloadPromise).saveAs(file);

    const duration = probeDuration(file);
    if (duration !== null) expect(duration).toBeCloseTo(2.0, 1);
  });

  test("【既知のバグ】1秒未満の動画を含めても、書き出しの長さがプレビューと一致する", async ({ page }, testInfo) => {
    test.fail(true, "現状は音声の長さに合わせて映像が切り詰められる（-shortest）");
    test.skip(!hasFfprobe(), "ffprobe が必要");
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm", "short_0.5s.webm"]);
    await expect(page.getByText("3.0s", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "動画を作成する" }).click();
    const saveButton = page.getByRole("button", { name: "動画を保存する" });
    await expect(saveButton).toBeVisible({ timeout: 90_000 });
    const downloadPromise = page.waitForEvent("download");
    await saveButton.click();
    const file = testInfo.outputPath("out.mp4");
    await (await downloadPromise).saveAs(file);
    expect(probeDuration(file)).toBeCloseTo(3.0, 1);
  });
});

test.describe("プレビュー再生", () => {
  test("【既知のバグ】シークした位置から再生が始まる", async ({ page }) => {
    test.fail(true, "現状は再生ボタンを押すと常に0秒から始まる");
    await page.goto("/");
    await upload(page, ["landscape_audio.webm", "portrait_noaudio.webm", "landscape_audio.webm"]);
    await expect(page.getByText("3.0s", { exact: true })).toBeVisible();
    const seek = page.locator('input[type="range"]').first();
    await seek.fill("2");
    await page.locator("button.w-12.h-12").click();
    await page.waitForTimeout(300);
    const shown = parseFloat((await page.locator(".font-mono span").first().textContent()) ?? "0");
    expect(shown).toBeGreaterThanOrEqual(2);
  });
});

function hasFfprobe() {
  return spawnSync("ffprobe", ["-version"]).status === 0;
}

function probeDuration(file: string): number | null {
  if (!hasFfprobe()) return null;
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  return r.status === 0 ? parseFloat(r.stdout) : null;
}
