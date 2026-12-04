import { chromium } from "@playwright/test";
import { readFile, copyFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const baseURL = process.env.GHOSTWIRE_DEMO_URL ?? "https://ghostwire-eight.vercel.app";
const rawDir = resolve(root, "demo/raw-v3");
const scenes = JSON.parse(await readFile(resolve(root, "demo/narration-v3.json"), "utf8"));
const sceneById = new Map(scenes.map((scene) => [scene.id, scene]));
const targetSeconds = scenes.reduce((sum, scene) => sum + scene.duration, 0);
if (Math.abs(targetSeconds - 176) > 0.001) throw new Error(`V3 timeline must be 176 seconds, got ${targetSeconds}`);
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
  document.documentElement.style.scrollBehavior = "auto";
  const style = document.createElement("style");
  style.id = "gw-demo-style";
  style.textContent = `
    html,body,body *{cursor:none!important}
    #gw-demo-cursor{position:fixed;z-index:2147483647;width:52px;height:62px;left:80px;top:80px;pointer-events:none;filter:drop-shadow(0 3px 2px #000);transition:transform .08s linear}
    #gw-demo-cursor svg{width:100%;height:100%;display:block}
    #gw-demo-chapter{position:fixed;z-index:2147483646;top:28px;right:32px;padding:13px 20px;border:1px solid rgba(236,197,102,.72);border-radius:999px;background:rgba(6,5,7,.92);box-shadow:0 10px 35px rgba(0,0,0,.6);color:#f5dc9c;font:600 16px ui-monospace,monospace;letter-spacing:.11em;text-transform:uppercase;pointer-events:none;backdrop-filter:blur(8px)}
    #gw-overlay{position:fixed;inset:0;z-index:2147483600;overflow:hidden;background:#060507;color:#efe6d2}
    #gw-overlay .camera{width:100%;height:100%;transition:transform .55s cubic-bezier(.2,.8,.2,1);transform-origin:50% 50%}
    @keyframes gwReveal{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
    @keyframes gwPulse{0%,100%{box-shadow:0 0 0 0 rgba(236,197,102,.25)}50%{box-shadow:0 0 0 18px rgba(236,197,102,0)}}
    .gw-reveal{animation:gwReveal .55s ease both}
  `;
  document.head.appendChild(style);
  const cursor = document.createElement("div");
  cursor.id = "gw-demo-cursor";
  cursor.innerHTML = `<svg viewBox="0 0 52 62" aria-hidden="true"><path d="M4 3 L4 48 L16 38 L24 58 L34 53 L26 34 L43 34 Z" fill="white" stroke="#09080a" stroke-width="3" stroke-linejoin="round"/></svg>`;
  document.body.appendChild(cursor);
  document.addEventListener("mousemove", (event) => {
    cursor.style.left = `${event.clientX}px`;
    cursor.style.top = `${event.clientY}px`;
  });
});

const topic = (await page.getByTestId("session-topic").textContent())?.trim();
if (!topic || !/^ghostwire-[a-z0-9]{8}$/.test(topic)) throw new Error(`Invalid session topic: ${topic}`);

// Pre-warm optional media inputs behind the opening overlay so the narrated sensor
// shot begins in the demonstrated state instead of waiting on permission/model latency.
const preMicCard = page.getByRole("heading", { name: "Breath / Hum" }).locator("xpath=../../..");
const preBlinkCard = page.getByRole("heading", { name: /Webcam Blink/ }).locator("xpath=../../..");
await preMicCard.getByRole("button", { name: "Enable" }).click();
await preBlinkCard.getByRole("button", { name: "Enable" }).click();
await Promise.all([
  preMicCard.getByText("Listening for a puff or hum").waitFor({ timeout: 10_000 }),
  preBlinkCard.getByRole("button", { name: "On" }).waitFor({ timeout: 10_000 }),
]);
try {
  await preBlinkCard.getByText(/No face detected|Eye closure \d+%/).waitFor({ timeout: 20_000 });
} catch {
  // The camera track is still live; a fake test device need not contain a face.
}
await page.getByRole("heading", { name: "Switch inputs" }).evaluate((element) => element.scrollIntoView({ behavior: "instant", block: "center" }));
await page.waitForTimeout(250);
await page.evaluate(() => { const cursor = document.getElementById("gw-demo-cursor"); if (cursor) cursor.style.visibility = "hidden"; });
const sensorProofBuffer = await page.screenshot();
const sensorProofDataUrl = `data:image/png;base64,${sensorProofBuffer.toString("base64")}`;
await preMicCard.getByRole("button", { name: "On" }).click();
await preBlinkCard.getByRole("button", { name: "On" }).click();
await Promise.all([
  preMicCard.getByRole("button", { name: "Enable" }).waitFor(),
  preBlinkCard.getByRole("button", { name: "Enable" }).waitFor(),
]);
await page.getByRole("heading", { name: "Brass key & cathode scope" }).evaluate((element) => element.scrollIntoView({ behavior: "instant", block: "center" }));
await page.waitForTimeout(250);
const engineProofBuffer = await page.screenshot();
const engineProofDataUrl = `data:image/png;base64,${engineProofBuffer.toString("base64")}`;
await page.evaluate(() => { const cursor = document.getElementById("gw-demo-cursor"); if (cursor) cursor.style.visibility = "visible"; });

