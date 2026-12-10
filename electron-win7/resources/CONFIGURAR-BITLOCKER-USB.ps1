# Configura explicitamente como DESABILITADAS as oito politicas de
# BitLocker > Unidades de Dados Removiveis no GPO local.
# Atualiza o Registro, o Registry.pol e o gpt.ini do GPO local para que o
# GPEDIT reflita o estado "Desabilitado" e o motor de politicas aplique a mudanca.
# Executado pelo FP-TI-HARDWARE com o token administrativo atual.
#
# Parametros:
#   -ResultFile  Arquivo onde o resultado ("OK|mensagem" ou "ERRO|mensagem") e gravado
#                para o aplicativo exibir o motivo real de qualquer falha.
#   -NoRestart   Grava e valida tudo, mas nao reinicia (uso em teste).
param(
    [string]$ResultFile = '',
    [switch]$NoRestart
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $ScriptDir) { $ScriptDir = (Get-Location).Path }
. (Join-Path $ScriptDir 'WIN7-COMPAT.ps1')

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Write-Result([string]$Status, [string]$Message) {
    if (-not $ResultFile) { return }
    try { Set-Content -LiteralPath $ResultFile -Value ($Status + '|' + $Message) -Encoding UTF8 -Force } catch { }
}

function Write-Step([string]$Text) { Write-Host ('[FP-TI] ' + $Text) }

# ---------------------------------------------------------------------------
# Leitura / escrita do Registry.pol
# Formato de cada entrada (UTF-16LE):  [chave\0 ; valor\0 ; tipo(4) ; tamanho(4) ; dados]
# ---------------------------------------------------------------------------
function Read-PolString([System.IO.BinaryReader]$Reader) {
    $builder = New-Object System.Text.StringBuilder
    while (($Reader.BaseStream.Position + 1) -lt $Reader.BaseStream.Length) {
        $code = $Reader.ReadUInt16()
        if ($code -eq 0) { return $builder.ToString() }   # terminador nulo
        [void]$builder.Append([char]$code)
    }
    throw 'Formato Registry.pol invalido (texto incompleto).'
}

# Le o Registry.pol existente. Tambem aceita o formato defeituoso gerado pela
# versao anterior do aplicativo (sem o ";" entre o nome do valor e o tipo), para
# nao perder as demais politicas ja gravadas.
function Read-ExistingPolEntries([string]$Path) {
    $entries = @{}
    if (-not (Test-Path -LiteralPath $Path)) { return $entries }
    $bytes = [System.IO.File]::ReadAllBytes($Path)
    if ($bytes.Length -eq 0) { return $entries }
    if ($bytes.Length -lt 8 -or $bytes[0] -ne 0x50 -or $bytes[1] -ne 0x52 -or $bytes[2] -ne 0x65 -or $bytes[3] -ne 0x67) {
        throw "O arquivo Registry.pol existente possui cabecalho invalido: $Path"
    }
    $stream = New-Object System.IO.MemoryStream(, $bytes)
    $reader = New-Object System.IO.BinaryReader($stream)
    try {
        $stream.Position = 8
        while (($stream.Position + 1) -lt $stream.Length) {
            if ($reader.ReadUInt16() -ne 0x005B) { throw 'Registry.pol malformado (inicio de entrada).' }
            $key = Read-PolString $reader
            if ($reader.ReadUInt16() -ne 0x003B) { throw 'Registry.pol malformado (separador da chave).' }
            $name = Read-PolString $reader
            $peek = $reader.ReadUInt16()
            if ($peek -ne 0x003B) { $stream.Position = $stream.Position - 2 }   # formato legado sem ";"
            $type = $reader.ReadUInt32()
            if ($reader.ReadUInt16() -ne 0x003B) { throw 'Registry.pol malformado (separador do tipo).' }
            $size = $reader.ReadUInt32()
            if ($reader.ReadUInt16() -ne 0x003B) { throw 'Registry.pol malformado (separador do tamanho).' }
            if ($size -gt ($stream.Length - $stream.Position - 2)) { throw 'Registry.pol malformado (dados incompletos).' }
            $data = $reader.ReadBytes([int]$size)
            if ($reader.ReadUInt16() -ne 0x005D) { throw 'Registry.pol malformado (fim de entrada).' }
            $id = ($key.ToLowerInvariant() + '|' + $name.ToLowerInvariant())
            $entries[$id] = (New-CompatObject @{ Key = $key; Name = $name; Type = $type; Data = $data })
        }
    } finally { $reader.Dispose(); $stream.Dispose() }
    return $entries
}

