$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$target = Join-Path $PSScriptRoot '../resources/bin/whisper'
$modelName = 'ggml-small.en-q5_1.bin'
$modelHash = 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30'
$archiveHash = 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
$model = Join-Path $target $modelName
function Get-Sha256([string]$file) {
    $stream = [IO.File]::OpenRead($file)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '') }
    finally { $stream.Dispose(); $sha.Dispose() }
}

function Save-VerifiedAsset([string[]]$urls, [string]$output, [string]$hash, [int]$seconds) {
    foreach ($url in $urls) {
        & curl.exe -fsSL --connect-timeout 10 --max-time $seconds --retry 1 -o $output $url
        if ($LASTEXITCODE -eq 0 -and (Get-Sha256 $output) -eq $hash) { return }
    }
    throw "Unable to download and verify $([IO.Path]::GetFileName($output))."
}

if ((Test-Path (Join-Path $target 'whisper-cli.exe')) -and
    (Test-Path (Join-Path $target 'whisper.dll')) -and
    (Test-Path (Join-Path $target 'ggml-cpu-x64.dll')) -and (Test-Path $model) -and
    (Get-Sha256 $model) -eq $modelHash) { exit 0 }

$scratch = New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('lingualoop-whisper-' + [guid]::NewGuid().ToString('N')))
try {
    $archive = Join-Path $scratch.FullName 'whisper.zip'
    $modelDownload = Join-Path $scratch.FullName $modelName
    Save-VerifiedAsset @('https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip?download=1') $archive $archiveHash 120
    Save-VerifiedAsset @(
        "https://huggingface.co/ggerganov/whisper.cpp/resolve/f281eb4/${modelName}?download=1",
        "https://hf-mirror.com/ggerganov/whisper.cpp/resolve/f281eb4/$modelName"
    ) $modelDownload $modelHash 180
    $expanded = Join-Path $scratch.FullName 'expanded'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($archive, $expanded)
    $cli = Get-ChildItem -File -Recurse -LiteralPath $expanded -Filter 'whisper-cli.exe' | Select-Object -First 1
    if (!$cli) { throw 'Whisper archive lacks whisper-cli.exe.' }
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    Get-ChildItem -File -LiteralPath $cli.DirectoryName | Where-Object {
        $_.Name -like 'ggml*.dll' -or $_.Name -eq 'whisper.dll'
    } | Copy-Item -Destination $target -Force
    Copy-Item -LiteralPath $modelDownload -Destination $model -Force
    Copy-Item -LiteralPath $cli.FullName -Destination $target -Force
} finally {
    $scratchPath = [IO.Path]::GetFullPath($scratch.FullName)
    if ([IO.Path]::GetDirectoryName($scratchPath).TrimEnd('\') -eq [IO.Path]::GetTempPath().TrimEnd('\') -and $scratch.Name -like 'lingualoop-whisper-*') {
        Remove-Item -LiteralPath $scratchPath -Recurse -Force
    }
}
