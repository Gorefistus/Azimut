$ErrorActionPreference = 'Stop'
$framework = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$winmd = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\UnionMetadata\*\Windows.winmd" |
    Where-Object { $_.Directory.Name -match '^\d' } |
    Sort-Object { [Version]$_.Directory.Name } -Descending | Select-Object -First 1
if (!$winmd) { throw 'Windows 10 or 11 SDK required' }
$out = Join-Path $PSScriptRoot '..\..\.work\ocr-bin'
New-Item -ItemType Directory -Force -Path $out | Out-Null
& "$framework\csc.exe" /nologo /target:exe "/out:$out\ReadScreen.exe" "/reference:$($winmd.FullName)" `
    "/reference:$framework\System.Runtime.WindowsRuntime.dll" "/reference:$framework\System.Runtime.dll" `
    "/reference:$framework\System.Runtime.InteropServices.WindowsRuntime.dll" "/reference:$framework\System.Threading.Tasks.dll" `
    /reference:System.Web.Extensions.dll "$PSScriptRoot\ReadScreen.cs"
if ($LASTEXITCODE) { throw 'Could not compile OCR probe' }
