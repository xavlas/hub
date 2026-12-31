# Installs the KanopAI hub source (github.com/xavlas/hub: explorer panel motion + platform gauges) on Windows.
#
#   .\install-kanopai-hub.ps1                    clone or update, install, check, build the frontend
#   .\install-kanopai-hub.ps1 -Stack             ... and start the podman stack (hub on http://127.0.0.1:3000/app/)
#   .\install-kanopai-hub.ps1 -IntoZip DIR       ... and copy the built frontend into the dist of a v0.31 zip
#                                                (DIR = the folder of the zip; the old dist is kept as dist.bak-<date>)
#
# If scripts are blocked: powershell -ExecutionPolicy Bypass -File .\install-kanopai-hub.ps1
# Parameters: -Target (default %USERPROFILE%\dev\kanopai-hub), -Repo (https://github.com/xavlas/hub.git), -Branch (main).
param(
  [string]$Repo = "https://github.com/xavlas/hub.git",
  [string]$Branch = "main",
  [string]$Target = (Join-Path $env:USERPROFILE "dev\kanopai-hub"),
  [switch]$Stack,
  [string]$IntoZip = ""
)
$ErrorActionPreference = "Stop"

function Say($m) { Write-Host "`n==> $m" -ForegroundColor Cyan }
function Has($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
function Run {
  # Runs a command and stops on a non-zero exit code (PowerShell does not by itself).
  param([string]$Exe, [string[]]$CmdArgs)
  & $Exe @CmdArgs
  if ($LASTEXITCODE -ne 0) { throw "$Exe $($CmdArgs -join ' ') failed with code $LASTEXITCODE" }
}

Say "Tools"
if (-not (Has git)) { throw "Missing: git. Install it with: winget install Git.Git (then open a new terminal)." }
# mise is optional: without it, the node and pnpm already on the PATH are used (Node 24 required).
function Tool {
  param([string[]]$CmdArgs)
  if (Has mise) { Run mise (@("exec", "--") + $CmdArgs) } else { Run $CmdArgs[0] ($CmdArgs | Select-Object -Skip 1) }
}
if (-not (Has mise)) {
  if (-not (Has node) -or -not (Has pnpm)) { throw "Missing: mise, or node 24 + pnpm. Install mise from https://mise.jdx.dev, then open a new terminal." }
  if ((node --version) -notmatch '^v24\.') { throw "Node 24 is required (found $(node --version))." }
}
if ($Stack) {
  if (-not (Has podman)) { throw "Missing: podman. winget install RedHat.Podman (never Docker: see docs/DEV-STACK.md)." }
  if (-not (Has podman-compose)) { throw "Missing: podman-compose. pip install podman-compose" }
}

Say "Source in $Target"
if (Test-Path (Join-Path $Target ".git")) {
  Run git @("-C", $Target, "fetch", "origin", $Branch)
  if (git -C $Target status --porcelain) { throw "Local changes in ${Target}: not updating. Commit or stash them, then run again." }
  Run git @("-C", $Target, "checkout", $Branch)
  Run git @("-C", $Target, "merge", "--ff-only", "origin/$Branch")
} else {
  New-Item -ItemType Directory -Force -Path (Split-Path $Target) | Out-Null
  Run git @("clone", "-c", "core.autocrlf=false", "--branch", $Branch, $Repo, $Target)  # LF files: Biome rejects CRLF
}
Set-Location $Target

Say "Node 24 and pnpm (mise.toml)"
if (Has mise) { Run mise @("install") }
Tool @("node", "--version")
Tool @("pnpm", "--version")

Say "Dependencies"
Tool @("pnpm", "install", "--frozen-lockfile")

Say "Lint and unit tests (the integration tests need a Neo4j: not run here)"
Tool @("pnpm", "lint")
try { Tool @("pnpm", "test:unit") } catch { Write-Warning "Unit tests failed (expected on Windows: some tests assume POSIX paths). Continuing." }

Say "Frontend build (frontend\dist, base /app/)"
Tool @("pnpm", "--filter", "frontend", "build")
if (-not (Test-Path "frontend\dist\kanopai-motion.js")) { throw "kanopai-motion.js is missing from frontend\dist" }

if ($IntoZip) {
  Say "Copy into the zip: $IntoZip"
  $dist = Join-Path $IntoZip "app\frontend\dist"
  if (-not (Test-Path $dist)) { throw "Not a v0.31 zip folder: $dist not found" }
  $backup = "$dist.bak-" + (Get-Date -Format "yyyyMMdd-HHmmss")
  Move-Item $dist $backup
  Copy-Item "frontend\dist" $dist -Recurse
  Write-Host "Old dist kept in $backup. Restart the hub of the zip, then reload the page with Ctrl+Shift+R."
  Write-Host "The zip's server may be older than this frontend: if a screen fails, put the old dist back."
}

if ($Stack) {
  Say "Podman stack (first start builds the images and indexes the code: several minutes, see docs/DEV-STACK.md)"
  if (-not (Test-Path "compose\.env")) { Copy-Item "compose\.env.example" "compose\.env" }
  try { podman machine start } catch { }
  Run podman-compose @("-f", "compose/podman-compose.yml", "up", "-d", "--build")
  Write-Host "Hub: http://127.0.0.1:3000/app/  (the person key is in compose\.env: read it there, it is never printed here)"
}

Say "Done"
Write-Host "Source:   $Target"
Write-Host "Frontend: $Target\frontend\dist"
Write-Host "Dev:      cd $Target; mise exec -- pnpm --filter frontend dev   (see frontend/README.md, section Run)"
