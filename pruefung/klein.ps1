param([string]$von, [string]$nach)
Add-Type -AssemblyName System.Drawing
Get-ChildItem $von -Filter *.png | ForEach-Object {
  $i = [System.Drawing.Image]::FromFile($_.FullName)
  $i.Save((Join-Path $nach ($_.BaseName + '.jpg')), [System.Drawing.Imaging.ImageFormat]::Jpeg); $i.Dispose()
}
