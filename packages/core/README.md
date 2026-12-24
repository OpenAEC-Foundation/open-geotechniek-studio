# @openaec/geotechniek-core

A headless ESM package for Node.js 22+. No Tauri, browser or desktop session dependency. The library remains network-free; the HTTP server can explicitly read public BRO and PDOK data. Build from the repository root:

```sh
npm --prefix apps/desktop ci
node scripts/build-core.mjs
node --test packages/core/test.mjs
cd packages/core && npm pack
```

An external consumer can import the built package by absolute file URL or install the generated tarball:

```js
import { parseDocument, validationOf, computeSettlement } from '@openaec/geotechniek-core';
const cpt = parseDocument(gefText, 'sounding.gef');
console.log(validationOf(cpt));
console.log(computeSettlement({ thicknessM: 2, stressIncreaseKpa: 50, constrainedModulusMpa: 5 }));
// { ok: true, settlementMm: 20, strain: 0.01, ... }
```

Supported inputs: GEF-CPT text and CPT JSON snapshots (`.ifcgeo`, `.json`). BRO XML uses the desktop/browser DOM importer. GEF-BORE is available separately as `parseGefBore`; `decodeSource(Uint8Array)` decodes UTF-8/Windows-1252 with explicit conversion diagnostics. Validation diagnostics describe recovery; structural errors throw. `validateCpt` checks the snapshot contract, not geotechnical design suitability.

## Custom importers (#3)

`.modgru` is not a documented standard supported by this package. Map the actual file specification in trusted application code; no guessed format or uploaded executable is accepted.

```js
import { registerImporter, parseDocument } from '@openaec/geotechniek-core';
registerImporter({
  id: 'your-company-modgru-v1',
  matches: (_text, name) => name.toLowerCase().endsWith('.modgru'),
  parse: (text, filename) => yourDocumentedConverter(text, filename),
});
const cpt = parseDocument(sourceText, 'test.modgru');
```

The converter returns `{ id, metadata: { source_file }, points: [{ depth, qc?, fs?, rf?, u2?, inclination? }], position? }`. Depth is metres below the reference surface, qc/fs/u2 are MPa, rf is percent; position requires explicit RD metres. Preserve original metadata/quantities and report conversions. `parseDocument` validates the returned snapshot. Importer registration is process-local, trusted code only. HTTP/MCP clients cannot install plugins. A converter can alternatively write GEF or `.ifcgeo` for the existing file-open workflow.

## HTTP contract (API v1)

```sh
node packages/core/dist/server.mjs
# 127.0.0.1:8788, no auth unless OGS_API_TOKEN is set
OGS_API_TOKEN=your-existing-token node packages/core/dist/server.mjs
```

Configuration: `PORT` (8788), `OGS_HOST` (127.0.0.1), `OGS_API_TOKEN`, `OGS_UPSTREAM_TIMEOUT_MS` (10000, integer 1–60000). `API_KEY_SHA256` (SHA-256 of the key in hex, instead of `OGS_API_TOKEN`, so the service does not know the key), `OGS_MAX_BODY_MIB` (8; 2 in the container) and `OGS_MAX_CONCURRENT` (no limit; 2 in the container, more requests get a 503). Any bind outside loopback requires a key. Use a TLS proxy for remote access; there is no CORS allowance. All endpoints are stateless and write no files. JSON request bodies are limited to 8 MiB; request timeout is 30 seconds. Logs contain startup configuration, never imported file contents or tokens.

| Method | Path | Input / output |
| --- | --- | --- |
| GET | `/health` | Public `{status,version}` for runtime probes |
| GET | `/v1/version` | `{version,api:1}` |
| POST | `/v1/parse` | `{content,filename}` → `{cpt,validation}` |
| POST | `/v1/validate` | CPT snapshot → `{valid,errors}` |
| POST | `/v1/pad-foundation` | Explicit design values and resistance factor → concept drained EC7 Annex D resistance |
| POST | `/v1/settlement` | `{thicknessM,stressIncreaseKpa,constrainedModulusMpa}` → result |

`/v1/health` is a public alias of `/health`. Existing root calculation and
`/version` endpoints remain compatible aliases. Fetch the OpenAPI 3.0.3 document
from `GET /v1/openapi.json` (public). Its version
comes from the same package manifest as the running server.

