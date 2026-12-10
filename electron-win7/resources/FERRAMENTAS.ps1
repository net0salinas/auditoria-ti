#requires -Version 2.0
# FERRAMENTAS.ps1
# Diagnosticos locais, somente leitura, usados pelas ferramentas do aplicativo.
# Compatível com Windows 7 + Windows PowerShell 2.0 nativo (sem WMF, sem CIM,
# sem os modulos LocalAccounts/NetTCPIP/Storage/PrintManagement/PnpDevice).
#
# Uso:
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File FERRAMENTAS.ps1 -Key antivirus
#
# A saida e um unico objeto JSON: { "items": [ { "label": "...", "value": "..." } ], "note": "..." }

param([string]$Key = '')

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }
. (Join-Path $ScriptDir 'WIN7-COMPAT.ps1')

$ErrorActionPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding -ArgumentList $false } catch { }
try { $OutputEncoding = New-Object System.Text.UTF8Encoding -ArgumentList $false } catch { }

$items = New-Object System.Collections.Generic.List[object]
$note = 'Consulta local somente leitura. Os dados não são adicionados aos relatórios oficiais.'

function Add-ToolItem {
    param([string]$Label, $Value)
    if ($null -eq $Value -or (Test-StringIsNullOrWhiteSpace ([string]$Value))) { $Value = 'Não identificado' }
    $script:items.Add((New-CompatObject @{ label = $Label; value = [string]$Value })) | Out-Null
}

function Add-EventItem {
    param($Event, [string]$FallbackLevel)
    $level = $FallbackLevel
    if ($Event.LevelDisplayName) { $level = [string]$Event.LevelDisplayName }
    elseif ($Event.EntryType) { $level = [string]$Event.EntryType }
    $when = $Event.TimeCreated
    if (-not $when) { $when = $Event.TimeGenerated }
    $whenText = ''
    if ($when) { $whenText = ([datetime]$when).ToString('dd/MM/yyyy HH:mm') }
    $source = [string]$Event.ProviderName
    if (-not $source) { $source = [string]$Event.Source }
    $id = $Event.Id
    if (-not $id) { $id = $Event.EventID }
    $message = [string]$Event.Message
    $message = $message -replace '\s+', ' '
    if ($message.Length -gt 220) { $message = $message.Substring(0, 220) }
    Add-ToolItem ('Evento ' + [string]$id + ' (' + $level + ')') ($whenText + ' - ' + $source + ': ' + $message)
}

