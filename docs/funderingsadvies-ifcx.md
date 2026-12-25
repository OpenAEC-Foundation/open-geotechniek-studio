# Funderingsadvies in het projectbestand

Een project dat als `.ifcx` of `.ifcgeo` is opgeslagen (dezelfde inhoud; een ouder `.ifcgeo` met het hele project in
één blok eerst opslaan als `.ifcx`) bevat het berekende funderingsadvies, zodat een tool als Pile Plan Studio het
direct kan lezen. Het gebruikt de gedeelde begrippen uit [ifcx-schema](https://github.com/OpenAEC-Foundation/ifcx-schema);
dezelfde als het profiel van Pile Plan Studio. Voorbeeld: [funderingsadvies.ifcx](voorbeelden/funderingsadvies.ifcx).

## Sondering

Elke sondering met een RD-positie heeft op haar node `openaec::cpt`:

| Veld | Betekenis |
| --- | --- |
| `sourceId` | De vaste tekst-ID: het BRO-ID, of de naam waaronder de sondering in het project staat. Hoofdletters en voorloopnullen horen erbij. Dezelfde waarde als `CPT Source ID` in de CSV-export. |
| `x`, `y` | RD (EPSG:28992) in hele millimeters. |
| `number` | Volgnummer in dit bestand. Het kan bij de volgende keer opslaan anders zijn; koppel er niet op. |

## Advies

Elke paalberekening met een draagvermogentabel geeft per paaltype één adviesnode. Zo blijven adviezen voor verschillende
paaltypen en berekeningen uit elkaar, ook bij dezelfde maat en hetzelfde puntniveau. Zonder tabel is er geen adviesnode.

`openaec::foundation::bearingAdvice.entries[]`:

| Veld | Betekenis |
| --- | --- |
| `cpt` | Het pad van de sondering in dit bestand. |
| `pileSize` | Schachtmaat in mm. |
| `tipLevel` | Het puntniveau **waarvoor de weerstand is berekend**, in m NAP. |
| `direction` | `compression` (Rc;net;d) of `tension` (Rt;d). |
| `availability` | `available`, ook bij een berekende nul, of `missing` als er niets te berekenen was. Dan ontbreekt `resistance`. |
| `resistance` | Rekenwaarde van de weerstand in kN, per sondering. |

`openaec::geotechniek::advice` op dezelfde node zegt waar het advies vandaan komt: de berekening, het paaltype, de norm, het
verticale vlak (`NAP`), het coördinatenstelsel (`EPSG:28992`) en, als er trek in staat, de trekberekening met haar paaltype.
Staat er `pileGroup`, dan geldt de trekweerstand voor een paal in een groep met dat stramien.

Rt;d is per sondering berekend met ξ3, zoals in de trekweerstandstabel.

## Wat het niet is

Een adviesregel is geen ontwerpkeuze. Kiest een plan een andere paalpunt dan `tipLevel`, dan geldt de weerstand daar niet
voor. Een voorgesteld puntniveau voor één paal hoort op de paal van het plan, niet in dit advies.

Het advies volgt uit de berekeningen. Open Geotechniek Studio rekent het bij opslaan opnieuw uit en leest het niet terug.
