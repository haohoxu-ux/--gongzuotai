$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$zip = Join-Path $root 'release/学识教育·星舰驾驶舱-Windows-x64.zip'
$out = Join-Path $root 'release/Xueshi-Starship-0.1.0-Windows-x64-Setup.exe'
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
  $icon = Join-Path $root '.local/release/installer.ico'
  [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry('ship.ico'), $icon, $true)
} finally { $archive.Dispose() }
$csc = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
& $csc /nologo /target:winexe /platform:x64 /codepage:65001 /optimize+ "/win32manifest:$PSScriptRoot\installer.manifest" "/win32icon:$icon" /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/resource:$zip,starship.zip" "/out:$out" "$PSScriptRoot\Installer.cs"
if($LASTEXITCODE){throw '安装程序编译失败'}
Get-FileHash -LiteralPath $out
