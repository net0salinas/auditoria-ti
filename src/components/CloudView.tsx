'use client';

import { useState } from 'react';
import { getFpApp, type Conta, type Pasta, type ProgressoNuvem } from '@/lib/fpApp';

const NOMES_PAPEL: Record<string, string> = {
  tecnico: 'Técnico',
  admin: 'Administrador',
  total: 'Acesso total'
};

type Props = {
  conta: Conta;
  pastas: Pasta[];
  enviando: boolean;
  progresso: ProgressoNuvem | null;
  resultado: string;
  onEnviar: (pastaId: string) => void;
  onAtualizarPastas: () => Promise<void>;
};

export default function CloudView({
  conta,
  pastas,
  enviando,
  progresso,
  resultado,
  onEnviar,
  onAtualizarPastas
}: Props) {
  const podeGerenciar = conta.papel === 'admin' || conta.papel === 'total';

  const [escolhendo, setEscolhendo] = useState(false);
  const [pastaSelecionada, setPastaSelecionada] = useState('');
  const [novaPasta, setNovaPasta] = useState('');
  const [criando, setCriando] = useState(false);
  const [erroPasta, setErroPasta] = useState('');
  const [editandoId, setEditandoId] = useState('');
  const [nomeEdicao, setNomeEdicao] = useState('');
  const [mensagemPasta, setMensagemPasta] = useState('');

  const percentual = progresso
    ? Math.round((progresso.feitos / Math.max(1, progresso.total)) * 100)
    : 0;

  async function criarPasta() {
    const nome = novaPasta.trim();
    if (nome.length < 2) {
      setErroPasta('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    setCriando(true);
    setErroPasta('');
    try {
      const resposta = await getFpApp().pastasCriar(nome);
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível criar a pasta.');
      setNovaPasta('');
      if (resposta.id) setPastaSelecionada(resposta.id);
      await onAtualizarPastas();
    } catch (falha) {
      setErroPasta(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setCriando(false);
    }
  }

  async function salvarNome(pasta: Pasta) {
    const nome = nomeEdicao.trim();
    if (nome.length < 2) {
      setMensagemPasta('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    const resposta = await getFpApp().pastasRenomear({ id: pasta.id, nome });
    if (!resposta.ok) {
      setMensagemPasta(resposta.message || 'Não foi possível renomear.');
      return;
    }
    setEditandoId('');
    setMensagemPasta('Pasta renomeada.');
    await onAtualizarPastas();
  }

  async function excluirPasta(pasta: Pasta) {
    const confirmado = confirm(
      `Excluir a pasta "${pasta.nome}"?\n\nAs auditorias dela não são apagadas: passam para "Sem pasta".`
    );
    if (!confirmado) return;
    const resposta = await getFpApp().pastasExcluir(pasta.id);
    if (!resposta.ok) {
      setMensagemPasta(resposta.message || 'Não foi possível excluir.');
      return;
    }
    if (pastaSelecionada === pasta.id) setPastaSelecionada('');
    setMensagemPasta('Pasta excluída.');
    await onAtualizarPastas();
  }

  return (
    <section id="cloud-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">☁</span>
        <div>
          <h2>Nuvem de auditorias</h2>
          <p>
            Envie as auditorias deste computador para a base central, organizadas em pastas, e
            acompanhe o parque inteiro no dashboard.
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
          <small>· {NOMES_PAPEL[String(conta.papel)] || 'Técnico'} · {conta.email}</small>
        </div>

        {conta.offline ? (
          <p className="login-info">
            Sem conexão com a nuvem neste momento. O envio para a nuvem vai falhar, mas a cópia dos
            relatórios para a pasta escolhida continua funcionando.
          </p>
        ) : null}

        {!escolhendo ? (
          <div className="cloud-actions">
            <button className="primary" onClick={() => setEscolhendo(true)} disabled={enviando}>
              {enviando ? 'Enviando...' : 'Enviar auditorias novas'}
            </button>
            <span className="muted">
              Envia para a nuvem e, em seguida, copia os relatórios novos para a pasta que você
              escolher.
            </span>
          </div>
        ) : (
          <div className="pasta-escolha">
            <p className="muted">Escolha onde guardar estas auditorias na nuvem.</p>

            <div className="pasta-lista">
              <label className={`pasta-item${pastaSelecionada === '' ? ' ativa' : ''}`}>
                <input
                  type="radio"
                  name="pasta"
                  checked={pastaSelecionada === ''}
                  onChange={() => setPastaSelecionada('')}
                />
                <span>
                  <b>Sem pasta</b>
                  <small>Ficam sem agrupamento.</small>
                </span>
              </label>

              {pastas.map((pasta) => (
                <label
                  key={pasta.id}
                  className={`pasta-item${pastaSelecionada === pasta.id ? ' ativa' : ''}`}
                >
                  <input
                    type="radio"
                    name="pasta"
                    checked={pastaSelecionada === pasta.id}
                    onChange={() => setPastaSelecionada(pasta.id)}
                  />
                  <span>
                    <b>{pasta.nome}</b>
                    <small>{pasta.total} auditoria(s)</small>
                  </span>
                </label>
              ))}
            </div>

            <div className="pasta-nova">
              <input
                value={novaPasta}
                onChange={(evento) => setNovaPasta(evento.target.value)}
                placeholder="Nome da nova pasta (ex.: Dezembro 2026)"
                maxLength={60}
                disabled={criando}
              />
              <button className="mini-btn" type="button" onClick={() => void criarPasta()} disabled={criando}>
                {criando ? 'Criando...' : 'Criar pasta'}
              </button>
            </div>

            {erroPasta ? (
              <p className="login-msg" aria-live="polite">
                {erroPasta}
              </p>
            ) : null}

            <div className="cloud-actions">
              <button
                className="primary"
                onClick={() => {
                  setEscolhendo(false);
                  onEnviar(pastaSelecionada);
                }}
                disabled={enviando}
              >
                {enviando ? 'Enviando...' : 'Enviar para esta pasta'}
              </button>
              <button className="text-button" type="button" onClick={() => setEscolhendo(false)}>
                Cancelar
              </button>
            </div>
          </div>
        )}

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
            <h2>Pastas na nuvem</h2>
            <p>
              {pastas.length} pasta(s).{' '}
              {podeGerenciar
                ? 'Você pode renomear e excluir.'
                : 'Somente administradores renomeiam ou excluem.'}
            </p>
          </div>
          <button className="text-button" onClick={() => void onAtualizarPastas()}>
            Atualizar ↻
          </button>
        </div>

        <div className="table-scroll">
          <table className="user-table">
            <thead>
              <tr>
                <th>Pasta</th>
                <th>Auditorias</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {pastas.map((pasta) => (
                <tr key={pasta.id}>
                  <td>
                    {editandoId === pasta.id ? (
                      <input
                        className="editar-pasta"
                        value={nomeEdicao}
                        onChange={(evento) => setNomeEdicao(evento.target.value)}
                        maxLength={60}
                        autoFocus
                      />
                    ) : (
                      <strong>{pasta.nome}</strong>
                    )}
                  </td>
                  <td>{pasta.total}</td>
                  <td>
                    {podeGerenciar ? (
                      editandoId === pasta.id ? (
                        <div className="user-actions">
                          <button className="mini-btn" onClick={() => void salvarNome(pasta)}>
                            Salvar
                          </button>
                          <button className="mini-btn" onClick={() => setEditandoId('')}>
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="user-actions">
                          <button
                            className="mini-btn"
                            onClick={() => {
                              setEditandoId(pasta.id);
                              setNomeEdicao(pasta.nome);
                            }}
                          >
                            Renomear
                          </button>
                          <button className="mini-btn" onClick={() => void excluirPasta(pasta)}>
                            Excluir
                          </button>
                        </div>
                      )
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {!pastas.length ? (
                <tr>
                  <td colSpan={3} className="empty-state">
                    Nenhuma pasta criada ainda. Use "Enviar auditorias novas" para criar a primeira.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        {mensagemPasta ? (
          <p className="inline-status" aria-live="polite">
            {mensagemPasta}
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
          existem: nenhum arquivo é sobrescrito ou excluído.
        </p>
      </div>
    </section>
  );
}