switch ($Key) {
    'antivirus' {
        $d = Get-MpComputerStatusCompat
        if ($d) {
            Add-ToolItem 'Windows Defender instalado/gerenciável' ([bool]$d)
            Add-ToolItem 'Proteção em tempo real' $d.RealTimeProtectionEnabled
            Add-ToolItem 'Antispyware ativo' $d.AntispywareEnabled
            Add-ToolItem 'Assinaturas atualizadas' $d.AntivirusSignatureLastUpdated
            Add-ToolItem 'Modo do Defender' $d.AMRunningMode
        } else {
            Add-ToolItem 'Windows Defender' 'Não foi possível consultar (pode estar em modo passivo ou indisponível)'
        }
        try {
            $av = @(Get-WmiObject -Namespace 'root\SecurityCenter2' -Class AntiVirusProduct -ErrorAction SilentlyContinue)
            foreach ($a in $av) {
                Add-ToolItem 'Antivírus registrado no Windows' ([string]$a.displayName + '; estado bruto=' + [string]$a.productState)
            }
        } catch { }
        $bd = @(Get-WmiObject Win32_Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'Bitdefender|vsserv|bd' -or $_.DisplayName -match 'Bitdefender' })
        Add-ToolItem 'Serviços Bitdefender encontrados' (($bd | ForEach-Object { $_.DisplayName + ' [' + $_.State + ']' }) -join '; ')
        Add-ToolItem 'Serviços BEST em execução' (@($bd | Where-Object { $_.State -eq 'Running' }).Count)
        Add-ToolItem 'Comunicação GravityZone' 'Não confirmada localmente; requer telemetria/console GravityZone ou API autorizada'
    }
    'firewall' {
        Get-NetFirewallProfileCompat | ForEach-Object {
            Add-ToolItem ('Firewall ' + $_.Name) ('Habilitado=' + $_.Enabled + '; padrão entrada=' + $_.DefaultInboundAction + '; saída=' + $_.DefaultOutboundAction)
        }
    }
    'users' {
        Get-LocalUserCompat | ForEach-Object {
            Add-ToolItem ('Conta local: ' + $_.Name) ('Ativa=' + $_.Enabled + '; último logon=' + $_.LastLogon)
        }
        try {
            $adminGroup = Get-LocalGroupCompat -SID 'S-1-5-32-544' | Select-Object -First 1
            Get-LocalGroupMemberCompat -Group $adminGroup | ForEach-Object {
                Add-ToolItem 'Membro de Administradores' ($_.Name + ' (' + $_.ObjectClass + ')')
            }
        } catch {
            Add-ToolItem 'Grupo Administradores' 'Não foi possível enumerar'
        }
    }
    'policies' {
        $u = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
        Add-ToolItem 'UAC habilitado' ($u.EnableLUA -eq 1)
        Add-ToolItem 'Exigir CTRL+ALT+DEL' ($u.DontDisplayLastUserName)
        $p = & net.exe accounts 2>&1
        $lines = @($p | Select-String -Pattern 'Comprimento|Hist.rico|Tempo|Bloqueio|Minimum|Password history|Maximum|Lockout')
        Add-ToolItem 'Política de senha' (($lines | ForEach-Object { $_.Line.Trim() }) -join '; ')
        $scr = Get-ItemProperty 'HKCU:\Control Panel\Desktop'
        Add-ToolItem 'Protetor de tela' $scr.ScreenSaveActive
        Add-ToolItem 'Bloqueio por inatividade (segundos)' $scr.ScreenSaveTimeOut
    }
    'disks' {
        Get-WmiObject Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
            if ($_.Size -gt 0) {
                Add-ToolItem ('Unidade ' + $_.DeviceID) ('Livre ' + [math]::Round($_.FreeSpace/1GB,1) + ' GB de ' + [math]::Round($_.Size/1GB,1) + ' GB (' + [math]::Round(100*$_.FreeSpace/$_.Size,1) + '% livre)')
            }
        }
        Get-PhysicalDiskCompat | ForEach-Object {
            Add-ToolItem ('Disco físico ' + $_.FriendlyName) ('Saúde=' + $_.HealthStatus + '; operacional=' + $_.OperationalStatus + '; tipo=' + $_.MediaType)
        }
    }
    'performance' {
        $cpu = (Get-WmiObject Win32_Processor | Measure-Object LoadPercentage -Average).Average
        Add-ToolItem 'Uso atual de CPU (%)' $cpu
        $os = Get-WmiObject Win32_OperatingSystem
        if ($os) {
            Add-ToolItem 'Memória física usada (GB)' ([math]::Round(($os.TotalVisibleMemorySize - $os.FreePhysicalMemory)/1MB,2))
            Add-ToolItem 'Memória física total (GB)' ([math]::Round($os.TotalVisibleMemorySize/1MB,2))
        }
        Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 | ForEach-Object {
            Add-ToolItem ('Processo: ' + $_.ProcessName) ('RAM ' + [math]::Round($_.WorkingSet64/1MB,1) + ' MB')
        }
    }
    'inventory' {
        $c = Get-WmiObject Win32_ComputerSystem
        Add-ToolItem 'Fabricante/modelo' ($c.Manufacturer + ' ' + $c.Model)
        $proc = Get-WmiObject Win32_Processor | Select-Object -First 1
        Add-ToolItem 'Processador' $proc.Name
        Add-ToolItem 'Memória RAM (GB)' ([math]::Round($c.TotalPhysicalMemory/1GB,2))
        $b = Get-WmiObject Win32_BIOS
        Add-ToolItem 'BIOS' ($b.SMBIOSBIOSVersion + '; serial=' + $b.SerialNumber)
        $mb = Get-WmiObject Win32_BaseBoard | Select-Object -First 1
        Add-ToolItem 'Placa-mãe' ($mb.Manufacturer + ' ' + $mb.Product)
    }
    'peripherals' {
        Get-WmiObject Win32_DesktopMonitor | ForEach-Object {
            Add-ToolItem 'Monitor' ($_.Name + '; resolução=' + $_.ScreenWidth + 'x' + $_.ScreenHeight)
        }
        Get-PnpDeviceCompat -Class @('Printer','Image','Monitor','USB') | Select-Object -First 60 | ForEach-Object {
            Add-ToolItem ('Dispositivo ' + $_.Class) ($_.FriendlyName + '; ' + $_.Status)
        }
    }
    'connectivity' {
        $g = Get-NetRouteCompat | Where-Object { $_.Destination -eq '0.0.0.0' -and $_.Mask -eq '0.0.0.0' } | Sort-Object Metric1 | Select-Object -First 1
        if ($g) {
            Add-ToolItem 'Gateway padrão' $g.NextHop
            Add-ToolItem 'Teste do gateway' (Test-NetConnectionCompat -ComputerName $g.NextHop)
        } else {
            Add-ToolItem 'Gateway padrão' 'Não identificado'
        }
        $dns = @(Resolve-DnsNameCompat 'microsoft.com')
        Add-ToolItem 'Resolução DNS microsoft.com' (($dns | Select-Object -First 1))
        Add-ToolItem 'Conectividade HTTPS externa' (Test-NetConnectionCompat -ComputerName 'www.microsoft.com' -Port 443)
    }
    'adapters' {
        Get-NetAdapterCompat | ForEach-Object {
            Add-ToolItem ('Adaptador ' + $_.Name) ('Status=' + $_.Status + '; MAC=' + $_.MacAddress + '; velocidade=' + $_.LinkSpeed + '; IPv4=' + $_.IPv4)
        }
    }
    'printers' {
        Get-PrinterCompat | ForEach-Object {
            Add-ToolItem 'Impressora' ($_.Name + '; driver=' + $_.DriverName + '; porta=' + $_.PortName + '; estado=' + $_.PrinterStatus)
        }
        $sp = Get-WmiObject Win32_Service -Filter "Name='Spooler'"
        if ($sp) { Add-ToolItem 'Serviço Spooler' ($sp.State + '; inicialização=' + $sp.StartMode) }
    }
    'updates' {
        Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 12 | ForEach-Object {
            Add-ToolItem ('Atualização ' + $_.HotFixID) ($_.Description + '; instalada em ' + $_.InstalledOn)
        }
        Add-ToolItem 'Observação' 'O histórico listado não garante que não existam atualizações pendentes.'
    }
    'integrity' {
        $r = Get-IntegrityHealthCompat
        Add-ToolItem $r.Tool $r.Output
        Add-ToolItem 'Observação' $r.Note
    }
    'startup' {
        Get-WmiObject Win32_StartupCommand | Select-Object -First 60 | ForEach-Object {
            Add-ToolItem ('Inicialização: ' + $_.Name) ($_.Command + '; localização=' + $_.Location + '; usuário=' + $_.User)
        }
    }
    'events' {
        $found = $false
        try {
            $events = @(Get-WinEvent -FilterHashtable @{LogName='System'; Level=1,2; StartTime=(Get-Date).AddDays(-7)} -MaxEvents 30 -ErrorAction Stop)
            if ($events.Count -gt 0) {
                $found = $true
                foreach ($e in $events) { Add-EventItem $e 'Erro' }
            }
        } catch { }
        if (-not $found) {
            try {
                $events = @(Get-EventLog -LogName System -EntryType Error,Warning -Newest 30 -ErrorAction Stop)
                foreach ($e in $events) { Add-EventItem $e 'Erro' }
            } catch {
                Add-ToolItem 'Eventos do sistema' 'Não foi possível consultar o log de eventos.'
            }
        }
    }
    'software' {
        $paths = @('HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*', 'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*')
        Get-ItemProperty $paths -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName } | Sort-Object DisplayName | Select-Object -First 100 | ForEach-Object {
            Add-ToolItem $_.DisplayName ($_.DisplayVersion + '; ' + $_.Publisher)
        }
    }
    'services' {
        Get-WmiObject Win32_Service | Where-Object { $_.Name -match 'wuauserv|BITS|WinDefend|MpsSvc|EventLog|Dnscache|LanmanWorkstation|Spooler|BD|EP|VSS' } | ForEach-Object {
            Add-ToolItem ('Serviço ' + $_.DisplayName) ($_.State + '; inicialização=' + $_.StartMode)
        }
    }
    default {
        Add-ToolItem 'Ferramenta' 'Chave de diagnóstico não reconhecida.'
    }
}

if ($items.Count -eq 0) {
    Add-ToolItem 'Resultado' 'Nenhum item retornado ou consulta não disponível nesta edição do Windows.'
}

$result = New-CompatObject @{ items = $items.ToArray(); note = $note }
$json = ConvertTo-JsonCompat -InputObject $result -Depth 5
[Console]::Out.Write($json)
[Console]::Out.Flush()
