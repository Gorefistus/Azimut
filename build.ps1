$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$env:GOCACHE = "$PSScriptRoot\.work\gocache"
$env:GOMODCACHE = "$PSScriptRoot\.work\gomod"
$env:npm_config_cache = "$PSScriptRoot\.work\npm"
if (!(Test-Path node_modules)) {
  npm.cmd ci --ignore-scripts --no-audit --no-fund
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
npm.cmd test
if ($LASTEXITCODE) { exit $LASTEXITCODE }
npm.cmd run build
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$PSScriptRoot\experiments\ocr\build.ps1" -WorkerOnly
if ($LASTEXITCODE) { exit $LASTEXITCODE }
go test ./...
if ($LASTEXITCODE) { exit $LASTEXITCODE }
go build -trimpath -tags 'desktop,production' -ldflags '-s -w -H windowsgui' -o build/Azimut.exe .
if ($LASTEXITCODE) { exit $LASTEXITCODE }
