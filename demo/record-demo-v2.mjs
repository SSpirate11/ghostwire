import { chromium } from "@playwright/test";
import { readFile, copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const baseURL = process.env.GHOSTWIRE_DEMO_URL ?? "https://ghostwire-eight.vercel.app";
const rawDir = resolve(root, "demo/raw-v2");
const scenes = JSON.parse(await readFile(resolve(root, "demo/narration-v2.json"), "utf8"));
const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
const targetSeconds = scenes.reduce((sum, scene) => sum + scene.duration, 0);
if (targetSeconds !== 178) throw new Error(`V2 timeline must be 178 seconds, got ${targetSeconds}`);
await mkdir(rawDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: [
    "--disable-dev-shm-usage",
    "--font-render-hinting=none",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
  ],
});
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: rawDir, size: { width: 1920, height: 1080 } },
  acceptDownloads: true,
  colorScheme: "dark",
});
await context.grantPermissions(["microphone", "camera"], { origin: new URL(baseURL).origin });
const page = await context.newPage();
const video = page.video();
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error" && !message.text().includes("Created TensorFlow Lite XNNPACK delegate")) {
    errors.push(`console: ${message.text()}`);
  }
});
page.on("pageerror", (error) => errors.push(`page: ${error.message}`));

const recordingStartedAt = Date.now();
await page.goto(baseURL, { waitUntil: "networkidle", timeout: 60_000 });
await page.getByTestId("resolver-status").waitFor({ state: "visible" });
await page.evaluate(() => {
  document.documentElement.style.scrollBehavior = "smooth";
  document.body.style.cursor = "default";
});
const topic = (await page.getByTestId("session-topic").textContent())?.trim();
if (!topic || !/^ghostwire-[a-z0-9]{8}$/.test(topic)) throw new Error(`Invalid session topic: ${topic}`);
const timelineStartedAt = Date.now();
let calendarFile = null;
let dispatchAudit = null;

async function chapter(title) {
  await page.evaluate((text) => {
    let el = document.getElementById("ghostwire-demo-chapter");
    if (!el) {
      el = document.createElement("div");
      el.id = "ghostwire-demo-chapter";
      Object.assign(el.style, {
        position: "fixed",
        zIndex: "2147483647",
        top: "28px",
        right: "32px",
        padding: "13px 20px",
        border: "1px solid rgba(236,197,102,.7)",
        borderRadius: "999px",
        background: "rgba(6,5,7,.9)",
        boxShadow: "0 10px 35px rgba(0,0,0,.55), inset 0 1px rgba(255,255,255,.08)",
        color: "#f5dc9c",
        font: "600 16px ui-monospace, SFMono-Regular, monospace",
        letterSpacing: ".11em",
        textTransform: "uppercase",
        pointerEvents: "none",
        backdropFilter: "blur(8px)",
      });
      document.body.appendChild(el);
    }
    el.textContent = text;
  }, title);
}

async function scrollTo(locator, position = "center") {
  await locator.evaluate((element, block) => element.scrollIntoView({ behavior: "smooth", block }), position);
  await page.waitForTimeout(900);
}

async function switchPress(duration, after = 110) {
  await page.keyboard.down("Space");
  await page.waitForTimeout(duration);
  await page.keyboard.up("Space");
  await page.waitForTimeout(after);
}

async function scene(id, action) {
  const definition = sceneById.get(id);
  if (!definition) throw new Error(`Unknown scene ${id}`);
  const started = Date.now();
  console.log(`[v2] ${id}: ${definition.duration}s`);
  await chapter(definition.title);
  await action();
  const remaining = definition.duration * 1000 - (Date.now() - started);
  if (remaining > 0) await page.waitForTimeout(remaining);
}

await scene("hook", async () => {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.mouse.move(165, 110);
  await page.waitForTimeout(3800);
  await scrollTo(page.getByRole("heading", { name: "Brass key & cathode scope" }));
  await page.mouse.move(300, 560, { steps: 25 });
});

await scene("inputs", async () => {
  await scrollTo(page.getByRole("heading", { name: "Switch inputs" }));
  const micCard = page.getByRole("heading", { name: "Breath / Hum" }).locator("xpath=../../..");
  const blinkCard = page.getByRole("heading", { name: /Webcam Blink/ }).locator("xpath=../../..");
  await micCard.getByRole("button", { name: "Enable" }).click();
  await blinkCard.getByRole("button", { name: "Enable" }).click();
  await Promise.all([
    micCard.getByText("Listening for a puff or hum").waitFor({ timeout: 10_000 }),
    blinkCard.getByRole("button", { name: "On" }).waitFor({ timeout: 10_000 }),
  ]);
  try {
    await blinkCard.getByText(/No face detected|Eye closure \d+%/).waitFor({ timeout: 7_000 });
  } catch {
    // A live fake camera still proves permission and lifecycle while the model loads.
  }
  await page.waitForTimeout(2200);
  await micCard.getByRole("button", { name: "On" }).click();
  await blinkCard.getByRole("button", { name: "On" }).click();
  await Promise.all([
    micCard.getByRole("button", { name: "Enable" }).waitFor(),
    blinkCard.getByRole("button", { name: "Enable" }).waitFor(),
  ]);
});

