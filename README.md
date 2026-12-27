# Pendelkunst

[Åpne Pendelkunst](https://pendelkunst.vercel.app) for å kaste en hengende bøtte over et ark og følge malingen fra hullet til papiret. Startbildet viser et øyeblikk fra en beregnet prøve. «Start maleriet» gir deg et rent ark.

## Bruk

- Trykk på arket for å velge utslag. «Slipp» starter uten fart. De to kastene gir sidefart i hver sin retning. Med frekvensforhold 1 svinger et rent slipp i ett plan.
- Velg Studio for oversikt, Nærbilde for å følge bøtta eller Ovenfra for å se maleriet alene. Dra mens pendelen går eller er satt på pause for å endre kameravinkelen i 3D. I fullskjerm skjules knappene etter et par sekunder.
- Velg avspillingsfart fra 0,25× til 10×. Videoknappen tar opp scenen i nettlesere med støtte for MediaRecorder. Opptaksknappen kan også starte maleriet.
- Bruk stoppknappen for å stenge hullene og fullføre laget. Mal videre med «Nytt lag», eller eksporter PNG eller JPEG opp til 8192 × 8192 piksler. Rom og utstyr blir utelatt fra bildefilen.
- Galleriet ligger i IndexedDB i denne nettleseren. Delingslenken inneholder innstillinger og frø for en ny kjøring. Manuelle fargeskift underveis og flere lag følger bare med i lagrede malerier.

## Modellen

Et ark på 1,8 × 1,8 m ligger 9,5 cm under utløpet når pendelen er i ro. Pendellengden måles til bøttas tyngdepunkt. Fysikken bruker SI-enheter, tyngdeakselerasjon 9,81 m/s² og 120 faste steg per simulert sekund. Hastigheten i visningen bestemmer antall steg, uavhengig av skjermens oppdateringsfrekvens.

- [physics.ts](src/lib/physics.ts) integrerer en sfærisk pendel med tangentiell akselerasjon og bevegelse langs storsirkler. Presesjonen oppstår i bevegelseslikningene. Luftmotstanden øker med kvadratet av farten. Med frekvensforhold forskjellig fra 1 legges en stilisert sidekraft til.
- [simulation.ts](src/lib/simulation.ts) beregner utstrømning fra væskehøyde, effektiv tyngde, hullareal og viskositet. Hvert utslipp arver hastigheten til sitt eget hull og følger en kastbane til det treffer arket. Arket kan bevege seg underveis.
- [studio](src/lib/studio) viser bøtta, væskenivået og strålene i Three.js. [player.ts](src/lib/player.ts) synkroniserer klokke, kamera og ark. Nettlesere uten WebGL 2 får en flat visning.
- [painter.ts](src/lib/painter.ts) tegner de lagrede treffene både på arket og ved eksport. Eldre galleribilder kan fortsatt åpnes. Gamle oppsettslenker bruker den nye fysikken og kan derfor gi andre mønstre.

Modellen antar stram snor, fast tyngdepunkt og en bøtte som følger snoras vinkel. Væskebølger, sprut, strålebrudd, viskositet og utflyting er tilnærminger. Flere farger, penseltyper og symmetri er kunstneriske valg. Store kast kan sende maling utenfor papiret.

## Utvikling

Bruk Node.js 24 og npm.

```sh
npm ci
npm run dev
npm test
npm run typecheck
npm run build
```

Testene dekker blant annet periode, energi, dreieimpuls, demping, baner i begge retninger, ventetid før treff, tømming, pøldannelse, alle motivene og identiske punkter ved ulike bilde- og avspillingsfrekvenser.

## Ressurser

Betonggulvet [Garage Floor](https://polyhaven.com/a/garage_floor) og lysmiljøet [Artist Workshop](https://polyhaven.com/a/artist_workshop) kommer fra Poly Haven og brukes under [CC0](https://polyhaven.com/license). Filene leveres lokalt. Bøtta og opphenget er modellert i kode.

Se [LICENSE](LICENSE) for prosjektets lisens.
