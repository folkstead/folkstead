#Requires -Version 7.4
[CmdletBinding()]
param(
  [ValidateSet('start', 'supervise', 'status', 'stop')]
  [string]$Action = 'start',
  [string]$Runtime = (Join-Path $env:LOCALAPPDATA 'Folkstead\master-preview'),
  [string]$Worktree = '',
  [int]$WebPort = 3232,
  [int]$ApiPort = 3002,
  [ValidateRange(1, 3600)]
  [int]$IntervalSeconds = 60
)

$ErrorActionPreference = 'Stop'
if (-not $Worktree) { $Worktree = Join-Path $Runtime 'worktree' }
$Worktree = [IO.Path]::GetFullPath($Worktree)
$Runtime = [IO.Path]::GetFullPath($Runtime)
$webUrl = "http://127.0.0.1:$WebPort"
$apiUrl = "http://127.0.0.1:$ApiPort/api/health"
$lockPath = Join-Path $Runtime 'supervisor.lock'
$stopPath = Join-Path $Runtime 'stop.request'
$logPath = Join-Path $Runtime 'master-preview.log'
$secretPath = Join-Path $Runtime 'auth.secret'
$script:apiProcess = $null
$script:webProcess = $null

function Write-PreviewLog([string]$Message) {
  Add-Content -LiteralPath $logPath -Value "$(Get-Date -Format o) $Message"
}