| GET | `/v1/tools` | Every tool with its `inputSchema` |
| POST | `/v1/tools/{name}` | Runs a tool; the body is its input. Incomplete input is a 422 |
| POST | `/mcp` | The same tools as MCP over HTTP: one JSON message per request, no session |

`/v1/tools` and `/mcp` follow the contract of every OpenAEC service: errors are
`{error_code, melding, remedie}` (the older `error` and `code` stay), and a request
from a web page (`Origin`) is refused. `/v1/openapi.json` is public, like health.

| Method | Public data path | Input / output |
| --- | --- | --- |
| POST | `/v1/bro/search` | `{kind:"cpt" or "bore", bbox:{min_lat,min_lon,max_lat,max_lon}}` → raw BRO characteristics XML |
| GET | `/v1/bro/cpt/CPT000000036564` | Full CPT dispatch XML |
| GET | `/v1/bro/bore/BHR000000123456` | Full BHR-GT dispatch XML; replace the example ID with a real object |
| GET | `/v1/pdok/search?q=Rotterdam&rows=10` | PDOK Locatieserver free-search JSON (1–50 rows) |

BRO and PDOK requests are made **by this server**, with TLS validation, fixed
HTTPS destinations and no forwarded bearer tokens. Caller-supplied URLs and
redirects are not accepted. The upstream deadline covers headers and the full
response body. Responses are limited to 20 MiB. BRO XML is returned unchanged;
it is not parsed into a CPT snapshot, truncated or silently paginated. BRO
result limits and rejection information must be handled by the consuming app;
searching a large area is not a guarantee of a complete site investigation.
No browser CORS bypass or frontend integration is added here.

The outbound hosts and paths are:

- `publiek.broservices.nl/sr/cpt/v1/{objects,characteristics}` for CPTs;
- `publiek.broservices.nl/sr/bhrgt/v2/{objects,characteristics}` for boreholes;
- `api.pdok.nl/bzk/locatieserver/search/v3_1/free` for location search.

These services can be unavailable independently of this process. `/health`
checks the local process only. An upstream failure returns JSON with `error`
and `code`: `UPSTREAM_HTTP` (502, with `upstreamStatus`), `UPSTREAM_NETWORK`
(502), `UPSTREAM_FORMAT` (502), `UPSTREAM_TOO_LARGE` (502), or
`UPSTREAM_TIMEOUT` (504). Upstream error bodies and internal network details
are not exposed. Invalid IDs, bounds or query limits return 400 before any
upstream call. No API endpoint writes files or saves to Docs; a host must obtain
user confirmation before persisting results in Docs.

When configured, supply `Authorization: Bearer …` except for health. Errors: 400 malformed JSON/input/unsupported format, 401 missing/invalid token, 404 unknown endpoint, 413 oversized input, 422 out-of-model calculation input. Validation of an invalid snapshot returns 200 with `valid:false`. These are model inputs, not a code-execution API.

Reproducible external HTTP and MCP client tests: `node --test packages/core/test.mjs` after building. Tests spawn the servers without opening a desktop UI.

## MCP / Claude

Transport: newline-delimited JSON-RPC over stdio, or `POST /mcp` of the server. Tools: `parse_gef`, `validate_cpt`, `analyze_layers`, `settlement`, `pad_foundation`, `bro_search`, `bro_object`, `pdok_search`. The last three read public data; none writes. No resources, prompts, file access, persistent state, mutation or undo. Launch permissions come from the host OS account; none of these tools fetches remote URLs.

Claude Desktop `claude_desktop_config.json` example (replace both absolute paths):

```json
{"mcpServers":{"geotechniek":{"command":"/absolute/path/to/node","args":["/absolute/path/to/open-geotechniek-studio/packages/core/dist/mcp.mjs"]}}}
```

Claude Code, from a checkout with built `dist`:

```sh
claude mcp add --transport stdio geotechniek -- node /absolute/path/to/packages/core/dist/mcp.mjs
```

The external stdio client is tested in CI. Claude Code 2.1.312 also connected successfully using `claude mcp list` in an isolated configuration on 2026-10-29. This health check establishes host connectivity; it does not establish Claude Desktop UI or an interactive connector. No installable Claude bundle or interactive MCP App is delivered.


