'use client';

import type { Conta, ProgressoNuvem } from '@/lib/fpApp';

const NOMES_PAPEL: Record<string, string> = {
  tecnico: 'Técnico',
  admin: 'Administrador',
  total: 'Acesso total'
};

type Props = {
  conta: Conta;
  enviando: boolean;
  progresso: ProgressoNuvem | null;
  resultado: string;
  onEnviar: () => void;
};

export default function CloudView({ conta, enviando, progresso, resultado, onEnviar }: Props) {
  const percentual = progresso
    ? Math.round((progresso.feitos / Math.max(1, progresso.total)) * 100)
    : 0;

  return (
    <section id="cloud-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">☁</span>
        <div>
          <h2>Nuvem de auditorias</h2>
          <p>
            Envie as auditorias deste computador para a base central. O dashboard passa a somar os
            dados de todos os técnicos.
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Enviar auditorias</h2>
            <p>São enviadas apenas auditorias novas. Relatórios já enviados são ignorados.</p>
          </div>
          <span className="status-pill">{conta.offline ? 'SEM CONEXÃO' : 'CONECTADO'}</span>
        </div>

        <div className="cloud-account">
          <span className={`status-tag ${conta.offline ? 'status-warn' : 'status-ok'}`}>
            {conta.offline ? 'Sessão lembrada' : 'Conectado'}
          </span>
          <b>{conta.nome || conta.email}</b>
          <small>
            · {NOMES_PAPEL[String(conta.papel)] || 'Técnico'} · {conta.email}
          </small>
        </div>

        {conta.offline ? (
          <p className="login-info">
            Sem conexão com a nuvem neste momento. O envio para a nuvem vai falhar, mas a cópia dos
            relatórios para a pasta escolhida continua funcionando.
          </p>
        ) : null}

        <div className="cloud-actions">
          <button className="primary" onClick={onEnviar} disabled={enviando}>
            {enviando ? 'Enviando...' : 'Enviar auditorias novas'}
          </button>
          <span className="muted">
            Envia para a nuvem e, em seguida, copia os relatórios novos para a pasta que você escolher.
          </span>
        </div>

        {progresso ? (
          <div className="progress-card" style={{ marginTop: '16px' }}>
            <div className="progress-top">
              <b>Progresso do envio</b>
              <strong>{percentual}%</strong>
            </div>
            <div className="progress-track">
              <div style={{ width: `${percentual}%` }} />
            </div>
            <p>
              {progresso.feitos} de {progresso.total} · {progresso.arquivo}
            </p>
          </div>
        ) : null}

        {resultado ? (
          <p
            id="cloud-status"
            className="inline-status"
            aria-live="polite"
            style={{ whiteSpace: 'pre-line' }}
          >
            {resultado}
          </p>
        ) : null}
      </div>

      <div className="panel" style={{ marginTop: '18px' }}>
        <div className="panel-head">
          <div>
            <h2>Como funciona</h2>
            <p>O aplicativo continua funcionando offline.</p>
          </div>
        </div>
        <p className="muted" style={{ lineHeight: 1.8 }}>
          Cada auditoria é gravada com um código único. Se o mesmo arquivo for enviado novamente, ele
          é ignorado, sem duplicar dados. Depois do envio, o aplicativo abre a seleção de pasta
          (normalmente a auditoria na rede) e copia para lá apenas os relatórios que ainda não
          existem: nenhum arquivo é sobrescrito ou excluído. O envio não altera os relatórios locais.
        </p>
      </div>
    </section>
  );
}
