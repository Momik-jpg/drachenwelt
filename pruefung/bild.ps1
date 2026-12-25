param([string]$ziel)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
$m = New-Object System.Drawing.Bitmap $b.Width, $b.Height
$g = [System.Drawing.Graphics]::FromImage($m)
$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $m.Size)
$m.Save($ziel, [System.Drawing.Imaging.ImageFormat]::Jpeg)
"Bild $ziel $($b.Width)x$($b.Height)"
