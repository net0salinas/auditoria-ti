// Textos das ferramentas de diagnóstico, iguais aos da interface original.
export const TOOL_META = {
  antivirus: [
    'Proteção e antivírus',
    'Verifica Windows Defender, registro do provedor e componentes/serviços Bitdefender BEST.'
  ],
  firewall: ['Firewall do Windows', 'Consulta os perfis de domínio, privado e público.'],
  users: ['Usuários e administradores', 'Lista contas locais e membros do grupo Administradores.'],
  policies: [
    'Políticas de segurança',
    'Consulta UAC, bloqueio de tela e política de senha disponíveis localmente.'
  ],
  disks: [
    'Saúde dos discos',
    'Exibe capacidade, espaço livre, modelo e indicadores de integridade disponíveis.'
  ],
  performance: ['Desempenho', 'Captura uso atual de CPU, memória e processos com maior consumo.'],
  inventory: ['Inventário de hardware', 'Identifica processador, memória, BIOS e fabricante/modelo.'],
  peripherals: [
    'Monitores e periféricos',
    'Lista monitores, dispositivos Plug and Play e periféricos detectados.'
  ],
  connectivity: ['Conectividade', 'Testa gateway padrão, resolvedor DNS e conectividade externa.'],
  adapters: ['Adaptadores de rede', 'Lista adaptadores, endereços IP/MAC, velocidade e estado.'],
  printers: ['Impressoras', 'Lista impressoras instaladas e estado do serviço Spooler.'],
  updates: ['Windows Update', 'Consulta histórico recente de atualizações instaladas.'],
  integrity: [
    'Integridade do Windows',
    'Executa uma consulta DISM de saúde da imagem, sem reparar arquivos.'
  ],
  startup: [
    'Inicialização',
    'Lista entradas de inicialização registradas no computador e perfil atual.'
  ],
  events: ['Eventos críticos', 'Consulta erros e eventos críticos recentes do log System.'],
  software: ['Aplicativos instalados', 'Lista softwares registrados com nome e versão.'],
  services: [
    'Serviços essenciais',
    'Consulta estado de serviços essenciais do Windows e componentes comuns.'
  ]
} as const;

export type ToolKey = keyof typeof TOOL_META;
