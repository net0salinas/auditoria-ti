// Gera o conjunto de dados de demonstração usado nas capturas de tela da documentação.
// Os dados são fictícios e anonimizados; nenhuma informação real de máquina ou usuário é usada.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, 'demo');
const REPORTS = path.join(ROOT, 'Relatorios');

const machines = [
  { pc: 'FP-TI-01', sector: 'TI', profile: 'ok', date: '2026-12-08T09:12:00-03:00', ip: '10.0.5.21' },
  { pc: 'FP-TI-02', sector: 'TI', profile: 'warn', date: '2026-12-08T10:05:00-03:00', ip: '10.0.5.22' },
  { pc: 'FP-RH-01', sector: 'RH', profile: 'ok', date: '2026-12-07T14:20:00-03:00', ip: '10.0.5.41' },
  { pc: 'FP-FIN-01', sector: 'FINANCEIRO', profile: 'bad', date: '2026-12-06T11:30:00-03:00', ip: '10.0.5.51' },
  { pc: 'FP-FIN-02', sector: 'FINANCEIRO', profile: 'warn', date: '2026-12-06T15:45:00-03:00', ip: '10.0.5.52' },
  { pc: 'FP-CMP-01', sector: 'COMPRAS', profile: 'ok', date: '2026-12-05T09:40:00-03:00', ip: '10.0.4.61' },
  { pc: 'FP-MKT-01', sector: 'MARKETING', profile: 'warn', date: '2026-12-05T16:10:00-03:00', ip: '10.0.4.71' },
  { pc: 'FP-REG-01', sector: 'REGULATORIOS', profile: 'ok', date: '2026-12-04T10:00:00-03:00', ip: '10.0.4.81' },
  { pc: 'FP-CNV-01', sector: 'CONVENIO', profile: 'ok', date: '2026-12-04T14:35:00-03:00', ip: '10.0.4.91' },
  { pc: 'FP-GDD-01', sector: 'GESTAO DE DADOS', profile: 'warn', date: '2026-12-03T09:25:00-03:00', ip: '10.0.5.101' },
  { pc: 'FP-CTB-01', sector: 'CONTABILIDADE', profile: 'bad', date: '2026-12-03T15:55:00-03:00', ip: '10.0.5.111' },
  { pc: 'FP-FSC-01', sector: 'FISCAL', profile: 'ok', date: '2026-12-02T11:15:00-03:00', ip: '10.0.5.121' },
  { pc: 'FP-LOG-01', sector: 'LOGISTICA', profile: 'warn', date: '2026-12-02T17:05:00-03:00', ip: '10.0.4.131' }
];

const user = 'EXEMPLO\\operador.demo';
const software = [
  ['Microsoft Edge', '131.0.2903.86', 'Microsoft Corporation'],
  ['Microsoft 365 Apps para Empresas', '16.0.18324.20168', 'Microsoft Corporation'],
  ['Bitdefender Endpoint Security Tools', '7.9.1.318', 'Bitdefender'],
  ['GLPI Agent', '1.7.1', 'Teclib'],
  ['7-Zip', '24.09', 'Igor Pavlov'],
  ['Google Chrome', '131.0.6778.86', 'Google LLC']
];

function row(r, category, item, status, details) {
  return {
    DataHora: r.date.replace('T', ' ').slice(0, 19),
    Computador: r.pc,
    Setor: r.sector,
    UsuarioExecucao: user,
    Categoria: category,
    Item: item,
    Status: status,
    Detalhes: details
  };
}

