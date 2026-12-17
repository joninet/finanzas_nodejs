#!/usr/bin/env bash
# Sube el código al servidor de casa y reconstruye el contenedor. Los datos (data/) y el .env quedan en el server.
set -euo pipefail
HOST=joninet@192.168.100.106
DIR=apps/gastos
rsync -az --delete --exclude node_modules --exclude data --exclude .env --exclude .git --exclude '*.db' ./ "$HOST:$DIR/"
# La carpeta de datos tiene que ser del usuario "node" del contenedor (uid 1000).
ssh "$HOST" "cd $DIR && mkdir -p data && touch .env && docker compose up -d --build && docker compose ps"
