'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AdminView from './AdminView';
import AuditView from './AuditView';
import CloudView from './CloudView';
import DashboardView from './DashboardView';
import DiretoriaView from './DiretoriaView';
import HistoricoView from './HistoricoView';
import MinhaContaView from './MinhaContaView';
import OfficeView from './OfficeView';
import ReportsView from './ReportsView';
import ToolsView from './ToolsView';
import {
  getFpApp,
  type Conta,
  type DadosNuvem,
  type DashboardData,
  type Pasta,
  type ProgressoNuvem,
  type ProgressoSincronizacaoNuvem,
  type Resposta
} from '@/lib/fpApp';
import { mesclarMaquinas, resumoLocal, resumoNuvem, type MaquinaResumo } from '@/lib/resumo';
import { TOOL_META, type ToolKey } from '@/lib/tools';

type Pagina =
  | 'home'
  | 'diretoria'
  | 'audit'
  | 'reports'
  | 'historico'
  | 'cloud'
  | 'tools'
  | 'office'
  | 'admin'
  | 'conta';

const TITULOS: Record<Pagina, { titulo: string; subtitulo: string }> = {
  home: {
    titulo: 'Dashboard técnico',
    subtitulo: 'Acompanhe a saúde e a conformidade do parque de computadores.'
  },
  diretoria: {
    titulo: 'Dashboard da diretoria',
    subtitulo: 'Aprovação das máquinas, principais erros e evolução mensal.'
  },
  audit: {
    titulo: 'Nova auditoria',
    subtitulo: 'Configure o setor e acompanhe as etapas de verificação.'
  },
  reports: {
    titulo: 'Relatórios e dados',
    subtitulo: 'Acesse os arquivos gerados e os dados consolidados.'
  },
  historico: {
    titulo: 'Histórico de auditorias',
    subtitulo: 'Consulte por período, mova para uma pasta e baixe os relatórios.'
  },
  cloud: {
    titulo: 'Nuvem de auditorias',
    subtitulo: 'Envie as auditorias para a base central e consulte o parque inteiro.'
  },
  admin: {
    titulo: 'Administração de usuários',
    subtitulo: 'Crie os logins dos técnicos e defina os papéis de acesso.'
  },
  conta: {
    titulo: 'Minha conta',
    subtitulo: 'Confira seus dados de acesso e altere a sua senha.'
  },
  tools: {
    titulo: 'Ferramentas de diagnóstico',
    subtitulo: 'Verificações locais opcionais, independentes da auditoria principal.'
  },
  office: {
    titulo: 'Microsoft Office',
    subtitulo: 'Verifique instalação, ativação, versão e conta associada.'
  }
};

// Mesma ordem e os mesmos textos do menu lateral original (index.html).
const GRUPOS_FERRAMENTAS: Array<{
  titulo: string;
  icone: string;
  ferramentas: ToolKey[];
}> = [
  {
    titulo: 'Segurança e conformidade',
    icone: '▣',
    ferramentas: ['antivirus', 'firewall', 'users', 'policies']
  },
  {
    titulo: 'Hardware e desempenho',
    icone: '▣',
    ferramentas: ['disks', 'performance', 'inventory', 'peripherals']
  },
  {
    titulo: 'Rede e infraestrutura',
    icone: '⌘',
    ferramentas: ['connectivity', 'adapters', 'printers']
  },
  {
    titulo: 'Sistema e manutenção',
    icone: '▣',
    ferramentas: ['updates', 'integrity', 'startup', 'events', 'software', 'services']
  }
];

const ICONES_FERRAMENTA: Record<ToolKey, string> = {
  antivirus: '◈',
  firewall: '◈',
  users: '♙',
  policies: '⚙',
  disks: '▰',
  performance: '⌁',
  inventory: '▣',
  peripherals: '▤',
  connectivity: '⌁',
  adapters: '⌁',
  printers: '▤',
  updates: '↻',
  integrity: '✓',
  startup: '▶',
  events: '!',
  software: '▤',
  services: '⚙'
};

const ROTULO_SYNC = 'Enviar arquivos novos à rede';
const STATUS_RELATORIO_PADRAO =
  'Os relatórios incluem HTML, CSV, TXT e JSON, conforme os arquivos gerados pela auditoria.';

