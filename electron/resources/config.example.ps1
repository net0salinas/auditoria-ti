# Exemplo de configuracao local. Copie para config.ps1 e ajuste os valores.
# Sem config.ps1, os scripts usam estes mesmos valores de exemplo.
$Rede.IpPattern = '^10\.0\.(4|5)\.(?!0$|255$)\d{1,3}$'
$Rede.IpFaixas = '10.0.4.0/23|24 ou 10.0.5.0/23|24'
$Rede.Gateway = '10.0.5.253'
$Rede.DnsPrimario = '10.0.5.14'
$Rede.DnsSecundario = '8.8.8.8'
$Rede.Dominio = 'exemplo.local'
$Dominio = 'exemplo.local'
