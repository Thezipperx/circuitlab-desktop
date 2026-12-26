# Paquete de Nix. Con flakes activados:
#   nix run github:Thezipperx/circuitlab-desktop        abre el programa
#   nix profile install github:Thezipperx/circuitlab-desktop
#   nix develop                                         un entorno con todo para desarrollar y correr las pruebas
#   nix flake check                                     las pruebas, y el programa armado, abierto en una pantalla virtual
{
  description = "CircuitLab Studio: diseño y simulación de circuitos";

  # La rama estable trae la misma versión principal de Electron que usan los demás paquetes.
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";

  outputs = { self, nixpkgs }:
    let
      each = make: nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (system: make nixpkgs.legacyPackages.${system} system);
    in
    {
      packages = each (pkgs: system: rec {
        circuitlab-studio = pkgs.callPackage ./nix/package.nix { };
        default = circuitlab-studio;
      });

      overlays.default = final: prev: { circuitlab-studio = final.callPackage ./nix/package.nix { }; };

      checks = each (pkgs: system: import ./nix/checks.nix {
        inherit pkgs;
        source = self;
        circuitlab-studio = self.packages.${system}.default;
      });

      devShells = each (pkgs: system: {
        default = pkgs.mkShellNoCC {
          # Alcanza con esto para «npm start» y «npm test»: el programa no tiene dependencias que instalar.
          packages = [ pkgs.nodejs_24 pkgs.ngspice pkgs.electron_44 ];
          # Si igual está node_modules, su Electron no arranca en NixOS: se usa el de nixpkgs.
          ELECTRON_OVERRIDE_DIST_PATH = "${pkgs.electron_44}/bin";
        };
      });

      formatter = each (pkgs: system: pkgs.nixfmt);
    };
}