## Calculation scope

`computePad` / `/pad-foundation` / `pad_foundation` implement the drained analytical
resistance method in EN 1997-1 Annex D for a rectangular horizontal foundation,
centric vertical compression, homogeneous soil and level ground. All input soil
parameters, surcharge and vertical load are **design values**. The caller supplies
`resistanceFactor`; there is no automatically selected Dutch National Annex factor
set. The 1.4 example value is a numerical example, not a Dutch preset. Inputs are
`widthM`, `lengthM`, `verticalDesignLoadKn`, `frictionDesignDeg`,
`cohesionDesignKpa`, `surchargeDesignKpa`, `effectiveUnitWeightKnM3`,
`resistanceFactor`. The model does not check concrete, settlement, sliding,
eccentricity, inclination or global stability. See the worksheet's explicit
norm/NA and factor notes before using results. `normalizeCpt` provides the
separate fixed-n=1 Qt/Fr/Bq/Ic reference analysis, not variable-exponent Qtn.


## Source-preserving export and layer interpretation (2026.44.3)

`exportGef(cpt)` returns `{text,warnings}` using CUR GEF-CPT-Report 1.1.2 headers,
explicit separators, per-column voids, measured/corrected depth and GEF RD/NAP code
31000. Original numeric GEF columns are retained with normalized known units.
Invalid/ambiguous source layouts, invalid numeric tokens and omitted records stop
export rather than silently emitting a partial dataset. For a normalized BRO/JSON
snapshot the GEF export contains the core curve channels and explicitly warns
that the JSON snapshot retains the full original source metadata. No predrill
depth is inferred from the first sample. Differential CI reads both source and
exported synthetic/public examples with Bedrock 0.4.2 and pygef 0.14.1.

`analyzeLayers(cpt)` returns `{layers,provenance,warnings}`. Default minimum layer
thickness and depth hysteresis are 0.1 m; with hysteresis enabled a new class also
requires two consecutive points. Layer boundaries use adjacent depth midpoints;
void intervals remain gaps. `withLayerInterpretation(cpt,settings,manualLayers?)`
stores a separate interpretation in metadata; it never edits measurement points.
Manual ranges are validated for depth bounds, ordering, overlap and known zones.
The JSON export records source CPT/file, method, software version, settings and
edit time. These are indicative qc/Rf zones, not a verified soil description.

Legacy desktop-binary raw GEF/BRO import and GEF writing have been disabled.
Submit a validated `.ifcgeo` snapshot to that service; use this library or the
shared desktop exporter for GEF. No Node executable is spawned by the desktop.


## Container and releases (#40)

Build locally from the repository root:

```sh
docker build -f deploy/Dockerfile -t geotechniek-core .
# Set OGS_API_TOKEN in your shell first; Docker passes it without printing it.
docker run --rm -p 127.0.0.1:8788:8788 --env OGS_API_TOKEN geotechniek-core
```

Give the container `API_KEY_SHA256` instead when it should not know the key. It runs
with a read-only file system (`--read-only --tmpfs /tmp`) and less than 1 GB.

The container runs as `node`, exposes port 8788 and has an HTTP `/health`
HEALTHCHECK. Binding outside loopback without a nonempty token fails at startup.
Use a TLS/authentication gateway for remote access. No volumes are needed: the
service is stateless and has no Docs/storage integration. It is an API service,
not the graphical desktop container requested in #22. Existing Fargate settings
remain a deployment candidate, not an assertion of an AWS deployment.

The **Geotechniek core container** workflow builds and runs a smoke test for
`linux/amd64` and `linux/arm64` on pull requests affecting the service. It tests
Docker health, the non-root user, token enforcement, OpenAPI and a calculation.
After a published non-prerelease, both tested architectures are published as
`ghcr.io/openaec-foundation/geotechniek-core:<release-version>` and `:latest`,
with provenance and an SBOM. The source commit and core/app versions are checked
against the release tag. The image becomes available only after the first
release containing this workflow; adding the workflow does not backfill older
releases. Manual runs only test a branch commit or an explicitly selected tag;
they never publish or deploy anything.
