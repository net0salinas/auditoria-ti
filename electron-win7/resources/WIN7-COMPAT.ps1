# WIN7-COMPAT.ps1
# Compatibilidade nativa com Windows 7 + PowerShell 2.0.
# Nao exige WMF, .NET 4.x nem qualquer instalacao adicional.
#
# Os modulos NetTCPIP, Storage, PrintManagement, PnpDevice, LocalAccounts e
# CimCmdlets nao existem no Windows 7. As funcoes abaixo usam WMI, ADSI, COM e
# APIs do .NET 2.0/3.5 que ja fazem parte do Windows 7.
#
# Uso nos outros scripts:
#   $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
#   . (Join-Path $ScriptDir 'WIN7-COMPAT.ps1')

function Test-CommandExists {
    param([string]$Name)
    return [bool](Get-Command -Name $Name -ErrorAction SilentlyContinue)
}

# String.IsNullOrWhiteSpace so existe no .NET 4.0+, que nao acompanha o Windows 7.
function Test-StringIsNullOrWhiteSpace {
    param([string]$Value)
    if ($null -eq $Value) { return $true }
    return ([string]$Value).Trim().Length -eq 0
}

function New-CompatObject {
    param([hashtable]$Properties)
    return New-Object PSObject -Property $Properties
}

function ConvertTo-SidObject {
    param($Value)
    if (Test-StringIsNullOrWhiteSpace ([string]$Value)) { return $null }
    try {
        if ($Value -is [System.Security.Principal.SecurityIdentifier]) { return $Value }
        return New-Object System.Security.Principal.SecurityIdentifier ([string]$Value)
    } catch { return $null }
}

function ConvertTo-HtmlEncoded {
    param([string]$Value)
    if ($null -eq $Value) { return '' }
    $text = [string]$Value
    $text = $text.Replace('&', '&amp;')
    $text = $text.Replace('<', '&lt;')
    $text = $text.Replace('>', '&gt;')
    $text = $text.Replace('"', '&quot;')
    $text = $text.Replace("'", '&#39;')
    return $text
}