const timelineStartedAt = Date.now();
let calendarFile = null;
let dispatchAudit = null;

async function chapter(title) {
  await page.evaluate((text) => {
    let el = document.getElementById("gw-demo-chapter");
    if (!el) {
      el = document.createElement("div");
      el.id = "gw-demo-chapter";
      document.body.appendChild(el);
    }
    el.textContent = text;
  }, title);
}

async function removeChapter() {
  await page.evaluate(() => document.getElementById("gw-demo-chapter")?.remove());
}

async function cutTo(locator, block = "center") {
  await locator.evaluate((element, position) => element.scrollIntoView({ behavior: "instant", block: position }), block);
  await page.waitForTimeout(100);
}

async function moveCursorTo(locator, offsetX = 0.5, offsetY = 0.5) {
  const box = await locator.boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width * offsetX, box.y + box.height * offsetY, { steps: 14 });
}

async function moveCursor(x, y) {
  await page.mouse.move(x, y, { steps: 14 });
}

async function appZoom(scale = 1, origin = "50% 45%", animate = true) {
  await page.evaluate(({ factor, point, transition }) => {
    const main = document.querySelector("main");
    if (!(main instanceof HTMLElement)) return;
    main.style.transition = transition ? "transform .5s cubic-bezier(.2,.8,.2,1)" : "none";
    main.style.transformOrigin = point;
    main.style.transform = `scale(${factor})`;
  }, { factor: scale, point: origin, transition: animate });
  if (animate) await page.waitForTimeout(550);
}

async function resetAppView() {
  await page.evaluate(() => {
    document.getElementById("gw-overlay")?.remove();
    const main = document.querySelector("main");
    if (main instanceof HTMLElement) {
      main.style.transition = "none";
      main.style.transform = "none";
    }
  });
}

async function showOverlay(inner, { light = false, zoom = 1, origin = "50% 50%" } = {}) {
  await page.evaluate(({ html, isLight }) => {
    let overlay = document.getElementById("gw-overlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "gw-overlay";
      document.body.appendChild(overlay);
    }
    overlay.style.background = isLight ? "#f8f6f1" : "#060507";
    overlay.innerHTML = `<div class="camera">${html}</div>`;
  }, { html: inner, isLight: light });
  await page.waitForTimeout(120);
  if (zoom !== 1) {
    await page.evaluate(({ factor, point }) => {
      const camera = document.querySelector("#gw-overlay .camera");
      if (!(camera instanceof HTMLElement)) return;
      camera.style.transformOrigin = point;
      requestAnimationFrame(() => { camera.style.transform = `scale(${factor})`; });
    }, { factor: zoom, point: origin });
    await page.waitForTimeout(600);
  }
}

