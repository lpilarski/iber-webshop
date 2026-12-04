# Converts manufacturer PNG photos to JPEG for the app (MOLOKA-6: Moloka MR01-MR06 are PNG on the site, 1.3 MB each).
# Same pixel size; transparency flattened onto white (the app shows photos with mix-blend-mode multiply, white = tile tone);
# white point 250 (off-white background -> 255, see below); JPEG quality 90. Deterministic for the same input on this station; another station or
# Windows version may encode other bytes, so tools/import-brand.cjs keeps the sha of every result in tools/<brand>-made.json
# and its --check compares with that instead of converting again (D20a).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools/png-to-jpg.ps1 <list.txt>
#   list.txt: one "<source.png>|<target.jpg>[|<width>|<height>]" per line (UTF-8); an existing target is overwritten.
#   width / height = a bigger white canvas with the photo centred at its own size (a photo in another aspect than the
#   other photos of its model, e.g. MR06 C2 front 1536x1024 among 1920x1440: the frame keeps its size, the box matches).
param([string]$List)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]90)
foreach ($line in [System.IO.File]::ReadAllLines($List, [System.Text.Encoding]::UTF8)) {
  if (-not $line) { continue }
  $cells = $line.Split('|')
  $src = $cells[0]; $dst = $cells[1]
  $img = [System.Drawing.Image]::FromFile($src)
  try {
    $w = $img.Width; $h = $img.Height
    if ($cells.Length -ge 4) { $w = [int]$cells[2]; $h = [int]$cells[3] }
    if ($w -lt $img.Width -or $h -lt $img.Height) { throw "canvas ${w}x${h} smaller than $src" }
    $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $bmp.SetResolution(72, 72)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::White)
    # white point: the site's PNGs have an off-white studio background (~252) - in the app (multiply over the tile
    # tone) it showed as a darker band around a 4:3 photo in a square box. Colours x 255/250: background -> pure
    # white like every JPEG from the site, the frame ~2 % lighter.
    $k = [single](255.0 / 250.0)
    $cm = New-Object System.Drawing.Imaging.ColorMatrix
    $cm.Matrix00 = $k; $cm.Matrix11 = $k; $cm.Matrix22 = $k
    $attr = New-Object System.Drawing.Imaging.ImageAttributes
    $attr.SetColorMatrix($cm)
    $x = [int](($w - $img.Width) / 2); $y = [int](($h - $img.Height) / 2)
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle $x, $y, $img.Width, $img.Height), 0, 0, $img.Width, $img.Height, ([System.Drawing.GraphicsUnit]::Pixel), $attr)
    $attr.Dispose()
    $g.Dispose()
    $bmp.Save($dst, $codec, $params)
    $bmp.Dispose()
  } finally {
    $img.Dispose()
  }
}