# ---------------------------------------------------------------------------
# JSON compativel com PowerShell 2.0 (o cmdlet ConvertTo-Json so existe no PS 3+)
# ---------------------------------------------------------------------------
function ConvertTo-JsonString {
    param([string]$Value)
    if ($null -eq $Value) { return '""' }
    $builder = New-Object System.Text.StringBuilder
    [void]$builder.Append('"')
    foreach ($character in $Value.ToCharArray()) {
        $code = [int][char]$character
        if ($character -eq '\') { [void]$builder.Append('\\') }
        elseif ($character -eq '"') { [void]$builder.Append('\"') }
        elseif ($character -eq "`r") { [void]$builder.Append('\r') }
        elseif ($character -eq "`n") { [void]$builder.Append('\n') }
        elseif ($character -eq "`t") { [void]$builder.Append('\t') }
        elseif ($code -lt 32) { [void]$builder.Append(('\u{0:x4}' -f $code)) }
        elseif ($character -eq '<') { [void]$builder.Append('\u003c') }
        elseif ($character -eq '>') { [void]$builder.Append('\u003e') }
        elseif ($character -eq '&') { [void]$builder.Append('\u0026') }
        else { [void]$builder.Append($character) }
    }
    [void]$builder.Append('"')
    return $builder.ToString()
}

function ConvertTo-JsonValue {
    param($Value, [int]$MaxDepth, [int]$Level)
    if ($null -eq $Value) { return 'null' }
    if ($Value -is [string] -or $Value -is [char]) { return ConvertTo-JsonString ([string]$Value) }
    if ($Value -is [bool]) { if ($Value) { return 'true' } else { return 'false' } }
    if ($Value -is [datetime]) { return ConvertTo-JsonString ($Value.ToString('yyyy-MM-ddTHH:mm:ssK')) }
    if ($Value -is [int] -or $Value -is [int16] -or $Value -is [int64] -or $Value -is [long] -or
        $Value -is [uint16] -or $Value -is [uint32] -or $Value -is [uint64] -or $Value -is [byte] -or $Value -is [sbyte] -or
        $Value -is [double] -or $Value -is [single] -or $Value -is [decimal]) {
        return [string]::Format([System.Globalization.CultureInfo]::InvariantCulture, '{0}', $Value)
    }
    if ($Value -is [System.Collections.IDictionary]) {
        $parts = @()
        foreach ($key in $Value.Keys) {
            $parts += ((ConvertTo-JsonString ([string]$key)) + ':' + (ConvertTo-JsonValue $Value[$key] $MaxDepth ($Level + 1)))
        }
        return '{' + ($parts -join ',') + '}'
    }
    if ($Value -is [System.Collections.IEnumerable]) {
        $parts = @()
        foreach ($item in $Value) {
            $parts += (ConvertTo-JsonValue $item $MaxDepth ($Level + 1))
        }
        return '[' + ($parts -join ',') + ']'
    }
    $properties = @($Value.PSObject.Properties | Where-Object { @('NoteProperty', 'Property') -contains [string]$_.MemberType })
    if ($properties.Count -gt 0) {
        $parts = @()
        foreach ($property in $properties) {
            $parts += ((ConvertTo-JsonString $property.Name) + ':' + (ConvertTo-JsonValue $property.Value $MaxDepth ($Level + 1)))
        }
        return '{' + ($parts -join ',') + '}'
    }
    return ConvertTo-JsonString ([string]$Value)
}

function ConvertTo-JsonCompat {
    [CmdletBinding()]
    param(
        [Parameter(ValueFromPipeline = $true)]
        $InputObject,
        [int]$Depth = 10
    )
    process {
        return ConvertTo-JsonValue $InputObject $Depth 0
    }
}

# ---------------------------------------------------------------------------
# Contas e grupos locais (substitui o modulo LocalAccounts, ausente no Win7)
# ---------------------------------------------------------------------------
function Get-LocalUserCompat {
    [CmdletBinding()]
    param([string]$Name, [string]$SID)
    $filter = "LocalAccount=True"
    if ($Name) { $filter += " AND Name='" + ($Name -replace "'", "''") + "'" }
    if ($SID)  { $filter += " AND SID='" + ($SID -replace "'", "''") + "'" }
    $users = @(Get-WmiObject -Class Win32_UserAccount -Filter $filter -ErrorAction SilentlyContinue)
    foreach ($u in $users) {
        $sidText = [string]$u.SID
        $sidObj = ConvertTo-SidObject $sidText
        $lastLogon = $null
        $passwordLastSet = $null
        $passwordExpires = $null
        $accountExpires = $null
        try {
            $adsi = [ADSI]("WinNT://" + $u.Domain + "/" + $u.Name + ",user")
            try { $lastLogon = $adsi.psbase.InvokeGet('LastLogin') } catch { }
            try {
                $age = [int]$adsi.psbase.InvokeGet('PasswordAge')
                if ($age -ge 0) { $passwordLastSet = (Get-Date).AddSeconds(-$age) }
            } catch { }
            try { if ([bool]$u.PasswordExpires) { $passwordExpires = $adsi.psbase.InvokeGet('PasswordExpirationDate') } } catch { }
            try { $accountExpires = $adsi.psbase.InvokeGet('AccountExpirationDate') } catch { }
        } catch { }
        New-CompatObject @{
            Name = $u.Name
            FullName = $u.FullName
            Description = $u.Description
            SID = $sidObj
            Enabled = (-not [bool]$u.Disabled)
            LastLogon = $lastLogon
            PasswordLastSet = $passwordLastSet
            PasswordExpires = $passwordExpires
            UserMayChangePassword = [bool]$u.PasswordChangeable
            PasswordRequired = [bool]$u.PasswordRequired
            AccountExpires = $accountExpires
            Domain = $u.Domain
            ObjectClass = 'User'
            PrincipalSource = 'Local'
            ADsPath = ("WinNT://" + $u.Domain + "/" + $u.Name + ",user")
        }
    }
}

function Get-LocalGroupCompat {
    [CmdletBinding()]
    param([string]$Name, [string]$SID)
    $filter = "LocalAccount=True"
    if ($Name) { $filter += " AND Name='" + ($Name -replace "'", "''") + "'" }
    if ($SID)  { $filter += " AND SID='" + ($SID -replace "'", "''") + "'" }
    $groups = @(Get-WmiObject -Class Win32_Group -Filter $filter -ErrorAction SilentlyContinue)
    foreach ($g in $groups) {
        New-CompatObject @{
            Name = $g.Name
            SID = (ConvertTo-SidObject ([string]$g.SID))
            Domain = $g.Domain
            ObjectClass = 'Group'
            PrincipalSource = 'Local'
            ADsPath = ("WinNT://" + $g.Domain + "/" + $g.Name + ",group")
        }
    }
}

function Resolve-LocalGroupAdspath {
    param($Group)
    if ($null -eq $Group) { return $null }
    if ($Group -is [string]) {
        if ($Group -match '^WinNT://') { return $Group }
        $found = $null
        if ($Group -match '^S-1-') { $found = Get-LocalGroupCompat -SID $Group | Select-Object -First 1 }
        else { $found = Get-LocalGroupCompat -Name $Group | Select-Object -First 1 }
        if ($found) { return $found.ADsPath }
        return $null
    }
    if ($Group.ADsPath) { return [string]$Group.ADsPath }
    if ($Group.SID) {
        $found = Get-LocalGroupCompat -SID ([string]$Group.SID.Value) | Select-Object -First 1
        if ($found) { return $found.ADsPath }
    }
    if ($Group.Name) {
        $found = Get-LocalGroupCompat -Name ([string]$Group.Name) | Select-Object -First 1
        if ($found) { return $found.ADsPath }
    }
    return $null
}

function Resolve-LocalMemberAdspath {
    param($Member)
    if ($null -eq $Member) { return $null }
    if ($Member -is [string]) {
        if ($Member -match '^WinNT://') { return $Member }
        $domain = $env:COMPUTERNAME
        $name = $Member
        if ($Member -match '^([^\\]+)\\(.+)$') { $domain = $matches[1]; $name = $matches[2] }
        return ("WinNT://" + $domain + "/" + $name + ",user")
    }
    if ($Member.ADsPath) { return [string]$Member.ADsPath }
    if ($Member.Domain -and $Member.Name) { return ("WinNT://" + $Member.Domain + "/" + $Member.Name + ",user") }
    if ($Member.Name) { return ("WinNT://" + $env:COMPUTERNAME + "/" + $Member.Name + ",user") }
    return $null
}

function Get-LocalGroupMemberCompat {
    [CmdletBinding()]
    param($Group)
    $path = Resolve-LocalGroupAdspath $Group
    if (-not $path) { throw "Grupo local nao encontrado: $Group" }
    $groupObj = [ADSI]$path
    $raw = @($groupObj.psbase.Invoke('Members')) | Where-Object { $null -ne $_ }
    foreach ($m in $raw) {
        $adsPath = $null
        $name = $null
        $class = $null
        $sidText = $null
        try { $adsPath = [string]$m.GetType().InvokeMember('ADsPath', 'GetProperty', $null, $m, $null) } catch { }
        try { $name = [string]$m.GetType().InvokeMember('Name', 'GetProperty', $null, $m, $null) } catch { }
        try { $class = [string]$m.GetType().InvokeMember('Class', 'GetProperty', $null, $m, $null) } catch { }
        try {
            $sidBytes = $m.GetType().InvokeMember('objectSid', 'GetProperty', $null, $m, $null)
            if ($sidBytes) {
                $sidObj = New-Object System.Security.Principal.SecurityIdentifier -ArgumentList @([byte[]]$sidBytes, [int]0)
                $sidText = $sidObj.Value
            }
        } catch { }
        if (-not $name -and $sidText) { $name = $sidText }
        $source = 'Local'
        if ($adsPath -match '^WinNT://([^/]+)/') {
            $domain = $matches[1]
            if ($domain -and $domain -ine $env:COMPUTERNAME -and $domain -ine 'BUILTIN') {
                $source = 'ActiveDirectory'
            }
        }
        New-CompatObject @{
            Name = $name
            SID = (ConvertTo-SidObject $sidText)
            ObjectClass = $class
            PrincipalSource = $source
            ADsPath = $adsPath
        }
    }
}

function Add-LocalGroupMemberCompat {
    [CmdletBinding()]
    param($Group, $Member)
    $groupPath = Resolve-LocalGroupAdspath $Group
    $memberPath = Resolve-LocalMemberAdspath $Member
    if (-not $groupPath) { throw "Grupo local nao encontrado: $Group" }
    if (-not $memberPath) { throw "Membro nao encontrado: $Member" }
    $groupObj = [ADSI]$groupPath
    $groupObj.Add($memberPath)
}

function Remove-LocalGroupMemberCompat {
    [CmdletBinding()]
    param($Group, $Member)
    $groupPath = Resolve-LocalGroupAdspath $Group
    $memberPath = Resolve-LocalMemberAdspath $Member
    if (-not $groupPath) { throw "Grupo local nao encontrado: $Group" }
    if (-not $memberPath) { throw "Membro nao encontrado: $Member" }
    $groupObj = [ADSI]$groupPath
    $groupObj.Remove($memberPath)
}

function Enable-LocalUserCompat {
    [CmdletBinding()]
    param([string]$Name)
    $userObj = [ADSI]("WinNT://" + $env:COMPUTERNAME + "/" + $Name + ",user")
    $userObj.psbase.InvokeSet('AccountDisabled', $false)
    $userObj.SetInfo()
}

function Set-LocalUserPasswordCompat {
    [CmdletBinding()]
    param([string]$Name, [string]$Password)
    $userObj = [ADSI]("WinNT://" + $env:COMPUTERNAME + "/" + $Name + ",user")
    $userObj.SetPassword($Password)
    $userObj.SetInfo()
}

# ---------------------------------------------------------------------------
# Rede (substitui NetTCPIP/DnsClient, ausentes no Win7)
# ---------------------------------------------------------------------------
function Convert-SubnetMaskToPrefix {
    param([string]$Mask)
    if (Test-StringIsNullOrWhiteSpace $Mask) { return 0 }
    if ($Mask -match '^\d{1,2}$') { return [int]$Mask }
    try {
        $bytes = [System.Net.IPAddress]::Parse($Mask).GetAddressBytes()
        $bits = 0
        foreach ($b in $bytes) {
            $n = [int]$b
            while ($n -gt 0) {
                $bits += ($n -band 1)
                $n = [int]([math]::Floor($n / 2))
            }
        }
        return $bits
    } catch { return 0 }
}

function Get-NetConfigurationCompat {
    $adapters = @(Get-WmiObject -Class Win32_NetworkAdapter -ErrorAction SilentlyContinue)
    $configs = @(Get-WmiObject -Class Win32_NetworkAdapterConfiguration -Filter "IPEnabled=True" -ErrorAction SilentlyContinue)
    foreach ($cfg in $configs) {
        $adapter = $adapters | Where-Object { $_.Index -eq $cfg.Index } | Select-Object -First 1
        $ips = @()
        if ($cfg.IPAddress) { $ips = @($cfg.IPAddress) }
        $masks = @()
        if ($cfg.IPSubnet) { $masks = @($cfg.IPSubnet) }
        $ipv4 = New-Object System.Collections.Generic.List[object]
        for ($i = 0; $i -lt $ips.Count; $i++) {
            $candidate = [string]$ips[$i]
            if ($candidate -match '^\d{1,3}(\.\d{1,3}){3}$') {
                $prefix = 0
                if ($masks.Count -gt $i) { $prefix = Convert-SubnetMaskToPrefix ([string]$masks[$i]) }
                $ipv4.Add((New-CompatObject @{ IPAddress = $candidate; PrefixLength = $prefix })) | Out-Null
            }
        }
        $gateways = New-Object System.Collections.Generic.List[object]
        if ($cfg.DefaultIPGateway) {
            foreach ($gw in @($cfg.DefaultIPGateway)) {
                if ($gw) { $gateways.Add((New-CompatObject @{ NextHop = [string]$gw })) | Out-Null }
            }
        }
        $dns = @($cfg.DNSServerSearchOrder | Where-Object { $_ })
        $alias = $cfg.Description
        if ($adapter -and $adapter.NetConnectionID) { $alias = $adapter.NetConnectionID }
        $status = 'Down'
        if ($adapter) {
            if ([int]$adapter.NetConnectionStatus -eq 2) { $status = 'Up' }
            elseif ([int]$adapter.NetConnectionStatus -eq 7) { $status = 'Media disconnected' }
        } else {
            $status = 'Up'
        }
        New-CompatObject @{
            InterfaceIndex = $cfg.Index
            InterfaceAlias = $alias
            Description = $cfg.Description
            Status = $status
            IPv4Address = $ipv4.ToArray()
            IPv4DefaultGateway = $gateways.ToArray()
            DnsServerAddresses = $dns
            DhcpEnabled = $(if ($cfg.DHCPEnabled) { 'Enabled' } else { 'Disabled' })
            MacAddress = $cfg.MACAddress
        }
    }
}

function Get-NetAdapterCompat {
    $configs = @(Get-NetConfigurationCompat)
    $adapters = @(Get-WmiObject -Class Win32_NetworkAdapter -ErrorAction SilentlyContinue | Where-Object { $_.PhysicalAdapter -or $_.NetConnectionID })
    foreach ($a in $adapters) {
        $cfg = $configs | Where-Object { $_.InterfaceIndex -eq $a.Index } | Select-Object -First 1
        $ipv4 = @()
        if ($cfg) { $ipv4 = @($cfg.IPv4Address | ForEach-Object { $_.IPAddress }) }
        $status = switch ([int]$a.NetConnectionStatus) {
            2 { 'Up' }
            0 { 'Disconnected' }
            7 { 'Media disconnected' }
            default { 'Status ' + $a.NetConnectionStatus }
        }
        $speed = 'Nao identificado'
        if ($a.Speed -and [double]$a.Speed -gt 0) { $speed = [string]([math]::Round([double]$a.Speed / 1000000, 0)) + ' Mbps' }
        New-CompatObject @{
            Name = $(if ($a.NetConnectionID) { $a.NetConnectionID } else { $a.Name })
            Status = $status
            MacAddress = $a.MACAddress
            LinkSpeed = $speed
            IPv4 = ($ipv4 -join ', ')
        }
    }
}

function Get-NetRouteCompat {
    @(Get-WmiObject -Class Win32_IP4RouteTable -ErrorAction SilentlyContinue) | ForEach-Object {
        New-CompatObject @{
            Destination = [string]$_.Destination
            Mask = [string]$_.Mask
            NextHop = [string]$_.NextHop
            Metric1 = $_.Metric1
            InterfaceIndex = $_.InterfaceIndex
        }
    }
}

function Get-NetFirewallProfileCompat {
    $profiles = @(
        (New-CompatObject @{ Id = 1; Name = 'Domain' }),
        (New-CompatObject @{ Id = 2; Name = 'Private' }),
        (New-CompatObject @{ Id = 4; Name = 'Public' })
    )
    $firewall = $null
    try { $firewall = New-Object -ComObject HNetCfg.FwPolicy2 } catch { }
    if ($firewall) {
        foreach ($p in $profiles) {
            $enabled = $null
            $inbound = $null
            $outbound = $null
            try { $enabled = $firewall.GetType().InvokeMember('FirewallEnabled', 'GetProperty', $null, $firewall, @($p.Id)) } catch { }
            try { $inbound = $firewall.GetType().InvokeMember('DefaultInboundAction', 'GetProperty', $null, $firewall, @($p.Id)) } catch { }
            try { $outbound = $firewall.GetType().InvokeMember('DefaultOutboundAction', 'GetProperty', $null, $firewall, @($p.Id)) } catch { }
            $inText = if ($null -eq $inbound) { 'Nao identificado' } else { switch ([int]$inbound) { 1 { 'Allow' } 0 { 'Block' } default { 'Valor ' + $inbound } } }
            $outText = if ($null -eq $outbound) { 'Nao identificado' } else { switch ([int]$outbound) { 1 { 'Allow' } 0 { 'Block' } default { 'Valor ' + $outbound } } }
            New-CompatObject @{
                Name = $p.Name
                Enabled = [bool]$enabled
                DefaultInboundAction = $inText
                DefaultOutboundAction = $outText
            }
        }
        return
    }
    $raw = (& netsh.exe advfirewall show allprofiles 2>&1 | Out-String).Trim()
    New-CompatObject @{
        Name = 'Todos os perfis'
        Enabled = 'Consultar saida'
        DefaultInboundAction = $raw
        DefaultOutboundAction = ''
    }
}

# ---------------------------------------------------------------------------
# Antivirus, discos, perifericos e impressoras
# ---------------------------------------------------------------------------
function Get-MpComputerStatusCompat {
    if (Test-CommandExists 'Get-MpComputerStatus') {
        try { return Get-MpComputerStatus -ErrorAction Stop } catch { }
    }
    $svc = Get-Service -Name WinDefend -ErrorAction SilentlyContinue
    if (-not $svc) { return $null }
    $running = [bool]($svc.Status -eq 'Running')
    New-CompatObject @{
        RealTimeProtectionEnabled = $running
        AntispywareEnabled = $running
        AntivirusSignatureLastUpdated = $null
        AMRunningMode = $svc.Status
    }
}

function Get-PhysicalDiskCompat {
    $disks = @(Get-WmiObject -Class Win32_DiskDrive -ErrorAction SilentlyContinue)
    foreach ($d in $disks) {
        $predict = $null
        try {
            $smartAll = @(Get-WmiObject -Namespace 'root\wmi' -Class MSStorageDriver_FailurePredictStatus -ErrorAction SilentlyContinue)
            $smart = $smartAll | Where-Object { $_.InstanceName -and $d.PNPDeviceID -and ($_.InstanceName -like ('*' + $d.PNPDeviceID + '*')) } | Select-Object -First 1
            if (-not $smart) { $smart = $smartAll | Select-Object -First 1 }
            if ($smart) { if ($smart.PredictFailure) { $predict = 'Falha prevista' } else { $predict = 'Sem falha prevista' } }
        } catch { }
        New-CompatObject @{
            FriendlyName = $d.Model
            HealthStatus = $d.Status
            OperationalStatus = $d.Status
            MediaType = $d.MediaType
            Size = $d.Size
            InterfaceType = $d.InterfaceType
            PredictFailure = $predict
        }
    }
}

function Get-PnpDeviceCompat {
    param([string[]]$Class)
    $devices = @(Get-WmiObject -Class Win32_PnPEntity -ErrorAction SilentlyContinue | Where-Object { $_.Present -ne $false })
    foreach ($d in $devices) {
        $cls = [string]$d.PNPClass
        if ($Class -and ($Class -notcontains $cls)) { continue }
        $status = 'OK'
        if ($d.ConfigManagerErrorCode -and [int]$d.ConfigManagerErrorCode -ne 0) { $status = 'Erro ' + $d.ConfigManagerErrorCode }
        New-CompatObject @{
            Class = $cls
            FriendlyName = $d.Name
            Status = $status
            DeviceID = $d.DeviceID
        }
    }
}

function Get-PrinterCompat {
    @(Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue) | ForEach-Object {
        New-CompatObject @{
            Name = $_.Name
            DriverName = $_.DriverName
            PortName = $_.PortName
            PrinterStatus = $_.PrinterStatus
            WorkOffline = $_.WorkOffline
        }
    }
}

# ---------------------------------------------------------------------------
# Conectividade e integridade
# ---------------------------------------------------------------------------
function Test-NetConnectionCompat {
    param([string]$ComputerName, [int]$Port)
    if ($Port -gt 0) {
        $client = New-Object System.Net.Sockets.TcpClient
        try {
            $async = $client.BeginConnect($ComputerName, $Port, $null, $null)
            $ok = $async.AsyncWaitHandle.WaitOne(3000, $false)
            if ($ok) { $client.EndConnect($async) }
            return [bool]($ok -and $client.Connected)
        } catch { return $false } finally { $client.Close() }
    }
    # Test-Connection -Quiet so existe no PowerShell 3+. No Windows 7 usamos WMI.
    if (Test-CommandExists 'Test-Connection') {
        try {
            $pings = @(Test-Connection -ComputerName $ComputerName -Count 2 -ErrorAction SilentlyContinue)
            return [bool]($pings.Count -gt 0)
        } catch { }
    }
    try {
        $status = Get-WmiObject -Class Win32_PingStatus -Filter ("Address='" + ($ComputerName -replace "'", "''") + "'") -ErrorAction SilentlyContinue
        return [bool]($status -and [int]$status.StatusCode -eq 0)
    } catch { return $false }
}

function Resolve-DnsNameCompat {
    param([string]$Name)
    try {
        return @([System.Net.Dns]::GetHostAddresses($Name) | Where-Object { $_.AddressFamily -eq 'InterNetwork' } | ForEach-Object { $_.IPAddressToString })
    } catch { return @() }
}

function Get-IntegrityHealthCompat {
    $version = [Environment]::OSVersion.Version
    if ($version.Major -gt 6 -or ($version.Major -eq 6 -and $version.Minor -ge 2)) {
        $output = (& dism.exe /Online /Cleanup-Image /CheckHealth 2>&1 | Out-String).Trim()
        return (New-CompatObject @{
            Tool = 'DISM CheckHealth'
            Output = $output
            Note = 'Consulta de integridade; nenhum reparo foi executado.'
        })
    }
    $output = (& sfc.exe /verifyonly 2>&1 | Out-String).Trim()
    return (New-CompatObject @{
        Tool = 'SFC /verifyonly'
        Output = $output
        Note = 'No Windows 7 o DISM nao oferece CheckHealth online; foi executado SFC /verifyonly. Nenhum reparo foi executado. A verificacao pode levar alguns minutos.'
    })
}

# ---------------------------------------------------------------------------
# Canal seguro com o dominio
# ---------------------------------------------------------------------------
function Get-ComputerDomainCompat {
    try {
        $cs = Get-WmiObject -Class Win32_ComputerSystem -ErrorAction Stop
        if ($cs.PartOfDomain) { return [string]$cs.Domain }
    } catch { }
    if ($env:USERDNSDOMAIN) { return $env:USERDNSDOMAIN }
    return $null
}

function Test-ComputerSecureChannelCompat {
    [CmdletBinding()]
    param([string]$Server)
    if (Test-CommandExists 'Test-ComputerSecureChannel') {
        try {
            if ($Server) { return [bool](Test-ComputerSecureChannel -Server $Server -ErrorAction Stop) }
            return [bool](Test-ComputerSecureChannel -ErrorAction Stop)
        } catch { return $false }
    }
    $domain = Get-ComputerDomainCompat
    if (-not $domain -or -not (Test-CommandExists 'nltest.exe')) { return $null }
    $null = & nltest.exe "/sc_verify:$domain" 2>&1
    return ($LASTEXITCODE -eq 0)
}

function Repair-ComputerSecureChannelCompat {
    [CmdletBinding()]
    param($Credential, [string]$Server)
    $errors = New-Object System.Collections.Generic.List[string]
    $common = @{}
    if ($Server) { $common['Server'] = $Server }
    if ($Credential) { $common['Credential'] = $Credential }
    if (Test-CommandExists 'Test-ComputerSecureChannel') {
        try {
            $result = Test-ComputerSecureChannel -Repair @common -ErrorAction Stop
            if ($result -and (Test-ComputerSecureChannel -ErrorAction SilentlyContinue)) {
                return (New-CompatObject @{ Ok = $true; Error = '' })
            }
        } catch { $errors.Add($_.Exception.Message) }
    }
    if (Test-CommandExists 'Reset-ComputerMachinePassword') {
        try {
            Reset-ComputerMachinePassword @common -ErrorAction Stop
            if (Test-ComputerSecureChannelCompat -Server $Server) {
                return (New-CompatObject @{ Ok = $true; Error = '' })
            }
        } catch { $errors.Add($_.Exception.Message) }
    }
    $domain = Get-ComputerDomainCompat
    if ($domain -and (Test-CommandExists 'nltest.exe')) {
        try {
            $null = & nltest.exe "/sc_reset:$domain" 2>&1
            if ($LASTEXITCODE -eq 0 -and (Test-ComputerSecureChannelCompat -Server $Server)) {
                return (New-CompatObject @{ Ok = $true; Error = '' })
            }
        } catch { $errors.Add($_.Exception.Message) }
    }
    return (New-CompatObject @{ Ok = $false; Error = ($errors -join ' | ') })
}
