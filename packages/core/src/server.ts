import { createApiServer } from "./http";
import { version } from "./index";

const host = process.env.OGS_HOST ?? "127.0.0.1";
const port = Number(process.env.PORT ?? 8788);
const token = process.env.OGS_API_TOKEN;
const tokenSha256 = process.env.API_KEY_SHA256;
const limit = (name: string, fallback: number, most: number) => {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > most) throw new Error(`${name} must be an integer from 1 to ${most}`);
  return value;
};
const maxBodyBytes = limit("OGS_MAX_BODY_MIB", 8, 64) * 1024 * 1024;
const maxConcurrent = process.env.OGS_MAX_CONCURRENT ? limit("OGS_MAX_CONCURRENT", 2, 1000) : undefined;
const upstreamTimeoutMs = Number(process.env.OGS_UPSTREAM_TIMEOUT_MS ?? 10000);
if (host !== "127.0.0.1" && host !== "::1" && !token && !tokenSha256)
  throw new Error("API_KEY_SHA256 or OGS_API_TOKEN is required when binding outside loopback");
if (token && tokenSha256) throw new Error("Set API_KEY_SHA256 or OGS_API_TOKEN, not both");
if (tokenSha256 !== undefined && !/^[0-9a-f]{64}$/i.test(tokenSha256)) throw new Error("API_KEY_SHA256 must be 64 hexadecimal characters");
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
if (!Number.isInteger(upstreamTimeoutMs) || upstreamTimeoutMs < 1 || upstreamTimeoutMs > 60000)
  throw new Error("OGS_UPSTREAM_TIMEOUT_MS must be an integer from 1 to 60000");
const server = createApiServer({ token, tokenSha256, upstreamTimeoutMs, maxBodyBytes, maxConcurrent });
server.listen(port, host, () => process.stderr.write(JSON.stringify({ service: "geotechniek-core", version, host, port }) + "\n"));
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); });