function buildRows(m) {
  const rows = [];
  const bad = m.profile === 'bad';
  const warn = m.profile === 'warn';
  const dns2 = bad ? 'Não configurado' : (warn && m.pc === 'FP-TI-02' ? '8.8.4.4' : '8.8.8.8');
  const gateway = bad && m.pc === 'FP-FIN-01' ? '10.0.4.1' : '10.0.5.253';
  const dns1 = bad && m.pc === 'FP-CTB-01' ? '8.8.8.8' : '10.0.5.14';

  rows.push(row(m, 'Execucao', 'Permissao administrativa', 'APROVADO', 'Execucao elevada.'));
  rows.push(row(m, 'Dominio', 'Associacao ao dominio', 'APROVADO', 'Associado a exemplo.local.'));
  rows.push(row(m, 'Dominio', 'Canal seguro com dominio', warn && m.pc === 'FP-MKT-01' ? 'ATENCAO' : 'APROVADO',
    warn && m.pc === 'FP-MKT-01' ? 'Canal seguro indisponivel ou com falha. Verificar conectividade e relacao de confianca.' : 'Canal seguro validado.'));

  for (const [nome, versao, fab] of software) {
    if (bad && /Bitdefender/i.test(nome)) continue;
    rows.push(row(m, 'Software instalado', nome, 'INFORMATIVO',
      `Usuario/escopo: Todos os usuarios (maquina); Versao: ${versao}; Fabricante: ${fab}; Caminho: C:\\Program Files\\${fab}\\${nome}`));
  }

  if (bad && m.pc === 'FP-FIN-01') {
    rows.push(row(m, 'Acesso remoto', 'AnyDesk', 'ATENCAO',
      'Software de acesso remoto identificado. Usuario/escopo: Todos os usuarios (maquina); Caminho: C:\\Program Files (x86)\\AnyDesk'));
  } else {
    rows.push(row(m, 'Acesso remoto', 'Programas conhecidos', 'APROVADO',
      'Nenhum dos nomes pesquisados foi encontrado nos registros de desinstalacao.'));
  }

  if (bad && m.pc === 'FP-CTB-01') {
    rows.push(row(m, 'Torrent/P2P', 'qBittorrent', 'REPROVADO',
      'Aplicativo torrent/P2P identificado. Usuario/escopo: C:\\Users\\operador.demo; Caminho: C:\\Program Files\\qBittorrent'));
  } else {
    rows.push(row(m, 'Torrent/P2P', 'Programas conhecidos', 'APROVADO',
      'Nenhum aplicativo torrent conhecido encontrado nos registros de desinstalacao.'));
  }

  rows.push(row(m, 'Antivirus', 'Bitdefender', bad ? 'REPROVADO' : 'APROVADO',
    bad ? 'Bitdefender nao identificado nos registros de programas instalados.' : 'Bitdefender Endpoint Security Tools 7.9.1.318 - C:\\Program Files\\Bitdefender'));
  rows.push(row(m, 'Inventario', 'GLPI Agent', 'APROVADO',
    'Instalacao identificada: GLPI Agent 1.7.1; Servico: Running'));

  if (warn && m.pc === 'FP-FIN-02') {
    rows.push(row(m, 'Servico para revisao', 'TeamViewer_Service', 'ATENCAO',
      'Servico: TeamViewer; Estado: Running; Inicio: Auto; Executavel: C:\\Program Files\\TeamViewer\\TeamViewer_Service.exe'));
  } else {
    rows.push(row(m, 'Servicos', 'Servicos automaticos', 'APROVADO',
      'Nenhum servico automatico fora dos locais comuns ou com nome associado a acesso remoto foi sinalizado pela regra inicial.'));
  }

  rows.push(row(m, 'Windows Update', 'Atualizacoes pendentes', warn || bad ? 'ATENCAO' : 'APROVADO',
    warn || bad ? '2025-11 Atualizacao Cumulativa para Windows 11 (KB5048780) | Atualizacao de Seguranca para Microsoft Edge (KB5048001)'
      : 'A consulta do Windows Update nao retornou atualizacoes aplicaveis pendentes.'));

  const prefix = m.ip.split('.').slice(0, 3).join('.');
  rows.push(row(m, 'Rede', 'Ethernet - IPv4', bad && m.pc === 'FP-CTB-01' ? 'REPROVADO' : 'APROVADO',
    `IP: ${m.ip}/24; Faixas aceitas: 10.0.4.0/23|24 ou 10.0.5.0/23|24.`));
  rows.push(row(m, 'Rede', 'Ethernet - Gateway', bad && m.pc === 'FP-FIN-01' ? 'REPROVADO' : 'APROVADO',
    `Encontrado: ${gateway}; Esperado: 10.0.5.253.`));
  rows.push(row(m, 'Rede', 'Ethernet - DNS primario', dns1 === '10.0.5.14' ? 'APROVADO' : 'REPROVADO',
    `Encontrado: ${dns1}; Obrigatorio: 10.0.5.14.`));
  rows.push(row(m, 'Rede', 'Ethernet - DNS secundario', dns2 === '8.8.8.8' ? 'APROVADO' : 'ATENCAO',
    `Encontrado: ${dns2}; Esperado: 8.8.8.8.`));
  rows.push(row(m, 'Rede', 'Ethernet - DHCP', 'INFORMATIVO',
    `Configuracao DHCP: ${m.pc === 'FP-FIN-01' ? 'Disabled' : 'Enabled'}.`));

  rows.push(row(m, 'Administradores locais', 'Administrador (RID-500)', 'INFORMATIVO',
    'Conta interna Administrador (RID-500), referencia padrao.'));
  if (warn || bad) {
    rows.push(row(m, 'Administradores locais', 'suporte.local', 'ATENCAO',
      'Membro adicional do grupo Administradores. Tipo: User; Origem: Local; SID: S-1-5-21-0000000000-0000000000-0000000001. Validar autorizacao.'));
  }
  rows.push(row(m, 'Licenciamento Windows', 'Windows 11 Pro', bad && m.pc === 'FP-FIN-01' ? 'REPROVADO' : 'APROVADO',
    bad && m.pc === 'FP-FIN-01'
      ? 'Status: Notificacao; Canal/descricao: Retail; Chave parcial: XXXXX.'
      : 'Status: Licenciado/Ativado; Canal/descricao: OEM:NONSLP; Chave parcial: XXXXX.'));
  rows.push(row(m, 'Administrador local', 'Estado da conta RID-500', 'APROVADO',
    'Conta: Administrador; Estado: ATIVA; SID: S-1-5-21-0000000000-0000000000-500.'));
  rows.push(row(m, 'Administrador local', 'Ativacao da conta RID-500', 'INFORMATIVO',
    'Conta ja estava ativa; nenhuma ativacao foi necessaria.'));
  rows.push(row(m, 'Senha administrador local', 'Alteracao de senha', 'INFORMATIVO',
    'Alteracao nao solicitada nesta execucao.'));
  return rows;
}