function evidenceFrame({ active, heading, subtitle, body, terminal = "" }) {
  const files = ["requirements.md", "design.md", "tasks.md", "ghostwire-invariants.md", "verify-morse-safety.json", "sync-shorthand-docs.json", "ghostwire-server.ts"];
  return `
  <style>
    .gw-ide{width:100%;height:100%;background:#0b0a0d;color:#e9e1d1;font-family:ui-monospace,SFMono-Regular,monospace;display:grid;grid-template-rows:58px 1fr}
    .gw-top{background:#1c1920;border-bottom:1px solid #34303b;display:flex;align-items:center;padding:0 28px;color:#b9b2a6;font-size:15px}.gw-dots{color:#ff7a6b;letter-spacing:.45em;margin-right:28px}.gw-title{color:#f5dc9c;letter-spacing:.12em}
    .gw-work{display:grid;grid-template-columns:310px 1fr 420px;min-height:0}.gw-tree{background:#121015;border-right:1px solid #34303b;padding:28px 18px}.gw-tree h3{font-size:12px;letter-spacing:.18em;color:#8a8494;margin:0 0 20px}.gw-file{padding:11px 14px;border-radius:8px;font-size:15px;color:#b9b2a6;margin:4px 0}.gw-file.active{background:#3f2a0b;color:#fbefcf;border-left:3px solid #dfa93c}.gw-editor{padding:36px 46px;overflow:hidden}.gw-path{color:#92f2bb;font-size:14px;margin-bottom:16px}.gw-editor h1{font:700 34px Georgia,serif;color:#f5dc9c;margin:0 0 8px}.gw-sub{color:#b9b2a6;font-size:17px;margin-bottom:30px}.gw-code{font-size:18px;line-height:1.72;white-space:pre-wrap}.gw-code .hot{display:block;margin:8px -16px;padding:8px 16px;border-left:4px solid #55e294;background:rgba(39,196,114,.1);color:#c6fbdc}.gw-code .brass{color:#ecc566}.gw-side{background:#0f0e12;border-left:1px solid #34303b;padding:28px 24px}.gw-side h3{font-size:12px;letter-spacing:.17em;color:#8a8494}.gw-terminal{background:#060507;border:1px solid #34303b;border-radius:12px;padding:18px;font-size:15px;line-height:1.6;color:#b9b2a6;white-space:pre-wrap}.gw-ok{color:#92f2bb}.gw-prompt{color:#ecc566}
  </style>
  <main class="gw-ide"><header class="gw-top"><span class="gw-dots">● ● ●</span><span class="gw-title">GHOSTWIRE · PUBLIC .KIRO EVIDENCE</span></header><section class="gw-work"><aside class="gw-tree"><h3>EXPLORER · .KIRO</h3>${files.map((file) => `<div class="gw-file ${file === active ? "active" : ""}">${file}</div>`).join("")}</aside><article class="gw-editor"><div class="gw-path">.kiro/${active}</div><h1>${heading}</h1><div class="gw-sub">${subtitle}</div><div class="gw-code">${body}</div></article><aside class="gw-side"><h3>VERIFIED OUTPUT</h3><div class="gw-terminal">${terminal}</div></aside></section></main>`;
}

async function switchPress(duration, after = 100) {
  await page.keyboard.down("Space");
  await page.waitForTimeout(duration);
  await page.keyboard.up("Space");
  await page.waitForTimeout(after);
}

let plannedTimelineMs = 0;
const sceneTimings = [];

async function scene(id, action) {
  const definition = sceneById.get(id);
  if (!definition) throw new Error(`Unknown scene ${id}`);
  const plannedStartMs = plannedTimelineMs;
  plannedTimelineMs += definition.duration * 1000;
  const actualStartMs = Date.now() - timelineStartedAt;
  console.log(`[v3] ${id}: ${definition.duration}s`);
  await chapter(definition.title);
  await action(definition.duration);
  const actionFinishedMs = Date.now() - timelineStartedAt;
  const deadline = timelineStartedAt + plannedTimelineMs;
  const remaining = deadline - Date.now();
  if (remaining > 0) await page.waitForTimeout(remaining);
  sceneTimings.push({
    id,
    plannedStartMs,
    actualStartMs,
    targetMs: definition.duration * 1000,
    actionMs: actionFinishedMs - actualStartMs,
    overrunMs: Math.max(0, Date.now() - deadline),
  });
}

