# Headless Open Geotechniek Studio: the HTTP API (`ogs serve`) and the `ogs` command line.
#
# Build from the repository root:   docker build -f deploy/Dockerfile -t geotechniek-core .
# HTTP API (a token is required outside loopback):
#   docker run -p 8788:8788 -e OGS_API_TOKEN=<secret> geotechniek-core
# Command line in the same image:
#   docker run --rm -v "$PWD:/work" -w /work geotechniek-core ogs compute pile-bearing-capacity input.json --cpt S1.gef
# MCP server on stdio:
#   docker run --rm -i geotechniek-core ogs mcp
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY apps/desktop/package*.json apps/desktop/
RUN npm --prefix apps/desktop ci --ignore-scripts
COPY apps/desktop/src apps/desktop/src
COPY packages/core packages/core
COPY scripts/build-core.mjs scripts/core-build-config.mjs scripts/gen-module-schemas.mjs scripts/
RUN node scripts/build-core.mjs && node --test --test-name-pattern="^(external consumer|module list|compute through the core)" packages/core/test.mjs

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production OGS_HOST=0.0.0.0 PORT=8788
COPY --from=build --chown=node:node /src/packages/core/dist ./dist
COPY --from=build --chown=node:node /src/packages/core/package.json /src/packages/core/README.md /src/packages/core/LICENSE /src/packages/core/NOTICE ./
RUN printf '#!/bin/sh\nexec node /app/dist/cli.mjs "$@"\n' > /usr/local/bin/ogs && chmod 755 /usr/local/bin/ogs
USER node
EXPOSE 8788
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node","--input-type=module","-e","const r=await fetch('http://127.0.0.1:8788/health');if(!r.ok)process.exit(1)"]
CMD ["ogs","serve"]
