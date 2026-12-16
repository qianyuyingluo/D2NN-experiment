param([string]$Source="app")
$ErrorActionPreference="Stop"
Push-Location $PSScriptRoot
try {
    $names=@("Angular.dll","LensCore.dll","PlutoCore.dll","PLUTO_React.exe","WebView2Loader.dll","Microsoft.Web.WebView2.Core.dll","Microsoft.Web.WebView2.WinForms.dll","README.txt","THIRD-PARTY-NOTICES.txt","WebView2-LICENSE.txt","WebView2-NOTICE.txt")
    $files=$names | ForEach-Object { (Get-Item -LiteralPath (Join-Path $Source $_)).FullName }
    New-Item -ItemType Directory -Force check | Out-Null
    Compress-Archive -LiteralPath $files -DestinationPath check/portable.zip -Force
    & "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /win32icon:..\UI\App.ico /out:..\PLUTO_Standalone.exe /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /resource:check\portable.zip,bundle native\Portable.cs
    if($LASTEXITCODE){throw "Packaging failed"}
    Get-Item ..\PLUTO_Standalone.exe | Select-Object FullName,Length
} finally { Pop-Location }
