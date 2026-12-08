# treedots: firma del instalador de Windows.
#
# Uso:
#   .\scripts\firmar.ps1                      # crea un certificado de prueba (autofirmado) y compila firmado
#   .\scripts\firmar.ps1 -Thumbprint ABC123…  # usa un certificado real ya instalado en Windows
#
# Un certificado autofirmado sirve para probar que la firma funciona, pero Windows
# SmartScreen solo deja de advertir con un certificado de una autoridad reconocida
# (por ejemplo Azure Trusted Signing o un certificado de firma de código OV/EV).

param(
  [string]$Thumbprint = ""
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$tauri = Join-Path $root "src-tauri"

if (-not $Thumbprint) {
  $existing = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Where-Object { $_.Subject -eq "CN=treedots (prueba)" } | Select-Object -First 1
  if ($existing) {
    $Thumbprint = $existing.Thumbprint
    Write-Host "Usando el certificado de prueba existente: $Thumbprint"
  } else {
    $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject "CN=treedots (prueba)" `
      -CertStoreLocation Cert:\CurrentUser\My -KeyExportPolicy Exportable -NotAfter (Get-Date).AddYears(3)
    $Thumbprint = $cert.Thumbprint
    Write-Host "Certificado de prueba creado: $Thumbprint"
  }
}

# Configuración extra solo para esta compilación (no se guarda en tauri.conf.json)
$conf = Join-Path $tauri "tauri.firma.conf.json"
@{ bundle = @{ windows = @{ certificateThumbprint = $Thumbprint } } } | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $conf

Push-Location $tauri
try {
  cargo tauri build --config tauri.firma.conf.json
} finally {
  Pop-Location
  Remove-Item $conf -ErrorAction SilentlyContinue
}
Write-Host ""
Write-Host "Listo. El instalador firmado está en src-tauri\target\release\bundle\nsis\"
