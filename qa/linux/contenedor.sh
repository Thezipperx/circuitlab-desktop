#!/usr/bin/env bash
# Prueba los paquetes en otra distribución, dentro de un contenedor: bash qa/linux/contenedor.sh debian:13
set -eu
if [ "${DENTRO:-}" != 1 ]; then
  # El límite que Ubuntu pone a los espacios de usuario también alcanza a los contenedores; estas distribuciones no lo tienen.
  sudo sysctl -qw kernel.apparmor_restrict_unprivileged_userns=0 || true
  chmod +x release/*.AppImage
  node=$(dirname "$(dirname "$(readlink -f "$(command -v node)")")")
  exec docker run --rm --init --privileged --shm-size=2g -e DENTRO=1 -v "$PWD:/w" -v "$node:/node:ro" -w /w "$1" bash qa/linux/contenedor.sh
fi
export PATH="/node/bin:$PATH"
if command -v apt-get >/dev/null; then
  apt-get update >/dev/null; export DEBIAN_FRONTEND=noninteractive
  # Solo lo que declara el paquete, para ver que no le falte nada.
  apt-get install -y ./release/*.deb >/tmp/apt.txt 2>&1 || { tail -30 /tmp/apt.txt; exit 1; }
  apt-get install -y xvfb openbox xdotool imagemagick weston dbus-x11 xdg-utils desktop-file-utils libglib2.0-bin x11-utils fuse3 >/dev/null
elif command -v dnf >/dev/null; then
  dnf install -y -q xorg-x11-server-Xvfb openbox xdotool ImageMagick dbus-x11 xdg-utils fuse3 which gtk3 nss alsa-lib mesa-libgbm libXtst at-spi2-atk libnotify procps-ng >/dev/null
  export SOLO_APPIMAGE=1
fi
useradd -m prueba; mkdir -p salida-linux; chown -R prueba salida-linux; chmod 666 /dev/fuse 2>/dev/null || true
export YA_INSTALADO=1; exec runuser -u prueba --preserve-environment -- env HOME=/home/prueba bash qa/linux/probar.sh
