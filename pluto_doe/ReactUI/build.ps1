param([switch]$Check,[switch]$Stage)
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    if (!(Test-Path .\node_modules\.bin\vite.cmd)) {
        npm.cmd ci --no-audit --no-fund
        if ($LASTEXITCODE) { throw 'npm ci failed' }
    }
    npm.cmd run build
    if ($LASTEXITCODE) { throw 'Vite build failed' }
    $sdk='vendor\webview'
    if (!(Test-Path "$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll")) {
        New-Item -ItemType Directory -Force vendor | Out-Null
        curl.exe -fSsL https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.3650.58/microsoft.web.webview2.1.0.3650.58.nupkg -o vendor\webview.zip
        if ($LASTEXITCODE) { throw 'Cannot download WebView2 SDK' }
        Expand-Archive vendor\webview.zip $sdk -Force
    }
    $out=if ($Check) {'check'} elseif ($Stage) {'dist\app'} else {'app'}
    New-Item -ItemType Directory -Force $out | Out-Null
    g++ -std=c++17 -O3 -Wall -static -shared -s native\Lens.cpp -o "$out\LensCore.dll" -lgdiplus -lcomdlg32
    if ($LASTEXITCODE) { throw 'LensCore compilation failed' }
    g++ -std=c++17 -O3 -Wall -static -shared -s native\Angular.cpp -o "$out\Angular.dll" -ld3d11 -ld3dcompiler
    if ($LASTEXITCODE) { throw 'Angular spectrum compilation failed' }
    $js=(Get-ChildItem .\dist\assets\*.js).FullName
    $css=(Get-ChildItem .\dist\assets\*.css).FullName
    $fx = "$env:windir\Microsoft.NET\Framework64\v4.0.30319"
    $refs=@('WindowsBase','PresentationCore') | ForEach-Object {"/r:$fx\WPF\$_.dll"}
    $refs+=@('Core','WinForms') | ForEach-Object {"/r:$sdk\lib\net462\Microsoft.Web.WebView2.$_.dll"}
    $samples=@('rings','ring','portrait','line','spiral','arrow') | ForEach-Object {"/resource:..\targets\$_.png,$_"}
    $flags=if ($Check){@('/define:CHECK','native\Checks.cs','/resource:tests\ui.js,checks')}else{@()}
    & "$fx\csc.exe" /nologo /target:winexe /platform:x64 /codepage:65001 /optimize+ "/out:$out\PLUTO_React.exe" /win32icon:..\UI\App.ico /r:System.Web.Extensions.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Xaml.dll @refs @samples "/resource:$js,js" "/resource:$css,css" @flags native\Host.cs
    if ($LASTEXITCODE) { throw 'Host compilation failed' }
    Copy-Item -LiteralPath '..\UI\PlutoCore.dll',"$sdk\lib\net462\Microsoft.Web.WebView2.Core.dll","$sdk\lib\net462\Microsoft.Web.WebView2.WinForms.dll","$sdk\runtimes\win-x64\native\WebView2Loader.dll" -Destination $out -Force
    Copy-Item -LiteralPath "$sdk\LICENSE.txt" -Destination "$out\WebView2-LICENSE.txt" -Force
    Copy-Item -LiteralPath "$sdk\NOTICE.txt" -Destination "$out\WebView2-NOTICE.txt" -Force
    $licenses = foreach ($p in 'react','react-dom','scheduler','lucide-react') {
        $path=(Get-ChildItem "node_modules\$p\LICENSE*" -File | Select-Object -First 1).FullName
        "$p`n" + (Get-Content -LiteralPath $path -Raw -Encoding UTF8)
    }
    $licenses+=(Get-Content -Raw -Encoding UTF8 .\src\button-license.txt)
    Set-Content "$out\THIRD-PARTY-NOTICES.txt" -Value $licenses -Encoding UTF8
    Copy-Item -LiteralPath .\README.txt -Destination $out -Force
} finally { Pop-Location }