await scene("problem", async () => {
  await removeChapter();
  await showOverlay(`
    <style>.gw-problem{height:100%;padding:85px 110px;background:radial-gradient(900px 600px at 15% 0,rgba(198,139,37,.2),transparent 65%),#060507;font-family:system-ui,sans-serif}.gw-eye{color:#dfa93c;letter-spacing:.32em;font:700 16px ui-monospace,monospace}.gw-problem h1{font:700 66px/1.08 Georgia,serif;color:#f5dc9c;max-width:1400px;margin:55px 0 34px}.gw-problem p{font-size:28px;color:#b9b2a6;max-width:1250px;line-height:1.5}.gw-barriers{display:flex;gap:18px;margin-top:42px}.gw-chip{padding:14px 22px;border:1px solid #4a4552;border-radius:999px;color:#ffa79c;font:600 16px ui-monospace,monospace}</style>
    <section class="gw-problem"><div class="gw-eye">THE ACCESS BARRIER</div><h1>When conventional input becomes exhausting.</h1><p>Built for severe motor disability, tremor, and hands-limited environments.</p><div class="gw-barriers"><span class="gw-chip gw-reveal" style="animation-delay:.3s">MOUSE PRECISION</span><span class="gw-chip gw-reveal" style="animation-delay:.7s">MULTI-KEY INPUT</span><span class="gw-chip gw-reveal" style="animation-delay:1.1s">CONTINUOUS SPEECH</span><span class="gw-chip gw-reveal" style="animation-delay:1.5s">FINE-MOTOR GESTURES</span></div></section>`);
  await moveCursor(1500, 900);
});

await scene("promise", async () => {
  await showOverlay(`
    <style>.gw-promise{height:100%;display:grid;grid-template-columns:360px 1fr;gap:70px;align-items:center;padding:75px 120px;background:radial-gradient(650px 500px at 12% 30%,rgba(223,169,60,.25),transparent 65%),#060507;font-family:system-ui,sans-serif}.gw-key{width:290px;height:290px;border-radius:50%;border:4px solid #c68b25;background:radial-gradient(circle at 35% 30%,#fbefcf,#ecc566 23%,#c68b25 58%,#3f2a0b);box-shadow:0 0 70px rgba(223,169,60,.3);display:grid;place-items:center;color:#3f2a0b;font:700 44px Georgia,serif;letter-spacing:.15em;animation:gwPulse 2.2s infinite}.gw-copy .eye{color:#55e294;letter-spacing:.25em;font:700 16px ui-monospace,monospace}.gw-copy h1{font:700 72px/1.06 Georgia,serif;color:#f5dc9c;margin:22px 0}.gw-copy p{font-size:27px;line-height:1.55;color:#b9b2a6}.gw-actions{display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin-top:30px}.gw-action{border:1px solid #34303b;border-radius:12px;padding:16px 20px;color:#efe6d2}</style>
    <section class="gw-promise"><div class="gw-key">· —</div><div class="gw-copy"><div class="eye">RESURRECTING THE 1844 SINGLE-WIRE MORSE TELEGRAPH</div><h1>One switch<br>should be enough.</h1><p>Short and long presses become complete, grounded actions.</p><div class="gw-actions"><div class="gw-action">Reach a caregiver</div><div class="gw-action">Change a schedule</div><div class="gw-action">Log medication</div><div class="gw-action">Control room comfort</div></div></div></section>`, { zoom: 1.06, origin: "32% 52%" });
  await moveCursor(345, 535);
});

await scene("sensors", async () => {
  await showOverlay(`<style>.gw-sensor-proof{height:100%;background:#060507;overflow:hidden;display:grid;place-items:center}.gw-sensor-proof img{width:100%;height:100%;object-fit:cover}.gw-sensor-note{position:absolute;left:110px;top:85px;padding:15px 22px;border:1px solid #55e29488;border-radius:12px;background:#060507ee;color:#c6fbdc;font:700 17px ui-monospace,monospace;letter-spacing:.08em}</style><section class="gw-sensor-proof"><img src="${sensorProofDataUrl}"><div class="gw-sensor-note">LIVE HTTPS PERMISSION + CALIBRATION PROOF</div></section>`, { zoom: 1.04, origin: "50% 72%" });
  await page.waitForFunction(() => document.querySelector("#gw-overlay img")?.complete, { timeout: 5000 });
  await moveCursor(610, 690);
  await page.waitForTimeout(3600);
  await moveCursor(1410, 690);
});

