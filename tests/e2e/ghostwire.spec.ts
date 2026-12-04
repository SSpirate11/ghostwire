import { expect, test, type Page } from "@playwright/test";

async function switchPress(page: Page, durationMs: number, afterMs = 100): Promise<void> {
  await page.keyboard.down("Space");
  await page.waitForTimeout(durationMs);
  await page.keyboard.up("Space");
  // Includes the normalizer's 35ms release-debounce window.
  await page.waitForTimeout(afterMs);
}

async function tapCode(page: Page, code: string): Promise<void> {
  for (const symbol of code) await switchPress(page, symbol === "." ? 100 : 350, 100);
}

test("timed Spacebar Morse reaches Safety Gate and dispatched audit", async ({ page }) => {
  await page.goto("/");

  // Zero-env boot: a random per-session topic is visible and the deterministic resolver is active.
  await expect(page.getByTestId("resolver-status")).toContainText("local");
  const topic = page.getByTestId("session-topic");
  await expect(topic).toHaveText(/^ghostwire-[a-z0-9]{8}$/);
  await expect(page.getByRole("link", { name: /Open Live Receiver/ })).toHaveAttribute("href", "https://ntfy.sh/app");

  // 1. Calibrate with the required short, long, short pattern.
  await switchPress(page, 100, 140);
  await switchPress(page, 650, 140);
  await switchPress(page, 110, 140);
  await expect(page.getByRole("heading", { name: "Tap a shorthand" })).toBeVisible();

  // 2. Tap S (...), pause to commit the letter, then R (.-.).
  await tapCode(page, "...");
  await page.waitForTimeout(650);
  await expect(page.getByTestId("decoded-text")).toContainText("S");
  await tapCode(page, ".-.");

  // The unique S R shortcut resolves; no preset or simulation is used.
  await expect(page.getByTestId("safety-gate")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("draft-message")).toContainText("Sarah");
  await expect(page.getByTestId("memory-citations")).toContainText("event-dentist");
  await expect(page.getByTestId("efficiency-badge")).toContainText("6 taps");

  // 3. Wait until the anti-carryover delay has armed the gate, then confirm with one DOT.
  await page.waitForTimeout(500);
  const downloadPromise = page.waitForEvent("download");
  await switchPress(page, 100, 120);
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/\.ics$/);

  const entry = page.getByTestId("audit-entry").first();
  await expect(entry.getByTestId("audit-status")).toHaveText("dispatched", { timeout: 10_000 });
  await expect(entry).toContainText("ntfy");
  await expect(entry).toContainText("dry-run");
  await expect(page.getByRole("heading", { name: "Dispatch complete" })).toBeVisible();
});

test("one-click tremor simulation stops at the Safety Gate until an explicit dash aborts", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("simulate-tremor").click();
  await expect(page.getByTestId("safety-gate")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("efficiency-badge")).toContainText("6 taps");
  await expect(page.getByTestId("audit-feed")).toContainText("Confirmed and aborted intents appear here");
  await expect(page.getByTestId("simulate-tremor")).toBeDisabled();

  // No simulation or timeout confirms. A new deliberate dash aborts every planned output.
  await page.waitForTimeout(500);
  await switchPress(page, 700, 120);
  const entry = page.getByTestId("audit-entry").first();
  await expect(entry.getByTestId("audit-status")).toHaveText("aborted");
  await expect(entry).toContainText("ntfy");
  await expect(entry).toContainText("ics");
  await expect(entry).toContainText("skipped");
  await expect(page.getByRole("heading", { name: "Dispatch aborted" })).toBeVisible();
});
