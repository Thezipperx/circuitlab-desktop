# Lo que comprueba «nix flake check»: las pruebas del repositorio, y el programa armado, que se abre y simula.
{ pkgs, source, circuitlab-studio }:
{
  pruebas = pkgs.runCommand "circuitlab-studio-pruebas" { nativeBuildInputs = [ pkgs.nodejs_24 pkgs.ngspice ]; } ''
    cp -r ${source} copia
    chmod -R u+w copia
    cd copia
    export HOME=$TMPDIR
    node --test --test-reporter=dot 'tests/*.test.mjs'
    touch $out
  '';

  ventana = pkgs.runCommand "circuitlab-studio-ventana" { nativeBuildInputs = [ pkgs.xvfb-run pkgs.jq circuitlab-studio ]; } ''
    export HOME=$TMPDIR XDG_RUNTIME_DIR=$TMPDIR
    mkdir salida
    # Dentro de la caja de arena de Nix no se puede armar otra: por eso la de Chromium queda afuera, solo acá.
    xvfb-run -a -s "-screen 0 1440x900x24" circuitlab-studio --no-sandbox --disable-gpu --smoke-test=$PWD/salida/resultado.json
    jq -e '.ok and .info.packaged and .info.version == "${circuitlab-studio.version}"' salida/resultado.json
    jq -r .assistant salida/resultado.json | grep -q "codex mcp add circuitlab -- ${circuitlab-studio}/bin/circuitlab-studio --mcp"
    cp -r salida $out
  '';
}
