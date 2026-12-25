#!/usr/bin/env bash
# Abre los paquetes de Linux como los abriría una persona y como los abriría un asistente.
set -u
mkdir -p salida-linux; out="$PWD/salida-linux"; bad=0
note() { printf '\n== %s\n' "$*"; }
note "sistema"; . /etc/os-release; echo "$PRETTY_NAME · núcleo $(uname -r) · espacios de usuario restringidos: $(sysctl -n kernel.apparmor_restrict_unprivileged_userns 2>/dev/null || echo no)"
command -v Xvfb >/dev/null || sudo apt-get install -y xvfb >/dev/null
Xvfb :99 -screen 0 1600x1000x24 >/dev/null 2>&1 & export DISPLAY=:99; sleep 1
image=$(ls release/*.AppImage); deb=$(ls release/*.deb); chmod +x "$image"
note "paquetes"; ls -la release; dpkg-deb -I "$deb" | sed -n 1,30p; dpkg-deb -c "$deb" | grep -E 'desktop$|icons|/circuitlab-studio$|chrome-sandbox|mcp.cjs|apparmor'
smoke() { # nombre, orden…
  local name=$1; shift; note "autodiagnóstico: $name"; mkdir -p "$out/$name"
  timeout 120 "$@" --smoke-test="$out/$name/resultado.json" > "$out/$name/salida.txt" 2>&1; local code=$?
  if [ $code -eq 0 ] && node -e "const r=JSON.parse(require('fs').readFileSync(process.argv[1]));console.log('bien',r.info.version,r.info.platform,'simulación',r.simulationMs+' ms');process.exit(r.ok?0:1)" "$out/$name/resultado.json"; then return; fi
  echo "FALLA ($code)"; tail -25 "$out/$name/salida.txt"; cat "$out/$name/resultado.json" 2>/dev/null | head -c 1500; bad=1
}
smoke appimage "./$image"
note "instalar el .deb"; sudo apt-get install -y "./$deb" > "$out/apt.txt" 2>&1 || { tail -20 "$out/apt.txt"; bad=1; }
ls -la /usr/bin/circuitlab-studio "/opt/CircuitLab Studio/chrome-sandbox" /usr/share/applications/circuitlab-studio.desktop; cat /usr/share/applications/circuitlab-studio.desktop; ls /etc/apparmor.d/circuitlab-studio
smoke deb circuitlab-studio
exit $bad
