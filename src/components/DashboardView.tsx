'use client';

import { useMemo, useState } from 'react';
import { fmtPct, formatDate, formatarNumero, pct } from '@/lib/format';
import type { Pasta } from '@/lib/fpApp';
import type { MaquinaResumo } from '@/lib/resumo';

type Props = {
  carregado: boolean;
  maquinas: MaquinaResumo[];
  totalLocal: number;
  errosArquivos: number;
  atualizadoEm: string;
  nuvem: { conectado: boolean; total: number; erro: string | null };
  pastas: Pasta[];
  pasta: string;
  onPasta: (id: string) => void;
  carregando: boolean;
  erro: string | null;
  onAtualizar: () => void;
  onIrParaRelatorios: () => void;
  onIrParaAuditoria: () => void;
};

const CORES = { aprovado: '#159765', atencao: '#d58a1d', reprovado: '#df4545' };

export default function DashboardView({
  carregado,
  maquinas,
  totalLocal,
  errosArquivos,
  atualizadoEm,
  nuvem,
  pastas,
  pasta,
  onPasta,
  carregando,
  erro,
  onAtualizar,
  onIrParaRelatorios,
  onIrParaAuditoria
}: Props) {
  const [setor, setSetor] = useState('');

  const filtradas = useMemo(
    () => maquinas.filter((maquina) => !setor || maquina.setor === setor),
    [maquinas, setor]
  );

  const totais = useMemo(
    () =>
      filtradas.reduce(
        (soma, maquina) => ({
          aprovados: soma.aprovados + maquina.aprovados,
          atencao: soma.atencao + maquina.atencao,
          reprovados: soma.reprovados + maquina.reprovados
        }),
        { aprovados: 0, atencao: 0, reprovados: 0 }
      ),
    [filtradas]
  );

  const total = totais.aprovados + totais.atencao + totais.reprovados;
  const bom = pct(totais.aprovados, total);
  const medio = pct(totais.atencao, total);
  const ruim = pct(totais.reprovados, total);

  const topReprovacoes = useMemo(() => {
    const porItem = new Map<string, number>();
    for (const maquina of filtradas) {
      for (const falha of maquina.falhas) {
        porItem.set(falha, (porItem.get(falha) ?? 0) + 1);
      }
    }
    return [...porItem]
      .map(([nome, quantidade]) => ({
        nome,
        quantidade,
        valor: pct(quantidade, filtradas.length)
      }))
      .sort((a, b) => b.valor - a.valor || b.quantidade - a.quantidade)
      .slice(0, 5);
  }, [filtradas]);

  const setores = useMemo(
    () =>
      [...new Set(maquinas.map((maquina) => maquina.setor).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'pt-BR')
      ),
    [maquinas]
  );

  const gruposSetor = useMemo(() => {
    return (setor ? [setor] : setores).map((nomeSetor) => {
      const grupo = maquinas.filter((maquina) => maquina.setor === nomeSetor);
      const somar = (campo: 'aprovados' | 'atencao' | 'reprovados') =>
        grupo.reduce((soma, maquina) => soma + maquina[campo], 0);
      const aprovados = somar('aprovados');
      const atencao = somar('atencao');
      const reprovados = somar('reprovados');
      return {
        setor: nomeSetor,
        maquinas: grupo.length,
        aprovados,
        atencao,
        reprovados,
        taxa: pct(reprovados, aprovados + atencao + reprovados)
      };
    });
  }, [maquinas, setores, setor]);

  const recentes = useMemo(
    () =>
      [...filtradas].sort((a, b) => String(b.data).localeCompare(String(a.data))).slice(0, 7),
    [filtradas]
  );

  const situacaoNuvem = pastas.find((item) => item.id === pasta)?.nome
    ? `pasta "${pastas.find((item) => item.id === pasta)?.nome}": ${nuvem.total} auditoria(s)`
    : nuvem.conectado
      ? `${nuvem.total} na nuvem`
      : nuvem.erro
        ? 'nuvem indisponível'
        : 'nuvem não conectada';

  const rodape = carregando
    ? 'Atualizando indicadores a partir dos relatórios locais e da nuvem...'
    : erro
      ? `Não foi possível carregar os dados: ${erro}`
      : carregado
        ? `Dados atualizados em ${atualizadoEm || '—'} · ${totalLocal} relatório(s) local(is) · ${situacaoNuvem} · ${errosArquivos} com erro de leitura.`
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
          <p>Indicadores consolidados a partir dos relatórios deste dispositivo e da nuvem.</p>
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
          <label htmlFor="dashboard-pasta">Pasta</label>
          <select
            id="dashboard-pasta"
            value={pasta}
            onChange={(evento) => onPasta(evento.target.value)}
          >
            <option value="">Todas as pastas</option>
            {pastas.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nome}
              </option>
            ))}
          </select>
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
          <strong id="metric-machines">{carregado ? formatarNumero(filtradas.length) : '—'}</strong>
          <small>Máquinas com auditoria registrada</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Conformidade</span>
            <i className="metric-icon green">✓</i>
          </div>
          <strong className="green-text" id="metric-compliance">
            {carregado ? fmtPct(pct(totais.aprovados, total)) : '—'}
          </strong>
          <small>Verificações aprovadas</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Reprovações</span>
            <i className="metric-icon red">!</i>
          </div>
          <strong className="red-text" id="metric-failed">
            {carregado ? formatarNumero(totais.reprovados) : '—'}
          </strong>
          <small>Itens reprovados no escopo atual</small>
        </article>
        <article className="metric">
          <div className="metric-top">
            <span>Itens em atenção</span>
            <i className="metric-icon amber">△</i>
          </div>
          <strong className="amber-text" id="metric-attention">
            {carregado ? formatarNumero(totais.atencao) : '—'}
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
            {!carregado && !erro ? (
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
                carregado
                  ? {
                      background: `conic-gradient(${CORES.aprovado} 0 ${bom}%,${CORES.atencao} ${bom}% ${bom + medio}%,${CORES.reprovado} ${bom + medio}% 100%)`
                    }
                  : undefined
              }
            >
              <div>
                <strong id="donut-value">
                  {carregado ? fmtPct(pct(totais.aprovados, total)) : '—'}
                </strong>
                <small>aprovado</small>
              </div>
            </div>
            <div className="legend-list" id="status-legend">
              {[
                ['Aprovado', totais.aprovados, CORES.aprovado],
                ['Atenção', totais.atencao, CORES.atencao],
                ['Reprovado', totais.reprovados, CORES.reprovado]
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
              {!carregado ? (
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
                    <td>{grupo.aprovados}</td>
                    <td>{grupo.atencao}</td>
                    <td>
                      <span className="red-text">{grupo.reprovados}</span>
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
              {!carregado ? (
                <tr>
                  <td colSpan={4} className="empty-state">
                    Aguardando relatórios.
                  </td>
                </tr>
              ) : recentes.length ? (
                recentes.map((maquina) => {
                  const reprovado = maquina.reprovados > 0;
                  const atencao = maquina.atencao > 0;
                  const label = reprovado ? 'Reprovado' : atencao ? 'Atenção' : 'Conforme';
                  const classe = reprovado ? 'status-bad' : atencao ? 'status-warn' : 'status-ok';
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
