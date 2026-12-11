// Embrulho tipado sobre a API que o preload.js expõe em window.fpApp.
// Fora do Electron (por exemplo em `npm run dev` aberto no navegador), as
// chamadas devolvem uma mensagem explicando que a ação precisa do aplicativo.

export type Resposta = {
  ok: boolean;
  message?: string;
  cancelled?: boolean;
  cancelado?: boolean;
};

export type ProgressoAuditoria = { percent: number; status: string };

export type ProgressoSincronizacao = { phase: string; done: number; total: number };

export type ItemFerramenta = { label: string; value: string };

export type RespostaFerramenta = Resposta & { items?: ItemFerramenta[]; note?: string };

export type DadosOffice = {
  product?: string;
  version?: string;
  architecture?: string;
  installation?: string;
  activation?: string;
  account?: string;
  accountSource?: string;
  apps?: string[];
  note?: string;
};

export type ResultadoAuditoria = {
  DataHora?: string;
  Computador?: string;
  Setor?: string;
  UsuarioExecucao?: string;
  Categoria?: string;
  Item?: string;
  Status?: string;
  Detalhes?: string;
};

export type Maquina = {
  computador: string;
  setor: string;
  data: string;
  usuario?: string;
  elevada?: boolean;
  resultados?: ResultadoAuditoria[];
  arquivo?: string;
};

export type DashboardData = {
  gerado?: string;
  totalRelatorios?: number;
  maquinas?: Maquina[];
  erros?: string[];
};

export type InfoAplicativo = { version: string; logo: string };

export type Papel = 'tecnico' | 'admin' | 'total';

export type Conta = {
  ok?: boolean;
  message?: string;
  configurada?: boolean;
  conectado?: boolean;
  email?: string;
  nome?: string;
  login?: string;
  papel?: Papel | '';
  ativo?: boolean;
  deveTrocarSenha?: boolean;
  offline?: boolean;
};

export type UsuarioSistema = {
  id: string;
  nome: string;
  email: string;
  login: string;
  papel: Papel;
  ativo: boolean;
  deveTrocarSenha: boolean;
  criadoEm: string;
};

export type RespostaUsuarios = Resposta & { usuarios?: UsuarioSistema[] };

export type ProgressoNuvem = {
  feitos: number;
  total: number;
  enviados: number;
  arquivo: string;
};

export type RespostaEnvioNuvem = Resposta & {
  enviados?: number;
  jaExistiam?: number;
  falhas?: number;
};

export type MaquinaNuvem = {
  computador: string;
  setor: string;
  data: string;
  usuario: string;
  elevada: boolean;
  arquivo: string;
  aprovados: number;
  atencao: number;
  reprovados: number;
  informativos: number;
  falhas: string[];
};

export type DadosNuvem = {
  ok: boolean;
  message?: string;
  gerado?: string;
  totalRelatorios?: number;
  maquinas?: MaquinaNuvem[];
};

export type Pasta = {
  id: string;
  nome: string;
  total: number;
};

export type RespostaPastas = Resposta & { pastas?: Pasta[] };

export type AuditoriaLista = {
  id: string;
  data: string;
  computador: string;
  setor: string;
  auditadoPor: string;
  pastaId: string;
  pastaNome: string;
  aprovados: number;
  atencao: number;
  reprovados: number;
  totalItens: number;
  arquivo: string;
};

export type FiltroAuditorias = {
  de?: string;
  ate?: string;
  setor?: string;
  pastaId?: string;
  computador?: string;
  limite?: number;
  offset?: number;
  ordem?: string;
  situacao?: string;
};

export type RespostaAuditorias = Resposta & { total?: number; itens?: AuditoriaLista[] };

export type PainelIndicadores = {
  auditadas: number;
  aprovadas: number;
  reprovadas: number;
  comAtencao: number;
  taxaAprovacao: number;
};

export type PainelSetor = {
  setor: string;
  maquinas: number;
  aprovadas: number;
  reprovadas: number;
  taxa: number;
};

export type PainelMes = {
  mes: string;
  maquinas: number;
  aprovadas: number;
  taxa: number;
};

export type PainelErro = {
  erro: string;
  maquinas: number;
  percentual: number;
  setores: string[];
};

