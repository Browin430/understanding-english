param(
    [Parameter(Mandatory = $true)][string]$Frames,
    [Parameter(Mandatory = $true)][string]$Output
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1
} | Select-Object -First 1
$fileTask = $asTask.MakeGenericMethod([Windows.Storage.StorageFile])
$streamTask = $asTask.MakeGenericMethod([Windows.Storage.Streams.IRandomAccessStream])
$decoderTask = $asTask.MakeGenericMethod([Windows.Graphics.Imaging.BitmapDecoder])
$bitmapTask = $asTask.MakeGenericMethod([Windows.Graphics.Imaging.SoftwareBitmap])
$ocrTask = $asTask.MakeGenericMethod([Windows.Media.Ocr.OcrResult])
function Get-Result($method, $operation) {
    $method.Invoke($null, @($operation)).GetAwaiter().GetResult()
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage([Windows.Globalization.Language]::new('en-US'))
if (!$engine) {
    [Console]::Error.WriteLine('LINGUALOOP_OCR_NO_ENGLISH')
    exit 1
}

$framesList = @(Get-ChildItem -File -LiteralPath $Frames -Filter '*.jpg' | Sort-Object Name)
$texts = [System.Collections.Generic.List[string]]::new()
$index = 0
foreach ($frame in $framesList) {
    $file = Get-Result $fileTask ([Windows.Storage.StorageFile]::GetFileFromPathAsync($frame.FullName))
    $stream = Get-Result $streamTask ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read))
    try {
        $decoder = Get-Result $decoderTask ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream))
        $bitmap = Get-Result $bitmapTask ($decoder.GetSoftwareBitmapAsync())
        try {
            $result = Get-Result $ocrTask ($engine.RecognizeAsync($bitmap))
            $texts.Add($result.Text)
        } finally {
            $bitmap.Dispose()
        }
    } finally {
        $stream.Dispose()
    }
    $index++
    if ($index % 20 -eq 0) {
        [Console]::WriteLine('LINGUALOOP_OCR_PROGRESS=' + [math]::Floor(100 * $index / $framesList.Count))
    }
}
[IO.File]::WriteAllText($Output, (ConvertTo-Json -InputObject @($texts.ToArray()) -Compress))
