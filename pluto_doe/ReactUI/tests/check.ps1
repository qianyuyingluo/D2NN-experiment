$ErrorActionPreference='Stop'
Push-Location "$PSScriptRoot\.."
try {
& .\build.ps1 -Check
$path=New-Item -ItemType Directory ("check\trial-"+(Get-Date -Format 'yyyyMMdd-HHmmss'))
$prev=New-Item -ItemType Directory "$path\old"
Copy-Item '..\UI\人物示例_1920x1080.png' -Destination "$path\大图 测试.png"
Copy-Item "$path\大图 测试.png" -Destination $prev
$test=Start-Process .\check\PLUTO_React.exe -WindowStyle Hidden -ArgumentList ('"'+$path+'"') -PassThru
$old=Start-Process ..\UI\PLUTO.exe -WindowStyle Hidden -ArgumentList ('--test "'+$prev+'"') -PassThru
foreach ($p in $test,$old) {if(!$p.WaitForExit(65000)){throw 'Test timed out'}}
foreach ($dir in $path,$prev){
    if (!(Test-Path "$dir\ok.txt")){Get-Content "$dir\error.txt" -Encoding UTF8; throw "Failed $dir"}
}
python .\tests\compare.py $path.FullName
if ($LASTEXITCODE){throw 'Differences detected'}
Get-Content "$path\speed.json"
python .\tests\spectrum.py $path.FullName
if ($LASTEXITCODE){throw 'Angular spectrum mismatch'}
Write-Host $path
} finally { Pop-Location }