function pad(n) { return String(n).padStart(2, '0'); }

function clearReports() {
  if (fs.existsSync(REPORTS)) fs.rmSync(REPORTS, { recursive: true, force: true });
}

function writeReports() {
  clearReports();
  const summaries = [];
  for (const m of machines) {
    const rows = buildRows(m);
    const dt = new Date(m.date);
    const stamp = `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}_${pad(dt.getHours())}${pad(dt.getMinutes())}${pad(dt.getSeconds())}`;
    const dir = path.join(REPORTS, m.sector, `${m.pc}_${dt.toISOString().slice(0, 10)}`);
    fs.mkdirSync(dir, { recursive: true });
    const counts = rows.reduce((acc, r) => { acc[r.Status] = (acc[r.Status] || 0) + 1; return acc; }, {});
    const doc = {
      SchemaVersion: '1.0',
      Relatorio: 'Auditoria de TI - Farma Ponte',
      DataHoraGeracao: m.date,
      Computador: m.pc,
      Setor: m.sector,
      UsuarioExecucao: user,
      ExecucaoElevada: true,
      Resumo: { Total: rows.length, PorStatus: counts },
      Resultados: rows
    };
    fs.writeFileSync(path.join(dir, `Auditoria_${m.pc}_${stamp}.json`), JSON.stringify(doc, null, 2), 'utf8');
    summaries.push({ pc: m.pc, sector: m.sector, date: m.date, rows });
  }
  return summaries;
}

