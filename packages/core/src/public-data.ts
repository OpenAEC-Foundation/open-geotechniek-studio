/** Fixed public read services; callers cannot supply upstream URLs or headers. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public upstreamStatus?: number) { super(message); }
}
export interface Bbox { min_lat: number; min_lon: number; max_lat: number; max_lon: number }
export function bboxOf(value: unknown): Bbox {
  const b = value as Bbox | null;
  if (!b || ![b.min_lat, b.min_lon, b.max_lat, b.max_lon].every(Number.isFinite)
    || b.min_lat < -90 || b.max_lat > 90 || b.min_lon < -180 || b.max_lon > 180
    || b.min_lat >= b.max_lat || b.min_lon >= b.max_lon)
    throw new ApiError(400, "INVALID_INPUT", "A finite, ordered WGS84 bbox is required");
  return { min_lat: b.min_lat, min_lon: b.min_lon, max_lat: b.max_lat, max_lon: b.max_lon };
}
export function broKind(value: unknown): "cpt" | "bore" {
  if (value !== "cpt" && value !== "bore") throw new ApiError(400, "INVALID_INPUT", "kind must be cpt or bore");
  return value;
}
export class PublicDataClient {
  constructor(private fetcher: typeof fetch = fetch, private timeoutMs = 10000, private maxBytes = 20 * 1024 * 1024) {}
  private async request(url: URL, format: "xml" | "json", body?: unknown): Promise<string> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      const response = await this.fetcher(url, {
        method: body === undefined ? "GET" : "POST", redirect: "error", signal,
        headers: body === undefined ? { Accept: format === "xml" ? "application/xml" : "application/json" }
          : { Accept: "application/xml", "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ApiError(502, "UPSTREAM_HTTP", `Public data service returned HTTP ${response.status}`, response.status);
      }
      const type = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
      if (format === "xml" ? type !== "application/xml" && type !== "text/xml"
        : type !== "application/json" && type !== "application/geo+json") {
        await response.body?.cancel();
        throw new ApiError(502, "UPSTREAM_FORMAT", "Public data service returned an unexpected content type");
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      const reader = response.body?.getReader();
      if (!reader) throw new ApiError(502, "UPSTREAM_FORMAT", "Public data service returned an empty body");
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > this.maxBytes) {
            await reader.cancel();
            throw new ApiError(502, "UPSTREAM_TOO_LARGE", "Public data response exceeds the size limit");
          }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      return Buffer.concat(chunks).toString("utf8");
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal.aborted) throw new ApiError(504, "UPSTREAM_TIMEOUT", "Public data service timed out");
      throw new ApiError(502, "UPSTREAM_NETWORK", "Public data service could not be reached");
    }
  }
  async broObject(kind: "cpt" | "bore", id: string): Promise<string> {
    if (!(kind === "cpt" ? /^CPT\d{12}$/ : /^BHR\d{12}$/).test(id))
      throw new ApiError(400, "INVALID_INPUT", "Invalid BRO object identifier");
    const domain = kind === "cpt" ? "cpt/v1" : "bhrgt/v2";
    return this.request(new URL(`https://publiek.broservices.nl/sr/${domain}/objects/${id}`), "xml");
  }
  async broSearch(kind: "cpt" | "bore", bbox: Bbox): Promise<string> {
    const domain = kind === "cpt" ? "cpt/v1" : "bhrgt/v2";
    return this.request(new URL(`https://publiek.broservices.nl/sr/${domain}/characteristics/searches`), "xml", {
      registrationPeriod: { beginDate: "2017-01-01", endDate: new Date().toISOString().slice(0, 10) },
      area: { boundingBox: {
        lowerCorner: { lat: bbox.min_lat, lon: bbox.min_lon },
        upperCorner: { lat: bbox.max_lat, lon: bbox.max_lon },
      } },
    });
  }
  async pdokSearch(query: string, rows: number): Promise<unknown> {
    if (!query.trim() || query.length > 200 || !Number.isInteger(rows) || rows < 1 || rows > 50)
      throw new ApiError(400, "INVALID_INPUT", "q must contain 1–200 characters and rows must be an integer from 1 to 50");
    const url = new URL("https://api.pdok.nl/bzk/locatieserver/search/v3_1/free");
    url.search = new URLSearchParams({ q: query.trim(), rows: String(rows), wt: "json" }).toString();
    const text = await this.request(url, "json");
    try { return JSON.parse(text); }
    catch { throw new ApiError(502, "UPSTREAM_FORMAT", "PDOK returned invalid JSON"); }
  }
}
