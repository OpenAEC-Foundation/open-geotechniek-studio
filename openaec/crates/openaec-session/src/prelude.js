// What a module may expect of its surroundings, for the engine in js.rs. No window and no network.
(() => {
  const g = globalThis;
  const host = g.__host;
  delete g.__host;
  g.openaecHost = Object.freeze({
    readText: (path) => host("readText", path),
    readBytes: (path) => host("readBytes", path),
    call: (name, input = null) => JSON.parse(host("call", name, JSON.stringify(input))),
    writeText: (path, kind, text, overwrite = false) => host("writeText", path, kind, text, overwrite),
    writeBytes: (path, kind, data, overwrite = false) => host("writeBytes", path, kind, bytes(data), overwrite),
  });
  const show = (all) => all.map((v) => (typeof v === "string" ? v : v instanceof Error ? `${v}\n${v.stack}` : JSON.stringify(v))).join(" ");
  const log = (...all) => host("log", show(all));
  g.console = { log, info: log, warn: log, error: log, debug: log, trace: log };

  // A timer goes off as soon as nothing else is left to do, the shortest first.
  let timers = [];
  let next = 1;
  let clock = 0;
  const later = (every) => (run, wait = 0, ...args) => {
    const at = clock + Math.max(0, Number(wait) || 0);
    timers.push({ id: next, at, run, args, every: every ? Math.max(1, Number(wait) || 1) : 0 });
    return next++;
  };
  const stop = (id) => (timers = timers.filter((t) => t.id !== id));
  g.setTimeout = later(false);
  g.setInterval = later(true);
  g.clearTimeout = g.clearInterval = stop;
  g.__fire = () => {
    const first = timers.reduce((a, b) => (a && a.at <= b.at ? a : b), undefined);
    if (!first) return host("answer", false, "The module waits for something that never comes.");
    clock = first.at;
    if (first.every) first.at += first.every;
    else stop(first.id);
    first.run(...first.args);
  };
  g.queueMicrotask ??= (run) => void Promise.resolve().then(run);
  g.performance ??= { now: () => Date.now() };

  const bytes = (data) => (data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  g.TextEncoder = class TextEncoder {
    encoding = "utf-8";
    encode(text = "") {
      return host("encode", String(text));
    }
  };
  g.TextDecoder = class TextDecoder {
    constructor(label = "utf-8") {
      if (!/^utf-?8$/i.test(label)) throw new RangeError(`TextDecoder: ${label} is not here, only utf-8.`);
    }
    encoding = "utf-8";
    decode(data) {
      const text = data ? host("decode", bytes(data)) : "";
      return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
    }
  };

  const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  g.btoa ??= (text) => {
    let out = "";
    for (let i = 0; i < text.length; i += 3) {
      const [a, b, c] = [text.charCodeAt(i), text.charCodeAt(i + 1), text.charCodeAt(i + 2)];
      if (a > 255 || b > 255 || c > 255) throw new RangeError("btoa takes bytes.");
      const n = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += digits[n >> 18] + digits[(n >> 12) & 63] + (i + 1 < text.length ? digits[(n >> 6) & 63] : "=") + (i + 2 < text.length ? digits[n & 63] : "=");
    }
    return out;
  };
  g.atob ??= (text) => {
    let out = "";
    let n = 0;
    let bits = 0;
    for (const c of text.replace(/[\s=]/g, "")) {
      const d = digits.indexOf(c);
      if (d < 0) throw new RangeError("atob: this is not base64.");
      n = (n << 6) | d;
      bits += 6;
      if (bits >= 8) out += String.fromCharCode((n >> (bits -= 8)) & 255);
    }
    return out;
  };

  const getRandomValues = (into) => {
    bytes(into).set(host("random", into.byteLength));
    return into;
  };
  const randomUUID = () => {
    const b = getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 15) | 64;
    b[8] = (b[8] & 63) | 128;
    return Array.from(b, (x, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + x.toString(16).padStart(2, "0")).join("");
  };
  g.crypto ??= { getRandomValues, randomUUID };

  g.structuredClone ??= (value) => {
    const seen = new Map();
    const copy = (v) => {
      if (typeof v === "function") throw new TypeError("structuredClone: a function cannot be copied.");
      if (typeof v !== "object" || v === null) return v;
      if (seen.has(v)) return seen.get(v);
      const keep = (out) => (seen.set(v, out), out);
      if (Array.isArray(v)) return v.reduce((out, x, i) => ((out[i] = copy(x)), out), keep([]));
      if (v instanceof Date) return keep(new Date(v));
      if (v instanceof RegExp) return keep(new RegExp(v));
      if (v instanceof Map) return [...v].reduce((out, [k, x]) => out.set(copy(k), copy(x)), keep(new Map()));
      if (v instanceof Set) return [...v].reduce((out, x) => out.add(copy(x)), keep(new Set()));
      if (v instanceof ArrayBuffer) return keep(v.slice(0));
      if (ArrayBuffer.isView(v)) return keep(new v.constructor(v));
      return Object.keys(v).reduce((out, k) => ((out[k] = copy(v[k])), out), keep({}));
    };
    return copy(value);
  };

  g.URLSearchParams ??= class URLSearchParams {
    #all;
    constructor(from = "") {
      const part = (text) => decodeURIComponent(text.replaceAll("+", " "));
      if (typeof from === "string") this.#all = from.replace(/^\?/, "").split("&").filter(Boolean).map((p) => [part(p.split("=")[0]), part(p.split("=").slice(1).join("="))]);
      else this.#all = [...(from[Symbol.iterator] ? from : Object.entries(from))].map(([k, v]) => [String(k), String(v)]);
    }
    get(name) { return this.#all.find(([k]) => k === name)?.[1] ?? null; }
    getAll(name) { return this.#all.filter(([k]) => k === name).map(([, v]) => v); }
    has(name) { return this.#all.some(([k]) => k === name); }
    append(name, value) { this.#all.push([String(name), String(value)]); }
    delete(name) { this.#all = this.#all.filter(([k]) => k !== name); }
    set(name, value) { this.delete(name); this.append(name, value); }
    [Symbol.iterator]() { return this.#all[Symbol.iterator](); }
    toString() { return this.#all.map((pair) => pair.map((t) => encodeURIComponent(t).replaceAll("%20", "+")).join("=")).join("&"); }
  };
  g.URL ??= class URL {
    constructor(text, base) {
      const names = ["href", "protocol", "username", "password", "host", "hostname", "port", "pathname", "search", "hash", "origin"];
      host("url", String(text), base === undefined ? undefined : String(base)).forEach((value, i) => (this[names[i]] = value));
      this.searchParams = new URLSearchParams(this.search);
    }
    toString() { return this.href; }
    toJSON() { return this.href; }
  };

  // Only what the bundle carries itself, such as a kernel or a font: `data:`. There is no network.
  g.fetch ??= async (from) => {
    const [, type, coded, data] = /^data:([^,]*?)(;base64)?,(.*)$/s.exec(String(from?.url ?? from)) ?? [];
    if (data === undefined) throw new Error(`There is no network without a window: ${String(from?.url ?? from).slice(0, 80)}`);
    const body = coded ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(data));
    const text = async () => new TextDecoder().decode(body);
    return { ok: true, status: 200, headers: { get: (name) => (/^content-type$/i.test(name) ? type : null) }, arrayBuffer: async () => body.buffer, text, json: async () => JSON.parse(await text()) };
  };

  // Compiled at once: nothing else waits here, and a timer would go off before a compiler in the background is done.
  const wasm = (source) => (source instanceof WebAssembly.Module ? source : new WebAssembly.Module(source));
  delete WebAssembly.instantiateStreaming;
  delete WebAssembly.compileStreaming;
  WebAssembly.compile = async (source) => wasm(source);
  WebAssembly.instantiate = async (source, imports) => {
    const module = wasm(source);
    const instance = new WebAssembly.Instance(module, imports);
    return module === source ? instance : { module, instance };
  };

  g.__call = () => {
    // What an earlier command left running is not part of this one.
    timers = [];
    const [name, ...args] = host("asked");
    if (name === "separate") return host("answer", true, JSON.stringify(g.openaec?.separate ?? []));
    (async () => {
      const run = g.openaec?.[name];
      if (typeof run !== "function") throw new Error(`The module of this tool has no ${name}().`);
      if (name !== "run") return (await run(...args)) ?? "";
      return JSON.stringify((await run(args[0], JSON.parse(args[1]))) ?? null);
    })().then(
      (text) => host("answer", true, String(text)),
      (error) => host("answer", false, String(error instanceof Error ? error.message : error)),
    );
  };
})();
