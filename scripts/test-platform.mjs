// Runs the workplace bundle in an opaque-origin sandbox frame with a synthetic host, in a headless
// Chromium browser: opening from Docs, the assistant, saving as a new version, and host preferences.
// Usage: node scripts/test-platform.mjs [browser executable]   (after npm run build:platform)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const browser = process.argv[2] ?? process.env.CHROME_PATH ?? "google-chrome";
const profile = await mkdtemp(join(tmpdir(), "ogs-platform-"));
const server = spawn(process.execPath, [fileURLToPath(new URL("serve-platform-test.mjs", import.meta.url))], { stdio: "inherit" });
const chrome = spawn(browser, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--disable-gpu", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let socket;
try {
  const address = await new Promise((resolve, reject) => {
    let text = "";
    chrome.stderr.on("data", (data) => { text += data; const found = /ws:\/\/\S+/.exec(text); if (found) resolve(found[0]); });
    chrome.once("error", reject);
    setTimeout(() => reject(new Error(`The browser did not start: ${text}`)), 20000).unref();
  });
  const { port } = new URL(address);
  const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const waiting = new Map(), errors = [];
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) { waiting.get(message.id)?.(message); waiting.delete(message.id); }
    // The frame has its own process; its errors arrive through its session.
    if (message.method === "Target.attachedToTarget") { send("Runtime.enable", {}, message.params.sessionId); send("Page.enable", {}, message.params.sessionId); }
    if (message.method === "Page.javascriptDialogOpening") { errors.push(`dialog: ${message.params.message}`); send("Page.handleJavaScriptDialog", { accept: false }, message.sessionId); }
    if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") errors.push(message.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve) => { id++; waiting.set(id, resolve); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.result.value;
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "if (window === top) { window.received = []; addEventListener('message', (e) => { if (e.data?.test === 'geotechniek') received.push(e.data); }); }" });
  await send("Page.navigate", { url: "http://127.0.0.1:3022/" });
  const events = async () => JSON.parse((await evaluate("JSON.stringify(window.received ?? [])")) ?? "[]");
  const until = async (event) => {
    for (let i = 0; i < 100; i++) {
      const found = (await events()).filter((e) => e.event === event).pop();
      if (found) return found;
      const failed = (await events()).find((e) => e.event === "failed");
      if (failed) throw new Error(failed.message);
      await delay(200);
    }
    throw new Error(`No "${event}" from the frame. ${errors.join("\n")}`);
  };
  const command = (name) => evaluate(`document.querySelector('[data-command="${name}"]').click()`);
  assert.equal((await until("open")).id, "project");
  // The assistant sees the project once it is open.
  for (let i = 0; ; i++) {
    await evaluate("received.length = 0");
    await command("check");
    try { assert.equal((await until("checks-passed")).sandboxed, true); break; } catch (error) { if (i === 10) throw error; await delay(500); }
  }
  await command("save");
  const saved = await until("saved");
  assert.deepEqual([saved.id, saved.version, saved.options.expectedVersion], ["project", 5, 4]);
  await command("preferences");
  await until("preferences");
  await delay(500);
  assert.deepEqual(errors, [], "Errors in the frame");
  void send("Browser.close");
  console.log("Workplace bundle: opens from Docs, answers the assistant and saves a new version in a sandbox frame without errors");
} finally {
  socket?.close();
  chrome.kill();
  chrome.stderr.destroy();
  server.kill();
  await delay(500);
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
}
