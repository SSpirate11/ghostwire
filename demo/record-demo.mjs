import { chromium } from "@playwright/test";
import { readFile, copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const baseURL = process.env.GHOSTWIRE_DEMO_URL ?? "http://127.0.0.1:3300";
const rawDir = resolve(root, "demo/raw");
const scenes = JSON.parse(await readFile(resolve(root, "demo/narration.json"), "utf8"));
const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
await mkdir(rawDir, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ["--disable-dev-shm-usage", "--font-render-hinting=none"],
});
const context = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  recordVideo: { dir: rawDir, size: { width: 1920, height: 1080 } },
  acceptDownloads: true,
  colorScheme: "dark",
  reducedMotion: "no-preference",
});
const page = await context.newPage();
const video = page.video();
const errors = [];
page.on("console", (message) => {
  if (message.type() === "error") errors.push(`console: ${message.text()}`);
});
page.on("pageerror", (error) => errors.push(`page: ${error.message}`));
page.on("download", (download) => download.cancel().catch(() => undefined));

const recordingStartedAt = Date.now();
await page.goto(baseURL, { waitUntil: "networkidle", timeout: 60_000 });
await page.getByTestId("resolver-status").waitFor({ state: "visible" });
await page.evaluate(() => {
  document.documentElement.style.scrollBehavior = "smooth";
  document.body.style.cursor = "default";
});
const timelineStartedAt = Date.now();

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
        background: "rgba(6,5,7,.88)",
        boxShadow: "0 10px 35px rgba(0,0,0,.55), inset 0 1px rgba(255,255,255,.08)",
        color: "#f5dc9c",
        font: "600 17px ui-monospace, SFMono-Regular, monospace",
        letterSpacing: ".12em",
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
  await page.waitForTimeout(1200);
}

async function scene(id, action) {
  const definition = sceneById.get(id);
  if (!definition) throw new Error(`Unknown scene ${id}`);
  const started = Date.now();
  console.log(`[demo] ${id}: ${definition.duration}s`);
  await chapter(definition.title);
  await action();
  const remaining = definition.duration * 1000 - (Date.now() - started);
  if (remaining > 0) await page.waitForTimeout(remaining);
}

await scene("problem", async () => {
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.mouse.move(170, 115);
  await page.waitForTimeout(6000);
  await page.mouse.move(1510, 210, { steps: 30 });
});

await scene("one-wire", async () => {
  await scrollTo(page.getByRole("heading", { name: "Brass key & cathode scope" }));
  await page.mouse.move(300, 590, { steps: 30 });
  await page.waitForTimeout(6500);
  await page.mouse.move(850, 600, { steps: 35 });
  await page.waitForTimeout(5000);
  await page.mouse.move(300, 730, { steps: 20 });
});

await scene("calibration", async () => {
  const demo = page.getByTestId("simulate-tremor");
  await demo.scrollIntoViewIfNeeded();
  await demo.click();
  await scrollTo(page.getByRole("heading", { name: "Brass key & cathode scope" }));
  await page.waitForTimeout(9000);
  await page.getByTestId("safety-gate").waitFor({ state: "visible", timeout: 12_000 });
  await scrollTo(page.getByRole("heading", { name: "Morse decoder" }));
});

await scene("grounding", async () => {
  await scrollTo(page.getByTestId("stage-panel"));
  await page.waitForTimeout(9000);
  await scrollTo(page.getByTestId("efficiency-badge"));
  await page.waitForTimeout(4500);
  await scrollTo(page.getByTestId("memory-citations"), "start");
});

await scene("gate", async () => {
  await scrollTo(page.getByTestId("safety-gate"));
  await page.waitForTimeout(5500);
  // Deliberate post-arm DOT. The server is in dry-run mode; no external alert is sent.
  await page.keyboard.down("Space");
  await page.waitForTimeout(115);
  await page.keyboard.up("Space");
  const audit = page.getByTestId("audit-entry").first();
  await audit.waitFor({ state: "visible", timeout: 10_000 });
  await page.waitForTimeout(3500);
  await scrollTo(audit);
});

