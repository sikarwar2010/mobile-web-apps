# Reinstall and rebuild the local workspace on Windows (PowerShell). Changes no tracked file.
# Usage (from repo root):
#   powershell -ExecutionPolicy Bypass -File .\scripts\fix-monorepo-dev.ps1

$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

# $ErrorActionPreference does not cover native commands, so each exit code is checked.
function Invoke-Step($title, [scriptblock]$command) {
  Write-Host "`n==> $title" -ForegroundColor Cyan
  & $command
  if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed: $title (exit $LASTEXITCODE)" -ForegroundColor Red
    exit $LASTEXITCODE
  }
}

Invoke-Step "1/4 Install workspace dependencies" { pnpm install }
Invoke-Step "2/4 Generate the Prisma client" { pnpm db:generate }
Invoke-Step "3/4 Build shared packages" { pnpm exec turbo run build --filter="./packages/*" }
Invoke-Step "4/4 Check the workspace" { pnpm verify:dev }

Write-Host "`nReady. Start the services with:" -ForegroundColor Green
Write-Host "  docker compose up -d      Postgres, Redis, MinIO"
Write-Host "  pnpm dev                  web :3000, api :4000, worker :4001, Metro :8081"
Write-Host "  pnpm mobile:android       Android development build"
