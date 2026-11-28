# ROSC dashboard: wekelijkse update

`build.mjs` leest de API van waterpolo-online.com uit, berekent alle cijfers, verslagen, klassementen en scoutingfiches opnieuw en schrijft `data.js`. Het dashboard (`index.html`) leest dat bestand in; de timestamp bovenaan toont wanneer de data het laatst werd opgehaald.

## Mappen

    ROSC-dashboard\
      dashboard\   index.html, data.js, logo.png   (het dashboard zelf)
      updater\     build.mjs, run-update.cmd, install-task.ps1

## Installatie op Windows (eenmalig)

1. Installeer Node.js (LTS) via https://nodejs.org.
2. Zet de map `ROSC-dashboard` bv. in `Documenten`.
3. Test: dubbelklik `updater\run-update.cmd`. In `updater\logs\update.log` moet "OK" verschijnen en `dashboard\data.js` krijgt een nieuwe datum.
4. Plan de taak: rechtsklik op Start > Terminal / PowerShell, ga naar de map `updater` en voer uit:

        powershell -ExecutionPolicy Bypass -File install-task.ps1

   De taak "ROSC dashboard update" draait dan elke zondag om 23:00. Stond de pc uit, dan draait ze zodra hij weer opstart.

   Let op: sinds november 2026 draait de update online via GitHub Actions (zaterdag 21:30 en zondag 23:00, zie .github/workflows/update.yml) en is deze lokale taak niet meer nodig.

## Instellingen in build.mjs

- `OVERTAL_SEC = 18`: venster voor over- en ondertal.
- `SLUG`: koppeling tussen ROSC-ploegen en de links in het dashboard. Komt er een nieuwe ploeg of competitie bij, voeg ze hier en in `TEAMS` in `index.html` toe.

## Veiligheid

Het script schrijft `data.js` pas weg als alle data binnen is. Lukt de API niet, dan blijft het vorige bestand staan en staat de fout in het logbestand.
