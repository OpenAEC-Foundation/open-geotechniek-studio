# Maximale paallengte per paaltype

Een berekening kan een paal goedkeuren die niet te leveren of te maken is. `pile-limits.ts` legt daarom per paaltype een richtwaarde voor de lengte vast. Het zijn geen normregels; de leverancier beslist. De grens is per berekening te overschrijven met *Maximale paallengte*.

| Paaltype | Overleg vanaf | Grens | Bron |
|---|---|---|---|
| Prefab betonpaal | 70 × D | 80 × D | keuze van het programma, zie hieronder |
| HSP-paal | - | 17 m | CROW, Handboek Funderingen, B 4440 |
| Vibropaal | 30 m | 45 m | CROW, B 4410: "circa 30 à 45 m" |
| Schroefpaal, getrokken buis | 30 m | 42 m | CROW, B 4430: "circa 30 à 42 m" |
| Grondverdringende schroefpaal | 26 m | 30 m | Betonhuis: 26 m en 30 m voor twee systemen |
| Avegaarpaal | - | 35 m | Betonhuis |
| DPA-paal | - | 26 m | Betonhuis |

D is de zijde van een vierkante of de diameter van een ronde paal. Voor stalen palen, boorpalen en houten palen is geen algemene richtwaarde gevonden; daar geldt alleen een eigen grens.

## Prefab betonpaal

Gepubliceerde grootste lengtes liggen voor de gangbare maten tussen ongeveer 80 en 93 × de zijde. Een leverancier noemt 80 tot 90 × de zijde als vuistregel. Het programma houdt de veilige kant aan: 80 × D als grens en overleg vanaf 70 × D.

| Zijde [mm] | 70 × D [m] | 80 × D [m] | Handboek prefab beton [m] | CROW, B 4200 [m] |
|---|---|---|---|---|
| 180 | 12,6 | 14,4 | 16 | 15-16 |
| 220 | 15,4 | 17,6 | 20 | 19-20 |
| 250 | 17,5 | 20,0 | 22 | 22-23 |
| 290 | 20,3 | 23,2 | 25 | 25-27 |
| 320 | 22,4 | 25,6 | 29 | 27-29 |
| 350 | 24,5 | 28,0 | 31,5 | 28-31 |
| 400 | 28,0 | 32,0 | 36 | 28-36 |
| 450 | 31,5 | 36,0 | 36 | 33-36 |

Bij 400 en 450 mm leveren sommige fabrikanten minder dan 80 × D.

## HSP-paal

Een gesloten stalen hulpbuis (buiten Ø180 mm) wordt hoogfrequent ingetrild en met beton gevuld, daarna wordt de buis getrokken. Volgens CROW, B 4440:

- lengte tot 17 m; het overzicht van Betonhuis noemt Ø170 mm en 16 m;
- rekenwaarde van de drukkracht tot circa 250 kN;
- hart-op-hart en tot een belending minstens circa 1,0 m;
- werkhoogte vanaf 6 m;
- niet als schoorpaal en niet in open water;
- zonder wapening over de volle lengte niet als trekpaal;
- bij slappe lagen overleg met de leverancier.

De HSP-paal heeft in dit programma geen tabelrij in tabel 7.c. De paalfactoren in het handboek horen bij de vervallen NEN 6743 en zijn daarom niet overgenomen. Vul projectfactoren in uit de zelfverklaring of een proefbelasting.

## Gebruik in het programma

- **Een enkele berekening** blijft rekenen en geeft een melding.
- **Draagvermogentabel en maatgevend overzicht**: een te lange paal is geen keuze; de cel meldt "paal te lang".
- **Funderingsadvies**: het rapport noemt de lengte, L/D en de grens. De paalkeuzes voor andere programma's bevatten geen te lange palen; `tooLong` geeft aan wat om die reden verviel. Voor de HSP-paal is het draagvermogen in de keuzes begrensd op 250 kN.

## Bronnen

- [CROW, Handboek Funderingen, B 4200 geprefabriceerde betonpaal](https://kennisbank.crow.nl/public/gastgebruiker/FUNT/Handboek_Funderingen_%E2%80%93_Deel_B/B_4200%C2%A0Geprefabriceerde_betonpaal/64418)
- [CROW, Handboek Funderingen, B 4400 in de grond gevormde paalsystemen](https://kennisbank.crow.nl/public/gastgebruiker/FUNT/Handboek_Funderingen_%E2%80%93_Deel_B/B_4400%C2%A0In_de_grond_gevormde_paalsystemen,_met_volledige_of_gedeeltelijke_grondverdringing/64420)
- [Handboek Prefab Beton, standaard heipaal](https://handboek-prefab-beton.betonhuis.nl/sitemap-/algemeen-prefab/handboek-prefab-beton/heipalen/heipalen-in-soorten-en-maten/standaard-heipaal)
- [Betonhuis, betonnen paalfunderingen](https://betonhuis.nl/betonmortel/betonnen-paalfunderingen)
- [Vuistregel 80 tot 90 × de zijde](https://vroom.nl/en/product/precast-driven-piles-concrete/)

Geraadpleegd op 23 december 2026.
