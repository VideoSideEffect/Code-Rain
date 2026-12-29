# VAKUUMS — 3D Koda Projekcijas Konsole

Reāllaika WebGL2 3D telpiskās Matrix koda projekcijas konsole tehno nakts čill zonai — 100% bezsaistē lokālajā Wi-Fi tīklā (bez interneta), kā arī pilnībā gatava publicēšanai tīmeklī caur **GitHub + Lovable.dev**.

## Galvenās iespējas
- **6 autentiski vintedža vakuumlampu profili** (*P31 Smaragds*, *Niksija Dzintars*, *Baltijas Mēness*, *Karstā Lampa*, *Pērkona Sūna*, *Vecā Hronika*) — katrs ar savu krāsu ķīmiju, 3D arhitektūras topoloģiju un 3D svēto ģeometriju (`sampler3D` tilpuma lauks).
- **8 joslu augstas izšķirtspējas GPU glifu atlants** (`1024 × 3840`, 100% bezsaistē):
  - 6 senās latviešu gotiskās drukas (*vecā druka*) fonti ar autentiskām diakritiskajām zīmēm (`Ā Č Ē Ģ Ī Ķ Ļ Ņ Š Ū Ž`),
  - **64 senlatviešu dievību un mītu vektora zīmes** (treknās un filigrānās versijās) + 24 Elder Futhark rūnas,
  - **360 telpiski peldošas dievību simbolu daļiņas** ar optisko fokusa dziļumu (DoF bokeh).
- **1111 dziļas un viedas latviešu poētiskās rindas** Raiņa, Aspazijas, Aleksandra Čaka, NSRD (Hardija Lediņa), Imanta Dakša un senlatviešu dainu garā ([1111_garigie_novelejumi_lv.txt](./1111_garigie_novelejumi_lv.txt)).
- **Kustības 3D telpas skenēšana bez interneta** — kameras kustības paralakse veido reālu 3D **Point Cloud** (`14 400 pts`) un **vienotu triangulētu poligonu Mesh** (`7 200 tri`), uz kura tieši projicējas salasāms Matrix simbolu lietus.
- **Universāla ievade un lokālā Wi-Fi sinhronizācija** — jebkura kamera, OBS Virtual Camera, pārlūks/ekrāns, telefona Wi-Fi kamera (`/?camera` caur lokālo HTTPS), tālvadības pults (`/?remote`), skārienvadība, video fails un Demo dancflors.

## Palaišana
```bash
npm install
npm run dev      # Izstrādes / Lovable.dev režīms
npm run build    # Pašpietiekams dist/index.html būvējums
npm start        # Bezsaistes LAN HTTP (:4173) + HTTPS (:4443) serveris
```