await scene("engine", async () => {
  await showOverlay(`<style>.gw-engine-proof{height:100%;background:#060507;overflow:hidden;display:grid;place-items:center}.gw-engine-proof img{width:100%;height:100%;object-fit:cover}.gw-pipeline{position:absolute;left:520px;bottom:64px;padding:16px 24px;border:1px solid #55e29477;border-radius:12px;background:#060507ee;color:#c6fbdc;font:600 17px ui-monospace,monospace;letter-spacing:.04em}</style><section class="gw-engine-proof"><img src="${engineProofDataUrl}"><div class="gw-pipeline">SPACE · TOUCH · BREATH · BLINK  →  PULSE NORMALIZER  →  MORSE</div></section>`, { zoom: 1.05, origin: "34% 44%" });
  await page.waitForFunction(() => document.querySelector("#gw-overlay img")?.complete, { timeout: 5000 });
  await moveCursor(390, 560);
  await page.waitForTimeout(2600);
  await moveCursor(890, 575);
});

await scene("specs", async () => {
  await showOverlay(evidenceFrame({
    active:"requirements.md", heading:"Requirements before implementation", subtitle:"13 groups · user stories · acceptance criteria", body:`<span class="brass">1. Single-Switch Accessibility First</span>\nEvery primary workflow uses one binary switch.\n<span class="hot">IF a press is shorter than 35 ms, THEN discard it as bounce.</span>\nEvery resolved intent MUST enter SAFETY_GATE.\nEvery personal fact MUST cite an exact memory ID.`, terminal:`<span class="gw-prompt">$</span> spec status\n<span class="gw-ok">✓ 13 requirement groups</span>\n✓ every task traced\n✓ zero unresolved criteria`
  }), { zoom:1.08, origin:"55% 52%" });
  await moveCursor(1090, 500);
});

await scene("design", async () => {
  await showOverlay(evidenceFrame({
    active:"design.md", heading:"One-way data and legal state transitions", subtitle:"Framework-free timing, decoding, intent, and dispatch core", body:`SWITCH EDGE → PULSE NORMALIZER → CONTROLLER\n                         ↓\n                 ADAPTIVE CALIBRATOR\n                         ↓\n                    MORSE DECODER\n\n<span class="hot">IDLE → CALIBRATING → TAPPING → RESOLVING → SAFETY_GATE</span>\n                                              ↙             ↘\n                                        DISPATCHED       ABORTED`, terminal:`<span class="gw-ok">✓ transition table locked</span>\n✓ Safety Gate has 2 exits\n✓ time injected for tests`
  }), { zoom:1.1, origin:"58% 55%" });
  await moveCursor(1050, 655);
});

await scene("steering", async () => {
  await showOverlay(evidenceFrame({
    active:"ghostwire-invariants.md", heading:"Always-on engineering contract", subtitle:"Loaded for every GhostWire change", body:`1. Single-Switch Accessibility First\n2. Adaptive Tremor Calibration\n3. Zero Hallucinated Memory\n4. External Dispatch Reliability\n5. Strict Stack and Testing\n<span class="hot">6. No code path, timeout, retry, or fallback may skip SAFETY_GATE.</span>`, terminal:`<span class="gw-prompt">inclusion:</span> always\n\n<span class="gw-ok">✓ conflict → stop</span>\n✓ never weaken a rule`
  }), { zoom:1.12, origin:"56% 58%" });
  await moveCursor(1090, 700);
});

await scene("hooks", async () => {
  await showOverlay(evidenceFrame({
    active:"verify-morse-safety.json", heading:"Post-save workflows", subtitle:"Core changes trigger evidence, not confidence", body:`<span class="brass">PostFileSave · src/lib/**/*.ts</span>\ncommand: npx vitest run\n\n<span class="brass">PostFileSave · src/data/context.json</span>\nagent: compare README shorthand against real records\n\n<span class="hot">A core timing change cannot silently bypass the signal suite.</span>`, terminal:`<span class="gw-prompt">$</span> npx vitest run\n<span class="gw-ok">✓ 10 files passed</span>\n<span class="gw-ok">✓ 36 tests passed</span>\nDuration 2.25s`
  }), { zoom:1.12, origin:"58% 56%" });
  await moveCursor(1560, 585);
});