type SideToolProps = {
  icone: string;
  titulo: string;
  descricao: string;
  onClick: () => void;
  desabilitado?: boolean;
};

function SideTool({ icone, titulo, descricao, onClick, desabilitado }: SideToolProps) {
  return (
    <button className="side-tool" onClick={onClick} disabled={desabilitado}>
      <span>{icone}</span>
      <span>
        <b>{titulo}</b>
        <small>{descricao}</small>
      </span>
    </button>
  );
}

export default function AppShell({
  conta,
  aviso,
  onSair
}: {
  conta: Conta;
  aviso: string;
  onSair: () => void;
}) {
  const [pagina, setPagina] = useState<Pagina>('home');

  // Dashboard
  const [maquinas, setMaquinas] = useState<MaquinaResumo[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [totalLocal, setTotalLocal] = useState(0);
  const [errosArquivos, setErrosArquivos] = useState(0);
  const [atualizadoEm, setAtualizadoEm] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erroDashboard, setErroDashboard] = useState<string | null>(null);

  // Nuvem
  const [nuvemEnviando, setNuvemEnviando] = useState(false);
  const [nuvemProgresso, setNuvemProgresso] = useState<ProgressoNuvem | null>(null);
  const [nuvemResultado, setNuvemResultado] = useState('');
  const [nuvemErro, setNuvemErro] = useState<string | null>(null);
  const [nuvemTotal, setNuvemTotal] = useState(0);
  const [importProgresso, setImportProgresso] = useState<ProgressoNuvem | null>(null);
  const [syncCloudProgresso, setSyncCloudProgresso] =
    useState<ProgressoSincronizacaoNuvem | null>(null);

  // Auditoria
  const [setor, setSetor] = useState('8');
  const [auditStatus, setAuditStatus] = useState('AGUARDANDO');
  const [percent, setPercent] = useState(0);
  const [mensagemAuditoria, setMensagemAuditoria] = useState('Aguardando início da auditoria.');
  const [auditoriaRodando, setAuditoriaRodando] = useState(false);
  const [auditoriaExecutada, setAuditoriaExecutada] = useState(false);

  // Relatórios
  const [statusRelatorio, setStatusRelatorio] = useState(STATUS_RELATORIO_PADRAO);
  const [gerando, setGerando] = useState(false);

  // Ferramentas e sincronização
  const [ferramenta, setFerramenta] = useState<ToolKey | null>(null);
  const [dicaSync, setDicaSync] = useState(ROTULO_SYNC);
  const [sincronizando, setSincronizando] = useState(false);
  const [acaoEmAndamento, setAcaoEmAndamento] = useState<string | null>(null);

  // Pastas da nuvem
  const [pastas, setPastas] = useState<Pasta[]>([]);
  const [pastaDashboard, setPastaDashboard] = useState('');
  const pastaRef = useRef('');

  // Cada tela abre no topo, independente de onde o menu estava.
  const mainRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pagina]);

  const carregarPastas = useCallback(async () => {
    try {
      const resposta = await getFpApp().pastasListar();
      if (resposta.ok) setPastas(resposta.pastas || []);
    } catch {
      // Sem conexão: mantém a lista atual.
    }
  }, []);

  const carregarDashboard = useCallback(
    async (pastaId?: string) => {
      const filtro = typeof pastaId === 'string' ? pastaId : pastaRef.current;
      setCarregando(true);
      setErroDashboard(null);
      const app = getFpApp();
      try {
        const nuvemPromessa: Promise<DadosNuvem> = conta.offline
          ? Promise.resolve({ ok: false, message: 'Sem conexão.' })
          : app.cloudDashboard(filtro || undefined);

        // Ao filtrar por pasta, valem só as auditorias da nuvem: os relatórios
        // locais ainda não têm pasta.
        const localPromessa: Promise<Resposta & { data?: DashboardData }> = filtro
          ? Promise.resolve({
              ok: true,
              data: { maquinas: [], totalRelatorios: 0, erros: [] } as DashboardData
            })
          : app.getDashboardData();

        const [local, nuvem] = await Promise.all([localPromessa, nuvemPromessa]);

        if (!local.ok) throw new Error(local.message || 'Não foi possível ler os relatórios.');

        const locais = resumoLocal(local.data || {});
        const remotas = nuvem.ok ? resumoNuvem(nuvem) : [];
        setMaquinas(mesclarMaquinas(locais, remotas));
        setTotalLocal(filtro ? 0 : local.data?.totalRelatorios || 0);
        setErrosArquivos(local.data?.erros?.length || 0);
        setAtualizadoEm(
          local.data?.gerado ? new Date(local.data.gerado).toLocaleString('pt-BR') : ''
        );

        if (nuvem.ok) {
          setNuvemTotal(Number(nuvem.totalRelatorios) || 0);
          setNuvemErro(null);
        } else {
          setNuvemTotal(0);
          setNuvemErro(
            conta.offline ? null : nuvem.message || 'Não foi possível ler os dados da nuvem.'
          );
        }

        setCarregado(true);
      } catch (falha) {
        setErroDashboard(falha instanceof Error ? falha.message : String(falha));
      } finally {
        setCarregando(false);
      }
    },
    [conta.offline]
  );

  const iniciado = useRef(false);
  useEffect(() => {
    if (iniciado.current) return;
    iniciado.current = true;
    const app = getFpApp();
    app.onProgress(({ percent: valor, status }) => {
      setPercent(valor);
      setMensagemAuditoria(status);
      setAuditStatus(valor >= 100 ? 'CONCLUÍDA' : 'EM EXECUÇÃO');
    });
    app.onFinished(({ ok, message }) => {
      setAuditoriaRodando(false);
      setAuditoriaExecutada(true);
      setAuditStatus(ok ? 'CONCLUÍDA' : 'FINALIZADA');
      setMensagemAuditoria(message || '');
      if (ok) {
        setPercent(100);
        void carregarDashboard();
      }
    });
    app.onSyncProgress(({ phase, done, total }) => {
      setDicaSync(phase === 'scan' ? `Verificando ${done} de ${total}...` : `Copiando ${done} de ${total}...`);
    });
    app.onCloudProgress((dados) => setNuvemProgresso(dados));
    app.onImportProgress((dados) => setImportProgresso(dados));
    app.onSyncCloudProgress((dados) => setSyncCloudProgresso(dados));
    void carregarDashboard();
    void carregarPastas();
  }, [carregarDashboard, carregarPastas]);

  const abrirPagina = (destino: Pagina) => setPagina(destino);

  async function iniciarAuditoria() {
    setAuditoriaRodando(true);
    setAuditoriaExecutada(true);
    setAuditStatus('EM EXECUÇÃO');
    setMensagemAuditoria('Abrindo o PowerShell para iniciar as verificações...');
    try {
      const resposta = await getFpApp().startAudit(setor);
      if (!resposta.ok) {
        setAuditoriaRodando(false);
        setAuditStatus('ERRO');
        setMensagemAuditoria(resposta.message || 'Não foi possível iniciar a auditoria.');
      }
    } catch (falha) {
      setAuditoriaRodando(false);
      setAuditStatus('ERRO');
      setMensagemAuditoria(falha instanceof Error ? falha.message : String(falha));
    }
  }

  async function gerarDashboard() {
    setGerando(true);
    setStatusRelatorio('Consolidando relatórios...');
    try {
      const resposta = await getFpApp().generateDashboard();
      setStatusRelatorio(resposta.message || 'Não foi possível gerar o painel.');
    } catch (falha) {
      setStatusRelatorio(`Erro: ${falha instanceof Error ? falha.message : String(falha)}`);
    } finally {
      setGerando(false);
    }
  }

  async function executarAcao(
    chave: string,
    acao: () => Promise<Resposta>,
    avisarSempre = false
  ) {
    setAcaoEmAndamento(chave);
    try {
      const resposta = await acao();
      if (avisarSempre || !resposta.ok) alert(resposta.message);
    } catch (falha) {
      alert(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setAcaoEmAndamento(null);
    }
  }

  function abrirBitlocker() {
    void executarAcao('bitlocker', () => getFpApp().openBitlocker());
  }

  function configurarPoliticasBitlocker() {
    const confirmado = confirm(
      'Esta ação irá desativar as políticas de BitLocker da seção Unidades de Dados Removíveis, atualizar as políticas locais e reiniciar o computador imediatamente ao final. Salve seu trabalho antes de continuar. Deseja continuar?'
    );
    if (!confirmado) return;
    void executarAcao('gpedit', () => getFpApp().openGpedit(), true);
  }

  function rebaixarAdministradores() {
    void executarAcao('demote', () => getFpApp().demoteLocalAdmins(), true);
  }

  function abrirOutrosUsuarios() {
    void executarAcao('usuarios', () => getFpApp().openOtherUsers());
  }

  function abrirPastaRede(chave: 'glpi-bitdefender' | 'audit-network') {
    void executarAcao(chave, () => getFpApp().openNetworkFolder(chave));
  }

  function repararDominio() {
    const confirmado = confirm(
      'Esta ação tentará restabelecer a relação de confiança deste computador com o domínio da empresa.\n\nPrimeiro será usada a identidade atual. Se não for suficiente, o Windows pedirá uma conta com permissão no domínio; a senha não é armazenada.\n\nÉ necessário estar conectado à rede da empresa. Deseja continuar?'
    );
    if (!confirmado) return;
    void executarAcao('dominio', () => getFpApp().repairDomainTrust(), true);
  }

  async function sincronizarRelatorios() {
    setSincronizando(true);
    setDicaSync('Aguardando seleção da pasta...');
    try {
      const resposta = await getFpApp().syncReports();
      if (!resposta.cancelled && !resposta.cancelado) alert(resposta.message);
    } catch (falha) {
      alert(`Erro: ${falha instanceof Error ? falha.message : String(falha)}`);
    } finally {
      setSincronizando(false);
      setDicaSync(ROTULO_SYNC);
    }
  }

  function trocarPasta(id: string) {
    pastaRef.current = id;
    setPastaDashboard(id);
    void carregarDashboard(id);
  }

  async function enviarParaNuvem(pastaId: string) {
    setNuvemEnviando(true);
    setNuvemResultado('');
    setNuvemProgresso(null);
    try {
      const resposta = await getFpApp().cloudUpload(pastaId || undefined);
      setNuvemResultado(resposta.message || '');
      await carregarPastas();
      await carregarDashboard(pastaRef.current);
    } catch (falha) {
      setNuvemResultado(`Erro: ${falha instanceof Error ? falha.message : String(falha)}`);
    } finally {
      setNuvemEnviando(false);
    }
  }

  function abrirRelatorios() {
    void executarAcao('relatorios', () => getFpApp().openReports('portable'));
  }

  function abrirDesktop() {
    void executarAcao('desktop', () => getFpApp().openDesktop());
  }

  function selecionarFerramenta(chave: ToolKey) {
    setFerramenta(chave);
    abrirPagina('tools');
  }

  const tituloPagina = TITULOS[pagina];
  const rotuloAuditoria = auditoriaRodando
    ? 'Auditoria iniciada...'
    : auditoriaExecutada
      ? '▶ Iniciar nova auditoria'
      : '▶ Iniciar verificações';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/logo-farma-ponte.png" alt="Farma Ponte" />
          <div>
            <strong>Auditoria TI</strong>
            <span>FARMA PONTE</span>
          </div>
        </div>

        <div className="sidebar-rolagem">
        <div className="side-label">ESPAÇO DE TRABALHO</div>
        <button className={pagina === 'home' ? 'nav active' : 'nav'} onClick={() => abrirPagina('home')}>
          <span>▦</span> Dashboard técnico
        </button>
        <button
          className={pagina === 'diretoria' ? 'nav active' : 'nav'}
          onClick={() => abrirPagina('diretoria')}
        >
          <span>▥</span> Dashboard da diretoria
        </button>
        <button
          className={pagina === 'audit' ? 'nav active' : 'nav'}
          onClick={() => abrirPagina('audit')}
        >
          <span>◉</span> Nova auditoria
        </button>
        <button
          className={pagina === 'reports' ? 'nav active' : 'nav'}
          onClick={() => abrirPagina('reports')}
        >
          <span>▤</span> Relatórios e exportações
        </button>
        <button
          className={pagina === 'historico' ? 'nav active' : 'nav'}
          onClick={() => abrirPagina('historico')}
        >
          <span>▦</span> Histórico de auditorias
        </button>
        <button
          className={pagina === 'cloud' ? 'nav active' : 'nav'}
          onClick={() => abrirPagina('cloud')}
        >
          <span>☁</span> Nuvem de auditorias
        </button>
        {conta.papel !== 'tecnico' ? (
          <button
            className={pagina === 'admin' ? 'nav active' : 'nav'}
            onClick={() => abrirPagina('admin')}
          >
            <span>♙</span> Administração
          </button>
        ) : null}
        <button
          className={pagina === 'conta' ? 'nav active' : 'nav'}
          onClick={() => abrirPagina('conta')}
        >
          <span>⚙</span> Minha conta
        </button>

        <div className="side-label group-label">FERRAMENTAS DE TI</div>

        <details className="tool-group" open>
          <summary>
            <span>▣</span> Segurança e criptografia
          </summary>
          <SideTool
            icone="◈"
            titulo="Gerenciar BitLocker"
            descricao="Unidades removíveis"
            onClick={abrirBitlocker}
            desabilitado={acaoEmAndamento === 'bitlocker'}
          />
          <SideTool
            icone="⚙"
            titulo="Políticas de BitLocker"
            descricao="Configuração para USB"
            onClick={configurarPoliticasBitlocker}
            desabilitado={acaoEmAndamento === 'gpedit'}
          />
        </details>

        <details className="tool-group">
          <summary>
            <span>♙</span> Contas e permissões
          </summary>
          <SideTool
            icone="♙"
            titulo="Outros usuários"
            descricao="Contas do Windows"
            onClick={abrirOutrosUsuarios}
            desabilitado={acaoEmAndamento === 'usuarios'}
          />
          <SideTool
            icone="⇩"
            titulo="Administradores locais"
            descricao="Alterar usuários para padrão"
            onClick={rebaixarAdministradores}
            desabilitado={acaoEmAndamento === 'demote'}
          />
        </details>

        <details className="tool-group">
          <summary>
            <span>⌘</span> Domínio e infraestrutura
          </summary>
          <SideTool
            icone="⟳"
            titulo="Relação de confiança"
            descricao="Reparar vínculo com o domínio"
            onClick={repararDominio}
            desabilitado={acaoEmAndamento === 'dominio'}
          />
        </details>

        <details className="tool-group">
          <summary>
            <span>⌁</span> Rede e sincronização
          </summary>
          <SideTool
            icone="⇩"
            titulo="Instaladores GLPI e Bitdefender"
            descricao="Abrir compartilhamento da rede"
            onClick={() => abrirPastaRede('glpi-bitdefender')}
            desabilitado={acaoEmAndamento === 'glpi-bitdefender'}
          />
          <SideTool
            icone="▰"
            titulo="Repositório de auditorias"
            descricao="Pasta de auditoria na rede"
            onClick={() => abrirPastaRede('audit-network')}
            desabilitado={acaoEmAndamento === 'audit-network'}
          />
          <SideTool
            icone="⇧"
            titulo="Sincronizar relatórios"
            descricao={dicaSync}
            onClick={() => void sincronizarRelatorios()}
            desabilitado={sincronizando}
          />
        </details>

        {GRUPOS_FERRAMENTAS.map((grupo) => (
          <details className="tool-group" key={grupo.titulo}>
            <summary>
              <span>{grupo.icone}</span> {grupo.titulo}
            </summary>
            {grupo.ferramentas.map((chave) => (
              <SideTool
                key={chave}
                icone={ICONES_FERRAMENTA[chave]}
                titulo={TOOL_META[chave][0]}
                descricao={TOOL_META[chave][1]}
                onClick={() => selecionarFerramenta(chave)}
              />
            ))}
          </details>
        ))}

        <details className="tool-group">
          <summary>
            <span>▣</span> Microsoft Office
          </summary>
          <SideTool
            icone="Ⓞ"
            titulo="Auditoria do Office"
            descricao="Ativação, versão e conta Microsoft 365"
            onClick={() => abrirPagina('office')}
          />
        </details>

        </div>

        <div className="sidebar-bottom">
          <div className="conta-ativa">
            <b>{conta.nome || conta.email}</b>
            <small>
              {conta.papel === 'total'
                ? 'Acesso total'
                : conta.papel === 'admin'
                  ? 'Administrador'
                  : 'Técnico'}
            </small>
          </div>
          <button className="sair-conta" onClick={onSair}>
            Sair
          </button>
          <br />
          <small>AUDITORIA TI · VERSÃO 1.12.1</small>
        </div>
      </aside>

      <main className="main" ref={mainRef}>
        <header>
          <div>
            <div className="eyebrow">FARMA PONTE / TECNOLOGIA DA INFORMAÇÃO</div>
            <h1 id="page-title">{tituloPagina.titulo}</h1>
            <p id="page-subtitle">{tituloPagina.subtitulo}</p>
          </div>
          <div className="header-right">
            <span className="live">
              <i /> {conta.offline ? 'Sessão lembrada' : 'Local + nuvem'}
            </span>
            <span className="version">VERSÃO 1.12.1</span>
          </div>
        </header>

        {conta.offline ? (
          <div className="offline-banner">
            {aviso || 'Sem conexão com a nuvem. Usando a sessão lembrada; as auditorias podem ser enviadas depois.'}
          </div>
        ) : null}

        {pagina === 'home' && (
          <DashboardView
            carregado={carregado}
            maquinas={maquinas}
            totalLocal={totalLocal}
            errosArquivos={errosArquivos}
            atualizadoEm={atualizadoEm}
            nuvem={{
              conectado: !conta.offline,
              total: nuvemTotal,
              erro: nuvemErro
            }}
            pastas={pastas}
            pasta={pastaDashboard}
            onPasta={trocarPasta}
            carregando={carregando}
            erro={erroDashboard}
            onAtualizar={() => void carregarDashboard()}
            onIrParaRelatorios={() => abrirPagina('reports')}
            onIrParaAuditoria={() => abrirPagina('audit')}
          />
        )}

        {pagina === 'diretoria' && <DiretoriaView pastas={pastas} offline={Boolean(conta.offline)} />}

        {pagina === 'audit' && (
          <AuditView
            setor={setor}
            onSetor={setSetor}
            status={auditStatus}
            percent={percent}
            mensagem={mensagemAuditoria}
            rotuloBotao={rotuloAuditoria}
            desabilitado={auditoriaRodando}
            onIniciar={() => void iniciarAuditoria()}
          />
        )}

        {pagina === 'reports' && (
          <ReportsView
            status={statusRelatorio}
            gerando={gerando}
            onGerar={() => void gerarDashboard()}
            onAbrirRelatorios={abrirRelatorios}
            onAbrirPastaAplicativo={abrirRelatorios}
            onAbrirDesktop={abrirDesktop}
          />
        )}

        {pagina === 'historico' && (
          <HistoricoView
            conta={conta}
            pastas={pastas}
            onPastasAtualizadas={carregarPastas}
            onDadosAlterados={async () => {
              await carregarPastas();
              await carregarDashboard(pastaRef.current);
            }}
            importProgresso={importProgresso}
          />
        )}

        {pagina === 'cloud' && (
          <CloudView
            conta={conta}
            pastas={pastas}
            enviando={nuvemEnviando}
            progresso={nuvemProgresso}
            resultado={nuvemResultado}
            onEnviar={(pastaId) => void enviarParaNuvem(pastaId)}
            onAtualizarPastas={carregarPastas}
            syncProgresso={syncCloudProgresso}
          />
        )}

        {pagina === 'admin' && conta.papel !== 'tecnico' ? <AdminView conta={conta} /> : null}

        {pagina === 'conta' && <MinhaContaView conta={conta} />}

        {pagina === 'tools' && <ToolsView key={ferramenta ?? 'nenhuma'} tool={ferramenta} />}

        {pagina === 'office' && <OfficeView />}

        <footer>
          <span>© 2026 Farma Ponte · Auditoria TI</span>
          <span>Desenvolvido por Valdir Salinas · Uso interno corporativo</span>
        </footer>
      </main>
    </div>
  );
}
