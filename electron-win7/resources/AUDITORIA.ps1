#requires -Version 2.0
<#
Auditoria T.I - Farma Ponte
- Compatível com o Windows PowerShell 2.0 nativo do Windows 7 (sem instalar WMF).
- Coleta somente leitura, exceto pela alteracao de senha local explicitamente confirmada.
- Execute como Administrador para obter a maior cobertura.
#>

[CmdletBinding()]
param([string]$SectorChoice = "", [string]$OutputRoot = "")

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }
. (Join-Path $ScriptDir 'WIN7-COMPAT.ps1')

$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'Continue'

# ---------------------------------------------------------------------------
# Regras de rede. Os valores reais ficam em config.ps1, ao lado deste script,
# que nao e enviado ao GitHub. Sem esse arquivo, valem os padroes de exemplo.
# Formato compativel com o Windows PowerShell 2.0 do Windows 7.
# ---------------------------------------------------------------------------
$Rede = @{
    IpPattern     = '^10\.0\.(4|5)\.(?!0$|255$)\d{1,3}$'
    IpFaixas      = '10.0.4.0/23|24 ou 10.0.5.0/23|24'
    Gateway       = '10.0.5.253'
    DnsPrimario   = '10.0.5.14'
    DnsSecundario = '8.8.8.8'
    Dominio       = 'exemplo.local'
}
$ArquivoConfig = Join-Path $ScriptDir 'config.ps1'
if (Test-Path -LiteralPath $ArquivoConfig) { . $ArquivoConfig }

# Quando executado pelo aplicativo portátil, grava os relatórios junto ao programa
# (na pasta do pendrive). Mantém Documentos como fallback para execução manual.
if (Test-StringIsNullOrWhiteSpace $OutputRoot) {
    $OutputRoot = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'FP-TI-HARDWARE'
}
$Root = Join-Path $OutputRoot 'Relatorios'
if (-not (Test-Path $Root)) { New-Item -Path $Root -ItemType Directory -Force | Out-Null }

# Selecao obrigatoria do setor por numero: evita variacoes de digitacao e pastas duplicadas.
$SectorOptions = @{
    '1' = 'RH'
    '2' = 'FINANCEIRO'
    '3' = 'COMPRAS'
    '4' = 'MARKETING'
    '5' = 'CONVENIO'
    '6' = 'GESTAO DE DADOS'
    '7' = 'CONTABILIDADE'
    '8' = 'TI'
    '9' = 'LOGISTICA'
    '10' = 'REGULATORIOS'
    '11' = 'FISCAL'
    '0' = 'OUTROS'
}

Write-Host "`n=== IDENTIFICACAO DO SETOR ===" -ForegroundColor Cyan
Write-Host 'Selecione o setor desta maquina digitando somente o numero:' -ForegroundColor Gray
Write-Host ''
Write-Host '  1 - RH'
Write-Host '  2 - FINANCEIRO'
Write-Host '  3 - COMPRAS'
Write-Host '  4 - MARKETING'
Write-Host '  5 - CONVENIO'
Write-Host '  6 - GESTAO DE DADOS'
Write-Host '  7 - CONTABILIDADE'
Write-Host '  8 - TI'
Write-Host '  9 - LOGISTICA'
Write-Host '  10 - REGULATORIOS'
Write-Host '  11 - FISCAL'
Write-Host '  0 - OUTROS'
Write-Host ''
Write-Host 'Os relatorios serao salvos em: Relatorios\\<SETOR>\\<COMPUTADOR_DATA>' -ForegroundColor Gray

$Sector = $null
while (-not $Sector) {
    if (-not $SectorChoice) { $SectorChoice = (Read-Host 'Digite o numero correspondente ao setor (0-11)').Trim() }
    if ($SectorOptions.Contains($SectorChoice)) {
        $Sector = $SectorOptions[$SectorChoice]
    } else {
        Write-Host 'Opcao invalida. Digite uma das opcoes listadas (0 a 11).' -ForegroundColor Yellow
        $SectorChoice = ''
    }
}

# O nome da pasta vem exclusivamente da lista fixa; nao depende de texto digitado.
# Nome de pasta seguro: remove caracteres invalidos no Windows (ex.: '/'), sem alterar os nomes fixos da lista.
$SafeSectorFolder = ($Sector -replace '[\\/:*?"<>|]','_')

$ReportsRoot = $Root
$SectorReportRoot = Join-Path $ReportsRoot $SafeSectorFolder
if (-not (Test-Path $SectorReportRoot)) {
    New-Item -Path $SectorReportRoot -ItemType Directory -Force | Out-Null
}

# Cria/usa uma pasta por maquina e por data dentro da pasta do setor.
# Novas execucoes da mesma maquina no mesmo dia preservam os relatorios anteriores.
$RunFolderName = '{0}_{1}' -f $env:COMPUTERNAME, (Get-Date -Format 'yyyy-MM-dd')
$ReportDir = Join-Path $SectorReportRoot $RunFolderName
if (-not (Test-Path $ReportDir)) {
    New-Item -Path $ReportDir -ItemType Directory -Force | Out-Null
}

$Stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$CsvPath = Join-Path $ReportDir "Auditoria_$($env:COMPUTERNAME)_$Stamp.csv"
$TxtPath = Join-Path $ReportDir "Auditoria_$($env:COMPUTERNAME)_$Stamp.txt"
$JsonPath = Join-Path $ReportDir "Auditoria_$($env:COMPUTERNAME)_$Stamp.json"
$Rows = New-Object System.Collections.Generic.List[object]
$Findings = New-Object System.Collections.Generic.List[string]

