#!/bin/sh
# Copies the site into public/. If the artwork files are missing (e.g. an
# inline deploy), fetches the public-domain originals from Wikimedia Commons.
set -e
UA="socialdork-build/1.0 (https://social-dork.vercel.app)"
mkdir -p public/img
cp index.html admin.html public/
if [ -f img/adam.jpg ]; then cp img/adam.jpg public/img/; else
  curl -fsSL -A "$UA" -o public/img/adam.jpg "https://upload.wikimedia.org/wikipedia/commons/0/0f/Creation_of_Adam%2C_Michelangelo_%281475%E2%80%931564%29%2C_circa_1511.jpg"; fi
if [ -f img/zeus.jpg ]; then cp img/zeus.jpg public/img/; else
  curl -fsSL -A "$UA" -o public/img/zeus.jpg "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6d/Zeus_Otricoli_Pio-Clementino_Inv257_%28cropped%29.jpg/960px-Zeus_Otricoli_Pio-Clementino_Inv257_%28cropped%29.jpg"; fi
ls -la public public/img
