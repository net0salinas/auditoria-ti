'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getFpApp,
  type DadosPainel,
  type FiltroPainel,
  type Pasta
} from '@/lib/fpApp';
import { fmtPct, formatarNumero } from '@/lib/format';

type Props = {
  pastas: Pasta[];
  offline: boolean;
};

export default function DiretoriaView({ pastas, offline }: Props) {
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [pastaId, setPastaId] = useState('');
  const [dados, setDados] = useState<DadosPainel | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [gerando, setGerando] = useState<'pdf' | 'excel' | null>(null);

  // Filtros que valem para a tela e para os arquivos exportados. Só mudam ao
  // clicar em "Aplicar filtros", para o PDF e o Excel saírem iguais à tela.
  const [aplicados, setAplicados] = useState({ de: '', ate: '', pastaId: '' });

  const filtrosDe = useCallback(
    (estado: { de: string; ate: string; pastaId: string }): FiltroPainel => ({
      de: estado.de || undefined,
      ate: estado.ate || undefined,
      pastaId: estado.pastaId || undefined,
      pastaNome: pastas.find((item) => item.id === estado.pastaId)?.nome
    }),
    [pastas]
  );

  const carregar = useCallback(
    async (estado: { de: string; ate: string; pastaId: string }) => {
      setCarregando(true);
      setErro('');
      try {
        const resposta = await getFpApp().painelDiretoria(filtrosDe(estado));
        if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível carregar o painel.');
        setDados(resposta);
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : String(falha));
      } finally {
        setCarregando(false);
      }
    },
    [filtrosDe]
  );

  useEffect(() => {
    void carregar({ de: '', ate: '', pastaId: '' });
    // Primeira carga; os filtros seguintes são aplicados pelo botão.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const indicadores = dados?.indicadores;
  const auditadas = Number(indicadores?.auditadas) || 0;
  const aprovadas = Number(indicadores?.aprovadas) || 0;
  const reprovadas = Number(indicadores?.reprovadas) || 0;
  const comAtencao = Number(indicadores?.comAtencao) || 0;
  const taxa = Number(indicadores?.taxaAprovacao) || 0;

  const topErros = useMemo(
    () =>
      [...(dados?.topErros || [])].sort(
        (a, b) => b.percentual - a.percentual || b.maquinas - a.maquinas
      ),
    [dados]
  );

  const porMes = dados?.porMes || [];
  const porSetor = dados?.porSetor || [];
  const errosPorSetor = dados?.errosPorSetor || [];
  const setoresComErro = useMemo(
    () => [...new Set(errosPorSetor.map((item) => item.setor))],
    [errosPorSetor]
  );

  async function exportar(tipo: 'pdf' | 'excel') {
    setGerando(tipo);
    setMensagem('');
    try {
      const resposta =
        tipo === 'pdf'
          ? await getFpApp().painelPdf(filtrosDe(aplicados))
          : await getFpApp().painelExcel(filtrosDe(aplicados));
      if (!resposta.cancelado) setMensagem(resposta.message || '');
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setGerando(null);
    }
  }

  return (
    <section id="diretoria-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">▥</span>
        <div>
          <h2>Dashboard da diretoria</h2>
          <p>
            Aprovação das máquinas auditadas, erros mais encontrados e evolução mensal. Usa somente
            as auditorias enviadas à nuvem.
          </p>
        </div>
      </div>

      <div className="panel diretoria-painel">
        <div className="panel-head">
          <div>
            <h2>Filtros</h2>
            <p>Escolha o período e, se quiser, uma pasta específica.</p>
          </div>
          <span className="status-pill">{carregando ? 'CARREGANDO' : 'DADOS DA NUVEM'}</span>
        </div>

        <div className="historico-filtros">
          <div className="campo">
            <label htmlFor="dir-de">De</label>
            <input id="dir-de" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="dir-ate">Até</label>
            <input id="dir-ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="dir-pasta">Pasta</label>
            <select id="dir-pasta" value={pastaId} onChange={(e) => setPastaId(e.target.value)}>
              <option value="">Todas as pastas</option>
              {pastas.map((pasta) => (
                <option key={pasta.id} value={pasta.id}>
                  {pasta.nome}
                </option>
              ))}
            </select>
          </div>
          <button
            className="primary"
            onClick={() => {
              const estado = { de, ate, pastaId };
              setAplicados(estado);
              void carregar(estado);
            }}
            disabled={carregando}
          >
            {carregando ? 'Buscando...' : 'Aplicar filtros'}
          </button>
          <span className="diretoria-espaco" />
          <button
            className="mini-btn"
            onClick={() => void exportar('pdf')}
            disabled={gerando !== null || !auditadas}
          >
            {gerando === 'pdf' ? 'Gerando PDF...' : 'Gerar PDF'}
          </button>
          <button
            className="mini-btn"
            onClick={() => void exportar('excel')}
            disabled={gerando !== null || !auditadas}
          >
            {gerando === 'excel' ? 'Gerando Excel...' : 'Exportar Excel'}
          </button>
        </div>

        {offline ? (
          <p className="inline-status">
            Sem conexão com a nuvem. Esta visão depende das auditorias enviadas ao Supabase.
          </p>
        ) : null}
        {erro ? <p className="inline-status erro-texto">{erro}</p> : null}
        {mensagem ? (
          <p className="inline-status" style={{ whiteSpace: 'pre-line' }}>
            {mensagem}
          </p>
        ) : null}
      </div>

      <div className="diretoria-kpis">
        <article className="diretoria-kpi">
          <small>Máquinas auditadas</small>
          <strong>{carregando && !dados ? '—' : formatarNumero(auditadas)}</strong>
          <span>Computadores com auditoria no período</span>
        </article>
        <article className="diretoria-kpi aprovada">
          <small>Máquinas aprovadas</small>
          <strong>{carregando && !dados ? '—' : formatarNumero(aprovadas)}</strong>
          <span>Sem nenhum item reprovado</span>
        </article>
        <article className="diretoria-kpi reprovada">
          <small>Máquinas reprovadas</small>
          <strong>{carregando && !dados ? '—' : formatarNumero(reprovadas)}</strong>
          <span>Com pelo menos um item reprovado</span>
        </article>
        <article className="diretoria-kpi taxa">
          <small>Aprovação</small>
          <strong>{carregando && !dados ? '—' : fmtPct(taxa)}</strong>
          <span>Aprovadas ÷ auditadas</span>
        </article>
      </div>

      <div className="diretoria-aviso">
        <b>{formatarNumero(comAtencao)} máquina(s)</b> têm itens aguardando análise do técnico.
        Esses itens <b>não entram</b> no percentual de aprovação: o resultado considera apenas
        máquinas aprovadas e reprovadas.
      </div>

      <div className="diretoria-aviso resolvido">
        <b>Correções durante a auditoria:</b> todas as reprovações e itens com erro encontrados
        foram solucionados pelo técnico durante a avaliação.
      </div>

      <div className="diretoria-aviso selo">
        <b>Lacre:</b> todas as máquinas auditadas foram lacradas com o selo da equipe de T.I.
      </div>

      <div className="dashboard-grid">
        <article className="surface">
          <div className="surface-heading">
            <div>
              <h3>Maiores erros encontrados</h3>
              <p>Percentual de máquinas afetadas por verificação reprovada.</p>
            </div>
            <span className="mini-label">TOP {topErros.length || 0}</span>
          </div>
          <div className="chart-bars">
            {topErros.length ? (
              topErros.map((item) => (
                <div className="chart-row" key={item.erro}>
                  <span className="chart-name" title={item.erro}>
                    {item.erro}
                  </span>
                  <div className="chart-track">
                    <div
                      className="chart-fill"
                      style={{ width: `${Math.min(100, item.percentual)}%` }}
                    />
                  </div>
                  <span className="chart-value">
                    {fmtPct(item.percentual)}
                    <small> · {item.maquinas}</small>
                  </span>
                </div>
              ))
            ) : (
              <div className="empty-state">Nenhuma reprovação encontrada neste filtro.</div>
            )}
          </div>
        </article>

        <article className="surface">
          <div className="surface-heading">
            <div>
              <h3>Evolução mensal</h3>
              <p>Percentual de máquinas aprovadas em cada mês.</p>
            </div>
            <span className="mini-label">MENSAL</span>
          </div>
          <div className="chart-bars">
            {porMes.length ? (
              porMes.map((item) => (
                <div className="chart-row" key={item.mes}>
                  <span className="chart-name">{item.mes}</span>
                  <div className="chart-track">
                    <div
                      className="chart-fill verde"
                      style={{ width: `${Math.min(100, item.taxa)}%` }}
                    />
                  </div>
                  <span className="chart-value">
                    {fmtPct(item.taxa)}
                    <small> · {item.maquinas}</small>
                  </span>
                </div>
              ))
            ) : (
              <div className="empty-state">Sem histórico no período.</div>
            )}
          </div>
        </article>
      </div>

      <article className="surface">
        <div className="surface-heading">
          <div>
            <h3>Aprovação por setor</h3>
            <p>Máquinas aprovadas e reprovadas em cada área.</p>
          </div>
          <span className="mini-label">POR SETOR</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Setor</th>
                <th>Máquinas</th>
                <th>Aprovadas</th>
                <th>Reprovadas</th>
                <th>% de aprovação</th>
              </tr>
            </thead>
            <tbody>
              {porSetor.length ? (
                porSetor.map((item) => (
                  <tr key={item.setor}>
                    <td>
                      <strong>{item.setor}</strong>
                    </td>
                    <td>{formatarNumero(item.maquinas)}</td>
                    <td>
                      <span className="green-text">{formatarNumero(item.aprovadas)}</span>
                    </td>
                    <td>
                      <span className="red-text">{formatarNumero(item.reprovadas)}</span>
                    </td>
                    <td>
                      <span className={`status-tag ${item.taxa >= 80 ? 'status-ok' : item.taxa >= 50 ? 'status-warn' : 'status-bad'}`}>
                        {fmtPct(item.taxa)}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="empty-state">
                    Nenhuma auditoria encontrada no período.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>

      <article className="surface">
        <div className="surface-heading">
          <div>
            <h3>Maiores erros por setor</h3>
            <p>Percentual de máquinas do próprio setor afetadas pelo erro.</p>
          </div>
          <span className="mini-label">ATÉ 3 POR SETOR</span>
        </div>
        <div className="diretoria-setores">
          {setoresComErro.length ? (
            setoresComErro.map((setor) => (
              <div className="diretoria-setor" key={setor}>
                <h4>{setor}</h4>
                {errosPorSetor
                  .filter((item) => item.setor === setor)
                  .map((item) => (
                    <div className="diretoria-erro" key={`${setor}-${item.erro}`}>
                      <span title={item.erro}>{item.erro}</span>
                      <b>
                        {fmtPct(item.percentual)} <small>({item.maquinas})</small>
                      </b>
                    </div>
                  ))}
              </div>
            ))
          ) : (
            <div className="empty-state">Nenhum erro registrado neste filtro.</div>
          )}
        </div>
      </article>

      <div className="dashboard-foot">
        Indicadores calculados pela auditoria mais recente de cada máquina no período. Itens em
        atenção dependem de análise do técnico e não alteram o percentual de aprovação.
      </div>
    </section>
  );
}
