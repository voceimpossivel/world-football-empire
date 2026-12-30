# Baixa fotos livres de estadios do Wikimedia Commons, devagar, para medir o formato. So escreve nesta pasta.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ua = 'wfe-stadium-data/1.0 (https://github.com/voceimpossivel/world-football-empire)'
New-Item -ItemType Directory -Force "$here\fotos" | Out-Null
foreach ($line in Get-Content "$here\list.txt") {
  $id, $name = $line -split "`t"; $out = "$here\fotos\$id.jpg"
  if (Test-Path $out) { continue }
  $code = & curl.exe -sL -A $ua -o $out -w '%{http_code}' "https://commons.wikimedia.org/wiki/Special:FilePath/${name}?width=640"
  if ($code -ne '200') { Remove-Item $out -ErrorAction SilentlyContinue; "$id $code" | Add-Content "$here\falhas.txt" }
  if ($code -eq '429') { Start-Sleep 60 } else { Start-Sleep -Milliseconds 1500 }
}
"fim $((Get-ChildItem "$here\fotos").Count)" | Set-Content "$here\fim.txt"
