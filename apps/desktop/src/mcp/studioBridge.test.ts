import { spawn, type ChildProcess } from "node:child_process";
import { request } from "node:http";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const APP = "http://localhost:3020";
const OTHER = "https://example.com";
let bridge: ChildProcess;
let port = 0;

function send(method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
  return new Promise<{ status: number; allow?: string; text: string }>((done, fail) => {
    const req = request({ host: "127.0.0.1", port, method, path, headers }, (res) => {
      let text = "";
      res.on("data", (part) => { text += part; });
      res.on("end", () => done({ status: res.statusCode ?? 0, allow: res.headers["access-control-allow-origin"], text }));
    });
    req.on("error", fail);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

beforeAll(async () => {
  port = await new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port: free } = probe.address() as { port: number };
      probe.close(() => done(free));
    });
  });
  const env: NodeJS.ProcessEnv = { ...process.env, OGS_BRIDGE_PORT: String(port) };
  delete env.OGS_BRIDGE_ORIGINS;
  bridge = spawn(process.execPath, [resolve("scripts/studio-bridge.mjs")], { env });
  await new Promise<void>((done, fail) => { bridge.stdout!.once("data", () => done()); bridge.once("exit", () => fail(new Error("the bridge stopped"))); });
});
afterAll(() => { bridge?.kill(); });

describe("studio bridge", () => {
  it("refuses other websites on every path", async () => {
    for (const [method, path] of [["GET", "/events"], ["GET", "/status"], ["POST", "/result"], ["POST", "/call"], ["OPTIONS", "/call"], ["OPTIONS", "/result"]]) {
      const answer = await send(method, path, { Origin: OTHER });
      expect([method, path, answer.status, answer.allow]).toEqual([method, path, 403, undefined]);
    }
  });

  it("refuses a page connection without an origin, and a foreign host name", async () => {
    expect((await send("GET", "/events")).status).toBe(403);
    expect((await send("GET", "/status", { Host: `example.com:${port}` })).status).toBe(403);
  });

  it("runs a call from a program in the page of the app", async () => {
    expect((await send("OPTIONS", "/result", { Origin: APP })).allow).toBe(APP);
    const events = request({ host: "127.0.0.1", port, path: "/events", headers: { Origin: APP } });
    const connected = new Promise<void>((done) => {
      events.on("response", (res) => {
        expect(res.headers["access-control-allow-origin"]).toBe(APP);
        res.on("error", () => {});
        res.on("data", (part) => {
          const text = String(part);
          if (text.includes(": connected")) done();
          const data = /^data: (.*)$/m.exec(text);
          if (data) void send("POST", "/result", { Origin: APP }, { id: JSON.parse(data[1]).id, result: "ok" });
        });
      });
    });
    events.on("error", () => {});
    events.end();
    await connected;
    const answer = await send("POST", "/call", {}, { tool: "studio_get_state" });
    events.destroy();
    expect([answer.status, JSON.parse(answer.text).result]).toEqual([200, "ok"]);
  });
});
