#!/usr/bin/env bash
# Abre los paquetes de Linux como los abriría una persona y como los abriría un asistente, y deja las imágenes en
# salida-linux. Corre en las máquinas de GitHub y, a través de contenedor.sh, en otras distribuciones.
set -u
mkdir -p salida-linux; out="$PWD/salida-linux"; bad=0
note() { printf '\n== %s\n' "$*"; }
fail() { echo "✖ $*"; bad=1; }
SUDO=$(command -v sudo || true)
note "sistema"; . /etc/os-release; echo "$PRETTY_NAME · núcleo $(uname -r) · espacios de usuario restringidos: $(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo no)"
if command -v apt-get >/dev/null && [ -z "${YA_INSTALADO:-}" ]; then $SUDO apt-get update >/dev/null; $SUDO apt-get install -y xvfb openbox xdotool imagemagick weston dbus-x11 xdg-utils desktop-file-utils libglib2.0-bin >/dev/null; fi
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
assistant() { # nombre, orden…
  local name=$1; shift; note "un asistente con $name"
  timeout 240 node qa/automation/asistente.mjs ${MODO:-} --salida="$out/asistente-$name" --perfil="$(mktemp -d)" -- "$@" || fail "el asistente con $name"
}
files() { # nombre, orden…
  local name=$1; shift; note "archivos con $name"
  timeout 150 node qa/linux/archivos.mjs "$out/archivos-$name" -- "$@" || fail "abrir y guardar archivos con $name"
}
# Lo que hace el administrador de archivos: del nombre del archivo sale su tipo, del tipo el programa, y se lo entrega.
kind() { gio info -a standard::content-type "$1" | sed -n 's/.*content-type: //p'; }
opener() { gio mime "$1" | head -1 | sed 's/.*: //'; }
click() {
  note "doble clic en un .circuitlab"; local folder file n window=; folder=$(mktemp -d "/tmp/mis circuitos ñ XXXXXX"); file="$folder/un filtro.circuitlab"
  node --input-type=module -e "import fs from 'node:fs';import {loadExample} from './dist/examples.mjs';fs.writeFileSync(process.argv[1],JSON.stringify({...loadExample('rc'),name:'Doble clic'}));" "$file"
  echo "para el escritorio es $(kind "$file") y lo abre $(opener "$(kind "$file")")"
  [ "$(opener "$(kind "$file")")" = circuitlab-studio.desktop ] || fail "un .circuitlab no es de CircuitLab Studio"
  gio open "$file"
  for n in $(seq 1 60); do window=$(xdotool search --name 'Doble clic .*CircuitLab Studio' 2>/dev/null | tail -1); [ -n "$window" ] && break; sleep .5; done; sleep 1
  import -window root "$out/doble-clic.png"
  if [ -n "$window" ]; then echo "✔ se abre con el circuito adentro"; kill "$(xdotool getwindowpid "$window")"; sleep 2; else fail "el doble clic no abrió el circuito"; fi
}
# Con KiCad en la misma máquina, un esquema de KiCad se tiene que seguir abriendo con KiCad. Se usa lo que el paquete de
# KiCad le cuenta al escritorio, sin instalarlo entero.
beside_kicad() {
  note "junto con KiCad"; [ -n "${YA_INSTALADO:-}" ] && { echo "se prueba en Ubuntu"; return; }
  local there; there=$(mktemp -d); printf '(kicad_sch (version 20231120) (generator "eeschema") (paper "A4"))\n' > "$there/placa.kicad_sch"; echo "sin KiCad, un .kicad_sch es $(kind "$there/placa.kicad_sch")"
  (cd "$there" && apt-get download kicad && dpkg-deb -x kicad_*.deb k) > "$out/kicad.txt" 2>&1 || { tail -5 "$out/kicad.txt"; echo "no se pudo bajar KiCad: no se prueba"; return; }
  $SUDO cp "$there"/k/usr/share/mime/packages/*.xml /usr/share/mime/packages/; $SUDO cp "$there"/k/usr/share/applications/*.desktop /usr/share/applications/; $SUDO cp "$there"/k/usr/bin/eeschema "$there"/k/usr/bin/kicad /usr/bin/
  $SUDO update-mime-database /usr/share/mime; $SUDO update-desktop-database -q
  local type; type=$(kind "$there/placa.kicad_sch"); echo "con KiCad es $type"; gio mime "$type"
  case $(opener "$type") in *kicad*) echo "✔ sus esquemas se siguen abriendo con KiCad";; *) fail "los esquemas de KiCad pasaron a abrirse con $(opener "$type")";; esac
}

smoke appimage "./$image"
assistant appimage "$PWD/$image" --mcp
if [ -n "${SOLO_APPIMAGE:-}" ]; then files appimage "$PWD/$image"; exit $bad; fi

note "instalar el .deb"
[ -z "${YA_INSTALADO:-}" ] && { $SUDO apt-get install -y "./$deb" > "$out/apt.txt" 2>&1 || { tail -20 "$out/apt.txt"; bad=1; }; }
ls -la /usr/bin/circuitlab-studio "/opt/CircuitLab Studio/chrome-sandbox" /etc/apparmor.d/circuitlab-studio; cat /usr/share/applications/circuitlab-studio.desktop
command -v desktop-file-validate >/dev/null && desktop-file-validate /usr/share/applications/circuitlab-studio.desktop
smoke deb circuitlab-studio
assistant deb circuitlab-studio --mcp
files deb circuitlab-studio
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
    smoke wayland circuitlab-studio
    # Oculta, como la abre un asistente en un escritorio que también atiende programas de X; y a la vista, sin X.
    assistant wayland-oculta circuitlab-studio --mcp
    unset DISPLAY; MODO=--visible assistant wayland-visible circuitlab-studio --mcp
  else echo "weston no arrancó: $(tail -3 "$out/weston.txt")"; fi
fi
exit $bad
