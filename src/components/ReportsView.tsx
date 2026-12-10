'use client';

type Props = {
  status: string;
  gerando: boolean;
  onGerar: () => void;
  onAbrirRelatorios: () => void;
  onAbrirPastaAplicativo: () => void;
  onAbrirDesktop: () => void;
};

export default function ReportsView({
  status,
  gerando,
  onGerar,
  onAbrirRelatorios,
  onAbrirPastaAplicativo,
  onAbrirDesktop
}: Props) {
  return (
    <section id="reports-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">▤</span>
        <div>
          <h2>Relatórios e dados</h2>
          <p>Acesse os arquivos da auditoria, gere o consolidado e sincronize os resultados.</p>
        </div>
      </div>

      <div className="report-grid">
        <button
          className="report-card featured"
          id="generate-dashboard"
          onClick={onGerar}
          disabled={gerando}
        >
          <span className="report-icon">▦</span>
          <b>Gerar dashboard consolidado</b>
          <small>Atualizar o painel HTML a partir dos arquivos JSON de auditoria.</small>
          <span className="report-action">Gerar painel →</span>
        </button>

        <button className="report-card" id="open-reports" onClick={onAbrirRelatorios}>
          <span className="report-icon">▰</span>
          <b>Relatórios das auditorias</b>
          <small>Abrir os relatórios organizados por setor, computador e data.</small>
          <span className="report-action">Abrir pasta →</span>
        </button>

        <button className="report-card" id="open-portable" onClick={onAbrirPastaAplicativo}>
          <span className="report-icon">▣</span>
          <b>Pasta do aplicativo / pendrive</b>
          <small>Acessar os arquivos armazenados junto ao aplicativo portátil.</small>
          <span className="report-action">Explorar →</span>
        </button>

        <button className="report-card" id="open-desktop" onClick={onAbrirDesktop}>
          <span className="report-icon">⌂</span>
          <b>Área de Trabalho</b>
          <small>Acessar a pasta local de relatórios e arquivos do usuário.</small>
          <span className="report-action">Abrir local →</span>
        </button>
      </div>

      <p id="dashboard-status" className="inline-status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