function Add-Finding {
    param(
        [string]$Category,
        [string]$Item,
        [string]$Status,
        [string]$Details
    )
    $Rows.Add((New-CompatObject @{
        DataHora   = (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
        Computador = $env:COMPUTERNAME
        Setor = $Sector
        UsuarioExecucao = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
        Categoria  = $Category
        Item       = $Item
        Status     = $Status
        Detalhes   = $Details
    })) | Out-Null
}

function Set-AuditProgress {
    param([int]$Percent, [string]$Activity, [string]$Status)
    Write-Progress -Id 1 -Activity $Activity -Status $Status -PercentComplete $Percent
    try { Set-Content -LiteralPath (Join-Path $env:TEMP 'FP_HARDWARE_AUDIT_PROGRESS.txt') -Value ($Percent.ToString() + '|' + $Status) -Encoding UTF8 } catch {}
}

function Test-IsAdministrator {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Get-UninstallEntriesFromPath {
    param([string]$Path, [string]$Profile)
    if (Test-Path $Path) {
        Get-ItemProperty -Path (Join-Path $Path '*') -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName } |
            ForEach-Object {
                New-CompatObject @{
                    Usuario = $Profile
                    Nome = [string]$_.DisplayName
                    Versao = [string]$_.DisplayVersion
                    Fabricante = [string]$_.Publisher
                    Caminho = [string]$_.InstallLocation
                    Desinstalador = [string]$_.UninstallString
                    Origem = $Path
                }
            }
    }
}

function Get-AllInstalledPrograms {
    $all = New-Object System.Collections.Generic.List[object]

    $machinePaths = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall',
        'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall'
    )
    foreach ($p in $machinePaths) {
        Get-UninstallEntriesFromPath -Path $p -Profile 'Todos os usuarios (maquina)' |
            ForEach-Object { $all.Add($_) | Out-Null }
    }

    # Perfis carregados: HKEY_USERS contém os hives atualmente montados.
    Get-ChildItem Registry::HKEY_USERS -ErrorAction SilentlyContinue |
        Where-Object { $_.PSChildName -match '^S-1-5-21-' } |
        ForEach-Object {
            $sid = $_.PSChildName
            $profileName = $sid
            try {
                $profile = Get-WmiObject Win32_UserProfile -Filter "SID='$sid'" -ErrorAction Stop
                if ($profile.LocalPath) { $profileName = $profile.LocalPath }
            } catch {}
            $userPath = "Registry::HKEY_USERS\$sid\Software\Microsoft\Windows\CurrentVersion\Uninstall"
            Get-UninstallEntriesFromPath -Path $userPath -Profile $profileName |
                ForEach-Object { $all.Add($_) | Out-Null }
        }

    # Perfis nao carregados: monta temporariamente NTUSER.DAT para leitura e descarrega em seguida.
    # A tentativa e ignorada quando o hive estiver bloqueado, ausente ou sem permissao.
    $profiles = Get-WmiObject Win32_UserProfile -ErrorAction SilentlyContinue |
        Where-Object { $_.LocalPath -and (Test-Path (Join-Path $_.LocalPath 'NTUSER.DAT')) -and -not $_.Loaded }
    foreach ($profile in $profiles) {
        $tempHive = 'HKU\FP_AUDIT_' + ([guid]::NewGuid().ToString('N'))
        $ntUser = Join-Path $profile.LocalPath 'NTUSER.DAT'
        $loaded = $false
        try {
            $load = & reg.exe load $tempHive $ntUser 2>&1
            if ($LASTEXITCODE -eq 0) {
                $loaded = $true
                $regPath = 'Registry::' + $tempHive.Replace('\','\') + '\Software\Microsoft\Windows\CurrentVersion\Uninstall'
                Get-UninstallEntriesFromPath -Path $regPath -Profile $profile.LocalPath |
                    ForEach-Object { $all.Add($_) | Out-Null }
            }
        } catch {
        } finally {
            if ($loaded) {
                [gc]::Collect()
                [gc]::WaitForPendingFinalizers()
                & reg.exe unload $tempHive 2>&1 | Out-Null
            }
        }
    }

    # Remove duplicatas sem descartar registros de usuarios diferentes.
    $all | Sort-Object Usuario, Nome, Versao -Unique
}

Write-Host "`n=== AUDITORIA DE TI - FARMAPONTE ===" -ForegroundColor Cyan
Write-Host "Computador: $env:COMPUTERNAME"
Write-Host "Usuario: $([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)"
Write-Host "Administrador: $(Test-IsAdministrator)"
Write-Host "`nAGUARDE... REALIZANDO CONSULTAS, POR FAVOR NAO FECHE ESTA JANELA." -ForegroundColor Yellow
if (-not (Test-IsAdministrator)) {
    Write-Warning 'Execute como Administrador para ampliar a cobertura das verificacoes.'
    Add-Finding 'Execucao' 'Permissao administrativa' 'ATENCAO' 'PowerShell nao esta elevado; algumas verificacoes podem ficar incompletas.'
} else {
    Add-Finding 'Execucao' 'Permissao administrativa' 'APROVADO' 'Execucao elevada.'
}

Set-AuditProgress -Percent 5 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 1/9: verificando dominio e canal seguro'
# 1. Dominio
try {
    $cs = Get-WmiObject Win32_ComputerSystem
    if ($cs.PartOfDomain -and $cs.Domain -ieq $Rede.Dominio) {
        Add-Finding 'Dominio' 'Associacao ao dominio' 'APROVADO' "Associado a $($cs.Domain)."
    } elseif ($cs.PartOfDomain) {
        Add-Finding 'Dominio' 'Associacao ao dominio' 'REPROVADO' "Associado a outro dominio: $($cs.Domain)."
    } else {
        Add-Finding 'Dominio' 'Associacao ao dominio' 'REPROVADO' 'Computador nao ingressado em dominio.'
    }
    $secureChannel = Test-ComputerSecureChannelCompat
    if ($secureChannel -eq $true) {
        Add-Finding 'Dominio' 'Canal seguro com dominio' 'APROVADO' 'Canal seguro validado.'
    } elseif ($secureChannel -eq $false) {
        Add-Finding 'Dominio' 'Canal seguro com dominio' 'ATENCAO' 'Canal seguro indisponivel ou com falha. Verificar conectividade e relacao de confianca.'
    } else {
        Add-Finding 'Dominio' 'Canal seguro com dominio' 'ATENCAO' 'Nao foi possivel confirmar o canal seguro.'
    }
} catch {
    Add-Finding 'Dominio' 'Associacao ao dominio' 'ATENCAO' $_.Exception.Message
}

Set-AuditProgress -Percent 15 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 2/9: verificando programas instalados e perfis'
# 2. Aplicativos instalados para maquina e perfis
$programs = @(Get-AllInstalledPrograms)
$programIndex = 0
foreach ($p in $programs) {
    $programIndex++
    if ($programs.Count -gt 0) {
        $itemPercent = [int](15 + (10 * $programIndex / $programs.Count))
        Write-Progress -Id 2 -ParentId 1 -Activity 'Programas instalados' -Status "$programIndex de $($programs.Count): $($p.Nome)" -PercentComplete $itemPercent
    }
    Add-Finding 'Software instalado' $p.Nome 'INFORMATIVO' "Usuario/escopo: $($p.Usuario); Versao: $($p.Versao); Fabricante: $($p.Fabricante); Caminho: $($p.Caminho)"
}
Write-Progress -Id 2 -ParentId 1 -Activity 'Programas instalados' -Completed

$remotePatterns = '(?i)AnyDesk|TeamViewer|RustDesk|UltraViewer|Supremo|ScreenConnect|ConnectWise Control|AeroAdmin|DWService|TightVNC|RealVNC|UltraVNC|LogMeIn|GoTo Resolve|Splashtop|Chrome Remote Desktop'
$torrentPatterns = '(?i)uTorrent|µTorrent|qBittorrent|BitTorrent|Transmission|Deluge|Vuze|FrostWire|Tixati|WebTorrent|BitComet'

$remoteFound = @($programs | Where-Object { $_.Nome -match $remotePatterns })
if ($remoteFound.Count) {
    foreach ($p in $remoteFound) {
        Add-Finding 'Acesso remoto' $p.Nome 'ATENCAO' "Software de acesso remoto identificado. Usuario/escopo: $($p.Usuario); Caminho: $($p.Caminho)"
    }
} else {
    Add-Finding 'Acesso remoto' 'Programas conhecidos' 'APROVADO' 'Nenhum dos nomes pesquisados foi encontrado nos registros de desinstalacao.'
}

$torrentFound = @($programs | Where-Object { $_.Nome -match $torrentPatterns })
if ($torrentFound.Count) {
    foreach ($p in $torrentFound) {
        Add-Finding 'Torrent/P2P' $p.Nome 'REPROVADO' "Aplicativo torrent/P2P identificado. Usuario/escopo: $($p.Usuario); Caminho: $($p.Caminho)"
    }
} else {
    Add-Finding 'Torrent/P2P' 'Programas conhecidos' 'APROVADO' 'Nenhum aplicativo torrent conhecido encontrado nos registros de desinstalacao.'
}

Set-AuditProgress -Percent 28 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 3/9: verificando antivirus e agente GLPI'
# 3. Bitdefender e GLPI Agent
$bd = @($programs | Where-Object { $_.Nome -match '(?i)Bitdefender' })
if ($bd.Count) {
    foreach ($p in $bd) { Add-Finding 'Antivirus' 'Bitdefender' 'APROVADO' "$($p.Nome) $($p.Versao) - $($p.Caminho)" }
} else {
    Add-Finding 'Antivirus' 'Bitdefender' 'REPROVADO' 'Bitdefender nao identificado nos registros de programas instalados.'
}

$glpi = @($programs | Where-Object { $_.Nome -match '(?i)GLPI.*Agent|FusionInventory' })
$glpiSvc = Get-Service -Name 'glpi-agent' -ErrorAction SilentlyContinue
if ($glpi.Count -or $glpiSvc) {
    Add-Finding 'Inventario' 'GLPI Agent' 'APROVADO' ("Instalacao identificada: " + (($glpi | ForEach-Object { $_.Nome + ' ' + $_.Versao }) -join '; ') + "; Servico: " + $(if ($glpiSvc) { $glpiSvc.Status } else { 'nao localizado' }))
} else {
    Add-Finding 'Inventario' 'GLPI Agent' 'REPROVADO' 'GLPI Agent/FusionInventory nao identificado.'
}

Set-AuditProgress -Percent 38 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 4/9: verificando servicos automaticos'
# 4. Servicos automaticos para revisao. Nao classifica como malware apenas pelo nome.
$services = Get-WmiObject Win32_Service -ErrorAction SilentlyContinue |
    Where-Object { $_.StartMode -eq 'Auto' -and $_.PathName }
$serviceIndex = 0
foreach ($svc in $services) {
    $serviceIndex++
    if ($services.Count -gt 0) {
        Write-Progress -Id 2 -ParentId 1 -Activity 'Servicos automaticos' -Status "$serviceIndex de $($services.Count): $($svc.Name)" -PercentComplete ([int](100 * $serviceIndex / $services.Count))
    }
    $path = [Environment]::ExpandEnvironmentVariables(($svc.PathName -replace '^"([^"]+)".*','$1' -replace '^([^ ]+).*','$1'))
    $suspiciousLocation = $path -notmatch '(?i)^([A-Z]:\\Windows\\|[A-Z]:\\Program Files\\|[A-Z]:\\Program Files \(x86\)\\)'
    $isRemote = $svc.Name -match '(?i)AnyDesk|TeamViewer|RustDesk|VNC|ScreenConnect|Splashtop|Remote'
    if ($suspiciousLocation -or $isRemote) {
        $status = 'ATENCAO'
        Add-Finding 'Servico para revisao' $svc.Name $status "Servico: $($svc.DisplayName); Estado: $($svc.State); Inicio: $($svc.StartMode); Executavel: $($svc.PathName)"
    }
}
Write-Progress -Id 2 -ParentId 1 -Activity 'Servicos automaticos' -Completed
if (-not ($Rows | Where-Object { $_.Categoria -eq 'Servico para revisao' })) {
    Add-Finding 'Servicos' 'Servicos automaticos' 'APROVADO' 'Nenhum servico automatico fora dos locais comuns ou com nome associado a acesso remoto foi sinalizado pela regra inicial.'
}

Set-AuditProgress -Percent 52 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 5/9: verificando historico de atualizacoes'
# 5. Windows Update: o Windows 7 nao recebe mais atualizacoes da Microsoft.
# Consultar o servico de atualizacao pode demorar muitos minutos e sempre
# encontra pendencias que nao podem ser aplicadas. Em vez disso, registra o
# historico local. O item e informativo: nao altera a conformidade.
try {
    $ultimaAtualizacao = $null
    $hotfixes = @(Get-WmiObject -Class Win32_QuickFixEngineering -ErrorAction SilentlyContinue)
    $comData = @($hotfixes | Where-Object { $_.InstalledOn -ne $null } | Sort-Object InstalledOn -Descending)
    if ($comData.Count -gt 0) { $ultimaAtualizacao = $comData[0].InstalledOn }

    $servicoUpdate = Get-WmiObject -Class Win32_Service -Filter "Name='wuauserv'" -ErrorAction SilentlyContinue
    if ($servicoUpdate) { $estadoServico = $servicoUpdate.State } else { $estadoServico = 'nao localizado' }

    $reiniciarPendente = $false
    $chavesReinicio = @(
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired',
        'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending',
        'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\PendingFileRenameOperations'
    )
    foreach ($chave in $chavesReinicio) {
        if (Test-Path $chave) { $reiniciarPendente = $true }
    }

    if ($ultimaAtualizacao) {
        $dataTexto = ([datetime]$ultimaAtualizacao).ToString('dd/MM/yyyy')
    } else {
        $dataTexto = 'nao localizada'
    }
    if ($reiniciarPendente) { $reiniciarTexto = 'sim' } else { $reiniciarTexto = 'nao' }

    Add-Finding 'Windows Update' 'Historico de atualizacoes' 'INFORMATIVO' ("Ultima atualizacao instalada: {0}. Servico de atualizacao: {1}. Reinicializacao pendente: {2}. O Windows 7 nao recebe mais atualizacoes." -f $dataTexto, $estadoServico, $reiniciarTexto)
} catch {
    Add-Finding 'Windows Update' 'Historico de atualizacoes' 'INFORMATIVO' "Nao foi possivel ler o historico local de atualizacoes: $($_.Exception.Message)"
}

Set-AuditProgress -Percent 64 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 6/9: verificando configuracao de rede'
# 6. Configuracao de rede. Regras lidas de config.ps1 (gateway, DNS e faixas aceitas).
$activeAdapters = @(Get-NetConfigurationCompat | Where-Object { $_.Status -eq 'Up' -and $_.IPv4Address.Count -gt 0 })
if (-not $activeAdapters -or $activeAdapters.Count -eq 0) {
    Add-Finding 'Rede' 'Interfaces IPv4 ativas' 'ATENCAO' 'Nenhuma interface IPv4 ativa foi identificada.'
}
foreach ($cfg in $activeAdapters) {
    $alias = $cfg.InterfaceAlias
    $ipObj = $cfg.IPv4Address | Select-Object -First 1
    $ip = $ipObj.IPAddress
    $prefix = $ipObj.PrefixLength
    $ipOk = $ip -match $Rede.IpPattern -and (@(23, 24) -contains $prefix)
    Add-Finding 'Rede' "$alias - IPv4" $(if ($ipOk) {'APROVADO'} else {'REPROVADO'}) "IP: $ip/$prefix; Faixas aceitas: $($Rede.IpFaixas)."

    $gateway = @($cfg.IPv4DefaultGateway | ForEach-Object { $_.NextHop })
    $gatewayOk = $gateway -contains $Rede.Gateway
    Add-Finding 'Rede' "$alias - Gateway" $(if ($gatewayOk) {'APROVADO'} else {'REPROVADO'}) "Encontrado: $($gateway -join ', '); Esperado: $($Rede.Gateway)."

    $dns = @($cfg.DnsServerAddresses)
    $dns1Ok = $dns.Count -ge 1 -and $dns[0] -eq $Rede.DnsPrimario
    $dns2Ok = $dns.Count -ge 2 -and $dns[1] -eq $Rede.DnsSecundario
    Add-Finding 'Rede' "$alias - DNS primario" $(if ($dns1Ok) {'APROVADO'} else {'REPROVADO'}) "Encontrado: $(if ($dns.Count) {$dns[0]} else {'nenhum'}); Obrigatorio: $($Rede.DnsPrimario)."
    Add-Finding 'Rede' "$alias - DNS secundario" $(if ($dns2Ok) {'APROVADO'} else {'ATENCAO'}) "Encontrado: $(if ($dns.Count -ge 2) {$dns[1]} else {'nao configurado'}); Esperado: $($Rede.DnsSecundario)."

    $dhcp = $cfg.DhcpEnabled
    Add-Finding 'Rede' "$alias - DHCP" 'INFORMATIVO' "Configuracao DHCP: $dhcp."
}

Set-AuditProgress -Percent 75 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 7/9: verificando administradores locais'
# 7. Membros do grupo Administradores locais, distinguindo conta interna Administrator SID-500.
try {
    $adminGroup = Get-LocalGroupCompat -SID 'S-1-5-32-544' | Select-Object -First 1
    $members = @(Get-LocalGroupMemberCompat -Group $adminGroup -ErrorAction Stop)
    foreach ($m in $members) {
        $sid = if ($m.SID) { $m.SID.Value } else { '' }
        $name = $m.Name
        if ($sid -match '-500$') {
            Add-Finding 'Administradores locais' $name 'INFORMATIVO' 'Conta interna Administrador (RID-500), referencia padrao.'
        } else {
            Add-Finding 'Administradores locais' $name 'ATENCAO' "Membro adicional do grupo Administradores. Tipo: $($m.ObjectClass); Origem: $($m.PrincipalSource); SID: $sid. Validar autorizacao."
        }
    }
    if (-not $members.Count) {
        Add-Finding 'Administradores locais' 'Grupo Administradores' 'ATENCAO' 'Nao foi possivel obter membros do grupo.'
    }
} catch {
    Add-Finding 'Administradores locais' 'Consulta de grupo' 'ATENCAO' "Falha ao consultar membros: $($_.Exception.Message)"
}

Set-AuditProgress -Percent 84 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 8/9: verificando licenciamento do Windows'
# 8. Ativacao e canal de licenciamento. Somente chave parcial (ultimos 5 caracteres).
try {
    $windowsAppId = '55c92734-d682-4d71-983e-d6ec3f16059f'
    $licenses = @(Get-WmiObject SoftwareLicensingProduct -Filter "ApplicationID='$windowsAppId' AND PartialProductKey IS NOT NULL" |
        Where-Object { $_.Name -match 'Windows' })
    if ($licenses.Count) {
        foreach ($lic in $licenses) {
            $activated = ($lic.LicenseStatus -eq 1)
            $statusText = switch ($lic.LicenseStatus) {
                0 {'Nao licenciado'}
                1 {'Licenciado/Ativado'}
                2 {'Periodo de tolerancia inicial'}
                3 {'Periodo de tolerancia adicional'}
                4 {'Nao original'}
                5 {'Notificacao'}
                6 {'Periodo de tolerancia estendido'}
                default {"Status $($lic.LicenseStatus)"}
            }
            $channel = if ($lic.ProductKeyChannel) { $lic.ProductKeyChannel } elseif ($lic.Description) { $lic.Description } else { 'Nao identificado' }
            Add-Finding 'Licenciamento Windows' $lic.Name $(if ($activated) {'APROVADO'} else {'REPROVADO'}) "Status: $statusText; Canal/descricao: $channel; Chave parcial: $($lic.PartialProductKey)."
        }
    } else {
        Add-Finding 'Licenciamento Windows' 'Ativacao' 'ATENCAO' 'Nao foi localizada licenca Windows com chave parcial.'
    }
} catch {
    Add-Finding 'Licenciamento Windows' 'Ativacao' 'ATENCAO' $_.Exception.Message
}

Set-AuditProgress -Percent 91 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Etapa 9/9: verificando conta Administrador e senha'
# 9. Verificacao da conta interna Administrador (RID-500), ativacao opcional e troca de senha.
# A senha nao e armazenada em arquivo nem registrada no relatorio.
Write-Host "`n=== CONTA ADMINISTRADOR LOCAL (RID-500) ===" -ForegroundColor Yellow
$adminAccount = $null
try {
    $adminAccount = Get-LocalUserCompat -ErrorAction Stop |
        Where-Object { $_.SID -and $_.SID.Value -match '-500$' } |
        Select-Object -First 1

    if (-not $adminAccount) {
        throw 'Conta interna com SID RID-500 nao encontrada.'
    }

    $accountState = if ($adminAccount.Enabled) { 'ATIVA' } else { 'DESATIVADA' }
    Write-Host "Conta encontrada: $($adminAccount.Name) - $accountState"
    Add-Finding 'Administrador local' 'Estado da conta RID-500' `
        $(if ($adminAccount.Enabled) {'APROVADO'} else {'ATENCAO'}) `
        "Conta: $($adminAccount.Name); Estado: $accountState; SID: $($adminAccount.SID.Value)."

    if (-not $adminAccount.Enabled) {
        $activateAccount = Read-Host 'A conta Administrador local esta desativada. Deseja ativa-la? Digite S para confirmar'
        if ($activateAccount -match '^(S|SIM)$') {
            if (-not (Test-IsAdministrator)) {
                Add-Finding 'Administrador local' 'Ativacao da conta RID-500' 'REPROVADO' 'Nao executada: abra o BAT como Administrador.'
                Write-Warning 'Nao foi possivel ativar a conta sem permissao administrativa.'
            } else {
                try {
                    Enable-LocalUserCompat -Name $adminAccount.Name -ErrorAction Stop
                    $adminAccount = Get-LocalUserCompat -Name $adminAccount.Name -ErrorAction Stop | Select-Object -First 1
                    if (-not $adminAccount.Enabled) { throw 'O Windows nao confirmou a ativacao da conta.' }
                    Add-Finding 'Administrador local' 'Ativacao da conta RID-500' 'APROVADO' 'Conta Administrador local ativada mediante confirmacao do usuario.'
                    Write-Host 'Conta Administrador local ativada.' -ForegroundColor Green
                } catch {
                    Add-Finding 'Administrador local' 'Ativacao da conta RID-500' 'REPROVADO' "Falha na ativacao: $($_.Exception.Message)"
                    Write-Warning "Falha ao ativar a conta: $($_.Exception.Message)"
                }
            }
        } else {
            Add-Finding 'Administrador local' 'Ativacao da conta RID-500' 'INFORMATIVO' 'Usuario optou por manter a conta desativada.'
        }
    } else {
        Add-Finding 'Administrador local' 'Ativacao da conta RID-500' 'INFORMATIVO' 'Conta ja estava ativa; nenhuma ativacao foi necessaria.'
    }

    # Solicita a troca de senha somente se a conta estiver ativa (antes ou apos a confirmacao).
    $adminAccount = Get-LocalUserCompat -Name $adminAccount.Name -ErrorAction Stop | Select-Object -First 1
    if ($adminAccount.Enabled) {
        Write-Host "`n=== SENHA DO ADMINISTRADOR LOCAL ===" -ForegroundColor Yellow
        $changePassword = Read-Host 'Deseja alterar agora a senha da conta Administrador local? Digite S para confirmar'
        if ($changePassword -match '^(S|SIM)$') {
            if (-not (Test-IsAdministrator)) {
                Add-Finding 'Senha administrador local' 'Alteracao de senha' 'REPROVADO' 'Nao executada: abra o BAT como Administrador.'
            } else {
                $alterada = $false
                $motivo = ''
                while (-not $alterada) {
                    $pw1 = $null; $pw2 = $null
                    $b1 = [IntPtr]::Zero; $b2 = [IntPtr]::Zero
                    $s1 = $null; $s2 = $null
                    $erro = ''
                    try {
                        $pw1 = Read-Host 'Informe a senha padrao corporativa' -AsSecureString
                        $pw2 = Read-Host 'Confirme a senha padrao corporativa' -AsSecureString
                        $b1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw1)
                        $b2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($pw2)
                        $s1 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b1)
                        $s2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b2)
                        if ($s1 -cne $s2) { throw 'As senhas informadas nao coincidem. Digite novamente.' }
                        if ($s1.Length -lt 14) { throw 'A senha deve ter pelo menos 14 caracteres. Verifique a politica de seguranca corporativa.' }
                        Set-LocalUserPasswordCompat -Name $adminAccount.Name -Password $s1 -ErrorAction Stop
                        $alterada = $true
                    } catch {
                        $erro = $_.Exception.Message
                    } finally {
                        if ($b1 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b1) }
                        if ($b2 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b2) }
                        $s1 = $null; $s2 = $null
                        if ($pw1) { $pw1.Dispose() }
                        if ($pw2) { $pw2.Dispose() }
                    }
                    if (-not $alterada) {
                        Write-Host "`nERRO: $erro" -ForegroundColor Red
                        $tentar = Read-Host 'Deseja tentar novamente e digitar a senha outra vez? Digite S para confirmar'
                        if ($tentar -notmatch '^(S|SIM)$') { $motivo = $erro; break }
                    }
                }
                if ($alterada) {
                    Add-Finding 'Senha administrador local' 'Alteracao de senha' 'APROVADO' 'Senha da conta interna RID-500 alterada com sucesso. O segredo nao foi registrado.'
                } else {
                    Add-Finding 'Senha administrador local' 'Alteracao de senha' 'REPROVADO' "Alteracao nao concluida pelo operador. Ultimo erro: $motivo"
                }
            }
        } else {
            Add-Finding 'Senha administrador local' 'Alteracao de senha' 'INFORMATIVO' 'Alteracao nao solicitada nesta execucao.'
        }
    } else {
        Add-Finding 'Senha administrador local' 'Alteracao de senha' 'INFORMATIVO' 'Senha nao solicitada porque a conta permaneceu desativada.'
    }
} catch {
    Add-Finding 'Administrador local' 'Consulta da conta RID-500' 'ATENCAO' "Nao foi possivel consultar/gerenciar a conta: $($_.Exception.Message)"
}

