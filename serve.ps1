param(
    [string]$Root = "C:\Users\DELL\.gemini\antigravity\scratch\filesure-company-story",
    [int]$Port = 8780
)

$ErrorActionPreference = "Stop"
$rootFull = [System.IO.Path]::GetFullPath($Root)
$mime = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "text/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".svg"  = "image/svg+xml"
    ".png"  = "image/png"
    ".md"   = "text/markdown; charset=utf-8"
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$Port/"
$listener.Prefixes.Add($prefix)
$listener.Start()
Write-Output "FILESURE_PREVIEW $rootFull at $prefix"

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        try {
            $reqPath = [System.Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
            if ($reqPath -eq "/") { $reqPath = "/index.html" }
            $rel = $reqPath.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $target = [System.IO.Path]::GetFullPath((Join-Path $rootFull $rel))
            if (-not $target.StartsWith($rootFull) -or -not (Test-Path -LiteralPath $target -PathType Leaf)) {
                $ctx.Response.StatusCode = 404
            } else {
                $ext = [System.IO.Path]::GetExtension($target).ToLower()
                $bytes = [System.IO.File]::ReadAllBytes($target)
                $ctx.Response.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { "application/octet-stream" }
                $ctx.Response.ContentLength64 = $bytes.Length
                $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
            }
        } finally {
            $ctx.Response.OutputStream.Close()
        }
    }
} finally {
    $listener.Stop()
}
