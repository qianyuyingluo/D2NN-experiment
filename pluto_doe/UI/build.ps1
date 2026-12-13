param([switch]$OnlyUI)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (-not $OnlyUI) {
        g++ -std=c++17 -O3 -Wall -static -shared -s Core.cpp -o PlutoCore.dll -lgdiplus -lcomdlg32
        if ($LASTEXITCODE) { throw 'C++ compilation failed' }
    }
    $fx = "$env:windir\Microsoft.NET\Framework64\v4.0.30319"
    $refs = @('WindowsBase','PresentationCore','PresentationFramework') | ForEach-Object { "/r:$fx\WPF\$_.dll" }
    $images = @('rings','ring','portrait','line','spiral','arrow') | ForEach-Object { "/resource:..\targets\$_.png,$_" }
    & "$fx\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /optimize+ /out:PLUTO.exe /win32icon:App.ico /r:System.Xaml.dll /resource:Main.xaml,ui @refs @images App.cs
    if ($LASTEXITCODE) { throw 'UI compilation failed' }
} finally { Pop-Location }
