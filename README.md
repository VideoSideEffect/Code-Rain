# CODE RAIN — 3D Koda Projekcijas Konsole

Kinematogrāfiska reāllaika WebGL2 3D telpiskās Matrix koda projekcijas konsole — 100% bezsaistē lokālajā Wi-Fi tīklā (bez interneta), kā arī gatava publicēšanai tīmeklī caur **GitHub + Lovable.dev**.

## Galvenās iespējas
- **6 kinematogrāfiski vintedža vakuumlampu profili** (*P31 Smaragds*, *Niksija Dzintars*, *Baltijas Mēness*, *Karstā Lampa*, *Pērkona Sūna*, *Vecā Hronika*) ar ACES/AgX filmas toņu līkni, reāliem tilpuma gaismas stariem ar dejotāju ēnām, optisko fokusa dziļumu (DoF bokeh) un 3D svēto ģeometriju (`sampler3D`).
- **8 joslu GPU glifu atlants (100% bezsaistē)**:
  - 6 senās latviešu gotiskās drukas (*vecā druka*) fonti (`Ā Č Ē Ģ Ī Ķ Ļ Ņ Š Ū Ž`),
  - **64 senlatviešu dievību un mītu vektora zīmes** + 24 Elder Futhark rūnas,
  - **1111 latviešu poētiskās rindas** ([1111_garigie_novelejumi_lv.txt](./1111_garigie_novelejumi_lv.txt)),
  - **45 vertikāli krītošas 3D Matrix koda straumes** (bez rotācijas, saskaņotas ar telpas arhitektūru un noskenētajām malām).
- **Polycam 3D stila telpas skenēšana caur kameru** — pastāvīgs 360° 3D telpas siets (`128 × 56`), skaidrs 4 soļu ceļvedis konsolē un telefonā, tiešā Matrix koda projekcija uz noskenētajām 3D sienām, stūriem un grīdas.
- **Intuitīva 3D kameras vadība** — grozīšana ap uzklikšķināto 3D punktu (raycast pivot), bīdīšana (`Shift + drag` / labais klikšķis), pietuvināšana uz kursoru un ātrā centrēšana (`R`).
- **1-klikšķa kameras un QR telefona savienošana** — iPhone Continuity / USB kamera, lokālais bezsaistes QR kods jebkuram telefonam tajā pašā Wi-Fi (`/cam` ar automātisku HTTPS pāradresāciju un 3D žiroskopa pozas sinhronizāciju), OBS Virtual Camera, pārlūks/ekrāns, video fails un Demo dancflors.

## Palaišana (Mac / Windows / Lovable.dev)
```bash
npm install
npm run dev      # Izstrādes / Lovable.dev režīms
npm run build    # Pašpietiekams viena faila dist/index.html būvējums (strādā 100% bez interneta!)
npm start        # Bezsaistes LAN HTTP (:4173) + HTTPS (:4443) serveris telefona QR kamerai
```