function New-PolEntryBytes($Entry) {
    $ms = New-Object System.IO.MemoryStream
    $bw = New-Object System.IO.BinaryWriter($ms)
    $enc = [System.Text.Encoding]::Unicode
    try {
        $bw.Write([UInt16]0x005B)                                   # [
        $bw.Write($enc.GetBytes([string]$Entry.Key));  $bw.Write([UInt16]0)
        $bw.Write([UInt16]0x003B)                                   # ;
        $bw.Write($enc.GetBytes([string]$Entry.Name)); $bw.Write([UInt16]0)
        $bw.Write([UInt16]0x003B)                                   # ;  (faltava na versao anterior)
        $bw.Write([UInt32]$Entry.Type)
        $bw.Write([UInt16]0x003B)                                   # ;
        $bw.Write([UInt32]$Entry.Data.Length)
        $bw.Write([UInt16]0x003B)                                   # ;
        $bw.Write([byte[]]$Entry.Data)
        $bw.Write([UInt16]0x005D)                                   # ]
        $bw.Flush()
        return , $ms.ToArray()
    } finally { $bw.Dispose(); $ms.Dispose() }
}

# Grava um arquivo mesmo que tenha atributos Oculto/Sistema/Somente leitura.
function Write-ProtectedFile([string]$Path, [byte[]]$Bytes) {
    $directory = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $directory)) { New-Item -Path $directory -ItemType Directory -Force | Out-Null }
    $attributes = $null
    if (Test-Path -LiteralPath $Path) {
        $attributes = [System.IO.File]::GetAttributes($Path)
        [System.IO.File]::SetAttributes($Path, [System.IO.FileAttributes]::Normal)
    }
    try { [System.IO.File]::WriteAllBytes($Path, $Bytes) }
    finally { if ($null -ne $attributes) { try { [System.IO.File]::SetAttributes($Path, $attributes) } catch { } } }
}

function Save-RegistryPol([string]$Path, $Entries) {
    $ms = New-Object System.IO.MemoryStream
    try {
        $header = [byte[]](0x50, 0x52, 0x65, 0x67, 0x01, 0x00, 0x00, 0x00)   # "PReg" + versao 1
        $ms.Write($header, 0, $header.Length)
        foreach ($entry in $Entries.Values) {
            $chunk = [byte[]](New-PolEntryBytes $entry)
            $ms.Write($chunk, 0, $chunk.Length)
        }
        Write-ProtectedFile $Path $ms.ToArray()
    } finally { $ms.Dispose() }
}

# Garante que o gpt.ini do GPO local liste a extensao de Politicas Administrativas
# (Registry) e incrementa a versao da maquina, como o proprio gpedit faz.
function Update-GptIni([string]$Path) {
    $extensions = '[{35378EAC-683F-11D2-A89A-00C04FBBCFA2}{D02B1F72-3407-48AE-BA88-E8213C6761F1}]'
    $lines = New-Object System.Collections.Generic.List[string]
    if (Test-Path -LiteralPath $Path) {
        foreach ($l in [System.IO.File]::ReadAllLines($Path)) { [void]$lines.Add($l) }
    }
    $generalIndex = -1; $extIndex = -1; $verIndex = -1
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $t = $lines[$i].Trim()
        if ($t -ieq '[General]') { $generalIndex = $i }
        elseif ($t -match '^(?i)gPCMachineExtensionNames\s*=') { $extIndex = $i }
        elseif ($t -match '^(?i)Version\s*=') { $verIndex = $i }
    }
    if ($generalIndex -lt 0) {
        $lines.Insert(0, '[General]')
        $generalIndex = 0
        if ($extIndex -ge 0) { $extIndex++ }
        if ($verIndex -ge 0) { $verIndex++ }
    }
    if ($extIndex -ge 0) {
        if ($lines[$extIndex] -notmatch '35378EAC-683F-11D2-A89A-00C04FBBCFA2') {
            $current = ($lines[$extIndex] -split '=', 2)[1].Trim()
            $lines[$extIndex] = 'gPCMachineExtensionNames=' + $extensions + $current
        }
    } else {
        $lines.Insert($generalIndex + 1, 'gPCMachineExtensionNames=' + $extensions)
        if ($verIndex -ge 0 -and $verIndex -gt $generalIndex) { $verIndex++ }
    }
    if ($verIndex -ge 0) {
        $raw = ($lines[$verIndex] -split '=', 2)[1].Trim()
        $ver = [long]0
        if (-not [long]::TryParse($raw, [ref]$ver) -or $ver -lt 0) { $ver = [long]0 }
        # Versao = (usuario << 16) | maquina; incrementa apenas a parte da maquina (16 bits)
        $low = $ver % 65536
        $newVer = ($ver - $low) + (($low + 1) % 65536)
        $lines[$verIndex] = 'Version=' + $newVer
    } else {
        [void]$lines.Add('Version=1')
    }
    $text = ($lines -join "`r`n") + "`r`n"
    Write-ProtectedFile $Path ([System.Text.Encoding]::ASCII.GetBytes($text))
}