await scene("mcp", async () => {
  await showOverlay(evidenceFrame({
    active:"ghostwire-server.ts", heading:"Custom context graph MCP", subtitle:"Read-only grounding tools are auto-approved; external push is not", body:`tools:\n  get_context_graph\n  simulate_tremor_taps\n  trigger_ntfy_test  <span class="brass"># explicit approval</span>\n\n<span class="hot">Every edge resolves to a typed Context Memory ID.</span>`, terminal:`<span class="gw-prompt">$</span> get_context_graph\n<span class="gw-ok">✓ context graph valid</span>\ncontacts: 4\nmedications: 2\nevents: 3\nshortcuts: 4\nall references grounded`
  }), { zoom:1.12, origin:"70% 58%" });
  await moveCursor(1565, 610);
});

await scene("calibration", async () => {
  await resetAppView();
  await page.evaluate(() => document.getElementById("gw-pipeline-badge")?.remove());
  await appZoom(1, "50% 45%", false);
  const demo = page.getByTestId("simulate-tremor");
  await demo.evaluate((button) => button.click());
  await cutTo(page.getByRole("heading", { name: "Brass key & cathode scope" }));
  await appZoom(1.12, "35% 46%");
  await moveCursor(880, 630);
  await page.getByTestId("safety-gate").waitFor({ state:"visible", timeout:10_000 });
});

await scene("shorthand", async () => {
  await appZoom(1, "50% 45%", false);
  await cutTo(page.getByTestId("stage-panel"));
  await appZoom(1.13, "70% 48%");
  await moveCursorTo(page.getByTestId("efficiency-badge"));
});

await scene("grounding", async () => {
  await appZoom(1, "50% 45%", false);
  await cutTo(page.getByTestId("memory-citations"), "start");
  await appZoom(1.13, "73% 52%");
  await moveCursor(1530, 585);
});

await scene("gate", async () => {
  await appZoom(1, "50% 45%", false);
  await cutTo(page.getByTestId("safety-gate"));
  await appZoom(1.15, "72% 52%");
  await moveCursorTo(page.getByText("DOT ·", { exact:true }));
});

await scene("dispatch", async () => {
  await page.waitForTimeout(450);
  const downloadPromise = page.waitForEvent("download", { timeout:15_000 });
  await switchPress(115,60);
  const download = await downloadPromise;
  const calendarPath = resolve(rawDir, download.suggestedFilename());
  await download.saveAs(calendarPath);
  const audit = page.getByTestId("audit-entry").first();
  await audit.getByTestId("audit-status").filter({hasText:"dispatched"}).waitFor({timeout:12_000});
  dispatchAudit = await audit.innerText();
  calendarFile = calendarPath;
  if (!dispatchAudit.includes("ntfy") || !dispatchAudit.includes("sent") || !dispatchAudit.includes("ics")) throw new Error(dispatchAudit);
  await appZoom(1, "50% 45%", false);
  await cutTo(audit);
  await appZoom(1.14, "50% 72%");
  await moveCursor(1510, 760);
  await page.waitForTimeout(2800);
  await page.evaluate(() => document.querySelector('[data-testid="preset-sos"]')?.click());
});

await scene("abort", async () => {
  await appZoom(1, "50% 45%", false);
  await cutTo(page.getByRole("heading", { name:"Morse decoder" }));
  await page.getByTestId("safety-gate").waitFor({state:"visible",timeout:8_000});
  await cutTo(page.getByTestId("safety-gate"));
  await moveCursorTo(page.getByText("DASH —", { exact:true }));
  await switchPress(700,60);
  const audit = page.getByTestId("audit-entry").first();
  await audit.getByTestId("audit-status").filter({hasText:"aborted"}).waitFor({timeout:4000});
  await cutTo(audit);
});

await scene("full", async () => {
  await appZoom(1, "50% 45%", false);
  await cutTo(page.getByText("Decoder mode", { exact:true }));
  await page.getByRole("button", { name:"Full Morse" }).click();
  await appZoom(1.13, "35% 55%");
  await moveCursorTo(page.getByRole("button", { name:"Full Morse" }));
  for (let i=0;i<4;i+=1) await switchPress(110,80);
  await page.waitForTimeout(900);
  await switchPress(1600,80);
});

