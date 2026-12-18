#!/bin/bash
# Publica Multipad en multipad.leimbekwebstudio.com trayendo los cambios desde GitHub.
# Lo ejecuta un cron cada 5 minutos. Hostinger se conecta a GitHub (al revés no funciona:
# Hostinger bloquea las conexiones que vienen de las máquinas de GitHub Actions).
#
#   main de gleimbek/Multipad-site  -> raíz del sitio
#   main de gleimbek/Multipad       -> /app (solo los archivos de la app web)
#   última release de Multipad      -> /downloads (los cuatro instaladores)
#
# Necesita ~/.multipad-token con un token de GitHub de solo lectura (Contents: Read-only)
# para los repositorios Multipad y Multipad-site.

set -u
exec >> "$HOME/multipad-sync.log" 2>&1   # el cron de hPanel no guarda la salida: el script escribe su propio registro
exec 9> "$HOME/.multipad-sync.lock"
flock -n 9 || exit 0   # si la ejecución anterior sigue trabajando, esta no hace nada

TOKEN_FILE="$HOME/.multipad-token"
SRC="$HOME/multipad-src"
WEB="$HOME/domains/multipad.leimbekwebstudio.com/public_html"
OWNER="gleimbek"
log() { echo "$(date -u +%FT%TZ) $*"; }

# El File Manager de hPanel solo deja llegar a la carpeta del dominio: si el token
# se dejó ahí (junto a public_html), se mueve a la carpeta principal con permisos 600.
DROP="$HOME/domains/multipad.leimbekwebstudio.com/.multipad-token"
if [ -s "$DROP" ]; then
  mv -f "$DROP" "$TOKEN_FILE" && chmod 600 "$TOKEN_FILE" && log "token movido a $TOKEN_FILE"
fi
[ -s "$TOKEN_FILE" ] || { log "falta $TOKEN_FILE"; exit 1; }
TOKEN="$(tr -d ' \r\n' < "$TOKEN_FILE")"
AUTH="Authorization: Basic $(printf 'x-access-token:%s' "$TOKEN" | base64 -w0)"
mkdir -p "$SRC" "$WEB/app" "$WEB/downloads"

# Trae main de un repositorio. Devuelve 0 si cambió algo desde la última vez.
pull() {
  local name="$1" dir="$SRC/$1" before after
  if [ ! -d "$dir/.git" ]; then
    git -c http.extraHeader="$AUTH" clone -q --depth 1 --branch main "https://github.com/$OWNER/$name.git" "$dir" || { log "$name: no se pudo clonar"; return 2; }
    return 0
  fi
  before="$(git -C "$dir" rev-parse HEAD)"
  git -C "$dir" -c http.extraHeader="$AUTH" fetch -q --depth 1 origin main || { log "$name: no se pudo traer"; return 2; }
  git -C "$dir" reset -q --hard origin/main
  after="$(git -C "$dir" rev-parse HEAD)"
  [ "$before" != "$after" ]
}

# Sitio: todo menos lo de Git; no toca /app, /downloads ni .well-known (certificado SSL).
if pull Multipad-site || [ ! -f "$WEB/index.html" ]; then
  rsync -a --delete --exclude .git --exclude .github --exclude 'README*' \
    --exclude /app --exclude /downloads --exclude /.well-known "$SRC/Multipad-site/" "$WEB/"
  rm -f "$WEB/default.php"
  log "sitio publicado ($(git -C "$SRC/Multipad-site" rev-parse --short HEAD))"
fi

# Editor: solo los archivos que forman la app web.
if pull Multipad || [ ! -f "$WEB/app/index.html" ]; then
  cd "$SRC/Multipad" && rsync -a --delete index.html preview.html manifest.webmanifest sw.js css js vendor icons "$WEB/app/"
  log "editor publicado ($(git -C "$SRC/Multipad" rev-parse --short HEAD))"
fi

# Instaladores: se baja cada archivo de la última release que todavía no esté.
# Se guarda con otro nombre y se renombra al final: nadie descarga un instalador a medias.
REL="$(curl -fsS -H "Authorization: Bearer $TOKEN" -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$OWNER/Multipad/releases/latest")" || { log "no se pudo leer la última release"; exit 0; }
printf '%s' "$REL" | python3 -c '
import json, sys
r = json.load(sys.stdin)
for a in r.get("assets", []):
    if a.get("state") == "uploaded" and a["name"] in ("Multipad-Setup.exe", "Multipad.dmg", "Multipad.AppImage", "Multipad.apk"):
        print(a["id"], a["updated_at"], a["name"], r.get("tag_name", ""))
' | while read -r id updated name tag; do
  stamp="$SRC/downloads-$name.txt"
  [ "$(cat "$stamp" 2>/dev/null)" = "$id $updated" ] && continue
  if curl -fsSL -H "Authorization: Bearer $TOKEN" -H 'Accept: application/octet-stream' \
       "https://api.github.com/repos/$OWNER/Multipad/releases/assets/$id" -o "$WEB/downloads/$name.part"; then
    mv -f "$WEB/downloads/$name.part" "$WEB/downloads/$name"
    echo "$id $updated" > "$stamp"
    log "instalador $name de $tag publicado"
  else
    rm -f "$WEB/downloads/$name.part"
    log "no se pudo bajar $name de $tag"
  fi
done
