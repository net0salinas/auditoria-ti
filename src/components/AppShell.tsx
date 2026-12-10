'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import AuditView from './AuditView';
import DashboardView from './DashboardView';
import OfficeView from './OfficeView';
import ReportsView from './ReportsView';
import ToolsView from './ToolsView';
import { getFpApp, type DashboardData, type Resposta } from '@/lib/fpApp';
import { TOOL_META, type ToolKey } from '@/lib/tools';

type Pagina = 'home' | 'audit' | 'reports' | 'tools' | 'office';

const TITULOS: Record<Pagina, { titulo: string; subtitulo: string }> = {
  home: {
    titulo: 'Visão executiva',
    subtitulo: 'Acompanhe a saúde e a conformidade do parque de computadores.'
  },
  audit: {
    titulo: 'Nova auditoria',
    subtitulo: 'Configure o setor e acompanhe as etapas de verificação.'
  },
  reports: {
    titulo: 'Relatórios e dados',
    subtitulo: 'Acesse os arquivos gerados e os dados consolidados.'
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

export default function AppShell() {
  const [pagina, setPagina] = useState<Pagina>('home');

  // Dashboard
  const [dados, setDados] = useState<DashboardData | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erroDashboard, setErroDashboard] = useState<string | null>(null);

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

  const carregarDashboard = useCallback(async () => {
    setCarregando(true);
    setErroDashboard(null);
    try {
      const resposta = await getFpApp().getDashboardData();
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível ler os relatórios.');
      setDados(resposta.data || {});
    } catch (falha) {
      setErroDashboard(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setCarregando(false);
    }
  }, []);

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
    void carregarDashboard();
  }, [carregarDashboard]);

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
      if (!resposta.cancelled) alert(resposta.message);
    } catch (falha) {
      alert(`Erro: ${falha instanceof Error ? falha.message : String(falha)}`);
    } finally {
      setSincronizando(false);
      setDicaSync(ROTULO_SYNC);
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

        <div className="side-label">ESPAÇO DE TRABALHO</div>
        <button className={pagina === 'home' ? 'nav active' : 'nav'} onClick={() => abrirPagina('home')}>
          <span>▦</span> Dashboard executivo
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

        <div className="sidebar-bottom">
          <span className="dot" /> Aplicativo portátil · sem instalação
          <br />
          <small>AUDITORIA TI · VERSÃO 1.11.0</small>
        </div>
      </aside>

      <main className="main">
        <header>
          <div>
            <div className="eyebrow">FARMA PONTE / TECNOLOGIA DA INFORMAÇÃO</div>
            <h1 id="page-title">{tituloPagina.titulo}</h1>
            <p id="page-subtitle">{tituloPagina.subtitulo}</p>
          </div>
          <div className="header-right">
            <span className="live">
              <i /> Dados locais
            </span>
            <span className="version">VERSÃO 1.11.0</span>
          </div>
        </header>

        {pagina === 'home' && (
          <DashboardView
            data={dados}
            carregando={carregando}
            erro={erroDashboard}
            onAtualizar={() => void carregarDashboard()}
            onIrParaRelatorios={() => abrirPagina('reports')}
            onIrParaAuditoria={() => abrirPagina('audit')}
          />
        )}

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
