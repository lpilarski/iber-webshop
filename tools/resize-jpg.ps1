# Downscales a photo to a JPEG for the app (NOTO-1: Moloka mood photos from FILIP are 5334x7112..7997, ~20 MB each).
# Keeps the aspect ratio: the long side is limited to <long> px (never upscaled); EXIF orientation is not applied
# (FILIP's files have none). High-quality bicubic resampling, JPEG quality 82. Deterministic for the same input on
# this station.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File tools/resize-jpg.ps1 <list.txt>
#   list.txt: one "<source>|<target.jpg>|<long>[|<x>,<y>,<w>,<h>]" per line (UTF-8); an existing target is overwritten.
#   The optional 4th cell crops that rectangle of the source (in source pixels) before scaling, <long> then limits the crop
#   (NCE-1: FILIP's NCE photo is a wide banner with text, the portrait mood card shows the frames part of it).
param([string]$List)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$params = New-Object System.Drawing.Imaging.EncoderParameters 1
$params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]82)
foreach ($line in [System.IO.File]::ReadAllLines($List, [System.Text.Encoding]::UTF8)) {
  if (-not $line) { continue }
  $cells = $line.Split('|')
  $src = $cells[0]; $dst = $cells[1]; $long = [int]$cells[2]
  $img = [System.Drawing.Image]::FromFile($src)
  try {
    $cx = 0; $cy = 0; $cw = $img.Width; $ch = $img.Height
    if ($cells.Length -gt 3 -and $cells[3]) {
      $r = $cells[3].Split(',') | ForEach-Object { [int]$_ }
      $cx = $r[0]; $cy = $r[1]; $cw = $r[2]; $ch = $r[3]
      if ($cx -lt 0 -or $cy -lt 0 -or $cw -le 0 -or $ch -le 0 -or $cx + $cw -gt $img.Width -or $cy + $ch -gt $img.Height) {
        throw "crop $($cells[3]) is outside the $($img.Width)x$($img.Height) source: $src"
      }
    }
    $k = [Math]::Min(1.0, $long / [Math]::Max($cw, $ch))
    $w = [int][Math]::Round($cw * $k); $h = [int][Math]::Round($ch * $k)
    $bmp = New-Object System.Drawing.Bitmap $w, $h, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $bmp.SetResolution(72, 72)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    # tile-flip wrap mode: no dark seam along the edges from sampling outside the image
    $attr = New-Object System.Drawing.Imaging.ImageAttributes
    $attr.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $w, $h), $cx, $cy, $cw, $ch, ([System.Drawing.GraphicsUnit]::Pixel), $attr)
    $attr.Dispose()
    $g.Dispose()
    $bmp.Save($dst, $codec, $params)
    $bmp.Dispose()
  } finally {
    $img.Dispose()
  }
}
