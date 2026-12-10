// Embrulho tipado sobre a API que o preload.js expõe em window.fpApp.
// Fora do Electron (por exemplo em `npm run dev` aberto no navegador), as
// chamadas devolvem uma mensagem explicando que a ação precisa do aplicativo.

export type Resposta = { ok: boolean; message?: string; cancelled?: boolean };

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

export type SituacaoNuvem = {
  ok: boolean;
  message?: string;
  configurada?: boolean;
  conectado?: boolean;
  email?: string;
  usuarioId?: string;
};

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
  cloudStatus: () => Promise<SituacaoNuvem>;
  cloudLogin: (email: string, senha: string) => Promise<SituacaoNuvem>;
  cloudLogout: () => Promise<SituacaoNuvem>;
  cloudUpload: () => Promise<RespostaEnvioNuvem>;
  cloudDashboard: () => Promise<DadosNuvem>;
  onCloudProgress: (callback: (data: ProgressoNuvem) => void) => void;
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
  cloudStatus: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR, configurada: false, conectado: false }),
  cloudLogin: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  cloudLogout: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  cloudUpload: semAplicativo,
  cloudDashboard: async () => ({ ok: false, message: MENSAGEM_NAVEGADOR }),
  onCloudProgress: () => {},
  onSyncProgress: () => {},
  onProgress: () => {},
  onFinished: () => {},
  getInfo: async () => ({ version: '1.11.0', logo: '/logo-farma-ponte.png' })
};

export function getFpApp(): FpApp {
  if (typeof window !== 'undefined' && window.fpApp) return window.fpApp;
  return reserva;
}
