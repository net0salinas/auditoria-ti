'use client';

import { useMemo, useState } from 'react';
import type { DashboardData } from '@/lib/fpApp';
import { fmtPct, formatDate, formatarNumero, pct, statusOf } from '@/lib/format';

type Props = {
  data: DashboardData | null;
  carregando: boolean;
  erro: string | null;
  onAtualizar: () => void;
  onIrParaRelatorios: () => void;
  onIrParaAuditoria: () => void;
};

const CORES = { aprovado: '#159765', atencao: '#d58a1d', reprovado: '#df4545' };

export default function DashboardView({
  data,
  carregando,
  erro,
  onAtualizar,
  onIrParaRelatorios,
  onIrParaAuditoria
}: Props) {
  const [setor, setSetor] = useState('');

  const maquinas = data?.maquinas ?? [];
  const filtradas = useMemo(
    () => maquinas.filter((m) => !setor || m.setor === setor),
    [maquinas, setor]
  );
  const linhas = useMemo(() => filtradas.flatMap((m) => m.resultados ?? []), [filtradas]);

  const aprovado = linhas.filter((x) => statusOf(x) === 'APROVADO').length;
  const atencao = linhas.filter((x) => statusOf(x) === 'ATENCAO').length;
  const reprovado = linhas.filter((x) => statusOf(x) === 'REPROVADO').length;
  const total = aprovado + atencao + reprovado;

  const bom = pct(aprovado, total);
  const medio = pct(atencao, total);
  const ruim = pct(reprovado, total);

  const topReprovacoes = useMemo(() => {
    const porItem = new Map<string, Set<string>>();
    for (const linha of linhas) {
      if (statusOf(linha) !== 'REPROVADO') continue;
      const chave = String(linha.Item || linha.Categoria || 'Verificação não identificada');
      if (!porItem.has(chave)) porItem.set(chave, new Set());
      porItem.get(chave)!.add(String(linha.Computador));
    }
    return [...porItem]
      .map(([nome, conjunto]) => ({
        nome,
        quantidade: conjunto.size,
        valor: pct(conjunto.size, filtradas.length)
      }))
      .sort((a, b) => b.valor - a.valor || b.quantidade - a.quantidade)
      .slice(0, 5);
  }, [linhas, filtradas.length]);

  const setores = useMemo(
    () =>
      [...new Set(maquinas.map((m) => m.setor).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'pt-BR')
      ),
    [maquinas]
  );

  const gruposSetor = useMemo(() => {
    return (setor ? [setor] : setores).map((nomeSetor) => {
      const grupo = maquinas.filter((m) => m.setor === nomeSetor);
      const resultados = grupo.flatMap((m) => m.resultados ?? []);
      const n = (status: string) => resultados.filter((x) => statusOf(x) === status).length;
      const a = n('APROVADO');
      const w = n('ATENCAO');
      const f = n('REPROVADO');
      return { setor: nomeSetor, maquinas: grupo.length, a, w, f, taxa: pct(f, a + w + f) };
    });
  }, [maquinas, setores, setor]);

  const recentes = useMemo(
    () =>
      [...filtradas]
        .sort((a, b) => String(b.data).localeCompare(String(a.data)))
        .slice(0, 7),
    [filtradas]
  );

  const atualizadoEm = data?.gerado ? new Date(data.gerado).toLocaleString('pt-BR') : '—';
  const rodape = carregando
    ? 'Atualizando indicadores a partir dos arquivos JSON locais...'
    : erro
      ? `Não foi possível carregar os dados: ${erro}`
      : data
        ? `Dados atualizados em ${atualizadoEm} · ${data.totalRelatorios || 0} arquivo(s) de relatório · ${data.erros?.length || 0} arquivo(s) com erro de leitura.`
        : 'Preparando leitura dos relatórios locais...';

  return (
    <section id="home-page" className="page">
      <div className="hero">
        <div>
          <span className="tag">CENTRAL DE AUDITORIA DE TI</span>
          <h2>
            Visibilidade para agir.
            <br />
            <em>Conformidade para evoluir.</em>
          </h2>
          <p>Indicadores consolidados a partir dos relatórios existentes neste dispositivo.</p>
          <button className="primary" id="go-audit" onClick={onIrParaAuditoria}>
            ＋ Iniciar nova auditoria
          </button>
        </div>
        <div className="hero-art">
          <img
            className="hero-app-icon"
            src="/logo-farma-ponte.png"
            alt="Ícone oficial do aplicativo Auditoria TI"
          />
        </div>
      </div>

      <div className="section-heading">
        <div>
          <h3>Indicadores gerais</h3>
          <p>Considera a auditoria mais recente de cada computador.</p>
        </div>
        <div className="filter-wrap">
          <label htmlFor="dashboard-sector">Setor</label>
          <select
            id="dashboard-sector"
            value={setor}
            onChange={(evento) => setSetor(evento.target.value)}
          >
            <option value="">Todos os setores</option>
            {setores.map((nome) => (
              <option key={nome} value={nome}>
                {nome}
              </option>
            ))}
          </select>
          <button
            className="refresh"
            id="refresh-dashboard"
            title="Atualizar indicadores"
            onClick={onAtualizar}
          >
            ↻
          </button>
        </div>
      </div>

      <div className="metric-grid">
        <article className="metric">
          <div className="metric-top">
            <span>Computadores auditados</span>
            <i className="metric-icon blue">▣</i>
          </div>
          <strong id="metric-machines">{data ? formatarNumero(filtradas.length) : '—'}</strong>
          <small>Máquinas com auditoria registrada</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Conformidade</span>
            <i className="metric-icon green">✓</i>
          </div>
          <strong className="green-text" id="metric-compliance">
            {data ? fmtPct(pct(aprovado, total)) : '—'}
          </strong>
          <small>Verificações aprovadas</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Reprovações</span>
            <i className="metric-icon red">!</i>
          </div>
          <strong className="red-text" id="metric-failed">
            {data ? formatarNumero(reprovado) : '—'}
          </strong>
          <small>Itens reprovados no escopo atual</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Itens em atenção</span>
            <i className="metric-icon amber">△</i>
          </div>
          <strong className="amber-text" id="metric-attention">
            {data ? formatarNumero(atencao) : '—'}
          </strong>
          <small>Precisam de validação da equipe</small>
        </article>
      </div>

      <div className="dashboard-grid">
        <article className="surface">
          <div className="surface-heading">
            <div>
              <h3>Principais pontos de reprovação</h3>
              <p>Percentual de computadores afetados por verificação.</p>
            </div>
            <span className="mini-label">TOP 5</span>
          </div>
          <div id="failure-bars" className="chart-bars">
            {!data && !erro ? (
              <div className="empty-state">Carregando dados...</div>
            ) : erro ? (
              <div className="empty-state">
                Verifique se a pasta Relatorios existe junto ao aplicativo.
              </div>
            ) : topReprovacoes.length ? (
              topReprovacoes.map((item) => (
                <div className="chart-row" key={item.nome}>
                  <span className="chart-name" title={item.nome}>
                    {item.nome}
                  </span>
                  <div className="chart-track">
                    <div className="chart-fill" style={{ width: `${Math.min(100, item.valor)}%` }} />
                  </div>
                  <span className="chart-value">{fmtPct(item.valor)}</span>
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
              <h3>Distribuição de conformidade</h3>
              <p>Resultado das verificações avaliadas.</p>
            </div>
          </div>
          <div className="donut-wrap">
            <div
              className="donut"
              id="status-donut"
              style={
                data
                  ? {
                      background: `conic-gradient(${CORES.aprovado} 0 ${bom}%,${CORES.atencao} ${bom}% ${bom + medio}%,${CORES.reprovado} ${bom + medio}% 100%)`
                    }
                  : undefined
              }
            >
              <div>
                <strong id="donut-value">{data ? fmtPct(pct(aprovado, total)) : '—'}</strong>
                <small>aprovado</small>
              </div>
            </div>
            <div className="legend-list" id="status-legend">
              {[
                ['Aprovado', aprovado, CORES.aprovado],
                ['Atenção', atencao, CORES.atencao],
                ['Reprovado', reprovado, CORES.reprovado]
              ].map(([nome, valor, cor]) => (
                <div className="legend-item" key={String(nome)}>
                  <i style={{ background: String(cor) }} />
                  {nome}
                  <b>{valor}</b>
                </div>
              ))}
            </div>
          </div>
        </article>
      </div>

      <article className="surface sector-surface">
        <div className="surface-heading">
          <div>
            <h3>Desempenho por setor</h3>
            <p>Comparativo das máquinas e ocorrências por área.</p>
          </div>
          <span className="mini-label">CONSOLIDADO</span>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Setor</th>
                <th>Máquinas</th>
                <th>Aprovados</th>
                <th>Atenção</th>
                <th>Reprovados</th>
                <th>Taxa de reprovação</th>
              </tr>
            </thead>
            <tbody id="sector-rows">
              {!data ? (
                <tr>
                  <td colSpan={6} className="empty-state">
                    Aguardando relatórios.
                  </td>
                </tr>
              ) : gruposSetor.length ? (
                gruposSetor.map((grupo) => (
                  <tr key={grupo.setor}>
                    <td>
                      <strong>{grupo.setor}</strong>
                    </td>
                    <td>{grupo.maquinas}</td>
                    <td>{grupo.a}</td>
                    <td>{grupo.w}</td>
                    <td>
                      <span className="red-text">{grupo.f}</span>
                    </td>
                    <td>
                      <span
                        className={`status-tag ${grupo.taxa > 0 ? 'status-bad' : 'status-ok'}`}
                      >
                        {fmtPct(grupo.taxa)}
                      </span>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6} className="empty-state">
                    Ainda não existem auditorias registradas.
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
            <h3>Auditorias mais recentes</h3>
            <p>Último registro encontrado por computador.</p>
          </div>
          <button className="text-button" id="see-reports" onClick={onIrParaRelatorios}>
            Ver central de relatórios →
          </button>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Computador</th>
                <th>Setor</th>
                <th>Data da auditoria</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody id="recent-rows">
              {!data ? (
                <tr>
                  <td colSpan={4} className="empty-state">
                    Aguardando relatórios.
                  </td>
                </tr>
              ) : recentes.length ? (
                recentes.map((maquina) => {
                  const resultados = maquina.resultados ?? [];
                  const f = resultados.filter((x) => statusOf(x) === 'REPROVADO').length;
                  const w = resultados.filter((x) => statusOf(x) === 'ATENCAO').length;
                  const label = f ? 'Reprovado' : w ? 'Atenção' : 'Conforme';
                  const classe = f ? 'status-bad' : w ? 'status-warn' : 'status-ok';
                  return (
                    <tr key={`${maquina.computador}-${maquina.data}`}>
                      <td>
                        <strong>{maquina.computador}</strong>
                      </td>
                      <td>{maquina.setor}</td>
                      <td>{formatDate(maquina.data)}</td>
                      <td>
                        <span className={`status-tag ${classe}`}>{label}</span>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={4} className="empty-state">
                    Nenhuma auditoria localizada. Execute uma auditoria para iniciar o painel.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </article>

      <div className="dashboard-foot" id="dashboard-updated">
        {rodape}
      </div>
    </section>
  );
}
