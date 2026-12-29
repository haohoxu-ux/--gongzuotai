$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
[IO.Directory]::CreateDirectory((Join-Path $root 'release/星舰副驾')) | Out-Null
$zip = Join-Path $root 'release/星舰副驾/Xueshi-Starship-0.1.7-Windows-x64-Portable.zip'
$out = Join-Path $root 'release/星舰副驾/Xueshi-Starship-0.1.7-Windows-x64-Setup.exe'
$manifest = Join-Path $root '.local/release/files.txt'
$remove = Join-Path $root '.local/release/Removal.exe'
$archive = [IO.Compression.ZipFile]::OpenRead($zip)
try {
  $sha=[Security.Cryptography.SHA256]::Create()
  $lines=foreach($item in $archive.Entries){
    if(!$item.Name){continue}
    $s=$item.Open()
    try{[BitConverter]::ToString($sha.ComputeHash($s)).Replace('-','')+' '+$item.FullName}finally{$s.Dispose()}
  }
  [IO.File]::WriteAllLines($manifest,[string[]]$lines,[Text.Encoding]::UTF8)
  $icon = Join-Path $root '.local/release/installer.ico'
  [IO.Compression.ZipFileExtensions]::ExtractToFile($archive.GetEntry('ship.ico'), $icon, $true)
} finally { $archive.Dispose() }
$csc = Join-Path $env:SystemRoot 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
& $csc /nologo /define:UNINSTALL /target:winexe /platform:x64 /codepage:65001 /optimize+ "/win32icon:$icon" /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll "/resource:$manifest,files.txt" "/out:$remove" "$root\scripts\Removal.cs"
if($LASTEXITCODE){throw '卸载程序编译失败'}
& $csc /nologo "/resource:$manifest,files.txt" "/resource:$remove,remove.exe" /target:winexe /platform:x64 /codepage:65001 /optimize+ "/win32manifest:$PSScriptRoot\installer.manifest" "/win32icon:$icon" /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll "/resource:$zip,starship.zip" "/out:$out" "$PSScriptRoot\Installer.cs" "$root\scripts\Removal.cs"
if($LASTEXITCODE){throw '安装程序编译失败'}
Get-FileHash -LiteralPath $out