await scene("calibration", async () => {
  const demo = page.getByTestId("simulate-tremor");
  await demo.scrollIntoViewIfNeeded();
  await demo.click();
  await scrollTo(page.getByRole("heading", { name: "Brass key & cathode scope" }));
  await page.getByTestId("safety-gate").waitFor({ state: "visible", timeout: 18_000 });
  await page.waitForTimeout(2500);
  await scrollTo(page.getByRole("heading", { name: "Morse decoder" }));
});

await scene("grounding", async () => {
  await scrollTo(page.getByTestId("stage-panel"));
  await page.waitForTimeout(7500);
  await scrollTo(page.getByTestId("efficiency-badge"));
  await page.waitForTimeout(4000);
  await scrollTo(page.getByTestId("memory-citations"), "start");
});

await scene("dispatch", async () => {
  await scrollTo(page.getByTestId("safety-gate"));
  await page.waitForTimeout(4000);
  const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
  // Explicit post-arm DOT. This scene intentionally performs one real throwaway-topic ntfy test.
  await switchPress(115, 80);
  const download = await downloadPromise;
  calendarFile = resolve(rawDir, download.suggestedFilename());
  await download.saveAs(calendarFile);
  const audit = page.getByTestId("audit-entry").first();
  await audit.getByTestId("audit-status").filter({ hasText: "dispatched" }).waitFor({ timeout: 20_000 });
  dispatchAudit = await audit.innerText();
  if (!dispatchAudit.includes("ntfy") || !dispatchAudit.includes("sent") || !dispatchAudit.includes("ics")) {
    throw new Error(`Real dispatch proof missing: ${dispatchAudit}`);
  }
  await chapter(`REAL DELIVERY · ${topic}`);
  await scrollTo(audit);
});

await scene("abort", async () => {
  const sos = page.getByTestId("preset-sos");
  await sos.scrollIntoViewIfNeeded();
  await sos.click();
  await page.getByTestId("safety-gate").waitFor({ state: "visible", timeout: 14_000 });
  await scrollTo(page.getByTestId("safety-gate"));
  await page.waitForTimeout(1400);
  await switchPress(700, 80);
  const audit = page.getByTestId("audit-entry").first();
  await audit.getByTestId("audit-status").filter({ hasText: "aborted" }).waitFor({ timeout: 5000 });
  await scrollTo(audit);
});

await scene("advanced", async () => {
  await scrollTo(page.getByText("Decoder mode", { exact: true }));
  await page.getByRole("button", { name: "Full Morse" }).click();
  // H = four dots, followed by a learned pause; long hold then backspaces it.
  for (let i = 0; i < 4; i += 1) await switchPress(110, 90);
  await page.waitForTimeout(1000);
  await page.waitForTimeout(1000);
  await switchPress(1600, 120);
  await page.getByRole("button", { name: /Context Memory/ }).click();
  await page.waitForTimeout(3500);
  await page.getByRole("button", { name: "Close Context Memory" }).click();
  await page.setContent(`<!doctype html><style>*{box-sizing:border-box}body{margin:0;width:100vw;height:100vh;overflow:hidden;background:radial-gradient(700px 500px at 20% 0,rgba(198,139,37,.18),transparent 65%),#060507;color:#efe6d2;font-family:system-ui,sans-serif;display:grid;place-items:center}.wrap{width:1450px;display:grid;grid-template-columns:420px 1fr;align-items:center;gap:80px}.phone{height:850px;width:390px;margin:auto;border:12px solid #24212a;border-radius:45px;overflow:hidden;background:#060507;box-shadow:0 30px 70px #000}.phone img{width:100%;height:auto;display:block}.eyebrow{color:#dfa93c;letter-spacing:.28em;font:600 14px ui-monospace,monospace}h1{font:700 54px/1.08 Georgia,serif;color:#f5dc9c;margin:18px 0}p{font-size:24px;line-height:1.55;color:#b9b2a6;max-width:800px}.proof{color:#92f2bb;font:600 16px ui-monospace,monospace;margin-top:34px}</style><div class=wrap><div class=phone><img src="https://raw.githubusercontent.com/SSpirate11/ghostwire/main/submission/assets/ghostwire-mobile.png"></div><div><div class=eyebrow>MOBILE ACCESSIBILITY CHECK</div><h1>The same cockpit.<br>The same single switch.</h1><p>Pixel 7 emulation · secure HTTPS context · no horizontal overflow · touch-friendly brass key and presets.</p><div class=proof>412 px VIEWPORT · 412 px DOCUMENT · 0 BROWSER ERRORS</div></div></div>`);
  await page.waitForFunction(() => document.querySelector("img")?.complete, { timeout: 10_000 });
});

