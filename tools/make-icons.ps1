Add-Type -AssemblyName System.Drawing

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc(($x + $w - $d), $y, $d, $d, 270, 90)
  $path.AddArc(($x + $w - $d), ($y + $h - $d), $d, $d, 0, 90)
  $path.AddArc($x, ($y + $h - $d), $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-Icon([int]$size, [string]$file, [double]$contentScale) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

  $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
  $c1 = [System.Drawing.Color]::FromArgb(255, 12, 74, 61)
  $c2 = [System.Drawing.Color]::FromArgb(255, 6, 31, 27)
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $c1, $c2, 42.0)
  $g.FillRectangle($bg, $rect)

  $glow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(24, 217, 165, 33))
  $g.FillEllipse($glow, [int]($size * 0.50), [int](-$size * 0.22), [int]($size * 0.86), [int]($size * 0.86))

  $scale = $contentScale * $size / 512.0
  $offset = ($size - (512 * $scale)) / 2.0
  $g.TranslateTransform([float]$offset, [float]$offset)
  $g.ScaleTransform([float]$scale, [float]$scale)

  $gold = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 217, 165, 33))
  $white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 247, 245, 239))
  $ring = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(40, 247, 245, 239), 9)

  $g.FillEllipse($gold, 210, 100, 92, 92)
  $g.DrawEllipse($ring, 210, 100, 92, 92)

  $roof = [System.Drawing.PointF[]]@(
    (New-Object System.Drawing.PointF(256, 184)),
    (New-Object System.Drawing.PointF(392, 266)),
    (New-Object System.Drawing.PointF(120, 266))
  )
  $g.FillPolygon($white, $roof)

  foreach ($x in @(152, 236, 320)) {
    $col = New-RoundedPath $x 286 40 108 7
    $g.FillPath($white, $col)
    $col.Dispose()
  }

  $base = New-RoundedPath 128 412 256 28 14
  $g.FillPath($white, $base)
  $base.Dispose()

  $g.ResetTransform()
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  $bg.Dispose()
  $gold.Dispose()
  $white.Dispose()
  $ring.Dispose()
  $glow.Dispose()
}

$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root 'public\icons'
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }

New-Icon 192 (Join-Path $dir 'icon-192.png') 0.98
New-Icon 512 (Join-Path $dir 'icon-512.png') 0.98
New-Icon 512 (Join-Path $dir 'icon-maskable-512.png') 0.70
New-Icon 180 (Join-Path $dir 'apple-touch-icon.png') 0.88

Write-Output 'Iconos generados:'
Get-ChildItem $dir | Select-Object Name, Length | Format-Table -AutoSize
