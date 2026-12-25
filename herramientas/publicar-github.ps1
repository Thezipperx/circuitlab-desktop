# Sube el proyecto a GitHub: crea el repositorio privado la primera vez, envia main y las
# etiquetas, y publica los ejecutables de la version actual. Se puede repetir sin problema.
# Antes: winget install --id GitHub.cli   y despues   gh auth login
param([string]$Repositorio = 'circuitlab-desktop')
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
function Confirm-Step([string]$What) { if ($LASTEXITCODE -ne 0) { throw "Fallo: $What" } }

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'Falta GitHub CLI: winget install --id GitHub.cli' }
gh auth status | Out-Null
Confirm-Step 'no hay sesion iniciada; usa gh auth login'
if (git status --porcelain) { throw 'Hay cambios sin confirmar.' }

$remotes = @(git remote)
if ($remotes -notcontains 'origin') {
  gh repo create $Repositorio --private --source . --remote origin
  Confirm-Step 'crear el repositorio'
}
git push -u origin main
Confirm-Step 'enviar main'
git push origin --tags
Confirm-Step 'enviar las etiquetas'

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$files = @("release/CircuitLab-Studio-$version-Instalador-x64.exe", "release/CircuitLab-Studio-$version-Portable-x64.exe", "release/CircuitLab-Studio-$version-Linux-amd64.deb", "release/CircuitLab-Studio-$version-Linux-x86_64.AppImage", "release/SHA256SUMS-$version.txt")
foreach ($f in $files) { if (-not (Test-Path $f)) { throw "Falta $f" } }
$published = @(gh release list --limit 100 --json tagName --jq '.[].tagName')
if ($published -contains "v$version") { Write-Output "La version $version ya estaba publicada." }
else {
  $notes = 'MEJORAS-' + ($version -replace '\.\d+$', '') + '.md'
  gh release create "v$version" $files --title "CircuitLab Studio $version" --notes-file $notes --verify-tag
  Confirm-Step 'publicar los ejecutables'
}
gh repo view --json url --jq .url
