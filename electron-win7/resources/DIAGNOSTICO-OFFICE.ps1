#requires -Version 2.0
# DIAGNOSTICO-OFFICE.ps1
# Diagnostico local e somente leitura do Microsoft Office.
# Compatível com Windows 7 + Windows PowerShell 2.0 nativo (sem WMF/ConvertTo-Json).
#
# A saida e um unico objeto JSON.

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }
. (Join-Path $ScriptDir 'WIN7-COMPAT.ps1')

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding -ArgumentList $false } catch { }
try { $OutputEncoding = New-Object System.Text.UTF8Encoding -ArgumentList $false } catch { }

$product = 'Não identificado'
$version = 'Não identificado'
$arch = 'Não identificado'
$install = 'Não identificado'
$activation = 'Não identificado'
$account = 'Não identificada'
$accountSource = 'Não identificada'
$apps = @()

$paths = @(
    'HKLM:\SOFTWARE\Microsoft\Office\ClickToRun\Configuration',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Office\ClickToRun\Configuration'
)
foreach ($p in $paths) {
    if (Test-Path $p) {
        $c = Get-ItemProperty $p
        if ($c.ProductReleaseIds) { $product = [string]$c.ProductReleaseIds }
        if ($c.VersionToReport) { $version = [string]$c.VersionToReport }
        if ($c.Platform) { $arch = [string]$c.Platform }
        $install = 'Click-to-Run'
        break
    }
}

if ($install -eq 'Não identificado') {
    $uninstall = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    ) | ForEach-Object { Get-ItemProperty $_ } | Where-Object { $_.DisplayName -match 'Microsoft (Office|365)' }
    if ($uninstall) {
        $product = ($uninstall | Select-Object -First 1).DisplayName
        $version = ($uninstall | Select-Object -First 1).DisplayVersion
        $install = 'MSI ou instalador legado'
    }
}

$appsMap = @{ WINWORD = 'Word'; EXCEL = 'Excel'; POWERPNT = 'PowerPoint'; OUTLOOK = 'Outlook'; MSACCESS = 'Access'; ONENOTE = 'OneNote' }
foreach ($exe in $appsMap.Keys) {
    $found = Get-ChildItem 'C:\Program Files\Microsoft Office', 'C:\Program Files (x86)\Microsoft Office' -Filter ($exe + '.EXE') -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { $apps += $appsMap[$exe] }
}
if ($apps.Count -eq 0) { $apps = @('Não identificados') }

# O OSPP.VBS informa o licenciamento instalado, sem expor chaves completas.
$ospp = Get-ChildItem 'C:\Program Files\Microsoft Office', 'C:\Program Files (x86)\Microsoft Office' -Filter 'OSPP.VBS' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
if ($ospp) {
    $lic = & cscript.exe //Nologo $ospp.FullName /dstatus 2>$null | Out-String
    if ($lic -match 'LICENSE STATUS:\s*---LICENSED---') {
        $activation = 'Ativado'
    } elseif ($lic -match 'LICENSE STATUS:') {
        $activation = 'Não ativado ou com licença em estado diferente de Licensed'
    }
}

# Procura somente endereços de e-mail em chaves de identidade do Office do usuário atual.
$identityPaths = @(
    'HKCU:\Software\Microsoft\Office\16.0\Common\Identity\Identities',
    'HKCU:\Software\Microsoft\Office\15.0\Common\Identity\Identities'
)
foreach ($ip in $identityPaths) {
    if (Test-Path $ip) {
        foreach ($key in (Get-ChildItem $ip -ErrorAction SilentlyContinue)) {
            $v = Get-ItemProperty $key.PSPath
            foreach ($n in @('EmailAddress', 'Email', 'UserName')) {
                $prop = $v.PSObject.Properties[$n]
                $candidate = ''
                if ($prop) { $candidate = [string]$prop.Value }
                if ($candidate -match '^[^\s@]+@[^\s@]+\.[^\s@]+$') {
                    $account = $candidate
                    $accountSource = 'Identidade registrada no Office (perfil atual)'
                    break
                }
            }
            if ($account -ne 'Não identificada') { break }
        }
    }
    if ($account -ne 'Não identificada') { break }
}

if ($product -match 'O365|Microsoft365|M365|365') {
    if ($product -eq 'Não identificado') { $product = 'Microsoft 365' }
    if ($activation -eq 'Não identificado') { $activation = 'Não confirmado' }
}
if ($product -eq 'Não identificado' -and $apps[0] -eq 'Não identificados') {
    $activation = 'Office não localizado'
}

$result = New-CompatObject @{
    product = $product
    version = $version
    architecture = $arch
    installation = $install
    activation = $activation
    account = $account
    accountSource = $accountSource
    apps = $apps
    note = 'A conta é obtida apenas das identidades locais do Office no perfil atual. A presença do e-mail não comprova, por si só, a licença atribuída no Microsoft 365.'
}

$json = ConvertTo-JsonCompat -InputObject $result -Depth 4
[Console]::Out.Write($json)
[Console]::Out.Flush()
