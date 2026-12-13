# Build from a clean checkout with PowerShell 7, MinGW-w64 x64 and Node.js.
param([switch]$Test)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    & .\UI\build.ps1
    & .\ReactUI\build.ps1
    if ($Test) {
        & .\ReactUI\tests\check.ps1
    }
    Write-Host "Windows x64: $PSScriptRoot\ReactUI\app\PLUTO_React.exe"
} finally {
    Pop-Location
}
