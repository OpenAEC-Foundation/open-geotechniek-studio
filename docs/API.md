# Integration entry points

For new integrations use the stateless [headless Node core/API/MCP](../packages/core/README.md). It runs without a desktop UI, has explicit version/validation endpoints, an external-client smoke test and a trusted custom-importer boundary. The [native C ABI](../packages/native/README.md) covers settlement and snapshot validation. The [AWS deployment candidate](../deploy/aws/README.md) is separate and awaits runtime verification.

The legacy desktop-binary API below remains loopback-only and stateful. Raw GEF/BRO import and the old GEF writer are disabled because those paths could shift invalid columns or omit source channels. Its native reports and layer engine remain older implementations; use the shared Node core for the current interpretation/report contract. Do not expose this legacy service through a network proxy. For validated parsing use the Node core and pass CPT JSON snapshots into the desktop. IFC4x3 generation has been disabled because the legacy writer is not schema-valid; explicitly request experimental `ifcx` where needed. The default legacy IFC request will now return an error.

# Open Geotechniek Studio — REST API

Start de lokale API met:

```
open-geo-studio --serve            # default poort 8787
open-geo-studio --serve --port 8791
```

De server bindt uitsluitend op `127.0.0.1` (alleen lokaal bereikbaar,
geen authenticatie nodig of aanwezig). Voor nieuwe koppelingen zijn er de
opdrachten van `geo-cli`, zie onderaan.

`GET /api` geeft de volledige endpoint-catalogus machine-leesbaar terug.

## Overzicht

| Methode | Pad                          | Omschrijving |
|---------|------------------------------|--------------|
| GET     | `/api`                       | Zelfbeschrijvende endpoint-index |
| GET     | `/api/health`                | Status + aantal geladen CPT's |
| GET     | `/api/cpts`                  | Alle geparste CPT's (incl. meetdata) |
| POST    | `/api/cpts`                  | Gevalideerde `.ifcgeo` JSON-snapshot cachen |
| GET     | `/api/cpts/:id`              | Eén CPT (incl. meetdata) |
| DELETE  | `/api/cpts/:id`              | CPT uit de cache verwijderen |
| GET     | `/api/cpts/:id/layers`       | Indicatieve qc/Rf-laagdetectie |
| GET     | `/api/cpts/:id/csv`          | Meetdata als CSV (`text/csv`) |
| POST    | `/api/export/geojson`        | GeoJSON FeatureCollection van CPT-locaties |
| POST    | `/api/export/dwg`            | Tekening-geometrie naar DXF/DWG (bytes) |
| POST    | `/api/report`                | Multi-CPT PDF-rapport (`application/pdf`) |
| POST    | `/api/ifc`                   | Experimentele IFCX-snapshot genereren |
| POST    | `/api/project/ifcx`          | IFCX-preview van een tekening-state |
| POST    | `/api/bro/area`              | BRO-sonderingen binnen een bbox |
| POST    | `/api/bro/bores`             | BRO-boringen binnen een bbox |
| GET     | `/api/bro/cpt/:bro_id`       | BRO CPT-XML |
| GET     | `/api/bro/bore/:bro_id`      | BRO boring-XML |
| GET     | `/api/bro/meta/:kind/:bro_id`| BRO object-metadata (`kind`: `cpt` \| `bore`) |

Fouten komen terug als HTTP 400 met een leesbare platte-tekst-melding.
De request-body-limiet is 64 MB.

## Werkstroom: CPT importeren → analyseren → rapporteren