await scene("abort", async () => {
  const sos = page.getByTestId("preset-sos");
  await sos.scrollIntoViewIfNeeded();
  await sos.click();
  await scrollTo(page.getByRole("heading", { name: "Morse decoder" }));
  await page.getByTestId("safety-gate").waitFor({ state: "visible", timeout: 16_000 });
  await scrollTo(page.getByTestId("safety-gate"));
  await page.waitForTimeout(3000);
  // Deliberate DASH aborts. It never reaches the dispatch API.
  await page.keyboard.down("Space");
  await page.waitForTimeout(700);
  await page.keyboard.up("Space");
  await page.getByTestId("audit-entry").first().getByTestId("audit-status").filter({ hasText: "aborted" }).waitFor({ timeout: 5000 });
  await scrollTo(page.getByTestId("audit-entry").first());
});

await scene("modes", async () => {
  await scrollTo(page.getByText("Decoder mode", { exact: true }));
  await page.getByRole("button", { name: "Full Morse" }).click();
  await page.waitForTimeout(4500);
  await scrollTo(page.getByRole("heading", { name: "Switch inputs" }));
  await page.waitForTimeout(5500);
  await page.getByRole("button", { name: /Context Memory/ }).click();
  await page.waitForTimeout(6500);
  await page.getByRole("button", { name: "Close Context Memory" }).click();
});

await scene("kiro", async () => {
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box} body{margin:0;width:100vw;height:100vh;overflow:hidden;background:
    radial-gradient(900px 500px at 18% 8%,rgba(198,139,37,.19),transparent 65%),#060507;
    color:#efe6d2;font-family:system-ui,sans-serif;display:grid;place-items:center}
    main{width:1480px}.eyebrow{color:#dfa93c;letter-spacing:.35em;font:600 16px ui-monospace,monospace}
    h1{font:700 82px Georgia,serif;margin:12px 0 10px;background:linear-gradient(#fbefcf,#dfa93c);color:transparent;background-clip:text}
    .tagline{font-size:28px;color:#b9b2a6;margin-bottom:54px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
    .card{min-height:180px;padding:28px;border:1px solid rgba(223,169,60,.34);border-radius:20px;background:linear-gradient(180deg,#18161c,#0c0b0e);box-shadow:0 25px 45px rgba(0,0,0,.35)}
    .num{color:#55e294;font:600 14px ui-monospace,monospace}.card h2{font:600 25px Georgia,serif;color:#f5dc9c;margin:18px 0 10px}.card p{font-size:17px;line-height:1.5;color:#b9b2a6;margin:0}
    footer{margin-top:42px;display:flex;align-items:center;justify-content:space-between;border-top:1px solid #34303b;padding-top:25px}
    .proof{color:#92f2bb;font:600 18px ui-monospace,monospace}.close{font:600 25px Georgia,serif;color:#f5dc9c}
  </style></head><body><main>
    <div class="eyebrow">KIROWEEN 2026 · RESURRECTION TRACK</div>
    <h1>GhostWire</h1>
    <div class="tagline">The single wire is alive again. Control stays human.</div>
    <section class="grid">
      <article class="card"><div class="num">01</div><h2>Specs</h2><p>Requirements, architecture, data models and implementation tasks traced end to end.</p></article>
      <article class="card"><div class="num">02</div><h2>Steering</h2><p>Always-on accessibility, grounding and Safety Gate engineering invariants.</p></article>
      <article class="card"><div class="num">03</div><h2>Hooks</h2><p>Signal, decoder and state-machine tests run when Kiro changes core code.</p></article>
      <article class="card"><div class="num">04</div><h2>MCP</h2><p>A custom context graph plus deterministic tremor generation over stdio.</p></article>
    </section>
    <footer><div class="proof">36 UNIT TESTS · 2 E2E FLOWS · ZERO PAID KEYS</div><div class="close">One switch. A few taps. The final say.</div></footer>
  </main></body></html>`);
});

const timelineEndedAt = Date.now();
if (errors.length) throw new Error(`Browser errors during recording:\n${errors.join("\n")}`);
await page.close();
await context.close();
await browser.close();
if (!video) throw new Error("Playwright did not create a video");
const recordedPath = await video.path();
const destination = resolve(rawDir, "ghostwire-browser.webm");
await copyFile(recordedPath, destination);
const metadata = {
  baseURL,
  trimStartSeconds: (timelineStartedAt - recordingStartedAt) / 1000,
  timelineSeconds: (timelineEndedAt - timelineStartedAt) / 1000,
  targetSeconds: scenes.reduce((sum, scene) => sum + scene.duration, 0),
  rawVideo: destination,
};
await writeFile(resolve(rawDir, "recording.json"), `${JSON.stringify(metadata, null, 2)}\n`);
console.log(JSON.stringify(metadata, null, 2));
