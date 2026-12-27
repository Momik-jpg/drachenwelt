param([string]$von, [string]$nach)
Add-Type -AssemblyName System.Drawing
Get-ChildItem $von -Filter *.png | ForEach-Object {
  $i = [System.Drawing.Image]::FromFile($_.FullName)
  $z = Join-Path $nach ($_.BaseName + '.jpg')
  if ($i.Width -gt 2000) { $c = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }; $q = New-Object System.Drawing.Imaging.EncoderParameters 1; $q.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]93); $i.Save($z, $c, $q) } else { $i.Save($z, [System.Drawing.Imaging.ImageFormat]::Jpeg) }
  $i.Dispose()
}
