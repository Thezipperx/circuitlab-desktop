# CircuitLab Studio no tiene dependencias propias: son los módulos de dist y desktop sobre el Electron de nixpkgs.
{ lib, stdenvNoCC, makeWrapper, makeDesktopItem, copyDesktopItems, writeText, xdg-utils, electron_44 }:

let
  about = lib.importJSON ../package.json;
  linux = about.build.linux;
  type = lib.head linux.fileAssociations;
  mime = writeText "circuitlab-studio.xml" ''
    <?xml version="1.0" encoding="UTF-8"?>
    <mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
      <mime-type type="${type.mimeType}">
        <comment>${type.description}</comment>
        <glob pattern="*.${type.ext}"/>
      </mime-type>
    </mime-info>
  '';
in
stdenvNoCC.mkDerivation {
  pname = "circuitlab-studio";
  inherit (about) version;

  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [ ../dist ../desktop ../build/icons ../package.json ];
  };

  nativeBuildInputs = [ makeWrapper copyDesktopItems ];
  dontConfigure = true;
  dontBuild = true;

  desktopItems = [
    (makeDesktopItem {
      name = "circuitlab-studio";
      desktopName = "CircuitLab Studio";
      comment = linux.synopsis;
      exec = "circuitlab-studio %U";
      icon = "circuitlab-studio";
      categories = lib.splitString ";" linux.category;
      keywords = lib.filter (word: word != "") (lib.splitString ";" linux.desktop.entry.Keywords);
      mimeTypes = [ type.mimeType ];
      startupWMClass = "circuitlab-studio";
    })
  ];

  # Electron tiene que saber que es un programa instalado y no uno en desarrollo, y el programa, con qué orden se lo
  # abre: es la que les da a los asistentes.
  installPhase = ''
    runHook preInstall
    app=$out/share/circuitlab-studio
    mkdir -p $app
    cp -r dist desktop package.json $app
    for icon in build/icons/*.png; do
      install -Dm644 $icon $out/share/icons/hicolor/$(basename $icon .png)/apps/circuitlab-studio.png
    done
    install -Dm644 ${mime} $out/share/mime/packages/circuitlab-studio.xml
    makeWrapper ${lib.getExe electron_44} $out/bin/circuitlab-studio \
      --add-flags $app \
      --set ELECTRON_FORCE_IS_PACKAGED true \
      --set CIRCUITLAB_APP $out/bin/circuitlab-studio \
      --suffix PATH : ${lib.makeBinPath [ xdg-utils ]}
    runHook postInstall
  '';

  meta = {
    description = linux.synopsis;
    longDescription = linux.description;
    homepage = "https://github.com/Thezipperx/circuitlab-desktop";
    mainProgram = "circuitlab-studio";
    platforms = [ "x86_64-linux" "aarch64-linux" ];
  };
}
