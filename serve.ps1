# ===== Локальный HTTP-сервер для проекта «ЗАБОЙ» =====
# Запускает http://localhost:8000 и открывает браузер. Без сети, без установки.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$port = 8000
$prefix = "http://localhost:$port/"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($prefix)
$listener.Start()

Write-Host "Server started: $prefix"
Write-Host "Project folder: $root"
Write-Host "Close this window or press Ctrl+C to stop."
Write-Host ""

# Открыть браузер
Start-Process $prefix

$mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.htm'  = 'text/html; charset=utf-8'
    '.css'  = 'text/css; charset=utf-8'
    '.js'   = 'application/javascript; charset=utf-8'
    '.mjs'  = 'application/javascript; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.svg'  = 'image/svg+xml'
    '.png'  = 'image/png'
    '.jpg'  = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.gif'  = 'image/gif'
    '.ico'  = 'image/x-icon'
    '.woff' = 'font/woff'
    '.woff2'= 'font/woff2'
    '.ttf'  = 'font/ttf'
}

try {
    while ($listener.IsListening) {
        $ctx = $listener.GetContext()
        $req = $ctx.Request
        $res = $ctx.Response

        try {
            # Путь: / → index.html
            $rel = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath)
            if ($rel -eq '/' -or $rel -eq '') { $rel = '/index.html' }
            $rel = $rel.TrimStart('/')
            $file = Join-Path $root $rel

            # Защита от выхода за пределы папки проекта
            $fullRoot = [System.IO.Path]::GetFullPath($root)
            $fullFile = [System.IO.Path]::GetFullPath($file)
            if (-not $fullFile.StartsWith($fullRoot)) {
                $res.StatusCode = 403
                $res.Close()
                continue
            }

            if (Test-Path $fullFile -PathType Leaf) {
                $ext = [System.IO.Path]::GetExtension($fullFile).ToLower()
                $ct = $mime[$ext]; if (-not $ct) { $ct = 'application/octet-stream' }
                $res.ContentType = $ct
                $res.Headers.Add('Cache-Control', 'no-cache')
                $bytes = [System.IO.File]::ReadAllBytes($fullFile)
                $res.ContentLength64 = $bytes.Length
                $res.OutputStream.Write($bytes, 0, $bytes.Length)
            } else {
                $res.StatusCode = 404
                $msg = [System.Text.Encoding]::UTF8.GetBytes('404 - file not found')
                $res.OutputStream.Write($msg, 0, $msg.Length)
            }
        } catch {
            $res.StatusCode = 500
        } finally {
            $res.Close()
        }
    }
} finally {
    $listener.Stop()
}