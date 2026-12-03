$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $ProjectRoot

# 1. Resolve Node executable (global PATH or bundled Antigravity runtime fallback)
$NodeExe = $null
$NodeCmd = Get-Command node -ErrorAction SilentlyContinue
if ($NodeCmd) {
  $NodeExe = $NodeCmd.Source
} else {
  $BundledNode = Join-Path $env:USERPROFILE ".dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
  if (Test-Path $BundledNode) {
    $NodeExe = $BundledNode
    $env:PATH = "$(Split-Path -Parent $BundledNode);$env:PATH"
  }
}

if (-not $NodeExe) {
  throw "Could not find node.exe on PATH or in bundled runtime directory."
}

# 2. Resolve .NET Framework csc.exe
$CscExe = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $CscExe)) {
  throw "Could not find .NET Framework 4 compiler at $CscExe"
}

Write-Host "[1/4] TypeScript check & Vite subpath production build..." -ForegroundColor Cyan
& $NodeExe ".\node_modules\typescript\bin\tsc" --noEmit
if ($LASTEXITCODE -ne 0) { throw "TypeScript check failed." }

& $NodeExe ".\node_modules\vite\bin\vite.js" build
if ($LASTEXITCODE -ne 0) { throw "Vite build failed." }

# 3. Package dist/ cleanly with portable forward-slash archive entries
$DistDir = Join-Path $ProjectRoot "dist"
$ReleaseDir = Join-Path $ProjectRoot "release"
New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null

$ZipPath = Join-Path $ReleaseDir "solar-system-studio-web-dist.zip"
if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$DistFullPrefix = (Resolve-Path $DistDir).Path.TrimEnd('\') + '\'
$ZipStream = [System.IO.File]::Open($ZipPath, [System.IO.FileMode]::Create)
try {
  $Archive = New-Object System.IO.Compression.ZipArchive($ZipStream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
  try {
    $Files = Get-ChildItem -Path $DistDir -Recurse -File
    foreach ($File in $Files) {
      $RelPath = $File.FullName.Substring($DistFullPrefix.Length).Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $Archive,
        $File.FullName,
        $RelPath,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  } finally {
    $Archive.Dispose()
  }
} finally {
  $ZipStream.Dispose()
}

# 4. Compile single-file self-contained Windows desktop executable
Write-Host "[2/4] Compiling self-contained SolarSystemStudio.exe..." -ForegroundColor Cyan
$ExePath = Join-Path $ReleaseDir "SolarSystemStudio.exe"
$LauncherSrc = Join-Path $ProjectRoot "desktop\Launcher.cs"

$FwDir = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319"
& $CscExe `
  /nologo `
  /target:winexe `
  /optimize+ `
  /platform:anycpu `
  "/out:$ExePath" `
  "/reference:$FwDir\System.IO.Compression.dll" `
  "/reference:$FwDir\System.IO.Compression.FileSystem.dll" `
  "/reference:$FwDir\System.Windows.Forms.dll" `
  "/reference:$FwDir\System.Drawing.dll" `
  "/resource:$ZipPath,SolarSystemStudio.dist.zip" `
  $LauncherSrc

if ($LASTEXITCODE -ne 0) { throw "csc.exe compilation failed with exit code $LASTEXITCODE." }

# 5. Run embedded HTTP self-test
Write-Host "[3/4] Running embedded asset & loopback HTTP self-test..." -ForegroundColor Cyan
$TestProc = Start-Process -FilePath $ExePath -ArgumentList "--self-test" -Wait -PassThru -NoNewWindow
if ($TestProc.ExitCode -ne 0) {
  throw "SolarSystemStudio.exe --self-test failed with exit code $($TestProc.ExitCode)."
}

$ZipSizeMB = [Math]::Round((Get-Item $ZipPath).Length / 1MB, 2)
$ExeSizeMB = [Math]::Round((Get-Item $ExePath).Length / 1MB, 2)

Write-Host "[4/4] Release artifacts ready:" -ForegroundColor Green
Write-Host "  - Web Static Zip : $ZipPath ($ZipSizeMB MB)"
Write-Host "  - Windows Single : $ExePath ($ExeSizeMB MB)"
