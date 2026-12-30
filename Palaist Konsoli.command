#!/bin/zsh
# Dubultklikšķis Finderī, lai palaistu CODE RAIN 3D Koda Projekcijas Konsoli un atvērtu pārlūkā!
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

PORT=4173
echo ""
echo "========================================================="
echo "  CODE RAIN // 3D Koda Projekcijas Konsole"
echo "========================================================="
echo ""

# Ja serveris jau darbojas uz 4173, vienkārši atver pārlūkā
if lsof -i :$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "  Konsole jau darbojas! Atveru pārlūkprogrammā..."
  open "http://localhost:$PORT/"
  exit 0
fi

# Atver pārlūku 1 sekundi pēc servera palaišanas
(sleep 1 && open "http://localhost:$PORT/") &

# Palaiž lokālo Wi-Fi serveri (strādā 100% bez interneta)
node server.mjs