export type PainelErroSetor = {
  setor: string;
  erro: string;
  maquinas: number;
  percentual: number;
};

export type DadosPainel = Resposta & {
  gerado?: string;
  indicadores?: PainelIndicadores;
  porSetor?: PainelSetor[];
  porMes?: PainelMes[];
  topErros?: PainelErro[];
  errosPorSetor?: PainelErroSetor[];
};

export type FiltroPainel = {
  de?: string;
  ate?: string;
  pastaId?: string;
  pastaNome?: string;
};

export type ProgressoSincronizacaoNuvem = {
  feitos: number;
  total: number;
  arquivos: number;
  computador: string;
};

export type RegistroVerificacao = {
  computador: string;
  executadoEm: string;
  totalAuditorias: number;
};

export type StatusVerificacao = Resposta & {
  tarefa?: {
    instalada: boolean;
    estado: string;
    proxima: string;
    ultima: string;
    codigo: number | null;
    comando?: { exe: string; argumentos: string };
  };
  credenciais?: boolean;
  ultima?: {
    executadoEm?: string;
    computador?: string;
    total?: number;
    ok?: boolean;
    message?: string;
  } | null;
  computador?: string;
  nuvem?: { ok: boolean; registros: RegistroVerificacao[]; message?: string };
};

export type PreviaImportacao = Resposta & {
  cancelado?: boolean;
  raiz?: string;
  validos?: number;
  ignorados?: number;
  totalEncontrados?: number;
  truncado?: boolean;
};

export type FpApp = {
  startAudit: (sector: string) => Promise<Resposta>;
  openReports: (where?: string) => Promise<Resposta>;
  openDesktop: () => Promise<Resposta>;
  generateDashboard: () => Promise<Resposta>;
  getDashboardData: () => Promise<Resposta & { data?: DashboardData }>;
  checkOffice: () => Promise<Resposta & { data?: DadosOffice }>;
  runToolCheck: (tool: string) => Promise<RespostaFerramenta>;
  openPortableFolder: () => Promise<Resposta>;
  openBitlocker: () => Promise<Resposta>;
  openGpedit: () => Promise<Resposta>;
  demoteLocalAdmins: () => Promise<Resposta>;
  openOtherUsers: () => Promise<Resposta>;
  openNetworkFolder: (key: string) => Promise<Resposta>;
  repairDomainTrust: () => Promise<Resposta>;
  syncReports: () => Promise<Resposta>;
  authSituacao: () => Promise<Conta>;
  authRestaurar: () => Promise<Conta>;
  authEntrar: (identificador: string, senha: string) => Promise<Conta>;
  authSair: () => Promise<Conta>;
  authAlterarSenha: (dados: {
    senhaAtual?: string;
    novaSenha: string;
  }) => Promise<Conta>;
  usuariosListar: () => Promise<RespostaUsuarios>;
  usuariosCriar: (dados: {
    nome: string;
    login: string;
    senha: string;
    papel: Papel;
  }) => Promise<Resposta>;
  usuariosAtualizar: (dados: {
    id: string;
    nome?: string;
    papel?: Papel;
    ativo?: boolean;
  }) => Promise<Resposta>;
  usuariosRedefinirSenha: (dados: { id: string; senha: string }) => Promise<Resposta>;
  cloudUpload: (pastaId?: string) => Promise<RespostaEnvioNuvem>;
  cloudDashboard: (pastaId?: string) => Promise<DadosNuvem>;
  pastasListar: () => Promise<RespostaPastas>;
  pastasCriar: (nome: string) => Promise<Resposta & { id?: string }>;
  pastasRenomear: (dados: { id: string; nome: string }) => Promise<Resposta>;
  pastasExcluir: (id: string) => Promise<Resposta>;
  auditoriasListar: (filtros: FiltroAuditorias) => Promise<RespostaAuditorias>;
  auditoriasMover: (dados: { ids: string[]; pastaId: string | null }) => Promise<Resposta>;
  auditoriasBaixar: (
    ids: string[],
    opcoes?: { formatos?: string[] }
  ) => Promise<Resposta & { baixadas?: number; arquivos?: number }>;
  auditoriasExcluir: (ids: string[]) => Promise<Resposta & { excluidas?: number }>;
  auditoriasExportar: (
    filtros: FiltroAuditorias
  ) => Promise<Resposta & { exportadas?: number; arquivo?: string }>;
  painelDiretoria: (filtros: FiltroPainel) => Promise<DadosPainel>;
  painelPdf: (filtros: FiltroPainel) => Promise<Resposta & { arquivo?: string }>;
  painelExcel: (filtros: FiltroPainel) => Promise<Resposta & { arquivo?: string }>;
  nuvemSincronizar: () => Promise<
    Resposta & { novas?: number; existentes?: number; arquivos?: number; falhas?: number }
  >;
  verificacaoStatus: () => Promise<StatusVerificacao>;
  verificacaoInstalar: (dados: {
    login: string;
    senha: string;
  }) => Promise<Resposta & { tarefa?: StatusVerificacao['tarefa'] }>;
  verificacaoExecutar: () => Promise<Resposta & { ultima?: StatusVerificacao['ultima'] }>;
  verificacaoRemover: () => Promise<Resposta & { tarefa?: StatusVerificacao['tarefa'] }>;
  importarEscolher: () => Promise<PreviaImportacao>;
  importarExecutar: (pastaId?: string) => Promise<RespostaEnvioNuvem>;
  onImportProgress: (callback: (data: ProgressoNuvem) => void) => void;
  onCloudProgress: (callback: (data: ProgressoNuvem) => void) => void;
  onSyncCloudProgress: (callback: (data: ProgressoSincronizacaoNuvem) => void) => void;
  onSyncProgress: (callback: (data: ProgressoSincronizacao) => void) => void;
  onProgress: (callback: (data: ProgressoAuditoria) => void) => void;
  onFinished: (callback: (data: Resposta) => void) => void;
  getInfo: () => Promise<InfoAplicativo>;
};

