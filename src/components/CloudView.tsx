'use client';

import { useState, type FormEvent } from 'react';
import type { ProgressoNuvem, SituacaoNuvem } from '@/lib/fpApp';

type Props = {
  situacao: SituacaoNuvem | null;
  entrando: boolean;
  enviando: boolean;
  progresso: ProgressoNuvem | null;
  resultado: string;
  onEntrar: (email: string, senha: string) => Promise<string | null>;
  onSair: () => void;
  onEnviar: () => void;
};

export default function CloudView({
  situacao,
  entrando,
  enviando,
  progresso,
  resultado,
  onEntrar,
  onSair,
  onEnviar
}: Props) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erroLogin, setErroLogin] = useState('');

  async function entrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErroLogin('');
    const mensagem = await onEntrar(email.trim(), senha);
    setSenha('');
    if (mensagem) setErroLogin(mensagem);
  }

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
            Envie as auditorias deste computador para a base central e acompanhe o parque inteiro no
            dashboard.
          </p>
        </div>
      </div>

      {!situacao ? (
        <div className="panel">
          <div className="empty-state">Consultando a configuração da nuvem...</div>
        </div>
      ) : null}

      {situacao && !situacao.configurada ? (
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2>Nuvem não configurada</h2>
              <p>Faltam o endereço e a chave do projeto Supabase.</p>
            </div>
            <span className="status-pill">AGUARDANDO CONFIGURAÇÃO</span>
          </div>
          <p className="muted">
            Preencha os campos abaixo no arquivo <b>resources/config.json</b>, ao lado do aplicativo,
            e abra a tela novamente.
          </p>
          <pre className="codigo">
            {`"supabase": {
  "url": "https://seu-projeto.supabase.co",
  "chave": "sb_publishable_..."
}`}
          </pre>
        </div>
      ) : null}

      {situacao && situacao.configurada && !situacao.conectado ? (
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2>Entrar na nuvem</h2>
              <p>Use o e-mail e a senha cadastrados no Supabase.</p>
            </div>
            <span className="status-pill">{entrando ? 'ENTRANDO...' : 'DESCONECTADO'}</span>
          </div>

          <form className="cloud-form" onSubmit={entrar}>
            <label htmlFor="cloud-email">E-mail</label>
            <input
              id="cloud-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              placeholder="tecnico@empresa.com.br"
              required
              disabled={entrando}
            />
            <label htmlFor="cloud-senha">Senha</label>
            <input
              id="cloud-senha"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(evento) => setSenha(evento.target.value)}
              placeholder="Sua senha"
              required
              disabled={entrando}
            />
            <div className="cloud-actions">
              <button className="primary" type="submit" disabled={entrando}>
                {entrando ? 'Entrando...' : 'Entrar'}
              </button>
              <span className="muted">A senha não é gravada neste computador.</span>
            </div>
          </form>

          {erroLogin ? (
            <p className="inline-status" aria-live="polite">
              {erroLogin}
            </p>
          ) : null}
        </div>
      ) : null}

      {situacao && situacao.configurada && situacao.conectado ? (
        <div className="panel">
          <div className="panel-head">
            <div>
              <h2>Enviar auditorias para a nuvem</h2>
              <p>São enviadas apenas auditorias novas. Relatórios já enviados são ignorados.</p>
            </div>
            <span className="status-pill">CONECTADO</span>
          </div>

          <div className="cloud-account">
            <span className="status-tag status-ok">Conectado</span>
            <b>{situacao.email}</b>
            <small>· sessão válida somente enquanto o aplicativo estiver aberto</small>
          </div>

          <div className="cloud-actions">
            <button className="primary" onClick={onEnviar} disabled={enviando}>
              {enviando ? 'Enviando...' : 'Enviar auditorias novas'}
            </button>
            <span className="muted">O envio não altera nem apaga os arquivos locais.</span>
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

          <div style={{ marginTop: '20px' }}>
            <button className="text-button" onClick={onSair}>
              Sair da nuvem
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
