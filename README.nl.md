[English](README.md) · **Nederlands**

<div align="center">

# Open Geotechniek Studio

**Lees Nederlandse sonderingen en boringen, zet ze op de kaart en de situatietekening, en maak er rapporten en paalberekeningen van die je regel voor regel kunt nalopen.**

[![Release](https://img.shields.io/github/v/release/OpenAEC-Foundation/open-geotechniek-studio?label=release&color=D97706)](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest)
[![CI](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/actions/workflows/ci.yml)
[![Licentie](https://img.shields.io/github/license/OpenAEC-Foundation/open-geotechniek-studio)](#licentie)
![Talen](https://img.shields.io/badge/talen-10-informational)

### [Download](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest)

![Een sondering op het tabblad Home: conusweerstand, plaatselijke wrijving en wrijvingsgetal tegen de diepte in m NAP, met de indicatieve grondzones en de locatiekaart](docs/images/readme/hero.png)

</div>

Open Geotechniek Studio is een desktopapp voor geotechnisch ingenieurs en adviseurs in Nederland. Je leest er sonderingen (GEF en BRO-XML) en boringen (BRO BHR-GT) mee in, haalt ze op een kaart op uit de Basisregistratie Ondergrond, zet ze op een situatietekening en maakt er PDF-rapporten en conceptberekeningen voor palen van.

De app draait op Windows, macOS en Linux.

## Probeer het

[Download de installer](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest) voor je platform en start de app. Open een `.gef`- of BRO-`.xml`-bestand, of ga naar **Kaart** en kies **Laad gebied** om alle sonderingen en boringen in de buurt uit de BRO op te halen.

## Download

Elke release staat op de [releasepagina](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/releases/latest).

| Platform | Installer |
|----------|-----------|
| **Windows** | `.exe`-installer (x64, NSIS) |
| **macOS** | `.dmg` (universeel: Apple silicon en Intel) |
| **Linux** | `.deb`, `.AppImage` (x64) |

De OpenAEC-launcher houdt de app bij; zonder de launcher installeer je een nieuwe versie over de oude heen. Je projecten zijn gewone bestanden en blijven staan waar ze staan. Elk bestand is ondertekend: Windows met Authenticode en een tijdstempel, macOS met een Developer ID en door Apple genotariseerd, Linux met de OpenPGP-sleutel van OpenAEC en een buildattestatie. `SHA256SUMS.txt` bevat de controlesom van elk bestand.

## Waarom deze app?

- **Vrij en open.** MIT-licentie. Geen licentiekosten, geen account, geen lock-in.
- **Open formaten.** GEF en BRO-XML erin, GEF, CSV en GeoJSON eruit; een heel project is één `.ifcx`-bestand (IFC5 JSON) dat je zelf kunt lezen.
- **BRO en PDOK op de kaart.** Laad met één klik de sonderingen en boringen in een gebied, op luchtfoto's, gebouwen, percelen en hoogtes.
- **Rapporten die je kunt overdragen.** Voorblad, coördinatentabel, overzichtskaart en een pagina per sondering, in de huisstijl van OpenAEC.
- **Berekeningen die je kunt nalopen.** Elke paalberekening toont de formule, de ingevulde waarden en de uitkomst, naast de invoer.
- **Geverifieerd waar het telt.** De rekenkern van de horizontale paal komt binnen 0,005 % overeen met gesloten oplossingen en een onafhankelijke rekenmethode.
- **Werkt met een AI-assistent.** Alles wat je met een knop doet, kan een assistent ook, in het geopende venster. Je ziet wat hij doet en maakt het met Ctrl+Z ongedaan.

## Schermafbeeldingen

| | |
|---|---|
| ![Een sondering met qc, fs en Rf tegen de diepte en de indicatieve grondzones](docs/images/readme/hero.png) **Een sondering met indicatieve grondzones** | ![Een BRO-boring met grondlagen, bijmengingen en humusgehalte](docs/images/readme/borehole.png) **Een BRO-boring met grondlagen** |
| ![Het PDF-rapport met voorblad, coördinatentabel en een pagina per sondering](docs/images/readme/report.png) **Het PDF-sonderingsrapport** | ![Een situatietekening op A3 met een sonderingsraster en de titelbalk](docs/images/readme/site-plan.png) **Een situatietekening met sonderingsraster** |
| ![Een 3D-grondmodel, geïnterpoleerd tussen zeven sonderingen, met NAP-schaal](docs/images/readme/soil-model-3d.png) **Een 3D-grondmodel uit de sonderingen** | ![Het 3D-model opengesneden, met de sonderingen, de conusweerstand en de draagkrachtige laag](docs/images/readme/soil-model-3d-section.png) **Het 3D-model opengesneden bij de sonderingen** |

## Sonderingen en boringen

- **GEF 1.x en BRO-XML.** CPT_O en CPT_O_DP, en boringen uit BHR-GT. Dissipatietests (GEF-DISS) komen bij hun sondering, met het verloop van de waterspanning en t50. Importmeldingen blijven bij het project en zijn als CSV of JSON te exporteren.
- **De sonderingsgrafiek.** Conusweerstand qc, plaatselijke wrijving fs, wrijvingsgetal Rf en waterspanning u2 tegen de diepte in m NAP, met indicatieve qc/Rf-grondzones. De zones zijn indicatief; het is geen genormaliseerde classificatie.
- **Meerdere sonderingen naast elkaar.** Schaal de kolommen mee met de zoom, of laat ze in het venster passen.

## Kaart en situatietekening

- **Kaart.** PDOK-achtergrondkaarten, luchtfoto's 2016–2025, BAG-gebouwen, kadastrale percelen, bestemmingsplannen, BGT en hoogtes, met een meetlat. Laad de BRO-sonderingen en -boringen in het zichtbare gebied.
- **Situatietekening.** Een vast A2- of A3-blad op ware schaal, met sonderingsmarkeringen, een sonderingsraster, maatlijnen, RD-coördinaten, onderleggers uit PDF of afbeeldingen, snappen op gebouwen en percelen, en een titelbalk.

**Grond op camera** (op de telefoon: open de webapp met `#grondcamera` achter het adres) toont het
camerabeeld met de grondkolom uit GeoTOP op je positie, met de nauwkeurigheid van de positie en van
het model. Met **Schacht** kijk je in een ronde schacht onder je voeten: de wand toont de lagen op hun
diepte en beweegt mee als je de telefoon kantelt. De plaats in het beeld is een benadering.

## 3D-grondmodel

- **Opgebouwd uit de sonderingen.** Elke sondering met RD-coördinaten wordt een kolom in haar laagkleuren, met de conusweerstand ernaast. Tussen de sonderingen wordt de grondsoort per cel geïnterpoleerd met inverse-afstandsweging. Het model is indicatief: tussen sonderingen is de laagopbouw een aanname.
- **Draagkrachtige laag en paalpunten.** De bovenkant van de draagkrachtige laag per sondering, als geïnterpoleerd vlak, en de paalpuntniveaus uit de paalberekeningen.
- **Erin kijken.** Overhoogte, dekking, een doorsnede langs beide assen, afgraven van boven en grondsoorten aan en uit.
- **Aanzichten en export.** 3D, boven, voor en zij, en het beeld als PNG.

## IFC5-export (IFCX)

- **Het hele grondonderzoek in één open bestand.** Via het IFC-tabblad of het 3D-model exporteer je het project als IFC5 (IFCX alpha), het JSON-formaat van de volgende IFC-generatie, volgens de geotechnische voorbeelden van buildingSMART.
- **Sonderingen** als `IfcBorehole` met metadata, de volledige reeksen qc, fs, Rf en u2 en de laagindeling, elke laag in de kleur van de grondsoort.
- **3D-grondmodel** als `IfcGeomodel` met per grondsoort een `IfcGeotechnicalStratum`, gekoppeld aan de lagen in de sonderingen waarop het rust, plus de bovenkant van de draagkrachtige laag en de palen uit de paalberekeningen.
- **Gegeorefereerd** in RD (EPSG:28992), NAP (EPSG:5709) en WGS84, zodat een openBIM-platform het op de kaart zet.

![De geëxporteerde IFCX in de IFC5-viewer van buildingSMART: sonderingen, grondlagen en modelboom](docs/images/readme/ifcx-viewer.png)

## Paalberekeningen

De berekeningen zijn **concept**: ze tonen elke stap, maar vervangen geen gecontroleerd ontwerp.

- **Draagvermogen van een enkele paal.** Stalen, betonnen en houten palen, ook hout met een betonopzetter. Het rekenblad toont de invoer en de sondering naast de uitgewerkte uitdraai, met afdrukvoorbeeld en PDF.
- **Draagvermogentabel.** Rc;net;d per sondering voor een reeks paalmaten en puntniveaus. Geef het gezochte draagvermogen op, bijvoorbeeld 500–1000 kN, en zie per maat de kortste paal die het haalt en hoeveel het puntniveau tussen de sonderingen varieert. Het rapport bevat een paar uitgewerkte voorbeelden en daarna de tabellen.
- **Horizontaal belaste paal.** Een ligger op lineaire of niet-lineaire grondveren, met laagcorrectie. De invoer is een tekening van de doorsnede met de wapening en niveaus in m NAP. De uitdraai bevat de lijnen van verplaatsing, moment (aan de getrokken zijde) en dwarskracht, de grondreactie per laag, de N–M-interactie en een PDF-rapport. Zie de [verificatie](apps/desktop/src/calc/modules/laterally-loaded-pile/VERIFICATIE.md).
- **Beoordeling kalendering.** De verwachte kalender per tocht uit de sondering, de paalmaat en de slagenergie van het blok (vuistregel N = tocht · D² · qc / E), naast de getelde slagen. Het is een controle of de kalender bij de sondering past, geen draagvermogensberekening; een verschil tot ongeveer 50 % is gewoon.
- **Instellingen per berekening.** Paalfactoren (tabel- of projectwaarde), standaard maatreeksen, beddingswaarden en pu-profielen per grondsoort.

De ondersteunde paalsystemen en hun grenzen staan in [PAALSOORTEN.md](apps/desktop/src/calc/modules/pile-bearing-capacity/PAALSOORTEN.md) en [HISTORISCHE-NORMEN.md](apps/desktop/src/calc/modules/pile-bearing-capacity/HISTORISCHE-NORMEN.md).

## Uitwisseling

| Formaat | Openen | Opslaan / exporteren |
|---------|--------|----------------------|
| **GEF** (`.gef`) | Ja | Ja, GEF-CPT 1.1.2 |
| **BRO-XML** sondering en BHR-GT | Ja | Nee |
| **Project** (`.ifcx`) | Ja | Ja |
| **IFCX** | Ja | Ja, experimentele momentopname |
| **IFC4x3** (STEP) | Ja, om te bekijken | Nee: de oude export was niet schema-geldig en staat uit |
| **CSV**, **GeoJSON** | Nee | Ja |
| **PDF** | Nee | Ja: sonderingsrapport, situatietekening, paalrapporten |

Een projectbestand bewaart de sonderingen, de importmeldingen, de situatietekening en de berekeningen, elk als eigen node. Wat andere software in het bestand zette, blijft bij het opslaan staan, net als wijzigingen die iemand anders er intussen in opsloeg. Oudere `.ifcgeo`- en `.ifcgis`-projecten blijven te openen en houden hun formaat; met **Opslaan als** worden ze `.ifcx`.

## Verbinden met AI

Een AI-assistent werkt met dezelfde opdrachten als de knoppen: bestanden openen, berekeningen toevoegen en aanpassen, rapporten maken en opslaan. Is de app open, dan werkt hij in het document dat voorstaat; je ziet elke wijziging en kunt haar ongedaan maken.

1. Klik in de statusbalk op **AI** en kopieer de zin voor je assistent, of voer `geo-cli connect` uit.
2. Kies daar ook of een assistent erin mag, welke mappen hij mag gebruiken en wat er gebeurt als de app dicht is.

De koppeling werkt alleen op je eigen computer, met een sleutel die bij elke start nieuw is. Is de OpenAEC-launcher geïnstalleerd, dan geldt de keuze die je daar maakte. Zie [docs/API.md](docs/API.md).

## Gedeelde Linux-omgeving

De Linux-app draait ook in een gedeelde, gestreamde omgeving zoals OpenAEC Linux in de
SuperCloud. Daar zit alles in één image, dus deze app heeft geen eigen Docker-image: de AppImage
van elke release wordt uitgepakt met `--appimage-extract` en gestart met `AppRun [bestand]`. Hij
heeft geen FUSE, GPU, systeemvak, sleutelbos of meldingendienst nodig. Elke release wordt eerst zo
gestart en pas daarna gepubliceerd; het geheugengebruik in rust staat in de releasenotes.

| Variabele | Betekenis |
|---|---|
| `OPENAEC_BEHEERD=1` | De omgeving regelt de versies. De app zoekt zelf nooit naar updates |
| `OPENAEC_MAP` | Map van de gebruiker; de bestandsvensters beginnen hier |
| `OPENAEC_TAAL` | Taal, zoals `nl` of `en` |
| `OPENAEC_MCP_POORT`, `OPENAEC_MCP_GEHEIM` | Vaste poort op `127.0.0.1` en geheim (minstens 16 tekens) waarmee de omgeving de open app bereikt: `/v1/tools/{opdracht}` en `/mcp`, met `Authorization: Bearer <geheim>`. Verzoeken van een webpagina worden geweigerd |

Bij `SIGTERM` schrijft de app elk gewijzigd project naar `Herstel` in `OPENAEC_MAP` en stopt
daarna. De bestanden die de gebruiker opende blijven zoals ze zijn.

De app stuurt geen gebruiksgegevens. Verbinding maakt hij alleen voor wat de gebruiker vraagt: BRO
en PDOK (sonderingen, boringen, kaarten, adressen), de kaartachtergronden, de ondergrondmodellen,
het feedbackformulier en, na aanmelden, de omgeving van het bedrijf.

## Opdrachtregel

`geo-cli` wordt naast de app geïnstalleerd en werkt zonder venster: GEF en BRO-XML lezen, berekeningen toevoegen en wijzigen, en rapporten en `.ifcx` schrijven. Een script, een AI-assistent en een ander programma gebruiken dezelfde opdrachten; `geo-cli commands` noemt ze.

```
geo-cli commands
geo-cli run --in project.ifcx --cmd 'calculation.add={"module":"tension-pile"}' --cmd 'report.export={"path":"C:/work/report.pdf"}' --out project.ifcx --overwrite
geo-cli mcp --headless --read-root C:/work --write-root C:/work
geo-cli serve
```

`mcp` en `serve` lezen en schrijven alleen in de mappen die je noemt. Zonder `--headless` werkt `mcp` in de open app, en `serve --app` ook; `geo-cli send` geeft de open app één opdracht. De overzichtskaart in een rapport toont het RD-raster zonder luchtfoto, omdat de module niet bij het netwerk kan.

## Testen en betrouwbaarheid

- **707 unit- en componenttests in 86 bestanden** in `apps/desktop/src`, met Vitest bij elke pull request en elke push naar `main`.
- **35 vergelijkingen voor de rekenkern van de horizontale paal** met gesloten oplossingen (Hetényi, Matlock & Reese) en een onafhankelijke differentieoplossing, in `verification.test.ts`.
- **Regressie van het draagvermogen** tegen een externe referentieberekening (`984.pdf`) en 100 openbare referentiegevallen, in de tests `verification-984*` en `public-reference`.
- **Releasecontroles**: gelijke versienummers, Blueprint-bestanden, handtekeningen van elke installer en de native SDK op Windows, macOS en Linux.

Bron van de tellingen: `npx vitest run` in `apps/desktop` op `main`, en de genoemde bestanden.

## Huidige beperkingen

- **De berekeningen zijn concept.** Ze zijn indicatief en dragen een conceptmarkering op het scherm en in elke PDF.
- **De horizontale paal heeft geen standaard p-y-krommen voor klei en zand.** Hij rekent met lineaire veren of een hyperbolische projectwet; de gepubliceerde referentiegevallen die die krommen nodig hebben, staan op een lijst maar zijn nog niet vergeleken.
- **De rekenmodules en hun rapporten zijn alleen Nederlandstalig.** De rest van de interface is in tien talen beschikbaar.
- **Bijwerken gaat via de OpenAEC-launcher.** Zonder de launcher installeer je een nieuwe versie over de oude heen.
- **De IFC4x3-export staat uit.** Gebruik de IFCX-momentopname tot er weer een schema-geldige export is.

Iets gevonden? [Maak een issue aan](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/issues).

## Onder de motorkap

Een Tauri 2-desktopapp met een interface in React en TypeScript; de sonderingsparsers, grafieken en native rapporten zijn Rust-crates uit [crates-warehouse](https://github.com/OpenAEC-Foundation/crates-warehouse). Dezelfde GEF/BRO-parser draait ook als headless [Node-core met HTTP-API en MCP](packages/core/README.md) en als [native SDK met C ABI](packages/native/README.md); zie de [capabilitymatrix](docs/READINESS.md). Het uiterlijk, de lettertypen en de iconen komen uit [OpenAEC Blueprint](https://github.com/OpenAEC-Foundation/OpenAEC-Blueprint); de vastgelegde broncommit staat in `apps/desktop/src/styles/blueprint/SOURCE.json`.

## Bijdragen

- **Probeer het op een echt project** en meld fouten of ontbrekende functies als [issue](https://github.com/OpenAEC-Foundation/open-geotechniek-studio/issues/new). Beschrijf wat je deed, wat je verwachtte en wat er gebeurde. De feedbackknop in de app maakt het issue voor je aan.
- **Deel testbestanden.** GEF- en BRO-bestanden die verkeerd worden ingelezen, zijn de nuttigste foutmeldingen.
- **Schrijf code.** Open eerst een issue voor een grotere wijziging, daarna een pull request. Wijzigingen aan de interface volgen [OpenAEC Blueprint](https://github.com/OpenAEC-Foundation/OpenAEC-Blueprint).

## Snel aan de slag (ontwikkelaars)

```bash
git clone https://github.com/OpenAEC-Foundation/crates-warehouse.git
git clone https://github.com/OpenAEC-Foundation/open-geotechniek-studio.git
cd open-geotechniek-studio/apps/desktop
npm ci
npm run tauri dev
```

Vereist Node.js 22, Rust stable en de [Tauri 2-vereisten](https://v2.tauri.app/start/prerequisites/) voor je platform. `crates-warehouse` moet naast deze repository staan. `npm test` draait de tests; `python scripts/build_readme_images.py --check` controleert de README-beelden.

Versienummers volgen het OpenAEC-schema `JJJJ.W.N`: jaar, ISO-week zonder voorloopnul en een volgnummer binnen de week dat bij 0 begint, zoals `2026.45.5`. `python scripts/version.py --next` zet de volgende versie; een tag `vJJJJ.W.N` start de ondertekende release. Zie [docs/RELEASE.md](docs/RELEASE.md) voor ondertekening en testbuilds.

Open Geotechniek Studio hoort bij de apps van de [OpenAEC Foundation](https://github.com/OpenAEC-Foundation). Sonderingen en boringen komen uit de [BRO](https://basisregistratieondergrond.nl/), de kaartlagen uit [PDOK](https://www.pdok.nl/).

## Licentie

MIT. Zie [LICENSE](LICENSE).

## Merken

Windows, macOS en andere namen van besturingssystemen en diensten zijn merken van hun eigenaren. Open Geotechniek Studio is een onafhankelijk project en is niet aan hen verbonden, door hen goedgekeurd of gesponsord.

## SuperCloud-werkplek (ontwikkeling)

`npm run build:platform` in `apps/desktop` maakt `dist-platform/` met relatieve
paden en `mcp-tools.json`. Openen en opslaan gebruiken de bestands-id, versie en
alleen-lezen status uit Docs. Instellingen, taal en thema komen van de host.
De assistent gebruikt dezelfde Studio-bewerkingen als de desktopversie; bestanden
openen en in Docs bewaren doet de gebruiker. PDF, CSV en afbeeldingen blijven
downloads. Externe BRO/PDOK-kaarten en eigen account- en extensie-instellingen
zijn in deze bundel niet beschikbaar.

Start na de bouw `node scripts/serve-platform-test.mjs` vanuit de repository en
open `http://127.0.0.1:3022`. De proef gebruikt uitsluitend synthetische bestanden
in een iframe met `sandbox="allow-scripts allow-modals"` en uitgeschakelde fetches.
De knoppen testen de assistent, versiegewijs opslaan, Opslaan als, alleen-lezen,
hostfouten en een later gekoppelde host (`?late=1`).
`node scripts/check-platform.mjs` controleert de uitgevoerde bundel; dit draait ook
in CI. Voor het sluiten van #28/#39 zijn nog een gereviewde release-tag en
acceptatie in de echte SuperCloud nodig.
