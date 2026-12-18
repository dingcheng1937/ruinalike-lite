#!/usr/bin/env pwsh
[CmdletBinding()]
param(
    [string]$Game = 'rpd-last-roll',
    [int]$Port = 5180,
    [switch]$SkipGates,
    [switch]$NoBrowser,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Set-Location -LiteralPath $Root

if (-not $Game) { $Game = 'rpd-last-roll' }
$gameDir = Join-Path $Root (Join-Path 'games' $Game)
if (-not (Test-Path -LiteralPath $gameDir -PathType Container)) {
    throw "找不到游戏包 games/$Game，请检查 -Game 参数。"
}

$nodePath = (Get-Command node -ErrorAction Stop).Source
$viteBin = Join-Path $Root 'node_modules/vite/bin/vite.js'
if (-not (Test-Path -LiteralPath $viteBin -PathType Leaf)) {
    throw "未找到 Vite 入口：$viteBin。请先在项目根目录执行 pnpm install。"
}

function Write-Step([string]$Message) {
    Write-Host "`n==> $Message" -ForegroundColor Cyan
}

function Test-PortFree([int]$TargetPort) {
    $client = [System.Net.Sockets.TcpClient]::new()
    try {
        $client.Connect('127.0.0.1', $TargetPort)
        return $false
    }
    catch [System.Net.Sockets.SocketException] {
        return $true
    }
    finally {
        $client.Dispose()
    }
}

function Resolve-Port([int]$Preferred) {
    for ($candidate = $Preferred; $candidate -lt ($Preferred + 100); $candidate++) {
        if (Test-PortFree $candidate) {
            if ($candidate -ne $Preferred) {
                Write-Host "端口 $Preferred 已被占用，自动改用 $candidate。" -ForegroundColor Yellow
            }
            return $candidate
        }
    }
    throw "从 $Preferred 起连续 100 个端口都被占用，请使用 -Port 指定其他端口。"
}

function Test-HttpReady([string]$Url) {
    $handler = [System.Net.Http.HttpClientHandler]::new()
    $handler.UseProxy = $false
    $client = [System.Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(2)
    try {
        $response = $client.GetAsync($Url).GetAwaiter().GetResult()
        return ([int]$response.StatusCode -eq 200)
    }
    catch {
        return $false
    }
    finally {
        $client.Dispose()
        $handler.Dispose()
    }
}

function Wait-ForHttp([string]$Url, [int]$TimeoutSec = 60, $Process = $null) {
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        if ($Process -and $Process.HasExited) {
            throw "开发服进程已提前退出（退出码 $($Process.ExitCode)，PID $($Process.Id)），请查看新开的 Vite 窗口中的报错。"
        }
        if (Test-HttpReady $Url) { return }
        Start-Sleep -Milliseconds 300
    }
    $processHint = if ($Process) { "；进程 PID $($Process.Id) 仍在运行，请查看新开的 Vite 窗口" } else { '' }
    throw "服务在 ${TimeoutSec}s 内未就绪：$Url$processHint"
}

$gates = @(
    @('validate', '--', '--all', '--strict'),
    @('export:schemas', '--', '--check'),
    @('graph', '--', '--all', '--check'),
    @('typecheck'),
    @('lint'),
    @('test'),
    @('test:walkthrough', '--', '--all')
)

$Port = Resolve-Port -Preferred $Port
$gameUrl = "http://127.0.0.1:$Port/"
$demoHint = '从大厅出发，依次前往「接待处 → 南走廊 → 后勤通道 → 正门」，即可进入「高窗外沿伏击」3D 纵深战斗；战斗中按住右键稳瞄、左键开火、Q 转身、按住 W 撤离。'

if ($DryRun) {
    Write-Step "预演：3D 战斗演示，目标游戏 $Game，开发服 $gameUrl"
    if ($SkipGates) {
        Write-Step '预演：跳过自动化门禁'
    }
    else {
        foreach ($gate in $gates) {
            Write-Step "预演：pnpm $($gate -join ' ')"
        }
    }
    Write-Step "预演：GAME=$Game node $viteBin --host 127.0.0.1 --port $Port --strictPort"
    if (-not $NoBrowser) { Write-Step "预演：打开 $gameUrl" }
    Write-Step "预演：$demoHint"
    return
}

if ($SkipGates) {
    Write-Step '已指定 -SkipGates，跳过自动化门禁'
}
else {
    if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
        throw '未找到 pnpm。请先安装 Node 22.14.x 与 pnpm 10.33.2，或加 -SkipGates 跳过门禁。'
    }
    foreach ($gate in $gates) {
        $gateText = "pnpm $($gate -join ' ')"
        Write-Step $gateText
        & pnpm @gate
        if ($LASTEXITCODE -ne 0) {
            throw "门禁失败：$gateText；修复后再启动 3D 战斗演示。"
        }
    }
    Write-Host "`n自动化门禁全部通过。" -ForegroundColor Green
}

$oldGame = $env:GAME
$env:GAME = $Game
$devProcess = $null

try {
    Write-Step "启动开发服 GAME=$Game -> $gameUrl"
    $devProcess = Start-Process -FilePath $nodePath -ArgumentList @($viteBin, '--host', '127.0.0.1', '--port', "$Port", '--strictPort') -WorkingDirectory $Root -PassThru -WindowStyle Normal
    Wait-ForHttp $gameUrl 60 $devProcess
}
catch {
    if ($devProcess) { Stop-Process -Id $devProcess.Id -Force -ErrorAction SilentlyContinue }
    throw
}
finally {
    if ($null -ne $oldGame) { $env:GAME = $oldGame } else { Remove-Item Env:GAME -ErrorAction SilentlyContinue }
}

if (-not $NoBrowser) {
    Write-Step '打开浏览器'
    Start-Process $gameUrl
}

Write-Host "`n3D 战斗演示环境已就绪" -ForegroundColor Green
Write-Host "  游戏包   : $Game"
Write-Host "  游戏地址 : $gameUrl"
Write-Host "  开发服PID: $($devProcess.Id)"
Write-Host "  停止服务 : Stop-Process -Id $($devProcess.Id)"
Write-Host "  体验路线 : $demoHint"
Write-Host "  验证报告 : docs/verification-report-3d-combat.md"
