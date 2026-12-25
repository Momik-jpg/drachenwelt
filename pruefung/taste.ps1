param([string]$taste, [string]$bild)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
if ($taste) { [System.Windows.Forms.SendKeys]::SendWait($taste) }
if ($bild) { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0, 0, 0, 0, $i.Size); $i.Save($bild, [System.Drawing.Imaging.ImageFormat]::Jpeg) }
