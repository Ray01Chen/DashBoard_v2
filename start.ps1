param([switch]$CheckRuntime)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$projectRoot = $PSScriptRoot
$runtimeVersion = 'v24.23.0'
# SHA-256 from the official, versioned SHASUMS256.txt (win-x64/node.exe).
$runtimeHash = '1a86b01b32f129527aaf4226c334a8f75a0d318fd021c9f05112f3b8bac08c25'
$runtimeDirectory = Join-Path $projectRoot '.runtime'
$nodePath = Join-Path $runtimeDirectory "node-$runtimeVersion.exe"
$launcher = [System.Diagnostics.Process]::GetCurrentProcess()
$originalAffinity = $launcher.ProcessorAffinity.ToInt64()

# Set affinity BEFORE creating Node: every Node thread and worker inherits it.
# Select an allowed logical processor, including when this shell is restricted.
$stableAffinity = [long]1
while (($originalAffinity -band $stableAffinity) -eq 0) {
    $stableAffinity = $stableAffinity -shl 1
    if ($stableAffinity -eq 0) { throw 'No available processor for the Windows clock workaround.' }
}

$exitCode = 1
try {
    $launcher.ProcessorAffinity = [IntPtr]$stableAffinity
    if (-not (Test-Path -LiteralPath $nodePath)) {
        New-Item -ItemType Directory -Force -Path $runtimeDirectory | Out-Null
        $downloadPath = Join-Path $runtimeDirectory ("node-download-" + [guid]::NewGuid().ToString('N') + '.tmp')
        try {
            Write-Host "Downloading official Node.js $runtimeVersion..."
            Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri "https://nodejs.org/dist/$runtimeVersion/win-x64/node.exe" -OutFile $downloadPath
            if ((Get-FileHash -LiteralPath $downloadPath -Algorithm SHA256).Hash -ne $runtimeHash) {
                throw 'Node.js download failed SHA-256 verification. Startup stopped.'
            }
            Move-Item -LiteralPath $downloadPath -Destination $nodePath
        } finally {
            if (Test-Path -LiteralPath $downloadPath) { Remove-Item -LiteralPath $downloadPath }
        }
    }
    if ((Get-FileHash -LiteralPath $nodePath -Algorithm SHA256).Hash -ne $runtimeHash) {
        throw 'Local Node.js runtime failed SHA-256 verification. Startup stopped.'
    }
    Set-Location -LiteralPath $projectRoot
    Write-Host "Node.js $runtimeVersion / Windows clock protection / CPU mask $stableAffinity"
    if ($CheckRuntime) {
        & $nodePath (Join-Path $projectRoot 'scripts\runtime-check.mjs')
    } else {
        $appPort = if ($env:PORT) { $env:PORT } else { '43871' }
        Write-Host "Open http://localhost:$appPort in your browser. Press Ctrl+C to stop."
        & $nodePath (Join-Path $projectRoot 'server.mjs')
    }
    $exitCode = $LASTEXITCODE
} finally {
    $launcher.ProcessorAffinity = [IntPtr]$originalAffinity
}
exit $exitCode