```bash
# 1. Parseer GEF met de gedeelde Node-core (zie packages/core/README.md).
# Schrijf het geretourneerde CPT-object naar gevalideerd.ifcgeo.
# Maak de JSON-request zonder shell-interpolatie van bestandsinhoud:
python3 - <<'PYTHON'
import json
from pathlib import Path
Path('cpt-request.json').write_text(json.dumps({
    'filename': 'gevalideerd.ifcgeo',
    'content': Path('gevalideerd.ifcgeo').read_text(),
}))
PYTHON
curl -s -X POST http://127.0.0.1:8787/api/cpts \
  -H "Content-Type: application/json" --data-binary @cpt-request.json
# → volledige CPT-JSON, het veld "id" gebruik je in de vervolg-calls

# 2. Legacy indicatieve lagen (gebruik analyzeLayers uit de Node-core voor de actuele laaginterpretatie)
curl -s http://127.0.0.1:8787/api/cpts/CPT000000036564/layers

# 3. Meetdata als CSV
curl -s http://127.0.0.1:8787/api/cpts/CPT000000036564/csv -o sondering.csv

# 4. PDF-rapport (sections optioneel; weggelaten = alle standaard-secties)
curl -s -X POST http://127.0.0.1:8787/api/report \
  -H "Content-Type: application/json" \
  -d '{
    "cpt_ids": ["CPT000000036564"],
    "project": { "title": "Voorbeeldproject", "client": "-", "location": "-",
                 "project_number": "P-001", "author": "API", "date": "2026-07-06" },
    "sections": { "cover": true, "coordTable": true, "map": true,
                  "perCpt": true, "sbtLegend": true, "metadata": false }
  }' -o rapport.pdf
```

## BRO rechtstreeks

```bash
# Sonderingen in een gebied (WGS84-bbox)
curl -s -X POST http://127.0.0.1:8787/api/bro/area \
  -H "Content-Type: application/json" \
  -d '{"bbox": {"min_lat": 51.812, "min_lon": 4.659, "max_lat": 51.816, "max_lon": 4.664}}'

# Boringen: zelfde body op /api/bro/bores

# Eén object ophalen en direct importeren
curl -s http://127.0.0.1:8787/api/bro/cpt/CPT000000036564 -o bro.xml
# → open de XML via de desktop-importer en lever de gevalideerde .ifcgeo-snapshot aan /api/cpts

# Metadata zonder de volledige XML
curl -s http://127.0.0.1:8787/api/bro/meta/cpt/CPT000000036564
```

## Exports

### GeoJSON

```bash
curl -s -X POST http://127.0.0.1:8787/api/export/geojson \
  -H "Content-Type: application/json" \
  -d '{"cpt_ids": ["CPT000000036564"]}'
```

### DXF / DWG

De body draagt de tekening-geometrie als platte entity-lijst per laag, in
meters (RD-coördinaten EPSG:28992, of een lokale oorsprong — de API neemt
de getallen letterlijk over). `format` is `"dxf"` (default, meest robuuste
round-trip) of `"dwg"`. De response is het CAD-bestand als bytes.

```bash
curl -s -X POST http://127.0.0.1:8787/api/export/dwg \
  -H "Content-Type: application/json" \
  -d '{
    "format": "dxf",
    "entities": [
      { "layer": "LIJNEN",      "type": "line",     "points": [[0,0],[50,25]] },
      { "layer": "VLAKKEN",     "type": "hatch",    "points": [[0,0],[10,0],[10,10]], "closed": true },
      { "layer": "SONDERINGEN", "type": "point",    "points": [[5,5]] },
      { "layer": "SONDERINGEN", "type": "text",     "points": [[6,6]], "text": "S1", "height": 1.2 },
      { "layer": "PERCELEN",    "type": "polyline", "points": [[0,0],[20,0],[20,20],[0,20]], "closed": true }
    ],
    "layer_colors": { "LIJNEN": 7, "VLAKKEN": 4, "SONDERINGEN": 5 }
  }' -o tekening.dxf
```

Entity-typen: `line` (2 punten), `polyline` (n punten, `closed` optioneel),
`point`, `text` (`text`, `height` in m, `rotation` in graden) en `hatch`
(gevuld vlak, ≥ 3 punten). `layer_colors` koppelt een ACI-kleurindex aan
een laagnaam (1 = rood, 2 = geel, 3 = groen, 4 = cyaan, 5 = blauw, 7 = wit).

