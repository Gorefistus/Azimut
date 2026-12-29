param([switch]$Map, [switch]$WorkerOnly)
$ErrorActionPreference = 'Stop'
$framework = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$winmd = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\UnionMetadata\*\Windows.winmd" |
    Where-Object { $_.Directory.Name -match '^\d' } |
    Sort-Object { [Version]$_.Directory.Name } -Descending | Select-Object -First 1
if (!$winmd) { throw 'Windows 10 or 11 SDK required' }
$out = Join-Path $PSScriptRoot '..\..\.work\ocr-bin'
if ($Map -or $WorkerOnly) { $out = Join-Path $PSScriptRoot '..\..\build\ocr' }
New-Item -ItemType Directory -Force -Path $out | Out-Null
& "$framework\csc.exe" /nologo /optimize+ /codepage:65001 /target:exe "/out:$out\ReadScreen.exe" "/reference:$($winmd.FullName)" `
    "/reference:$framework\System.Runtime.WindowsRuntime.dll" "/reference:$framework\System.Runtime.dll" `
    "/reference:$framework\System.Runtime.InteropServices.WindowsRuntime.dll" "/reference:$framework\System.Threading.Tasks.dll" `
    /reference:System.Drawing.dll /reference:System.Web.Extensions.dll "$PSScriptRoot\ReadScreen.cs" "$PSScriptRoot\GameCapture.cs" "$PSScriptRoot\Live.cs"
if ($LASTEXITCODE) { throw 'Could not compile OCR probe' }
if ($WorkerOnly) { return }

Push-Location "$PSScriptRoot\..\.."
try {
    $env:GOCACHE = "$PWD\.work\gocache"
    $env:GOMODCACHE = "$PWD\.work\gomod"
    if ($Map) {
        $out = Join-Path $PSScriptRoot '..\..\build\experiment-ocr'
        New-Item -ItemType Directory -Force -Path $out | Out-Null
        npm.cmd run build
        if ($LASTEXITCODE) { throw 'Could not bundle map' }
        go build -trimpath -tags 'desktop,production' -ldflags '-s -w -H windowsgui' -o "$out\Azimut.exe" .
        if ($LASTEXITCODE) { throw 'Could not build experimental map' }
        return
    }
    & .\node_modules\.bin\esbuild.cmd experiments/ocr/lab.mjs --bundle --loader:.svg=dataurl --outfile=experiments/ocr/ui/app.js
    if ($LASTEXITCODE) { throw 'Could not bundle OCR window' }
    go build -trimpath -tags 'desktop,production' -ldflags '-s -w -H windowsgui' -o "$out\Azimut-OCR.exe" ./experiments/ocr
    if ($LASTEXITCODE) { throw 'Could not build OCR window' }
} finally {
    Pop-Location
}
