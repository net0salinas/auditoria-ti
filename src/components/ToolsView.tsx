'use client';

import { useState } from 'react';
import { getFpApp, type ItemFerramenta } from '@/lib/fpApp';
import { TOOL_META, type ToolKey } from '@/lib/tools';

type Props = { tool: ToolKey | null };

export default function ToolsView({ tool }: Props) {
  const meta = tool ? TOOL_META[tool] : null;
  const [status, setStatus] = useState('AGUARDANDO');
  const [itens, setItens] = useState<ItemFerramenta[] | null>(null);
  const [nota, setNota] = useState('');
  const [erro, setErro] = useState('');
  const [executando, setExecutando] = useState(false);
  const [executou, setExecutou] = useState(false);

  async function executar() {
    if (!tool) return;
    setExecutando(true);
    setStatus('EM EXECUÇÃO');
    setItens(null);
    setErro('');
    setNota('');
    try {
      const resposta = await getFpApp().runToolCheck(tool);
      if (!resposta.ok) throw new Error(resposta.message || 'Falha na verificação.');
      setItens(resposta.items || []);
      setNota(
        resposta.note || 'Consulta local concluída. Os dados não foram gravados nos relatórios oficiais.'
      );
      setStatus('CONCLUÍDA');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
      setStatus('ERRO');
    } finally {
      setExecutando(false);
      setExecutou(true);
    }
  }

  const rotulo = executando
    ? 'Verificando...'
    : executou
      ? 'Executar novamente'
      : 'Executar verificação';

  return (
    <section id="tools-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">⚙</span>
        <div>
          <h2>Ferramentas de diagnóstico</h2>
          <p>
            Verificações opcionais e independentes. Os resultados aparecem somente nesta tela e não
            alteram os relatórios oficiais.
          </p>
        </div>
      </div>

      <div className="panel office-panel">
        <div className="panel-head">
          <div>
            <h2 id="tool-title">{meta ? meta[0] : 'Selecione uma ferramenta'}</h2>
            <p id="tool-description">
              {meta
                ? meta[1]
                : 'Escolha uma verificação no menu lateral para executar um diagnóstico local.'}
            </p>
          </div>
          <span className="status-pill" id="tool-status">
            {status}
          </span>
        </div>

        <button
          className="primary office-run"
          id="run-tool-check"
          onClick={executar}
          disabled={!tool || executando}
        >
          {rotulo}
        </button>

        <div id="tool-results" className="office-results">
          {!tool ? (
            <div className="empty-state">Nenhuma ferramenta selecionada.</div>
          ) : erro ? (
            <div className="empty-state">{erro}</div>
          ) : executando ? (
            <div className="empty-state">Coletando informações locais...</div>
          ) : itens ? (
            <>
              {itens.length ? (
                <div className="office-table">
                  {itens.map((item, indice) => (
                    <div key={`${item.label}-${indice}`}>
                      <span>{item.label}</span>
                      <b>{item.value ?? 'Não identificado'}</b>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty-state">Nenhum dado retornado.</div>
              )}
              <p className="muted office-note">{nota}</p>
            </>
          ) : (
            <div className="empty-state">Clique em “Executar verificação” para iniciar.</div>
          )}
        </div>
      </div>
    </section>
  );
}
