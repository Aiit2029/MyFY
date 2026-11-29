param(
  [Parameter(Mandatory = $true)]
  [string]$DataDir,
  [string]$DatabaseName = "myfy_real_preview",
  [string]$DumpFile = "db\myfy_real_preview.dump"
)

$ErrorActionPreference = "Stop"
$medusaRoot = Split-Path -Parent $PSScriptRoot
$dumpPath = Join-Path $DataDir $DumpFile
$imagesDir = Join-Path $DataDir "images"
$staticDir = Join-Path $medusaRoot "server\static"

if (-not (Test-Path $dumpPath)) {
  throw "Database dump not found: $dumpPath"
}

if (-not $env:POSTGRES_PASSWORD) {
  $secure = Read-Host "Enter POSTGRES_PASSWORD for local Docker Postgres 17" -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { $env:POSTGRES_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw "Docker Desktop is not running. Start Docker Desktop first, then re-run this script."
}

Push-Location $medusaRoot
try {
  Write-Host "Starting PostgreSQL 17 container..."
  docker compose up -d postgres
  if ($LASTEXITCODE -ne 0) { throw "docker compose up failed" }

  Write-Host "Waiting for PostgreSQL readiness..."
  for ($i = 0; $i -lt 30; $i++) {
    docker compose exec -T postgres pg_isready -U myfy -d myfy *> $null
    if ($LASTEXITCODE -eq 0) { break }
    Start-Sleep -Seconds 1
  }
  if ($LASTEXITCODE -ne 0) { throw "PostgreSQL did not become ready in time" }

  Write-Host "Recreating database '$DatabaseName'..."
  docker compose exec -T postgres dropdb -U myfy --if-exists $DatabaseName
  docker compose exec -T postgres createdb -U myfy $DatabaseName
  if ($LASTEXITCODE -ne 0) { throw "createdb failed" }

  Write-Host "Copying and restoring dump into '$DatabaseName'..."
  docker compose cp $dumpPath postgres:/tmp/myfy-restore.dump
  if ($LASTEXITCODE -ne 0) { throw "docker compose cp failed" }
  try {
    docker compose exec -T postgres pg_restore -U myfy -d $DatabaseName --no-owner --no-acl /tmp/myfy-restore.dump
    if ($LASTEXITCODE -ne 0) {
      Write-Warning "pg_restore exited with code $LASTEXITCODE (non-fatal warnings can occur; verify row counts below)."
    }
  } finally {
    docker compose exec -T postgres rm -f /tmp/myfy-restore.dump *> $null
  }

  Write-Host "Verifying restored row counts..."
  docker compose exec -T postgres psql -U myfy -d $DatabaseName -c "SELECT 'products' AS entity, count(*) FROM product UNION ALL SELECT 'variants', count(*) FROM product_variant UNION ALL SELECT 'images', count(*) FROM image;"

  if (Test-Path $imagesDir) {
    New-Item -ItemType Directory -Force -Path $staticDir | Out-Null
    Copy-Item -Path (Join-Path $imagesDir "*") -Destination $staticDir -Force
    $imgCount = (Get-ChildItem -File $staticDir | Measure-Object).Count
    Write-Host "Synced $imgCount image files into $staticDir"
  }

  Write-Host "`nDone! Next steps:"
  Write-Host "1. Set DATABASE_URL in medusa/server/.env to postgres://myfy:<URL-encoded-password>@localhost:5432/$DatabaseName"
  Write-Host "2. Set NEXT_PUBLIC_SHOP_THEME=preview-neutral and publishable key in medusa/storefront/.env"
  Write-Host "3. Run 'npm run dev' in medusa/server and medusa/storefront"
} finally {
  Pop-Location
}