function Open-PreviewLock {
  [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')
}

function Test-Supervisor {
  try {
    $lock = Open-PreviewLock
    $lock.Dispose()
    return $false
  } catch [IO.IOException] {
    return $true
  }
}

function Test-Health([string]$Url) {
  try {
    return (Invoke-WebRequest -TimeoutSec 2 -Uri $Url).StatusCode -eq 200
  } catch {
    return $false
  }
}

function Test-Preview {
  (Test-Health $apiUrl) -and (Test-Health "$webUrl/") -and (Test-Health "$webUrl/api/health")
}

function Wait-For([scriptblock]$Condition, [int]$Seconds) {
  $timer = [Diagnostics.Stopwatch]::StartNew()
  do {
    if (& $Condition) { return $true }
    Start-Sleep -Milliseconds 500
  } while ($timer.Elapsed.TotalSeconds -lt $Seconds)
  return $false
}

function Assert-PortsAvailable {
  $listeners = Get-NetTCPConnection -State Listen
  if ($listeners.LocalPort -contains $ApiPort -or $listeners.LocalPort -contains $WebPort) {
    throw "Preview needs ports $WebPort and $ApiPort. An existing listener was left running."
  }
}

function Invoke-PreviewGit([string[]]$GitArguments) {
  $output = & git.exe -C $Worktree @GitArguments 2>&1
  if ($LASTEXITCODE -ne 0) { throw ($output -join [Environment]::NewLine) }
  return ($output -join [Environment]::NewLine).Trim()
}

function Get-MasterRevision {
  $revision = Invoke-PreviewGit @('rev-parse', 'HEAD')
  $fetchOutput = & git.exe -C $Worktree fetch origin master 2>&1
  if ($LASTEXITCODE -ne 0) {
    Write-PreviewLog "Fetch failed. Keeping $revision. $($fetchOutput -join ' ')"
    return $revision
  }

  $master = Invoke-PreviewGit @('rev-parse', 'origin/master')
  if ($revision -eq $master) { return $revision }

  if ((Invoke-PreviewGit @('branch', '--show-current')) -or (Invoke-PreviewGit @('status', '--porcelain'))) {
    Write-PreviewLog 'Keeping the current preview because its checkout is attached or has local edits.'
    return $revision
  }

  & git.exe -C $Worktree merge-base --is-ancestor $revision $master
  if ($LASTEXITCODE -ne 0) {
    Write-PreviewLog "Cannot fast-forward $revision to $master. Keeping the current preview."
    return $revision
  }

  Invoke-PreviewGit @('merge', '--ff-only', $master) | Out-Null
  Write-PreviewLog "Fast-forwarded $revision to $master."
  return $master
}

function Stop-OwnedProcesses {
  foreach ($process in @($script:webProcess, $script:apiProcess)) {
    if ($null -ne $process -and -not $process.HasExited) {
      & taskkill.exe /PID $process.Id /T /F | Out-Null
      $process.WaitForExit(5000) | Out-Null
    }
  }
  $script:webProcess = $null
  $script:apiProcess = $null
}

function Start-Preview {
  Assert-PortsAvailable
  $packageManager = (Get-Content -Raw -LiteralPath (Join-Path $Worktree 'package.json') | ConvertFrom-Json).packageManager
  if ($packageManager -notmatch '^pnpm@\d+\.\d+\.\d+$') {
    throw 'Expected a pinned pnpm version in package.json.'
  }
  & npx.cmd --yes $packageManager install --frozen-lockfile --dir $Worktree 2>&1 |
    Add-Content -LiteralPath $logPath
  if ($LASTEXITCODE -ne 0) { throw 'Frozen dependency install failed.' }

  if (-not (Test-Path -LiteralPath $secretPath)) {
    [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) |
      Set-Content -NoNewline -LiteralPath $secretPath
  }
  $environment = @{
    NODE_ENV = 'development'
    FOLKSTEAD_WEB_PORT = "$WebPort"
    FOLKSTEAD_API_PORT = "$ApiPort"
    FOLKSTEAD_ORIGIN = $webUrl
    FOLKSTEAD_DATA_DIR = Join-Path $Runtime 'data'
    FOLKSTEAD_DEMO = '0'
    BETTER_AUTH_SECRET = (Get-Content -Raw -LiteralPath $secretPath).Trim()
    TSX_TSCONFIG_PATH = Join-Path $Worktree 'apps/api/tsconfig.json'
  }
  $processOptions = @{
    FilePath = (Get-Command node.exe -ErrorAction Stop).Source
    WorkingDirectory = $Worktree
    Environment = $environment
    WindowStyle = 'Hidden'
    PassThru = $true
  }
  $script:apiProcess = Start-Process @processOptions -ArgumentList @(
    '--import', 'tsx', 'apps/api/src/main.ts'
  ) -RedirectStandardOutput (Join-Path $Runtime 'api.log') -RedirectStandardError (Join-Path $Runtime 'api-error.log')

  if (-not (Wait-For { Test-Health $apiUrl } 25)) {
    throw 'The API failed to start. See api.log and api-error.log.'
  }

  $script:webProcess = Start-Process @processOptions -ArgumentList @(
    'node_modules/vite/bin/vite.js', '--config', 'apps/web/vite.config.ts'
  ) -RedirectStandardOutput (Join-Path $Runtime 'web.log') -RedirectStandardError (Join-Path $Runtime 'web-error.log')

  if (-not (Wait-For { Test-Preview } 25)) {
    throw 'The web preview failed to start. See web.log and web-error.log.'
  }
}

function Invoke-Supervisor {
  $lock = Open-PreviewLock
  try {
    Remove-Item -LiteralPath $stopPath -ErrorAction SilentlyContinue
    if ((Invoke-PreviewGit @('branch', '--show-current')) -or (Invoke-PreviewGit @('status', '--porcelain'))) {
      throw 'The preview requires a clean, detached worktree.'
    }
    $revision = Get-MasterRevision
    Start-Preview
    Write-PreviewLog "Serving $revision at $webUrl."

    while (-not (Wait-For { Test-Path -LiteralPath $stopPath } $IntervalSeconds)) {
      try {
        $next = Get-MasterRevision
        if ($revision -ne $next -or -not (Test-Preview)) {
          Stop-OwnedProcesses
          Start-Preview
          $revision = $next
          Write-PreviewLog "Serving $revision at $webUrl."
        }
      } catch {
        Write-PreviewLog "$($_.Exception.Message) Retrying on the next check."
      }
    }
  } catch {
    Write-PreviewLog $_.Exception.Message
    throw
  } finally {
    Stop-OwnedProcesses
    $lock.Dispose()
  }
}

function Start-Supervisor {
  if (-not (Test-Supervisor)) {
    if (-not (Test-Path -LiteralPath (Join-Path $Worktree '.git') -PathType Leaf)) {
      throw "Missing dedicated Git worktree at $Worktree. See SKILL.md for setup."
    }
    Assert-PortsAvailable
    $arguments = @(
      '-NoProfile', '-File', ('"{0}"' -f $PSCommandPath), 'supervise',
      '-Worktree', ('"{0}"' -f $Worktree), '-Runtime', ('"{0}"' -f $Runtime),
      '-WebPort', "$WebPort", '-ApiPort', "$ApiPort", '-IntervalSeconds', "$IntervalSeconds"
    )
    Start-Process -FilePath (Join-Path $PSHOME 'pwsh.exe') -ArgumentList $arguments -WindowStyle Hidden
  }

  if (-not (Wait-For { (Test-Supervisor) -and (Test-Preview) } 55)) {
    throw "Preview failed to become healthy. See $logPath."
  }
  Write-Output "Ready at $webUrl"
}

New-Item -ItemType Directory -Force -Path $Runtime | Out-Null
switch ($Action) {
  'start' {
    Start-Supervisor
  }
  'supervise' {
    Invoke-Supervisor
  }
  'status' {
    if (-not (Test-Supervisor)) { Write-Output 'Preview stopped.' }
    elseif (Test-Preview) { Write-Output "Ready at $webUrl" }
    else { throw "Supervisor running, preview unavailable. See $logPath." }
  }
  'stop' {
    if (Test-Supervisor) {
      Set-Content -LiteralPath $stopPath -Value 'stop'
      if (-not (Wait-For { -not (Test-Supervisor) } 55)) {
        throw "Preview is still stopping. See $logPath."
      }
    }
    Write-Output 'Preview stopped.'
  }
}
