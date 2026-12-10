'use client';

import { useState } from 'react';
import { getFpApp, type DadosOffice } from '@/lib/fpApp';

const NOTA_PADRAO =
  'Diagnóstico local concluído. A conta exibida é a que foi encontrada no perfil atual do Windows; pode não representar todas as identidades usadas nos aplicativos.';

export default function OfficeView() {
  const [status, setStatus] = useState('AGUARDANDO');
  const [dados, setDados] = useState<DadosOffice | null>(null);
  const [erro, setErro] = useState('');
  const [executando, setExecutando] = useState(false);
  const [executou, setExecutou] = useState(false);

  async function executar() {
    setExecutando(true);
    setStatus('EM EXECUÇÃO');
    setDados(null);
    setErro('');
    try {
      const resposta = await getFpApp().checkOffice();
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível concluir a verificação.');
      setDados(resposta.data || {});
      setStatus('CONCLUÍDA');
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : String(falha));
      setStatus('ERRO');
    } finally {
      setExecutando(false);
      setExecutou(true);
    }
  }

  const rotulo = executando ? 'Verificando...' : executou ? 'Executar novamente' : 'Executar verificação';

  const linhas: Array<[string, string]> = dados
    ? [
        ['Produto', dados.product],
        ['Estado de ativação', dados.activation],
        ['Versão', dados.version],
        ['Arquitetura', dados.architecture],
        ['Tipo de instalação', dados.installation],
        ['Aplicativos detectados', (dados.apps || []).join(', ') || 'Não identificados'],
        ['Conta Microsoft 365', dados.account],
        ['Origem da conta', dados.accountSource]
      ].map(([rotuloLinha, valor]) => [String(rotuloLinha), String(valor || 'Não identificado')])
    : [];

  return (
    <section id="office-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">Ⓞ</span>
        <div>
          <h2>Auditoria do Microsoft Office</h2>
          <p>
            Verificação independente. Os resultados aparecem somente nesta tela e não são enviados aos
            relatórios oficiais.
          </p>
        </div>
      </div>

      <div className="panel office-panel">
        <div className="panel-head">
          <div>
            <h2>Diagnóstico local do Office</h2>
            <p>
              Identifica produto, versão, arquitetura, estado de ativação e contas disponíveis no perfil
              atual.
            </p>
          </div>
          <span className="status-pill" id="office-status">
            {status}
          </span>
        </div>

        <button
          className="primary office-run"
          id="run-office-check"
          onClick={executar}
          disabled={executando}
        >
          {rotulo}
        </button>
        <p className="muted">
          A consulta é somente leitura. Nenhuma configuração, licença ou conta será alterada.
        </p>

        <div id="office-results" className="office-results">
          {erro ? (
            <div className="empty-state">{erro}</div>
          ) : executando ? (
            <div className="empty-state">Consultando informações locais do Office...</div>
          ) : dados ? (
            <>
              <div className="office-summary">
                <span
                  className={`status-tag ${
                    dados.activation === 'Ativado' ? 'status-ok' : 'status-warn'
                  }`}
                >
                  {dados.activation || 'Não identificado'}
                </span>
                <strong>{dados.product || 'Office não identificado'}</strong>
              </div>
              <div className="office-table">
                {linhas.map(([rotuloLinha, valor]) => (
                  <div key={rotuloLinha}>
                    <span>{rotuloLinha}</span>
                    <b>{valor}</b>
                  </div>
                ))}
              </div>
              <p className="muted office-note">{dados.note || NOTA_PADRAO}</p>
            </>
          ) : (
            <div className="empty-state">
              Clique em “Executar verificação” para consultar este computador.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