Optioneel veld `images`: georefereerde afbeeldingen als
`{ name, ext, data_base64, insertion: [x, y], world_width, world_height,
rotation, px_w, px_h }`. Het CAD-bestand verwijst relatief naar
`<name>_afbN.<ext>`; plaats dat bestand zelf naast de DXF/DWG (de API geeft
alleen het CAD-bestand terug — de afbeeldingsbytes had de client al).

## IFC

```bash
# Experimenteel IFCX uit geladen CPT's; IFC4x3 is niet beschikbaar
curl -s -X POST http://127.0.0.1:8787/api/ifc \
  -H "Content-Type: application/json" \
  -d '{"cpt_ids": ["CPT000000036564"], "project": {"title": "Voorbeeld"}, "format": "ifcx"}'
```

`POST /api/project/ifcx` accepteert een volledige `.ifcgis`-payload (zoals
de desktop-app die opslaat) en geeft de IFCX-serialisatie terug — handig om
een situatietekening-state scriptmatig om te zetten.

## Opdrachten: scherm, opdrachtregel, AI en HTTP

Alles wat de app kan, is een opdracht met een vaste naam, zoals `calculation.update`. De knoppen, `geo-cli`, een
AI-assistent en een ander programma gebruiken dezelfde lijst ([commands.json](../apps/desktop/src/module/commands.json)).

```
geo-cli commands --json          de lijst, met de invoer van elke opdracht
geo-cli run --in a.ifcx --cmd 'project.update={"client":"Gemeente"}' --out b.ifcx
geo-cli send 'view.show={"view":"calculations"}'      in de open app
geo-cli connect                  koppel een AI-assistent
geo-cli mcp                      de MCP-server over stdio
geo-cli serve                    HTTP op 127.0.0.1; met --app in de open app
```

Een assistent krijgt twee tools: `geo_command_search` zoekt opdrachten en `geo_command_run` voert er een of meer uit, tot
de eerste fout. `open-geo-studio --mcp` start dezelfde server. De oude tools (`studio_*`) en `--mcp-studio` zijn weg; koppel
een assistent opnieuw met `geo-cli connect` of met de zin onder **AI** in de statusbalk.

| Vraag van `geo-cli serve` | Antwoord |
|---|---|
| `GET /v1/health`, `GET /v1/openapi.json` | Ook zonder sleutel |
| `GET /v1/tools` | Elke opdracht met zijn invoer |
| `POST /v1/tools/{opdracht}` | Voert de opdracht uit |
| `POST /mcp` | De MCP-server over HTTP |

De eerste regel op stdout is `{"url": "…", "key": "…"}`; elke vraag stuurt `Authorization: Bearer <key>` mee. Een vraag van
een webpagina wordt geweigerd. Een assistent leest en schrijft alleen in de mappen die de gebruiker koos (`app.folders`).

De invoer van een berekening staat bij de module: `calculation.modules` noemt ze, `calculation.get` geeft de invoer en
`calculation.update` wijzigt alleen de velden die je meegeeft. Onbekende velden en ongeldige modellen worden geweigerd
voordat er iets verandert. De conceptstatus en beperkingen van de rekenmodules blijven van toepassing.

## Brongetrouwe snapshots (2026.44.4)

Native CPT open/read/list bewaren en retourneren de volledige aangeleverde
`.ifcgeo`-JSON, inclusief onbekende meetkanalen en metadata. Het oudere getypeerde
rekenmodel is alleen een interne weergave. Snapshot-opslag en het bewerkbare
IFCX-projectgedeelte gebruiken de volledige bron. De GUI schrijft de actuele
CPT-status rechtstreeks, zodat latere markeringen en laaginterpretaties worden
meegenomen. Ruwe GEF/BRO-import via deze legacy service blijft uitgeschakeld.
