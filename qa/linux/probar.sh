#!/usr/bin/env bash
# Abre los paquetes de Linux como los abriría una persona y como los abriría un asistente, y deja las imágenes en
# salida-linux. Corre en las máquinas de GitHub y, a través de contenedor.sh, en otras distribuciones.
set -u
mkdir -p salida-linux; out="$PWD/salida-linux"; bad=0
note() { printf '\n== %s\n' "$*"; }
fail() { echo "✖ $*"; bad=1; }
SUDO=$(command -v sudo || true)
note "sistema"; . /etc/os-release; echo "$PRETTY_NAME · núcleo $(uname -r) · espacios de usuario restringidos: $(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo no)"
if command -v apt-get >/dev/null && [ -z "${YA_INSTALADO:-}" ]; then $SUDO apt-get update >/dev/null; $SUDO apt-get install -y xvfb openbox xdotool imagemagick weston dbus-x11 xdg-utils desktop-file-utils libglib2.0-bin x11-utils mutter xdg-desktop-portal xdg-desktop-portal-gtk >/dev/null; fi
image=$(ls release/*.AppImage); deb=$(ls release/*.deb); chmod +x "$image" 2>/dev/null
note "paquetes"; ls -la release/*.AppImage release/*.deb

# ---- una sesión X con su administrador de ventanas ----
Xvfb :99 -screen 0 1600x1000x24 >/dev/null 2>&1 & export DISPLAY=:99; sleep 1
command -v openbox >/dev/null && { openbox >/dev/null 2>&1 & }
export NO_AT_BRIDGE=1; [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ] && command -v dbus-launch >/dev/null && eval "$(dbus-launch --sh-syntax)" && export DBUS_SESSION_BUS_ADDRESS

smoke() { # nombre, orden…
  local name=$1; shift; note "autodiagnóstico: $name"; mkdir -p "$out/$name"
  timeout 150 "$@" --smoke-test="$out/$name/resultado.json" > "$out/$name/salida.txt" 2>&1; local code=$?
  if [ $code -eq 0 ] && node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1]));console.log('✔',r.info.version,r.info.platform,'simulación',r.simulationMs+' ms');process.exit(r.ok?0:1)" "$out/$name/resultado.json"; then return; fi
  fail "autodiagnóstico de $name ($code)"; tail -25 "$out/$name/salida.txt"; head -c 1500 "$out/$name/resultado.json" 2>/dev/null
}
told() { # nombre, orden: lo que la ventana le dice a la persona que copie tiene que ser lo que funciona
  local said; said=$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1])).assistant" "$out/$1/resultado.json")
  if [ "$said" = "codex mcp add circuitlab -- $2" ]; then echo "✔ la ventana dice: $said"; else fail "la ventana dice: $said"; fi
}
assistant() { # nombre, orden…
  local name=$1; shift; note "un asistente con $name"
  timeout 240 node qa/automation/asistente.mjs ${MODO:-} --salida="$out/asistente-$name" --perfil="$(mktemp -d)" -- "$@" || fail "el asistente con $name"
}
files() { # nombre, orden…
  local name=$1 language; shift
  for language in es en; do
    note "archivos con $name, en $language"
    timeout 240 node qa/linux/archivos.mjs "$out/archivos-$name-$language" ${MODO:-} --idioma=$language -- "$@" || fail "abrir y guardar archivos con $name, en $language"
  done
}
# Un asistente que es él mismo un AppImage, como Cursor: sus variables llegan al servidor, que no tiene que abrirlo a él.
from_another() {
  local home; home=$(mktemp -d); mkdir -p "$home/montado/usr/lib"; printf '#!/bin/sh\ntouch "%s/me-abrieron"\n' "$home" > "$home/Otro.AppImage"; chmod +x "$home/Otro.AppImage"
  MODO="--recortado --env=APPIMAGE=$home/Otro.AppImage --env=APPDIR=$home/montado --env=ARGV0=Otro --env=LD_LIBRARY_PATH=$home/montado/usr/lib" assistant deb-desde-otro-appimage circuitlab-studio --mcp
  [ -e "$home/me-abrieron" ] && fail "abrió el programa del asistente"
}
# Los diálogos del escritorio, que atiende el portal, son los que ve casi todo el mundo. Los otros los dibuja Electron cuando
# no hay portal, y se piden con esta opción.
GTK=--xdg-portal-required-version=99
with_portal() {
  [ -x /usr/libexec/xdg-desktop-portal ] || { note "archivos con el portal"; echo "se prueba en Ubuntu"; return; }
  local config; config=$(mktemp -d); mkdir -p "$config/xdg-desktop-portal"; printf '[preferred]\ndefault=gtk\n' > "$config/xdg-desktop-portal/portals.conf"
  XDG_CONFIG_HOME=$config XDG_CURRENT_DESKTOP=prueba MODO=--portal files deb-portal dbus-run-session -- circuitlab-studio
}
# Espera la ventana con ese título, la fotografía y la cierra.
opens() { # título, imagen
  local n window=; for n in $(seq 1 60); do window=$(xdotool search --name "$1.*CircuitLab Studio" 2>/dev/null | tail -1); [ -n "$window" ] && break; sleep .5; done; sleep 1
  import -window root "$out/$2.png"; [ -n "$window" ] || return 1
  class=$(xprop -id "$window" WM_CLASS | sed 's/.*= //'); kill "$(xdotool getwindowpid "$window")"; sleep 2
}
# Lo que hace el administrador de archivos: del nombre del archivo sale su tipo, del tipo el programa, y se lo entrega.
kind() { gio info -a standard::content-type "$1" | sed -n 's/.*content-type: //p'; }
opener() { gio mime "$1" | head -1 | sed 's/.*: //'; }
click() {
  note "doble clic en un .circuitlab"; local folder file class=; folder=$(mktemp -d "/tmp/mis circuitos ñ XXXXXX"); file="$folder/un filtro.circuitlab"
  node --input-type=module -e "import fs from 'node:fs';import {loadExample} from './dist/examples.mjs';fs.writeFileSync(process.argv[1],JSON.stringify({...loadExample('rc'),name:'Doble clic'}));" "$file"
  echo "para el escritorio es $(kind "$file") y lo abre $(opener "$(kind "$file")")"
  [ "$(opener "$(kind "$file")")" = circuitlab-studio.desktop ] || fail "un .circuitlab no es de CircuitLab Studio"
  gio open "$file"; if opens "Doble clic" doble-clic; then echo "✔ se abre con el circuito adentro"; else fail "el doble clic no abrió el circuito"; fi
  # Con esto el escritorio sabe que la ventana es la del menú, y le pone su icono en la barra de tareas.
  case "$class" in *'"circuitlab-studio"'*) echo "✔ la barra de tareas la reconoce: $class";; *) fail "la barra de tareas la ve como $class";; esac
}
# Con KiCad en la misma máquina, un esquema de KiCad se tiene que seguir abriendo con KiCad. Se usa lo que el paquete de
# KiCad le cuenta al escritorio, sin instalarlo entero.
beside_kicad() {
  note "junto con KiCad"; [ -n "${YA_INSTALADO:-}" ] && { echo "se prueba en Ubuntu"; return; }
  local there type class=; there=$(mktemp -d); cp qa/linux/placa.kicad_sch "$there/"; echo "sin KiCad, un .kicad_sch es $(kind "$there/placa.kicad_sch")"
  gio launch /usr/share/applications/circuitlab-studio.desktop "$there/placa.kicad_sch"; if opens placa abrir-con; then echo "✔ «Abrir con» abre un esquema de KiCad"; else fail "«Abrir con» no abrió el esquema de KiCad"; fi
  (cd "$there" && apt-get download kicad && dpkg-deb -x kicad_*.deb k) > "$out/kicad.txt" 2>&1 || { tail -5 "$out/kicad.txt"; echo "no se pudo bajar KiCad: no se prueba"; return; }
  $SUDO cp "$there"/k/usr/share/mime/packages/*.xml /usr/share/mime/packages/; $SUDO cp "$there"/k/usr/share/applications/*.desktop /usr/share/applications/; $SUDO cp "$there"/k/usr/bin/eeschema "$there"/k/usr/bin/kicad /usr/bin/
  $SUDO update-mime-database /usr/share/mime; $SUDO update-desktop-database -q
  type=$(kind "$there/placa.kicad_sch"); echo "con KiCad es $type"; gio mime "$type"
  case $(opener "$type") in *kicad*) echo "✔ sus esquemas se siguen abriendo con KiCad";; *) fail "los esquemas de KiCad pasaron a abrirse con $(opener "$type")";; esac
}
# En Wayland, Electron no siempre avisa que la ventana está lista (electron/electron#48859), y un programa que lo espera no
# aparece nunca. Se abre muchas veces, con la máquina libre y ocupada, y tiene que aparecer siempre.
appears() { # escritorio
  note "aparecer en $1"; local n k app seen=0 late=0 slowest=0 total=${ARRANQUES:-8} busy log profile good=0 how; mkdir -p "$out/$1"
  for n in $(seq 1 "$total"); do
    busy=(); [ $((n % 2)) = 0 ] && for k in 1 2 3 4 5 6; do (while :; do :; done) & busy+=($!); done
    # Una de cada tres, como si la vez anterior hubiera quedado maximizada.
    profile=$(mktemp -d); [ $((n % 3)) = 0 ] && echo '{"x":100,"y":80,"width":1200,"height":800,"maximized":true}' > "$profile/window-state.json"
    log="$out/$1/arranque-$n.txt"; WAYLAND_DEBUG=1 timeout -k 3 40 circuitlab-studio --user-data-dir="$profile" $([ $((n % 4)) -ge 2 ] && echo --disable-gpu) > "$log" 2>&1 & app=$!
    for k in $(seq 1 60); do grep -q 'set_app_id("circuitlab-studio")' "$log" && break; sleep .25; done; sleep 1
    if grep -q 'set_app_id("circuitlab-studio")' "$log"; then seen=$((seen + 1)); [ "$k" -gt "$slowest" ] && slowest=$k; else echo "no apareció en el arranque $n"; tail -5 "$log" | cut -c1-200; fi
    grep -q 'sin el aviso' "$log" && late=$((late + 1)); kill "$app" "${busy[@]}" 2>/dev/null; wait "$app" "${busy[@]}" 2>/dev/null
    sed -i '/^\[ *[0-9]*\.[0-9]*\]/d' "$log"
  done
  echo "apareció $seen de $total veces, la más lenta en $((slowest * 25 / 100)) s; en $late no había llegado el aviso de Electron"
  if [ "$seen" = "$total" ]; then echo "✔ la ventana aparece siempre"; else fail "la ventana no apareció siempre en $1"; fi
  # Y con el contenido dibujado: el autodiagnóstico simula, usa el osciloscopio y se fotografía. Dice qué la mostró.
  for n in $(seq 1 "$total"); do
    timeout 60 circuitlab-studio --smoke-test="$out/$1/dibujo-$n.json" > /dev/null 2>&1; how=$(node -p "const r=JSON.parse(require('fs').readFileSync(process.argv[1]));(r.ok?'bien':'mal: '+(r.error||''))+' con '+r.shownBy" "$out/$1/dibujo-$n.json"); echo "  dibujo $n: $how"; [ "${how%% *}" = bien ] && good=$((good + 1))
  done
  if [ "$good" = "$total" ]; then echo "✔ y se dibuja siempre"; else fail "no se dibujó siempre en $1"; fi
}
# Al desinstalarlo no queda nada suyo en el sistema.
leaves() {
  note "desinstalar"; [ -n "${YA_INSTALADO:-}" ] && { echo "se prueba en Ubuntu"; return; }
  $SUDO apt-get remove -y "$(dpkg-deb -f "$deb" Package)" >> "$out/apt.txt" 2>&1; local rest; rest=$(ls -d /usr/bin/circuitlab-studio /etc/alternatives/circuitlab-studio "/opt/CircuitLab Studio" /usr/share/applications/circuitlab-studio.desktop /etc/apparmor.d/circuitlab-studio 2>/dev/null)
  if [ -z "$rest" ]; then echo "✔ no queda nada"; else fail "quedó: $rest"; fi
}

# El entorno completo es el que dan Claude Code y VS Code; el recortado, el de Codex y el de los SDK oficiales.
smoke appimage "./$image"; told appimage "$PWD/$image --mcp"
assistant appimage "$PWD/$image" --mcp
if [ -n "${SOLO_APPIMAGE:-}" ]; then MODO=--recortado assistant appimage-recortado "$PWD/$image" --mcp; files appimage "$PWD/$image" $GTK; exit $bad; fi

note "instalar el .deb"
[ -z "${YA_INSTALADO:-}" ] && { $SUDO apt-get install -y "./$deb" > "$out/apt.txt" 2>&1 || { tail -20 "$out/apt.txt"; bad=1; }; }
echo "recomienda: $(dpkg-deb -f "$deb" Recommends)"; ls -la /usr/bin/circuitlab-studio "/opt/CircuitLab Studio/chrome-sandbox" /etc/apparmor.d/circuitlab-studio; cat /usr/share/applications/circuitlab-studio.desktop
command -v desktop-file-validate >/dev/null && desktop-file-validate /usr/share/applications/circuitlab-studio.desktop
smoke deb circuitlab-studio; told deb "/usr/bin/circuitlab-studio --mcp"
MODO=--recortado assistant deb circuitlab-studio --mcp
from_another
files deb circuitlab-studio $GTK
with_portal
click
beside_kicad

note "el servidor MCP sin pantalla"
reply=$( (printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25"}}' '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"circuitlab_run","arguments":{"command":"app.info"}}}'; sleep 4) | env -u DISPLAY -u WAYLAND_DISPLAY CIRCUITLAB_PROFILE="$(mktemp -d)" timeout 20 circuitlab-studio --mcp 2>/tmp/mcp-error.txt)
if grep -q '"protocolVersion"' <<< "$reply" && grep -q 'sesión gráfica' <<< "$reply"; then echo "✔ contesta y explica qué falta"; else fail "sin pantalla: $reply"; tail -5 /tmp/mcp-error.txt; fi

if command -v weston >/dev/null; then
  note "Wayland"; [ -d "${XDG_RUNTIME_DIR:-}" ] && [ -w "${XDG_RUNTIME_DIR:-}" ] || { XDG_RUNTIME_DIR=$(mktemp -d); chmod 700 "$XDG_RUNTIME_DIR"; export XDG_RUNTIME_DIR; }
  weston --backend=headless --socket=wl-prueba --width=1600 --height=1000 --idle-time=0 > "$out/weston.txt" 2>&1 & sleep 3
  if [ -S "$XDG_RUNTIME_DIR/wl-prueba" ]; then
    export WAYLAND_DISPLAY=wl-prueba XDG_SESSION_TYPE=wayland
    WAYLAND_DEBUG=1 smoke wayland circuitlab-studio; id=$(grep -o 'set_app_id("[^"]*")' "$out/wayland/salida.txt" | sort -u | tr '\n' ' '); sed -i '/^\[ *[0-9]*\.[0-9]*\]/d' "$out/wayland/salida.txt"
    if [ "$id" = 'set_app_id("circuitlab-studio") ' ]; then echo "✔ la barra de tareas la reconoce: $id"; else fail "la barra de tareas la ve como $id"; fi
    appears wayland
    # Oculta, como la abre un asistente en un escritorio que también atiende programas de X; y a la vista, sin X.
    MODO=--recortado assistant wayland-oculta circuitlab-studio --mcp
    unset DISPLAY; MODO="--visible --recortado" assistant wayland-visible circuitlab-studio --mcp
  else echo "weston no arrancó: $(tail -3 "$out/weston.txt")"; fi
fi
if command -v mutter >/dev/null && [ -n "${XDG_RUNTIME_DIR:-}" ]; then
  # El compositor de GNOME, que es el escritorio de Ubuntu, sin monitor.
  unset DISPLAY WAYLAND_DISPLAY; mutter --headless --wayland --no-x11 --virtual-monitor 1600x1000 --wayland-display=wl-gnome > "$out/mutter.txt" 2>&1 & for n in $(seq 1 40); do [ -S "$XDG_RUNTIME_DIR/wl-gnome" ] && break; sleep .25; done
  if [ -S "$XDG_RUNTIME_DIR/wl-gnome" ]; then
    export WAYLAND_DISPLAY=wl-gnome XDG_SESSION_TYPE=wayland; appears gnome; MODO="--visible --recortado" assistant gnome circuitlab-studio --mcp
  else fail "mutter no arrancó: $(tail -5 "$out/mutter.txt")"; fi
fi
leaves
exit $bad