function buildMockFiles(summaries) {
  const consolidar = require(path.join(__dirname, 'app-lib', 'consolidar.js'));
  const dataset = consolidar.getDashboardData(ROOT);
  const generated = consolidar.generateDashboard(ROOT);

  const office = {
    product: 'Microsoft 365 Apps para Empresas',
    version: '16.0.18324.20168',
    architecture: 'x64',
    installation: 'Click-to-Run',
    activation: 'Ativado',
    account: 'operador.demo@exemplo.local',
    accountSource: 'Identidade registrada no Office (perfil atual)',
    apps: ['Word', 'Excel', 'PowerPoint', 'Outlook', 'OneNote'],
    note: 'A conta é obtida apenas das identidades locais do Office no perfil atual. A presença do e-mail não comprova, por si só, a licença atribuída no Microsoft 365.'
  };

  const tools = {
    disks: { items: [
      { label: 'Unidade C:', value: 'Livre 78,4 GB de 237,9 GB (33% livre)' },
      { label: 'Unidade D:', value: 'Livre 401,2 GB de 931,5 GB (43,1% livre)' },
      { label: 'Disco físico NVMe Samsung SSD 980', value: 'Saúde=Healthy; operacional=OK; tipo=SSD' }
    ] },
    antivirus: { items: [
      { label: 'Windows Defender instalado/gerenciável', value: 'True' },
      { label: 'Proteção em tempo real', value: 'True' },
      { label: 'Antispyware ativo', value: 'True' },
      { label: 'Assinaturas atualizadas', value: '06/12/2026 08:14:22' },
      { label: 'Modo do Defender', value: 'Normal' },
      { label: 'Antivírus registrado no Windows', value: 'Bitdefender Endpoint Security Tools; estado bruto=397568' },
      { label: 'Serviços Bitdefender encontrados', value: 'Bitdefender Endpoint Security Tools [Running]; VSSERV [Running]' },
      { label: 'Serviços BEST em execução', value: '2' }
    ] },
    inventory: { items: [
      { label: 'Fabricante/modelo', value: 'Dell Inc. OptiPlex 7010' },
      { label: 'Processador', value: '13th Gen Intel(R) Core(TM) i5-13500' },
      { label: 'Memória RAM (GB)', value: '16' },
      { label: 'BIOS', value: 'Dell Inc. 1.12.0; serial=DEMO0001' },
      { label: 'Placa-mãe', value: 'Dell Inc. 0K1T0V' }
    ] },
    performance: { items: [
      { label: 'Uso atual de CPU (%)', value: '18' },
      { label: 'Memória física usada (GB)', value: '7,42' },
      { label: 'Memória física total (GB)', value: '15,68' },
      { label: 'Processo: msedge', value: 'RAM 812,4 MB' },
      { label: 'Processo: Teams', value: 'RAM 486,1 MB' },
      { label: 'Processo: explorer', value: 'RAM 121,7 MB' }
    ] }
  };

  const dataJs = `// Arquivo gerado por gerar-dados-demo.js — dados fictícios para capturas de tela.\n` +
    `window.DEMO_DASHBOARD = ${JSON.stringify(dataset)};\n` +
    `window.DEMO_OFFICE = ${JSON.stringify(office)};\n` +
    `window.DEMO_TOOLS = ${JSON.stringify(tools)};\n`;

  fs.writeFileSync(path.join(__dirname, 'demo-data.js'), dataJs, 'utf8');

  const reportTemplate = extractReportTemplate();
  const demo = summaries.find(s => s.pc === 'FP-FIN-01') || summaries[0];
  const rows = demo.rows.map(r => ({
    DataHora: r.DataHora,
    Setor: r.Setor,
    Categoria: r.Categoria,
    Item: r.Item,
    Status: r.Status,
    Prioridade: r.Status === 'REPROVADO' ? 'Alta' : r.Status === 'ATENCAO' ? 'Revisar' : r.Status === 'APROVADO' ? 'Conforme' : 'Informativo',
    Detalhes: r.Detalhes
  }));
  const payload = JSON.stringify(rows).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  const html = reportTemplate
    .replace('__GENERATED__', '08/12/2026 09:12:00')
    .replace('__COMPUTER__', demo.pc)
    .replace('__USER__', user)
    .replace('__OS__', 'Microsoft Windows 11 Pro')
    .replace('__ADMIN__', 'Sim')
    .replace('__DATA__', payload);
  fs.writeFileSync(path.join(ROOT, 'Relatorio_Demo.html'), html, 'utf8');

  return { dataset, generated, reportFile: path.join(ROOT, 'Relatorio_Demo.html') };
}

function extractReportTemplate() {
  const ps1 = fs.readFileSync(path.join(__dirname, 'app-lib', 'AUDITORIA.ps1'), 'utf8');
  const startMarker = "$html = @'";
  const start = ps1.indexOf(startMarker);
  if (start < 0) throw new Error('Template HTML não encontrado em AUDITORIA.ps1');
  const bodyStart = ps1.indexOf('\n', start) + 1;
  const end = ps1.indexOf("\n'@", bodyStart);
  if (end < 0) throw new Error('Fim do template HTML não encontrado');
  return ps1.slice(bodyStart, end);
}

if (require.main === module) {
  const summaries = writeReports();
  const out = buildMockFiles(summaries);
  console.log(`Relatórios demo: ${summaries.length}`);
  console.log(`Máquinas no consolidado: ${out.dataset.maquinas.length}`);
  console.log(`Dashboard: ${out.generated.file}`);
  console.log(`Relatório individual: ${out.reportFile}`);
}