try {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($identity)
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        throw 'O script nao esta executando com permissao administrativa.'
    }

    $softwareKey  = 'Software\Policies\Microsoft\FVE'
    $systemKey    = 'SYSTEM\CurrentControlSet\Policies\Microsoft\FVE'
    $softwarePath = 'HKLM:\SOFTWARE\Policies\Microsoft\FVE'
    $systemPath   = 'HKLM:\SYSTEM\CurrentControlSet\Policies\Microsoft\FVE'
    $dword0 = [BitConverter]::GetBytes([UInt32]0)
    $noneString = [System.Text.Encoding]::Unicode.GetBytes('<none>' + [char]0)
    $delMarker  = [System.Text.Encoding]::Unicode.GetBytes(' ' + [char]0)

    # As oito politicas no estado DESABILITADO, exatamente como o gpedit grava:
    #  - politicas com valor proprio: valor de "desabilitado" definido no ADMX (0);
    #  - "Permitir acesso ... versoes anteriores do Windows": texto <none>;
    #  - politica somente com elementos (tipo de criptografia): marcador **del.<valor>.
    $policies = @(
        @{ Key = $softwareKey; Name = 'RDVConfigureBDE';         Kind = 'DWord';  Value = 0 },
        @{ Key = $softwareKey; Name = 'RDVAllowUserCert';        Kind = 'DWord';  Value = 0 },
        @{ Key = $systemKey;   Name = 'RDVDenyWriteAccess';      Kind = 'DWord';  Value = 0 },
        @{ Key = $softwareKey; Name = 'RDVHardwareEncryption';   Kind = 'DWord';  Value = 0 },
        @{ Key = $softwareKey; Name = 'RDVEncryptionType';       Kind = 'Delete'; Value = $null },
        @{ Key = $softwareKey; Name = 'RDVDiscoveryVolumeType';  Kind = 'String'; Value = '<none>' },
        @{ Key = $softwareKey; Name = 'RDVPassphrase';           Kind = 'DWord';  Value = 0 },
        @{ Key = $softwareKey; Name = 'RDVRecovery';             Kind = 'DWord';  Value = 0 }
    )
    foreach ($p in $policies) {
        if ($p.Key -eq $systemKey) { $p.RegPath = $systemPath } else { $p.RegPath = $softwarePath }
        switch ($p.Kind) {
            'DWord'  { $p.PolName = $p.Name;              $p.PolType = 4; $p.PolData = $dword0 }
            'String' { $p.PolName = $p.Name;              $p.PolType = 1; $p.PolData = $noneString }
            'Delete' { $p.PolName = '**del.' + $p.Name;   $p.PolType = 1; $p.PolData = $delMarker }
        }
    }

    # 1) Registry.pol do GPO local (e o que o gpedit.msc le para mostrar o estado)
    Write-Step 'Atualizando o Registry.pol do GPO local...'
    $gpRoot = Join-Path $env:windir 'System32\GroupPolicy'
    $polPath = Join-Path $gpRoot 'Machine\Registry.pol'
    $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
    try {
        $entries = Read-ExistingPolEntries $polPath
    } catch {
        # Arquivo ilegivel: o Windows ja o ignora por completo. Guarda uma copia e recria.
        Copy-Item -LiteralPath $polPath -Destination "$polPath.fp-corrupt-$stamp" -Force
        Write-Step ('Registry.pol ilegivel (' + $_.Exception.Message + '); copia guardada e arquivo sera recriado.')
        $entries = @{}
    }
    if (Test-Path -LiteralPath $polPath) { Copy-Item -LiteralPath $polPath -Destination "$polPath.fp-backup-$stamp" -Force }
    foreach ($p in $policies) {
        # remove entradas antigas da mesma politica (valor normal ou marcador **del.)
        foreach ($n in @($p.Name, ('**del.' + $p.Name))) {
            $oldId = ($p.Key.ToLowerInvariant() + '|' + $n.ToLowerInvariant())
            if ($entries.Contains($oldId)) { $entries.Remove($oldId) }
        }
        $id = ($p.Key.ToLowerInvariant() + '|' + $p.PolName.ToLowerInvariant())
        $entries[$id] = (New-CompatObject @{ Key = $p.Key; Name = $p.PolName; Type = [UInt32]$p.PolType; Data = [byte[]]$p.PolData })
    }
    Save-RegistryPol $polPath $entries
    Update-GptIni (Join-Path $gpRoot 'gpt.ini')

    # 2) Registro (efeito imediato; o gpupdate abaixo reaplica a partir do Registry.pol)
    Write-Step 'Gravando valores no Registro...'
    New-Item -Path $softwarePath -Force | Out-Null
    New-Item -Path $systemPath -Force | Out-Null
    foreach ($p in $policies) {
        switch ($p.Kind) {
            'DWord'  { New-ItemProperty -Path $p.RegPath -Name $p.Name -PropertyType DWord  -Value ([int]$p.Value) -Force | Out-Null }
            'String' { New-ItemProperty -Path $p.RegPath -Name $p.Name -PropertyType String -Value ([string]$p.Value) -Force | Out-Null }
            'Delete' { Remove-ItemProperty -Path $p.RegPath -Name $p.Name -ErrorAction SilentlyContinue }
        }
    }

    # 3) O gpupdate nao e necessario: as politicas ja estao no Registry.pol, no gpt.ini e no
    #    Registro, e a reinicializacao (passo 5) as aplica.

    # 4) Verificacao: Registry.pol relido do disco e valores gravados no Registro
    Write-Step 'Verificando o resultado...'
    $check = Read-ExistingPolEntries $polPath
    $problems = New-Object System.Collections.Generic.List[string]
    foreach ($p in $policies) {
        $id = ($p.Key.ToLowerInvariant() + '|' + $p.PolName.ToLowerInvariant())
        if (-not $check.Contains($id)) { [void]$problems.Add("$($p.Name): ausente no Registry.pol"); continue }
        $actual = $null
        $item = Get-ItemProperty -Path $p.RegPath -Name $p.Name -ErrorAction SilentlyContinue
        if ($null -ne $item) {
            $prop = $item.PSObject.Properties[$p.Name]
            if ($prop) { $actual = $prop.Value }
        }
        switch ($p.Kind) {
            'DWord'  { if ($null -eq $actual -or [string]$actual -ne [string]$p.Value) { [void]$problems.Add("$($p.Name): valor efetivo '$actual' (esperado $($p.Value))") } }
            'String' { if ($null -eq $actual -or [string]$actual -ne [string]$p.Value) { [void]$problems.Add("$($p.Name): valor efetivo '$actual' (esperado $($p.Value))") } }
            'Delete' { if ($null -ne $actual) { [void]$problems.Add("$($p.Name): ainda definido como '$actual' (esperado nao configurado)") } }
        }
    }
    if ($problems.Count -gt 0) {
        throw ('Verificacao falhou - ' + ($problems -join '; ') + '. ')
    }

    if ($NoRestart) {
        Write-Result 'OK' ('As 8 politicas foram gravadas como Desabilitado e verificadas (sem reinicializacao).')
        exit 0
    }

    # 5) Reinicializacao imediata
    Write-Step 'Agendando a reinicializacao...'
    $shutdownExe = Join-Path $env:windir 'System32\shutdown.exe'
    & $shutdownExe /r /f /t 0
    $shutdownCode = $LASTEXITCODE
    if ($shutdownCode -ne 0 -and $shutdownCode -ne 1190) {   # 1190 = reinicializacao ja agendada
        try { Restart-Computer -Force -ErrorAction Stop }
        catch { throw "As politicas foram gravadas e verificadas, mas a reinicializacao falhou (shutdown.exe: $shutdownCode). Reinicie manualmente. Detalhe: $($_.Exception.Message)" }
    }
    Write-Result 'OK' ('As 8 politicas foram gravadas como Desabilitado e verificadas. O computador esta sendo reiniciado agora.')
    exit 0
}
catch {
    $msg = $_.Exception.Message
    Write-Host ('[FP-TI] ERRO: ' + $msg)
    Write-Result 'ERRO' $msg
    exit 1
}