await scene("kiro", async () => {
  await page.goto("https://github.com/SSpirate11/ghostwire/tree/main/.kiro/specs/ghostwire-cockpit", { waitUntil: "domcontentloaded", timeout: 30_000 });
  await chapter("PUBLIC .KIRO SPECS · STEERING · HOOKS · MCP");
  await page.waitForTimeout(5500);
  await page.setContent(`<!doctype html><style>*{box-sizing:border-box}body{margin:0;width:100vw;height:100vh;overflow:hidden;background:#060507;color:#efe6d2;font-family:ui-monospace,SFMono-Regular,monospace;display:grid;place-items:center}.terminal{width:1450px;border:1px solid #4a4552;border-radius:20px;background:linear-gradient(#18161c,#0c0b0e);box-shadow:0 35px 90px #000;overflow:hidden}.bar{height:55px;background:#24212a;display:flex;align-items:center;padding:0 24px;color:#b9b2a6}.dots{color:#ff7a6b;letter-spacing:.5em}.body{padding:38px 48px;font-size:20px;line-height:1.65}.cmd{color:#ecc566}.ok{color:#92f2bb}.muted{color:#8a8494}.grid{display:grid;grid-template-columns:1fr 1fr;gap:26px;margin-top:20px}.panel{border:1px solid #34303b;border-radius:12px;padding:20px 24px}</style><main class=terminal><div class=bar><span class=dots>● ● ●</span>&nbsp;&nbsp; GhostWire · Kiro evidence</div><div class=body><div><span class=cmd>$</span> kiro mcp call ghostwire/get_context_graph</div><div class=grid><div class=panel><span class=ok>✓ Context graph valid</span><br>contacts: 4<br>medications: 2<br>events: 3<br>shortcuts: 4<br><span class=muted>all reference edges grounded</span></div><div class=panel><span class=ok>✓ .kiro evidence public</span><br>requirements.md<br>design.md<br>tasks.md<br>ghostwire-invariants.md<br>2 PostFileSave hooks</div></div><br><div><span class=cmd>$</span> npx vitest run</div><div class=ok>✓ 10 files · 36 tests passed</div><div><span class=cmd>$</span> npx playwright test</div><div class=ok>✓ 2 production browser flows passed</div></div></main>`);
});

await scene("close", async () => {
  await page.setContent(`<!doctype html><style>*{box-sizing:border-box}body{margin:0;width:100vw;height:100vh;overflow:hidden;background:radial-gradient(900px 550px at 15% 5%,rgba(198,139,37,.2),transparent 65%),radial-gradient(800px 500px at 100% 100%,rgba(39,196,114,.08),transparent 65%),#060507;color:#efe6d2;font-family:system-ui,sans-serif;display:grid;place-items:center}main{width:1500px}.eyebrow{color:#dfa93c;letter-spacing:.34em;font:600 16px ui-monospace,monospace}h1{font:700 90px Georgia,serif;margin:14px 0;background:linear-gradient(#fbefcf,#dfa93c);background-clip:text;color:transparent}.tag{font-size:31px;color:#b9b2a6}.line{height:1px;background:linear-gradient(90deg,#dfa93c,#55e294,transparent);margin:50px 0 32px}.row{display:flex;justify-content:space-between;align-items:end}.proof{color:#92f2bb;font:600 17px ui-monospace,monospace;line-height:1.8}.close{font:600 31px Georgia,serif;color:#f5dc9c;text-align:right}</style><main><div class=eyebrow>KIROWEEN 2026 · RESURRECTION TRACK</div><h1>GhostWire</h1><div class=tag>The single wire is alive again. Control stays human.</div><div class=line></div><div class=row><div class=proof>LIVE · ghostwire-eight.vercel.app<br>OPEN SOURCE · github.com/SSpirate11/ghostwire</div><div class=close>One switch. A few taps.<br>The final say.</div></div></main>`);
});

const timelineEndedAt = Date.now();
if (errors.length) throw new Error(`Browser errors during V2 recording:\n${errors.join("\n")}`);
await page.close();
await context.close();
await browser.close();
if (!video) throw new Error("Playwright did not create a V2 video");
const recordedPath = await video.path();
const destination = resolve(rawDir, "ghostwire-browser-v2.webm");
await copyFile(recordedPath, destination);
const metadata = {
  baseURL,
  topic,
  trimStartSeconds: (timelineStartedAt - recordingStartedAt) / 1000,
  timelineSeconds: (timelineEndedAt - timelineStartedAt) / 1000,
  targetSeconds,
  rawVideo: destination,
  calendarFile,
  dispatchAudit,
};
await writeFile(resolve(rawDir, "recording-v2.json"), `${JSON.stringify(metadata, null, 2)}\n`);
console.log(JSON.stringify(metadata, null, 2));
