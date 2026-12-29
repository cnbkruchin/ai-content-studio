# ติดตั้งและเปิด AI Content Studio บน Windows (เรียกจาก start-windows.bat)
# ทุกอย่างอยู่ในโฟลเดอร์ runtime ของโปรแกรม ไม่ใช้สิทธิ์ผู้ดูแลและไม่แก้การตั้งค่าเครื่อง
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # แถบความคืบหน้าของ PowerShell 5 ทำให้ดาวน์โหลดช้ามาก
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
Add-Type -AssemblyName System.IO.Compression.FileSystem

$Root = Split-Path -Parent $PSScriptRoot
$Runtime = Join-Path $Root 'runtime'
$MinNode = [version]'22.13.0'
Set-Location -LiteralPath $Root

function Say($thai, $english) { Write-Host "  $thai  ($english)" }

function Get-Zip($name, $url, $sha256) {
  # ดาวน์โหลด ตรวจ checksum แล้วแตกไฟล์ลง runtime\<name> โฟลเดอร์จะมีชื่อจริงเมื่อครบแล้วเท่านั้น
  New-Item -ItemType Directory -Force -Path $Runtime | Out-Null
  $zip = Join-Path $Runtime "$name.zip"; $tmp = Join-Path $Runtime "$name.tmp"; $dest = Join-Path $Runtime $name
  foreach ($old in $zip, $tmp, $dest) { if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force } }
  Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $zip
  $actual = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
  if ($actual -ne $sha256) { throw "$name : checksum ไม่ตรง ลองเปิดใหม่อีกครั้ง (checksum mismatch)" }
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $tmp)
  $inner = Get-ChildItem -LiteralPath $tmp -Directory | Select-Object -First 1 # ใน ZIP มีโฟลเดอร์ชั้นนอกหนึ่งชั้น
  Move-Item -LiteralPath $inner.FullName -Destination $dest
  Remove-Item -LiteralPath $zip, $tmp -Recurse -Force
}

function Get-Text($url) {
  $c = (Invoke-WebRequest -UseBasicParsing -Uri $url).Content
  if ($c -is [byte[]]) { [Text.Encoding]::ASCII.GetString($c) } else { $c }
}

function Test-Node {
  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue) -or -not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { return $false }
  $v = (& node.exe --version) -replace '^v', '' -replace '-.*$', ''
  return ([version]$v -ge $MinNode)
}

function Test-Ffmpeg {
  return [bool]((Get-Command ffmpeg.exe -ErrorAction SilentlyContinue) -and (Get-Command ffprobe.exe -ErrorAction SilentlyContinue))
}

function Test-Studio($url) {
  try { return (Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3).Content -match '<title>AI Content Studio</title>' } catch { return $false }
}

try {
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'โปรแกรมนี้ต้องใช้ Windows 64 บิต (64-bit Windows required)' }
  $env:Path = "$(Join-Path $Runtime 'node');$(Join-Path $Runtime 'ffmpeg\bin');$env:Path"

  $envFile = Join-Path $Root '.env'
  if (-not (Test-Path -LiteralPath $envFile)) { Copy-Item -LiteralPath (Join-Path $Root '.env.example') -Destination $envFile }
  $port = 8787
  if ((Get-Content -LiteralPath $envFile -Raw) -match '(?m)^\s*PORT\s*=\s*(\d+)') { $port = [int]$Matches[1] }
  $url = "http://localhost:$port"

  Write-Host ''
  Write-Host '  AI Content Studio' -ForegroundColor Green
  if (Test-Studio $url) {
    Say 'โปรแกรมเปิดอยู่แล้ว' 'already running'
    Start-Process $url
    exit 0
  }

  if (-not (Test-Node)) {
    Say 'กำลังดาวน์โหลด Node.js ประมาณ 35 MB' 'downloading Node.js'
    $arch = if ("$env:PROCESSOR_ARCHITECTURE $env:PROCESSOR_ARCHITEW6432" -match 'ARM64') { 'arm64' } else { 'x64' }
    $base = 'https://nodejs.org/dist/latest-v24.x'
    if ((Get-Text "$base/SHASUMS256.txt") -notmatch "([0-9a-f]{64})\s+(node-v[\d.]+-win-$arch\.zip)") { throw 'หา Node.js สำหรับเครื่องนี้ไม่พบ (Node.js build not found)' }
    $sha = $Matches[1]; $file = $Matches[2]
    Get-Zip 'node' "$base/$file" $sha
    if (-not (Test-Node)) { throw 'ติดตั้ง Node.js ไม่สำเร็จ (Node.js setup failed)' }
  }

  if (-not (Test-Ffmpeg)) {
    Say 'กำลังดาวน์โหลด ffmpeg ประมาณ 100 MB อาจใช้เวลาหลายนาที' 'downloading ffmpeg'
    $zipUrl = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
    if ((Get-Text "$zipUrl.sha256") -notmatch '([0-9a-fA-F]{64})') { throw 'อ่าน checksum ของ ffmpeg ไม่ได้ (ffmpeg checksum unavailable)' }
    Get-Zip 'ffmpeg' $zipUrl $Matches[1]
    if (-not (Test-Ffmpeg)) { throw 'ติดตั้ง ffmpeg ไม่สำเร็จ (ffmpeg setup failed)' }
  }

  # ติดตั้งไลบรารีเมื่อเปิดครั้งแรก หรือเมื่อรายการไลบรารีเปลี่ยนหลังอัปเดต
  $lock = (Get-FileHash -LiteralPath (Join-Path $Root 'package-lock.json') -Algorithm SHA256).Hash
  $mark = Join-Path $Root 'node_modules\.installed'
  if (-not (Test-Path -LiteralPath $mark) -or (Get-Content -LiteralPath $mark -Raw).Trim() -ne $lock) {
    Say 'กำลังติดตั้งส่วนประกอบ' 'installing packages'
    & npm.cmd ci --no-audit --no-fund --loglevel=error
    if ($LASTEXITCODE -ne 0) { throw 'ติดตั้งส่วนประกอบไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วเปิดใหม่ (npm install failed)' }
    Set-Content -LiteralPath $mark -Value $lock
  }

  $server = Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList '--disable-warning=ExperimentalWarning', 'src/server.js' -WorkingDirectory $Root -NoNewWindow -PassThru
  $null = $server.Handle # PowerShell 5 ต้องจับ handle ไว้ก่อนจึงจะอ่าน ExitCode ได้
  for ($i = 0; $i -lt 30 -and -not $server.HasExited -and -not (Test-Studio $url); $i++) { Start-Sleep -Seconds 1 }
  if (-not $server.HasExited) {
    Start-Process $url
    Write-Host ''
    Say 'พร้อมใช้แล้ว เปิดหน้าต่างนี้ค้างไว้ ปิดหน้าต่างเมื่อเลิกใช้' 'keep this window open'
    $server.WaitForExit()
  }
  if ($server.ExitCode -ne 0) { throw "โปรแกรมหยุดทำงาน ถ้าพอร์ต $port ถูกใช้อยู่ ให้เปลี่ยน PORT ในไฟล์ .env (server stopped)" }
} catch {
  Write-Host ''
  Write-Host "  ไม่สำเร็จ: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host ''
  exit 1
}
