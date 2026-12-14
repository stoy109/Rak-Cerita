$ErrorActionPreference = "Stop"
$dist = (Resolve-Path "dist-desktop").Path
$work = Join-Path $env:RUNNER_TEMP ("panggung " + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
$env:PANGGUNG_DESKTOP_SMOKE = "1"
$env:APPDATA = Join-Path $work "Roaming"
$env:LOCALAPPDATA = Join-Path $work "Local"
New-Item -ItemType Directory -Path $env:APPDATA, $env:LOCALAPPDATA | Out-Null
function Test-Payload([string]$path) {
  $app = @(Get-ChildItem -Path $path -Filter "panggung-cerita.exe" -File -Recurse)
  if ($app.Count -ne 1) { throw "App missing or ambiguous in $path" }
  $lib = Join-Path $app[0].DirectoryName "panggung"
  foreach ($file in @("bun.exe","desktop.ts","public/bookshelf.js","codexbar/CodexBarCLI","node_modules/gsap/dist/gsap.min.js")) {
    if (!(Test-Path (Join-Path $lib $file) -PathType Leaf)) { throw "Missing $file" }
  }
  & "$lib/bun.exe" --version
  if ($LASTEXITCODE -ne 0) { throw "Bundled Bun failed" }
  $process = Start-Process -FilePath $app[0].FullName -PassThru
  if (!$process.WaitForExit(60000)) { $process.Kill(); throw "WebView2 smoke timeout" }
  if ($process.ExitCode -ne 0) { throw "Smoke failed with $($process.ExitCode)" }
}
$msi = "$dist\Panggung-Cerita-Windows-x64-Installer.msi"
$admin = Join-Path $work "MSI"
$p = Start-Process msiexec.exe -ArgumentList "/a `"$msi`" /qn TARGETDIR=`"$admin`"" -PassThru -Wait
if ($p.ExitCode -ne 0) { throw "MSI administrative extraction failed: $($p.ExitCode)" }
Test-Payload $admin
$nsis = Join-Path $work "NSIS"
$p = Start-Process "$dist\Panggung-Cerita-Windows-x64-Setup.exe" -ArgumentList "/S /D=$nsis" -Wait -PassThru
if ($p.ExitCode -ne 0) { throw "NSIS install failed: $($p.ExitCode)" }
Test-Payload $nsis