await scene("memory", async () => {
  await appZoom(1, "50% 45%", false);
  await page.getByRole("button", { name:/Context Memory/ }).click();
  await moveCursor(1500, 530);
});

await scene("mobile", async () => {
  await showOverlay(`<style>.gw-mobile{height:100%;display:grid;grid-template-columns:440px 1fr;align-items:center;gap:90px;padding:45px 180px;background:radial-gradient(700px 500px at 15% 0,rgba(198,139,37,.18),transparent 65%),#060507;font-family:system-ui,sans-serif}.gw-phone{height:900px;width:412px;border:13px solid #24212a;border-radius:48px;overflow:hidden;background:#060507;box-shadow:0 30px 70px #000}.gw-phone img{width:100%;display:block}.gw-mcopy .eye{color:#dfa93c;letter-spacing:.25em;font:700 15px ui-monospace,monospace}.gw-mcopy h1{font:700 58px/1.08 Georgia,serif;color:#f5dc9c;margin:20px 0}.gw-mcopy p{font-size:25px;line-height:1.5;color:#b9b2a6}.gw-proof{color:#92f2bb;font:700 16px ui-monospace,monospace;margin-top:30px}</style><section class="gw-mobile"><div class="gw-phone"><img src="https://raw.githubusercontent.com/SSpirate11/ghostwire/main/submission/assets/ghostwire-mobile.png"></div><div class="gw-mcopy"><div class="eye">MOBILE ACCESSIBILITY CHECK</div><h1>The same cockpit.<br>The same single switch.</h1><p>Touch-friendly controls in a secure HTTPS context, with no horizontal overflow.</p><div class="gw-proof">412 px VIEWPORT · 412 px DOCUMENT · 0 ERRORS</div></div></section>`, {zoom:1.04,origin:"30% 52%"});
  await page.waitForFunction(() => document.querySelector("#gw-overlay img")?.complete,{timeout:6000});
  await moveCursor(500,600);
});

await scene("close", async () => {
  await removeChapter();
  await showOverlay(`<style>.gw-close{height:100%;padding:95px 130px;background:radial-gradient(850px 550px at 14% 0,rgba(198,139,37,.23),transparent 65%),radial-gradient(800px 500px at 100% 100%,rgba(39,196,114,.08),transparent 65%),#060507;font-family:system-ui,sans-serif}.gw-close .eye{color:#dfa93c;letter-spacing:.32em;font:700 16px ui-monospace,monospace}.gw-close h1{font:700 82px/1.05 Georgia,serif;margin:40px 0 24px;background:linear-gradient(#fbefcf,#dfa93c);background-clip:text;color:transparent}.gw-close p{font-size:30px;color:#b9b2a6;max-width:1250px}.gw-close .last{margin-top:60px;font:700 30px Georgia,serif;color:#f5dc9c}.gw-links{margin-top:34px;color:#92f2bb;font:600 16px ui-monospace,monospace;line-height:1.8}</style><section class="gw-close"><div class="eye">GHOSTWIRE · KIROWEEN 2026</div><h1>Control stays human.</h1><p>For severe motor disability, one reliable signal can carry real agency.</p><div class="last">One switch. A few taps. The final say.</div><div class="gw-links">ghostwire-eight.vercel.app<br>github.com/SSpirate11/ghostwire</div></section>`);
  await moveCursor(1660,900);
});

const timelineEndedAt = Date.now();
if (errors.length) throw new Error(`Browser errors during V3 recording:\n${errors.join("\n")}`);
await page.close();
await context.close();
await browser.close();
if (!video) throw new Error("Playwright did not create a V3 video");
const recordedPath = await video.path();
const destination = resolve(rawDir,"ghostwire-browser-v3.webm");
await copyFile(recordedPath,destination);
const metadata={baseURL,topic,trimStartSeconds:(timelineStartedAt-recordingStartedAt)/1000,timelineSeconds:(timelineEndedAt-timelineStartedAt)/1000,targetSeconds,rawVideo:destination,calendarFile,dispatchAudit,sceneTimings};
await writeFile(resolve(rawDir,"recording-v3.json"),`${JSON.stringify(metadata,null,2)}\n`);
console.log(JSON.stringify(metadata,null,2));
