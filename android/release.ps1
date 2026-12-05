param([switch]$InitializeSigningKey)
$ErrorActionPreference = 'Stop'
$vault = Join-Path $PSScriptRoot '.local-signing'
$keyPath = Join-Path $vault 'release.p12'
$credentialPath = Join-Path $vault 'release-password.dpapi'
$priorPassword = $env:AZIMUTH_RELEASE_PASSWORD
try {
    if ($InitializeSigningKey) {
        if ((Test-Path -LiteralPath $keyPath) -or (Test-Path -LiteralPath $credentialPath)) {
            throw 'Release signing material already exists. Run without -InitializeSigningKey.'
        }
        [void][IO.Directory]::CreateDirectory($vault)
        $random = New-Object byte[] 36
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($random) } finally { $rng.Dispose() }
        $env:AZIMUTH_RELEASE_PASSWORD = [Convert]::ToBase64String($random)
        $secret = ConvertTo-SecureString $env:AZIMUTH_RELEASE_PASSWORD -AsPlainText -Force
        ConvertFrom-SecureString $secret | Set-Content -Encoding ASCII -LiteralPath $credentialPath
        $jdk = if ($env:JAVA_HOME) { $env:JAVA_HOME } else { "$env:ProgramFiles\Android\Android Studio\jbr" }
        & "$jdk\bin\keytool.exe" -genkeypair -storetype PKCS12 -keystore $keyPath -alias azimuth-games -keyalg RSA -keysize 3072 -validity 14610 -dname 'CN=Azimuth Games,O=Azimuth Games' -storepass:env AZIMUTH_RELEASE_PASSWORD
        if ($LASTEXITCODE) { throw 'Release key generation failed.' }
    } elseif (!$env:AZIMUTH_RELEASE_PASSWORD) {
        $secret = Get-Content -Raw -LiteralPath $credentialPath
        $env:AZIMUTH_RELEASE_PASSWORD = [Net.NetworkCredential]::new('', (ConvertTo-SecureString $secret.Trim())).Password
    }
    python -X utf8 (Join-Path $PSScriptRoot 'build_apk.py') --release
    if ($LASTEXITCODE) { throw 'Release APK build failed.' }
} finally {
    $env:AZIMUTH_RELEASE_PASSWORD = $priorPassword
}
