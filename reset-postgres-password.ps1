# ============================================================
# Resetea la contraseña del usuario "postgres" a: postgres
# Para PostgreSQL 16 en Windows.
# CORRER COMO ADMINISTRADOR.
# ============================================================

$ErrorActionPreference = "Stop"

$PgData    = "C:\Program Files\PostgreSQL\16\data"
$Psql      = "C:\Program Files\PostgreSQL\16\bin\psql.exe"
$Service   = "postgresql-x64-16"
$HbaFile   = Join-Path $PgData "pg_hba.conf"
$BackupFile= Join-Path $PgData "pg_hba.conf.bak"
$NewPass   = "postgres"

Write-Host "== 1. Verificando permisos de administrador ==" -ForegroundColor Cyan
$id = [System.Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object System.Security.Principal.WindowsPrincipal($id)
if (-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "ERROR: Abrí PowerShell como Administrador y volvé a correr el script." -ForegroundColor Red
    exit 1
}

Write-Host "== 2. Respaldando pg_hba.conf ==" -ForegroundColor Cyan
Copy-Item $HbaFile $BackupFile -Force
Write-Host "   Backup en: $BackupFile"

try {
    Write-Host "== 3. Poniendo autenticacion en modo 'trust' temporalmente ==" -ForegroundColor Cyan
    $content = Get-Content $HbaFile
    $trust = $content | ForEach-Object {
        if ($_ -match '^\s*(local|host)\s' -and $_ -notmatch '^\s*#') {
            $_ -replace '(scram-sha-256|md5|password)\s*$', 'trust'
        } else { $_ }
    }
    Set-Content -Path $HbaFile -Value $trust -Encoding ASCII

    Write-Host "== 4. Reiniciando servicio PostgreSQL ==" -ForegroundColor Cyan
    Restart-Service $Service -Force
    Start-Sleep -Seconds 3

    Write-Host "== 5. Cambiando la contrasena del usuario postgres ==" -ForegroundColor Cyan
    & $Psql -U postgres -h localhost -d postgres -c "ALTER USER postgres WITH PASSWORD '$NewPass';"

    Write-Host "== 6. (Opcional) Creando la base cartas_db si no existe ==" -ForegroundColor Cyan
    $exists = & $Psql -U postgres -h localhost -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='cartas_db';"
    if ($exists.Trim() -ne "1") {
        & $Psql -U postgres -h localhost -d postgres -c "CREATE DATABASE cartas_db;"
        Write-Host "   Base cartas_db creada."
    } else {
        Write-Host "   La base cartas_db ya existe."
    }
}
finally {
    Write-Host "== 7. Restaurando pg_hba.conf original (seguro de nuevo) ==" -ForegroundColor Cyan
    Copy-Item $BackupFile $HbaFile -Force
    Remove-Item $BackupFile -Force
    Restart-Service $Service -Force
    Start-Sleep -Seconds 2
}

Write-Host ""
Write-Host "LISTO. La contrasena de 'postgres' ahora es: postgres" -ForegroundColor Green
Write-Host "Tu .env ya tiene esa contrasena, asi que ahora podes correr:" -ForegroundColor Green
Write-Host "   cd cartas-backend" -ForegroundColor Yellow
Write-Host "   npx prisma migrate dev --name init" -ForegroundColor Yellow
