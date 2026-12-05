# API-dekking: wat de app kan en wat headless kan

Per functie van Open Geotechniek Studio (lint, menu's, dialogen, imports, exports, extensies) staat
hier wat de headless kern (`@openaec/geotechniek-core`) biedt, in vier vormen:

- **core**: de bibliotheek (`import { … } from "@openaec/geotechniek-core"`);
- **HTTP**: HTTP API v1/v2 (`ogs serve`, Docker-image), pad;
- **MCP**: MCP-server op stdio (`ogs mcp`, `open-geo-studio --mcp`), toolnaam;
- **CLI**: de opdrachtregel `ogs` (ook `open-geo-studio --headless …`).

✔ = beschikbaar, ✘ = (nog) niet, n.v.t. = headless niet zinvol (met reden). De bewerkingen in het
deel "Bestanden en projecten" staan in één tabel (`packages/core/src/ops.ts`) waaruit HTTP, MCP, CLI
en OpenAPI worden gemaakt; `ogs ops` toont ze en `ogs call <naam> args.json` voert elke bewerking uit
met dezelfde JSON als HTTP en MCP. Alles is staatloos: gegevens gaan als argument mee (bestanden als
`{content, filename}`), er wordt tussen aanroepen niets bewaard.

Bij elke functie rekent de kern met de code van de app (zelfde rekenmodules, parsers, schrijvers en
rapporten); `test/parity.json` en `test/file-parity.json` leggen de uitkomsten van app en kern vast.

## Rekenmodules (lint Berekeningen)

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Modulelijst (Nieuw › module kiezen) | ✔ `listModules` | ✔ `GET /modules` | ✔ `list_modules` | ✔ `modules` | Alle 10 modules, ook die niet in de modulelijst van de app staan |
| Invoerscherm (velden, eenheden, standaardwaarden) | ✔ `moduleSchema`, `defaultInput` | ✔ `GET /modules/{id}/schema`, `POST …/default` | ✔ `module_schema`, `default_input` | ✔ `schema`, `default` | JSON Schema uit de TypeScript-typen; standaardwaarden uit een sondering zoals de app |
| Rekenen, toetsen en statusregel | ✔ `compute` | ✔ `POST /modules/{id}/compute` | ✔ `compute_module` | ✔ `compute` | Zelfde getallen, u.c. en statusregel |
| Rapport per berekening (PDF, ook funderingsadvies) | ✔ `report` | ✔ `POST /modules/{id}/report` | ✔ `module_report` | ✔ `report` | Funderingsadvies: de twee WebGL-figuren van het 3D-model ontbreken in Node (zie README) |
| Draagvermogentabel (weergave Tabel) | ✔ `capacityTable` | ✔ `POST /pile/capacity-table` | ✔ `capacity_table` | ✔ `capacity-table` | Rc;net;d per sondering, maat en niveau, en de keuze per maat |
| Export paalplan (2 CSV-bestanden) | ✔ `pilePlan` | ✔ `POST /pile/pile-plan` | ✔ `pile_plan` | ✔ `pile-plan` | |
| Instellingen van een berekening (paalfactoren, standaardreeksen, norm, trajectkeuze) | ✔ | ✔ | ✔ | ✔ | Velden van de invoer (`presets`, `standard`, `projectFactors`, …), zie het schema |
| Kalendering | ✔ | ✔ | ✔ | ✔ | Modules `driving-assessment` en `kalendering` |
| Plaatsing van een berekening in het projectmodel | ✔ | ✔ | ✔ | ✔ | Veld `placement` van een berekening in het project (`project_save`); geometrie als CAD-objecten met `project_placements`. Het tekenen op de kaart zelf is n.v.t. (interactief) |
| Toelichting (methode), weergaven Model/Afdruk | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Schermweergave; de inhoud staat in het rapport |
| Oudere invoer (migratie) | ✔ `migrateInput` | ✔ (bij compute) | ✔ | ✔ | Opgeslagen berekening `{moduleId, inputVersion, input, cpts}` |

## Projecten (Bestand)

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Project openen (.ifcgeo, .ifcgis, .ifcx) | ✔ `readProject`, `loadProject`, `projectSummary` | ✔ `POST /project/read` | ✔ `project_read` | ✔ `project info [--full]` | Ook de IFCX-vorm die de desktop-app schrijft |
| Nieuw project, opslaan, opslaan als | ✔ `saveProject` | ✔ `POST /project/save` | ✔ `project_save` | ✔ `project new`, `project add` | Schrijft het projectformaat van de app (ifcgis-0.4, .ifcgeo); de app opent het. Tekening, kaartlagen en ondergrond uit het bestand blijven ongewijzigd |
| Projectgegevens (Projectinfo) en rapportteksten | ✔ | ✔ | ✔ | ✔ | `meta` (titel, opdrachtgever, … `report_texts`) |
| Sonderingen, boringen en berekeningen toevoegen | ✔ | ✔ | ✔ | ✔ | `project_save` met `cpts`, `bores`, `calculations` (zelfde id vervangt) |
| Heel project doorrekenen | ✔ `computeProject` | ✔ `POST /project/compute` | ✔ `project_compute` | ✔ `project compute` | Elke berekening met de sonderingen en de andere berekeningen als context (funderingsadvies) |
| Projectrapport (sonderingsrapport + rapport per berekening) | ✔ `projectReports` | ✔ `POST /project/report` | ✔ `project_report` | ✔ `project report -o map` | `part`: `cpts`, een berekening-id of alles |
| Recente bestanden, sluiten, tabbladen | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Vensterbeheer |
| Afdrukken (Bestand › Afdrukken) | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Gebruik de PDF |
| Importeren uit sjabloon | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Een sjabloon is een projectbestand: `project add` op een kopie |

## Imports (Bestand › Openen, lint)

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Bestand openen met herkenning van het soort | ✔ `readFile` | ✔ `POST /files/read` | ✔ `read_file` | ✔ `read` | Zelfde indeling als de app (`types/sourceKind.ts`); base64 met herkenning van de tekenset |
| GEF-CPT | ✔ `parseDocument`, `parseCpts` | ✔ `/parse`, `/files/read` | ✔ `parse_gef`, `read_file` | ✔ `parse`, `read` | Met bronvalidatie |
| BRO-XML CPT (ook meer per bestand, met dissipatietests) | ✔ | ✔ | ✔ | ✔ | Overal waar een sondering als bron mag (`{content, filename}`) |
| GEF-BORE en BRO BHR-GT (boorstaat) | ✔ `parseBore`, `toBore` | ✔ | ✔ | ✔ `read`, `--bore` | |
| BRO GMW (grondwaterput) | ✔ | ✔ | ✔ | ✔ | `read_file`, `bro_fetch` |
| Sonderingsnapshot (.ifcgeo/.json) | ✔ | ✔ | ✔ | ✔ | |
| Dissipatietest (GEF) aan sondering koppelen | ✔ `dissipation` | ✔ `POST /cpt/dissipation` | ✔ `cpt_dissipation` | ✔ `dissipation` | Koppeling op #PARENT/test-id zoals de app |
| Magnetometersondering | ✔ `magnetometer` | ✔ `POST /cpt/magnetometer` | ✔ `cpt_magnetometer` | ✔ `magnetometer` | Kanalen uit GEF/BRO; uitwerking en instellingen |
| Coördinaten inlezen (Sondeerbedrijf) | ✔ `applyCoordinates` | ✔ `POST /cpt/coordinates` | ✔ `cpt_coordinates` | ✔ `coordinates` | |
| ifcgeo/IFCX met projectgegevens | ✔ | ✔ | ✔ | ✔ | Als project |
| Sondering uit scan (digitaliseren) | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Interactief overtrekken op een afbeelding; het resultaat is een gewone sondering die headless verder kan |
| Image/PDF-overlay en kader (SVG) in de situatietekening | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Onderdeel van het interactieve tekenen |

## BRO

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Sonderingen en boringen zoeken in een gebied (kaart) | ✔ `broSearch` | ✔ `POST /bro/search` | ✔ `bro_search` | ✔ `bro search` | WGS84 of RD; gebied opgedeeld bij meer dan 2000 objecten, zoals de kaart. Netwerk |
| Object ophalen en openen (CPT, BHR-GT, GMW) | ✔ `broFetch` | ✔ `POST /bro/fetch` | ✔ `bro_fetch` | ✔ `bro get` | Netwerk |
| BRO-XML registratieverzoek (Sondeerbedrijf › BRO-XML) | ✔ `broXml` | ✔ `POST /cpt/bro-xml` | ✔ `bro_xml` | ✔ `bro-xml` | Met de controles van het exportscherm; ontbrekende verplichte gegevens komen in `issues` |

## Exports

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| GEF (Opslaan als) | ✔ `exportCpt(…, "gef")` | ✔ `POST /cpt/export` | ✔ `cpt_export` | ✔ `export --to gef` | Zelfde schrijver; weigert net als de app een bron met herstelde records |
| CSV meetdata (Bestand › Exporteren) | ✔ | ✔ | ✔ | ✔ `export --to csv` | Eén schrijver voor app en kern (`utils/cptExport.ts`) |
| Sonderingsnapshot (.ifcgeo) | ✔ | ✔ | ✔ | ✔ `export --to json` | |
| GeoJSON locaties | ✔ `cptGeoJson` | ✔ `POST /cpt/geojson` | ✔ `cpt_geojson` | ✔ `geojson` | |
| BRO-XML | ✔ | ✔ | ✔ | ✔ | Zie BRO |
| IFCX project (IFC-tab, 3D-model) | ✔ `projectIfcx` | ✔ `POST /project/ifcx` | ✔ `project_ifcx` | ✔ `project ifcx` | |
| IFCX ondergrondmodel | ✔ | ✔ | ✔ | ✔ `project ifcx --subsurface` | Met de ondergrond die in het project staat |
| DXF/DWG van de situatietekening | ✘ | ✘ | ✘ | ✘ | De tekening wordt opgebouwd in de React-weergave (kaarttegels, canvas) en geschreven door de oudere Rust-code. Wel headless: de geplaatste berekeningen als CAD-objecten (`project_placements`), het formaat van `/api/export/dwg` van de oudere `--serve` |
| PDF/afdruk van de situatietekening | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Kaartbeeld en lay-out uit het venster |
| Kaart of 3D-venster als afbeelding (PNG) | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Schermafdruk van een weergave (kaarttegels, WebGL) |

## Rapporten

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Sonderingsrapport (Rapport › PDF) met onderdelen | ✔ `cptReport` | ✔ `POST /cpt/report` | ✔ `cpt_report` | ✔ `cpt-report` | Onderdelen als in de app; kaart offline tenzij `basemap` |
| Sondeerrapport van het lint Sondeerbedrijf | ✔ `sections: "sondeerrapport"` | ✔ | ✔ | ✔ `--sondeerrapport` | Vaste opbouw van het lint |
| Boorstaat (per boring) | ✔ | ✔ | ✔ | ✔ `--bore` | Boorstaten in het sonderingsrapport; ook alleen boringen |
| Dissipatie- en magnetometerpagina's | ✔ | ✔ | ✔ | ✔ | `sections.dissipation`, `sections.magnetometer` |
| Testrapport per sondering (NEN-EN-ISO 22476-1), bewerkingenlogboek | ✔ | ✔ | ✔ | ✔ | `sections.testReport` |
| Rapport per berekening, funderingsadvies | ✔ | ✔ | ✔ | ✔ | Zie Rekenmodules |
| Capaciteitstabel in het paalrapport | ✔ | ✔ | ✔ | ✔ | `input.capacityTable` |
| Projectrapport | ✔ | ✔ | ✔ | ✔ | `project report` |
| Rapport bekijken in de systeemviewer | n.v.t. | n.v.t. | n.v.t. | n.v.t. | |

## Sondering bewerken en analyseren

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Meetwaarden bewerken met logboek | ✔ `editCpt` | ✔ `POST /cpt/edit` | ✔ `cpt_edit` | ✔ `edit` | Alle 8 bewerkingen; logboek (tijd, wie, waarom) in de sondering; origineel blijft; `reset` |
| Lagenanalyse (indicatief qc/Rf) | ✔ `cptLayers` | ✔ `POST /cpt/layers` | ✔ `cpt_layers` | ✔ `layers` | Met instellingen (minimumdikte, hysterese) |
| Laagindeling opslaan (instellingen of handmatige lagen) | ✔ `layerInterpretation` | ✔ `POST /cpt/layer-interpretation` | ✔ `cpt_layer_interpretation` | ✔ `layers --manual/-o` | Gaat mee in projecten en rapporten |
| 3D-grondmodel | ✔ `soilModel` | ✔ `POST /cpt/soil-model` | ✔ `soil_model` | ✔ `soil-model` | Criterium draagkrachtige laag instelbaar |
| Dissipatietest uitwerken en keuzes (kanaal, u0, Ir, conus) | ✔ | ✔ | ✔ | ✔ `--changes` | Keuzes blijven in de sondering |
| Bronvalidatie (validatiepaneel) | ✔ `validationOf` | ✔ | ✔ | ✔ | Rapport bij het inlezen; records aan- of uitzetten in het paneel is ✘ (interactief, niet als bewerking vastgelegd) |
| Boorstaat bewerken, boring toevoegen | ✔ (JSON) | ✔ | ✔ | ✔ | Een boring is JSON (`layers`); `project_save` neemt haar op en controleert de lagen bij het lezen. De editor zelf is interactief |
| Grafiekweergave (zoom, naast/over elkaar) | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Schermweergave |

## Ondergrond, kaart en tekening

| Functie in de app | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Ondergrondgegevens ophalen (REGIS II, GeoTOP, peilbuizen) | ✘ | ✘ | ✘ | ✘ | Open: de ophaalcode zit aan de toestand van het 3D-venster vast. Wat in een project staat gaat wel mee (opslaan, IFCX) |
| Kaart: meten, adres zoeken, kaartlagen, topotijdreis | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Kaartweergave |
| Situatietekening: plaatsen, tekenen, maatlijnen, sonderingsraster | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Interactief tekenen; de opgeslagen tekening blijft in het projectbestand staan |
| Offertes opvragen (extensie) | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Verstuurt verzoeken namens de gebruiker; alleen vanuit het venster |
| 3D-model: vensters, sectiebox | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Weergave; het model zelf: `soil_model`, `project_ifcx` |

## Instellingen die de uitkomst raken

| Instelling | core | HTTP | MCP | CLI | Opmerking |
| --- | --- | --- | --- | --- | --- |
| Norm(versie), trajectkeuze, paalfactoren, standaardreeksen | ✔ | ✔ | ✔ | ✔ | Invoervelden van de module (schema) |
| Huisstijl van rapporten | ✔ `brand` | ✔ `brand` | ✔ `brand` | ✔ `--brand` | Logo en afbeeldingen als PNG/JPEG data-URL |
| Bedrijfsprofiel (Sondeerbedrijf) | ✔ `company` | ✔ `company` | ✔ `company` | ✔ `--company` | Huisstijl en uitvoerder zoals het lint |
| Taal | ✔ `lang` | ✔ `lang` | ✔ `lang` | ✔ `--lang` | 10 talen van de app |
| Lagenanalyse-instellingen | ✔ | ✔ | ✔ | ✔ | Zie Sondering |
| Huisstijl uit de cloud (tenant) | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Vraagt aanmelding in de app; geef headless `brand` mee |
| Thema, snapafstand bij slepen, extensies aan/uit | n.v.t. | n.v.t. | n.v.t. | n.v.t. | Bediening van het venster; headless is alles beschikbaar |

## Andere ingangen

| Ingang | Wat | Opmerking |
| --- | --- | --- |
| `open-geo-studio --headless <ogs-opdracht>` | Alles van `ogs`, via de geïnstalleerde app | Geen venster, ook zonder beeldscherm |
| `open-geo-studio --mcp` | MCP-server van de kern (`ogs mcp`) | Zonder `ogs` naast de app: de oudere server (zie onder) |
| `open-geo-studio --mcp-legacy` | De oudere Rust-MCP-server | Eigen toestand (CPT-cache), tenants, `export_csv/geojson`, `ifc_generate`; blijft voor bestaande koppelingen |
| `open-geo-studio --serve` | De oudere Rust-REST-API (poort 8787) | O.a. `/api/export/dwg` (DXF/DWG uit CAD-objecten) |
| `open-geo-studio --mcp-studio` | Bediening van het open venster | Ongewijzigd; vraagt een draaiend venster |

### Oudere `--mcp`-tools en hun opvolger

| Oudere tool (`--mcp-legacy`) | In de kern |
| --- | --- |
| `cpt_open`, `cpt_list`, `cpt_close` (cache) | staatloos: `read_file`; sonderingen gaan als argument mee |
| `cpt_detect_layers` | `cpt_layers` |
| `cpt_save_as` | `cpt_export` |
| `project_open_ifcgis(_full)`, `project_save_ifcgis(_full)` | `project_read`, `project_save` |
| `project_preview_ifcx`, `ifc_generate`, `ifc_*_generated` | `project_ifcx` |
| `export_csv`, `export_geojson` | `cpt_export` (csv), `cpt_geojson` |
| `bro_fetch_area`, `bro_fetch_bores`, `bro_fetch_cpt`, `bro_fetch_bore`, `bro_fetch_object_metadata` | `bro_search`, `bro_fetch` |
| `report_preview`, `report_generate`, `generate_report` | `cpt_report`, `module_report`, `project_report` |
| `list_tenants`, `list_templates`, `get_brand`, `extensions_*`, `get_app_state` | geen opvolger: tenants en extensies zijn instellingen van de app; huisstijl gaat headless als `brand` mee |