declare global {
  interface Window {
    fpApp?: FpApp;
  }
}

const MENSAGEM_NAVEGADOR =
  'Esta ação só funciona no aplicativo: execute `npm run app` (Electron) em vez de abrir no navegador.';

const semAplicativo = async (): Promise<Resposta> => ({ ok: false, message: MENSAGEM_NAVEGADOR });

// Usado apenas quando a página é aberta fora do Electron (desenvolvimento).
const reserva: FpApp = {
  startAudit: semAplicativo,
  openReports: semAplicativo,
  openDesktop: semAplicativo,
  generateDashboard: semAplicativo,
  getDashboardData: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  checkOffice: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  runToolCheck: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  openPortableFolder: semAplicativo,
  openBitlocker: semAplicativo,
  openGpedit: semAplicativo,
  demoteLocalAdmins: semAplicativo,
  openOtherUsers: semAplicativo,
  openNetworkFolder: semAplicativo,
  repairDomainTrust: semAplicativo,
  syncReports: semAplicativo,
  authSituacao: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR, conectado: false }),
  authRestaurar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR, conectado: false }),
  authEntrar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  authSair: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  authAlterarSenha: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  usuariosListar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  usuariosCriar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  usuariosAtualizar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  usuariosRedefinirSenha: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  cloudUpload: semAplicativo,
  cloudDashboard: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  pastasListar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  pastasCriar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  pastasRenomear: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  pastasExcluir: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  auditoriasListar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  auditoriasMover: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  auditoriasBaixar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  auditoriasExcluir: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  auditoriasExportar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  painelDiretoria: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  painelPdf: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  painelExcel: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  nuvemSincronizar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  verificacaoStatus: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  verificacaoInstalar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  verificacaoExecutar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  verificacaoRemover: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  importarEscolher: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  importarExecutar: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  onImportProgress: () => {},
  onCloudProgress: () => {},
  onSyncCloudProgress: () => {},
  onSyncProgress: () => {},
  onProgress: () => {},
  onFinished: () => {},
  getInfo: async () => ({ version: '1.12.2', logo: '/logo-farma-ponte.png' })
};

export function getFpApp(): FpApp {
  if (typeof window !== 'undefined' && window.fpApp) return window.fpApp;
  return reserva;
}