Set-AuditProgress -Percent 96 -Activity 'Auditoria de TI - Farma Ponte' -Status 'Gerando arquivos de relatorio'
# Exportacao dos relatorios
$HtmlPath = Join-Path $ReportDir "Auditoria_$($env:COMPUTERNAME)_$Stamp.html"
$Rows | Export-Csv -Path $CsvPath -NoTypeInformation -Encoding UTF8

$summary = @()
$summary += 'AUDITORIA DE TI - FARMAPONTE'
$summary += "Computador: $env:COMPUTERNAME"
$summary += "Setor: $Sector"
$summary += "Usuario de execucao: $([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)"
$summary += "Data/Hora: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
$summary += "Execucao elevada: $(Test-IsAdministrator)"
$summary += ''
$summary += 'RESUMO POR STATUS'
$summary += ($Rows | Group-Object Status | Sort-Object Name | ForEach-Object { '{0}: {1}' -f $_.Name, $_.Count })
$summary += ''
$summary += 'DETALHES'
foreach ($r in $Rows) {
    $summary += "[{0}] {1} | {2} | {3}" -f $r.Status, $r.Categoria, $r.Item, $r.Detalhes
}
$summary | Set-Content -Path $TxtPath -Encoding UTF8

# JSON estruturado para analise automatizada, mantendo os mesmos achados do CSV/HTML.
$statusCounts = @{}
foreach ($group in ($Rows | Group-Object Status)) { $statusCounts[$group.Name] = $group.Count }
$jsonReport = @{
    SchemaVersion = '1.0'
    Relatorio = 'Auditoria de TI - Farma Ponte'
    DataHoraGeracao = (Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK')
    Computador = $env:COMPUTERNAME
    Setor = $Sector
    UsuarioExecucao = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    ExecucaoElevada = [bool](Test-IsAdministrator)
    Resumo = @{
        Total = $Rows.Count
        PorStatus = $statusCounts
    }
    Resultados = @($Rows.ToArray())
}
ConvertTo-JsonCompat -InputObject $jsonReport -Depth 8 |
    Set-Content -Path $JsonPath -Encoding UTF8

# HTML autocontido: abre localmente no navegador, sem internet ou dependencias externas.
$reportRows = @($Rows | ForEach-Object {
    $severity = switch ($_.Status) {
        'REPROVADO' { 'Alta' }
        'ATENCAO'   { 'Revisar' }
        'APROVADO'  { 'Conforme' }
        default     { 'Informativo' }
    }
    New-CompatObject @{
        DataHora = $_.DataHora
        Setor = $Sector
        Categoria = $_.Categoria
        Item = $_.Item
        Status = $_.Status
        Prioridade = $severity
        Detalhes = $_.Detalhes
    }
})
$json = ConvertTo-JsonCompat -InputObject $reportRows -Depth 5
# Evita que valores coletados fechem indevidamente a tag script no HTML.
$json = $json.Replace('<', '\u003c').Replace('>', '\u003e').Replace('&', '\u0026')
$computer = ConvertTo-HtmlEncoded $env:COMPUTERNAME
$user = ConvertTo-HtmlEncoded ([System.Security.Principal.WindowsIdentity]::GetCurrent().Name)
$os = Get-WmiObject Win32_OperatingSystem -ErrorAction SilentlyContinue
$osCaption = if ($os) { ConvertTo-HtmlEncoded $os.Caption } else { 'Nao identificado' }
$generated = Get-Date -Format 'dd/MM/yyyy HH:mm:ss'
$adminText = if (Test-IsAdministrator) { 'Sim' } else { 'Nao' }
$html = @'
<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"><meta http-equiv="X-UA-Compatible" content="IE=edge"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Auditoria de TI - Farma Ponte</title>
<style>
:root{--bg:#f3f6fb;--panel:#fff;--ink:#172338;--muted:#64748b;--line:#e5eaf2;--blue:#2457c5;--green:#16845b;--red:#c43d4b;--amber:#a96b08;--slate:#526174}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 "Segoe UI",Arial,sans-serif}.wrap{max-width:1440px;margin:auto;padding:30px 24px 48px}
header{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;margin-bottom:22px}.eyebrow{color:var(--blue);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:11px}h1{font-size:27px;margin:4px 0 3px} .sub{color:var(--muted)}
.meta{display:grid;grid-template-columns:repeat(4,minmax(130px,1fr));gap:10px;margin:20px 0}.meta div,.card,.panel{background:var(--panel);border:1px solid var(--line);border-radius:13px}.meta div{padding:12px 14px}.meta small{display:block;color:var(--muted);font-size:11px}.meta strong{display:block;margin-top:3px;overflow-wrap:anywhere}
.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}.card{padding:17px}.card small{color:var(--muted);font-weight:600}.number{font-size:30px;font-weight:750;line-height:1.25;margin-top:6px}.card.approved{border-top:3px solid var(--green)}.card.failed{border-top:3px solid var(--red)}.card.attention{border-top:3px solid var(--amber)}.card.info{border-top:3px solid var(--slate)}
.overview{display:grid;grid-template-columns:1fr 2fr;gap:12px;margin-bottom:18px}.panel{padding:18px}.panel h2{font-size:16px;margin:0 0 12px}.scoreline{display:flex;align-items:baseline;gap:8px}.score{font-size:34px;font-weight:800}.track{height:9px;background:#e9eef6;border-radius:20px;overflow:hidden;margin:10px 0}.track span{display:block;height:100%;background:var(--green);width:0}.note{font-size:12px;color:var(--muted)}.category-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.category{background:#f7f9fc;border:1px solid var(--line);padding:10px;border-radius:9px}.category b{display:block;font-size:17px}.category span{font-size:12px;color:var(--muted)}
.toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:15px 0}.toolbar input,.toolbar select{background:white;border:1px solid #d6deea;border-radius:8px;padding:10px 12px;color:var(--ink);font:inherit}.toolbar input{flex:1;min-width:220px}.toolbar select{min-width:170px}
.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:12px;background:white}table{width:100%;border-collapse:collapse;min-width:850px}th{text-align:left;background:#f7f9fc;color:#526174;font-size:11px;text-transform:uppercase;letter-spacing:.04em;padding:12px 14px;position:sticky;top:0}td{padding:13px 14px;border-top:1px solid var(--line);vertical-align:top}tbody tr:hover{background:#fafcff}.item{font-weight:700}.details{color:#5c687a;max-width:560px;overflow-wrap:anywhere}.pill{display:inline-block;border-radius:20px;padding:4px 9px;font-size:11px;font-weight:750;white-space:nowrap}.p-APROVADO{background:#e6f5ee;color:#126b49}.p-REPROVADO{background:#fdebed;color:#a92c3a}.p-ATENCAO{background:#fff3dc;color:#8b5a05}.p-INFORMATIVO{background:#edf1f6;color:#526174}.empty{text-align:center;color:var(--muted);padding:28px}.footer{color:var(--muted);font-size:12px;margin-top:16px}[hidden]{display:none!important}
@media(max-width:850px){.wrap{padding:18px 12px}.meta{grid-template-columns:repeat(2,1fr)}.cards{grid-template-columns:repeat(2,1fr)}.overview{grid-template-columns:1fr}.category-list{grid-template-columns:repeat(2,1fr)}header{display:block}}
@media print{body{background:white}.wrap{max-width:none;padding:0}.toolbar{display:none}.panel,.card,.meta div{break-inside:avoid}.table-wrap{overflow:visible}table{min-width:0}th{position:static}}
</style></head>
<body><main class="wrap">
<header><div><div class="eyebrow">Farma Ponte · Tecnologia da Informação</div><h1>Relatório de auditoria</h1><div class="sub">Visão geral da conformidade e dos pontos que precisam de validação.</div></div><div class="sub">Gerado em <strong>__GENERATED__</strong></div></header>
<section class="meta">
<div><small>Equipamento</small><strong>__COMPUTER__</strong></div><div><small>Usuário da execução</small><strong>__USER__</strong></div><div><small>Sistema operacional</small><strong>__OS__</strong></div><div><small>Executado como administrador</small><strong>__ADMIN__</strong></div>
</section>
<section class="cards">
<div class="card approved"><small>APROVADOS</small><div class="number" id="approved">0</div></div>
<div class="card failed"><small>REPROVADOS</small><div class="number" id="failed">0</div></div>
<div class="card attention"><small>PRECISAM DE ATENÇÃO</small><div class="number" id="attention">0</div></div>
<div class="card info"><small>INFORMATIVOS</small><div class="number" id="informative">0</div></div>
</section>
<section class="overview">
<div class="panel"><h2>Índice de conformidade</h2><div class="scoreline"><div class="score" id="score">—</div><span class="note">dos itens avaliáveis aprovados</span></div><div class="track"><span id="scorebar"></span></div><div class="note">Cálculo: aprovados ÷ (aprovados + reprovados + atenção). Itens informativos não entram no cálculo.</div></div>
<div class="panel"><h2>Resultados por categoria</h2><div class="category-list" id="categories"></div></div>
</section>
<section class="panel"><h2>Verificações realizadas</h2><div class="note">Use a busca e os filtros para localizar rapidamente o que precisa ser tratado.</div>
<div class="toolbar"><input id="search" type="search" placeholder="Buscar por item, categoria ou detalhe..."><select id="status"><option value="">Todos os status</option><option>REPROVADO</option><option>ATENCAO</option><option>APROVADO</option><option>INFORMATIVO</option></select><select id="category"><option value="">Todas as categorias</option></select></div>
<div class="table-wrap"><table><thead><tr><th>Status</th><th>Categoria</th><th>Verificação</th><th>Detalhes / resultado encontrado</th></tr></thead><tbody id="rows"></tbody></table><div id="empty" class="empty" hidden>Nenhum resultado corresponde aos filtros.</div></div>
</section>
<div class="footer">Relatório gerado localmente pelo script de auditoria. “Atenção” indica necessidade de validação humana e não comprova, isoladamente, uma falha ou ameaça. A análise depende das regras e limitações descritas no arquivo LEIA-ME.</div>
</main>
<script id="audit-data" type="application/json">__DATA__</script>
<script>
var data=JSON.parse(document.getElementById('audit-data').textContent);
function countStatus(s){var n=0;for(var i=0;i<data.length;i++){if(data[i].Status===s)n++}return n}
var nA=countStatus('APROVADO'),nR=countStatus('REPROVADO'),nT=countStatus('ATENCAO'),nI=countStatus('INFORMATIVO'),den=nA+nR+nT;
document.getElementById('approved').textContent=nA;document.getElementById('failed').textContent=nR;document.getElementById('attention').textContent=nT;document.getElementById('informative').textContent=nI;
var pct=den?Math.round(nA/den*100):null;document.getElementById('score').textContent=pct===null?'N/A':pct+'%';document.getElementById('scorebar').style.width=(pct||0)+'%';
var catMap={},cats=[];for(var ci=0;ci<data.length;ci++){var catName=data[ci].Categoria;if(!catMap[catName]){catMap[catName]=1;cats.push(catName)}}cats.sort();var catSelect=document.getElementById('category');for(var si=0;si<cats.length;si++){var o=document.createElement('option');o.value=cats[si];o.textContent=cats[si];catSelect.appendChild(o)}
var catBox=document.getElementById('categories');for(var gi=0;gi<cats.length;gi++){var c=cats[gi],group=data.filter(function(x){return x.Categoria===c}),bad=group.filter(function(x){return x.Status==='REPROVADO'}).length,att=group.filter(function(x){return x.Status==='ATENCAO'}).length,el=document.createElement('div');el.className='category';var b=document.createElement('b');b.textContent=group.length+' verificações';var span=document.createElement('span');span.textContent=c+' · '+bad+' reprovado(s) · '+att+' atenção';el.appendChild(b);el.appendChild(span);catBox.appendChild(el)}
function render(){var q=document.getElementById('search').value.toLocaleLowerCase('pt-BR'),s=document.getElementById('status').value,c=document.getElementById('category').value;var filtered=data.filter(function(x){return (!s||x.Status===s)&&(!c||x.Categoria===c)&&[x.Item,x.Categoria,x.Detalhes].join(' ').toLocaleLowerCase('pt-BR').indexOf(q)!==-1});var body=document.getElementById('rows');while(body.firstChild){body.removeChild(body.firstChild)}for(var fi=0;fi<filtered.length;fi++){var x=filtered[fi],tr=document.createElement('tr'),values=[x.Status,x.Categoria,x.Item,x.Detalhes];for(var vi=0;vi<values.length;vi++){var v=values[vi],td=document.createElement('td');if(vi===0){var p=document.createElement('span');p.className='pill p-'+x.Status;p.textContent=x.Status==='ATENCAO'?'ATENÇÃO':x.Status;td.appendChild(p)}else{td.textContent=v||'—';if(vi===2)td.className='item';if(vi===3)td.className='details'}tr.appendChild(td)}body.appendChild(tr)}document.getElementById('empty').hidden=filtered.length!==0}
var filterIds=['search','status','category'];for(var Li=0;Li<filterIds.length;Li++){(function(id){document.getElementById(id).addEventListener(id==='search'?'input':'change',render)})(filterIds[Li])}render();
</script></body></html>
'@
$html = $html.Replace('__GENERATED__', $generated).Replace('__COMPUTER__', $computer).Replace('__USER__', $user).Replace('__OS__', $osCaption).Replace('__ADMIN__', $adminText).Replace('__DATA__', $json)
[System.IO.File]::WriteAllText($HtmlPath, $html, (New-Object System.Text.UTF8Encoding($false)))

# Copia local dos mesmos relatorios para a Area de Trabalho, preservando a estrutura por setor/maquina/data.
$DesktopReportDir = $null
try {
    $DesktopPath = [Environment]::GetFolderPath('Desktop')
    if (-not $DesktopPath) { throw 'Nao foi possivel localizar a pasta Area de Trabalho do usuario.' }
    $DesktopSectorRoot = Join-Path (Join-Path $DesktopPath 'Relatorios') $SafeSectorFolder
    $DesktopReportDir = Join-Path $DesktopSectorRoot $RunFolderName
    New-Item -Path $DesktopReportDir -ItemType Directory -Force | Out-Null
    Copy-Item -Path (Join-Path $ReportDir '*') -Destination $DesktopReportDir -Force -ErrorAction Stop
    Write-Host "Copia local na Area de Trabalho: $DesktopReportDir" -ForegroundColor Green
} catch {
    Write-Warning "Nao foi possivel salvar a copia na Area de Trabalho: $($_.Exception.Message)"
}

try { Set-Content -LiteralPath (Join-Path $env:TEMP 'FP_HARDWARE_AUDIT_PROGRESS.txt') -Value '100|Auditoria concluida' -Encoding UTF8 } catch {}
Write-Progress -Id 1 -Activity 'Auditoria de TI - Farma Ponte' -Completed
Write-Progress -Id 2 -Activity 'Auditoria de TI - Farma Ponte' -Completed
Write-Host "`nAUDITORIA CONCLUIDA." -ForegroundColor Green
Write-Host "HTML (relatorio principal): $HtmlPath" -ForegroundColor Cyan
Write-Host "CSV (dados para planilha): $CsvPath" -ForegroundColor Cyan
Write-Host "TXT (versao simples): $TxtPath" -ForegroundColor Cyan
Write-Host "JSON (dados estruturados para analise): $JsonPath" -ForegroundColor Cyan
if ($DesktopReportDir) { Write-Host "Copia na Area de Trabalho: $DesktopReportDir" -ForegroundColor Cyan }
Write-Host "`nAbra o arquivo HTML em qualquer navegador para visualizar o painel." -ForegroundColor Green
Write-Host "Observacao: itens ATENCAO precisam de validacao humana; deteccao por nome/caminho nao comprova atividade maliciosa." -ForegroundColor Yellow
