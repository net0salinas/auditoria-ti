'use strict';
// HTML do relatório da diretoria, usado para gerar o PDF.
// É estático (sem JavaScript), para sair igual no papel.

function escapar(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function numero(valor) {
  return Number(valor || 0).toLocaleString('pt-BR');
}

function percentual(valor) {
  return `${Number(valor || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  })}%`;
}

function barras(itens, campoRotulo, campoValor) {
  if (!itens.length) return '<p class="vazio">Nenhum registro no período.</p>';
  return itens
    .map((item) => {
      const valor = Math.max(0, Math.min(100, Number(item[campoValor]) || 0));
      const rotulo = escapar(item[campoRotulo]);
      return `<div class="barra">
  <span class="barra-nome" title="${rotulo}">${rotulo}</span>
  <span class="barra-trilho"><span style="width:${valor}%"></span></span>
  <b>${percentual(item[campoValor])}</b>
</div>`;
    })
    .join('');
}

function gerarHtml(dados, meta) {
  const indicadores = dados?.indicadores || {};
  const porSetor = Array.isArray(dados?.porSetor) ? dados.porSetor : [];
  const porMes = Array.isArray(dados?.porMes) ? dados.porMes : [];
  const topErros = Array.isArray(dados?.topErros) ? dados.topErros : [];
  const errosPorSetor = Array.isArray(dados?.errosPorSetor) ? dados.errosPorSetor : [];

  const linhasSetor = porSetor
    .map(
      (item) => `<tr>
<td><strong>${escapar(item.setor)}</strong></td>
<td>${numero(item.maquinas)}</td>
<td>${numero(item.aprovadas)}</td>
<td>${numero(item.reprovadas)}</td>
<td>${percentual(item.taxa)}</td>
</tr>`
    )
    .join('');

  const linhasMes = porMes
    .map(
      (item) => `<tr>
<td><strong>${escapar(item.mes)}</strong></td>
<td>${numero(item.maquinas)}</td>
<td>${numero(item.aprovadas)}</td>
<td>${percentual(item.taxa)}</td>
</tr>`
    )
    .join('');

  const blocosSetor = [...new Set(errosPorSetor.map((item) => item.setor))]
    .map((setor) => {
      const erros = errosPorSetor.filter((item) => item.setor === setor);
      return `<div class="bloco-setor">
<h3>${escapar(setor)}</h3>
${erros
  .map(
    (item) => `<div class="erro-setor"><span>${escapar(item.erro)}</span><b>${percentual(
      item.percentual
    )} <small>(${numero(item.maquinas)})</small></b></div>`
  )
  .join('')}
</div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8">
<title>Painel da diretoria - Auditoria TI</title>
<style>
@page{size:A4;margin:12mm}
*{box-sizing:border-box}
body{margin:0;color:#172338;font:11px/1.45 "Segoe UI",Arial,sans-serif;background:white}
h1{font-size:21px;margin:2px 0 4px;color:#0b2a50}
h2{font-size:13px;margin:0 0 9px;color:#0b2a50}
h3{font-size:11px;margin:0 0 6px;color:#24405f}
.eyebrow{color:#0b6fd0;font-weight:800;letter-spacing:.1em;font-size:9px;text-transform:uppercase}
.sub{color:#64748b;font-size:10px}
.cabecalho{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #e5ebf3;padding-bottom:10px;margin-bottom:12px}
.filtros{color:#526174;font-size:9px;margin-top:5px}
.kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:12px}
.kpi{border:1px solid #e5ebf3;border-top:3px solid #0b6fd0;border-radius:8px;padding:9px 11px}
.kpi.aprovada{border-top-color:#159765}.kpi.reprovada{border-top-color:#df4545}.kpi.atencao{border-top-color:#d58a1d}
.kpi small{display:block;color:#64748b;font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.05em}
.kpi b{display:block;font-size:22px;margin-top:4px;color:#0b2a50}
.kpi span{font-size:8px;color:#7a8798}
.linha{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px}
.painel{border:1px solid #e5ebf3;border-radius:8px;padding:11px 12px;break-inside:avoid}
.barra{display:grid;grid-template-columns:minmax(90px,1.4fr) 1.6fr 42px;gap:7px;align-items:center;margin-bottom:6px}
.barra-nome{font-size:9px;color:#43556d;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.barra-trilho{height:8px;background:#edf2f7;border-radius:20px;overflow:hidden}
.barra-trilho span{display:block;height:100%;background:linear-gradient(90deg,#df4545,#f07a7a);border-radius:20px}
.barra b{font-size:9px;text-align:right}
table{width:100%;border-collapse:collapse}
th{text-align:left;background:#f6f8fb;color:#8190a4;font-size:8px;letter-spacing:.06em;text-transform:uppercase;padding:6px 7px}
td{padding:6px 7px;border-top:1px solid #edf1f6;font-size:9px;color:#43556d}
td strong{color:#0b2a50}
.blocos{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.bloco-setor{background:#f8fafc;border:1px solid #e5ebf3;border-radius:7px;padding:8px}
.erro-setor{display:flex;justify-content:space-between;gap:6px;font-size:8px;color:#526174;padding:3px 0;border-top:1px dashed #e5ebf3}
.erro-setor:first-of-type{border-top:0}
.erro-setor span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.erro-setor b{color:#b42318;white-space:nowrap}
.erro-setor small{color:#94a1b1;font-weight:400}
.observacao{border:1px solid #f1d9a8;background:#fffbf2;border-radius:8px;padding:10px 12px;font-size:9px;color:#6b5a35;line-height:1.55}
.observacao b{color:#8b5a05}
.observacao.resolvido{border-color:#bfe3cf;background:#f2faf6;color:#2c5a45}
.observacao.resolvido b{color:#126b49}
.observacao.selo{border-color:#c6d6ea;background:#f4f8fd;color:#3b5470}
.observacao.selo b{color:#2457c5}
.vazio{color:#94a1b1;font-size:9px;text-align:center;padding:12px}
.rodape{margin-top:12px;padding-top:8px;border-top:1px solid #e5ebf3;color:#94a1b1;font-size:8px;display:flex;justify-content:space-between}
</style></head>
<body>
<header class="cabecalho">
<div>
<div class="eyebrow">Farma Ponte · Tecnologia da Informação</div>
<h1>Painel da diretoria</h1>
<div class="sub">Aprovação das máquinas auditadas, erros mais encontrados e evolução mensal.</div>
<div class="filtros">${escapar(meta?.filtros || 'Todo o período')} · Dados da nuvem · Gerado em ${escapar(
    meta?.gerado || ''
  )}</div>
</div>
</header>

<section class="kpis">
<div class="kpi"><small>Máquinas auditadas</small><b>${numero(
    indicadores.auditadas
  )}</b><span>Com auditoria no período</span></div>
<div class="kpi aprovada"><small>Máquinas aprovadas</small><b>${numero(
    indicadores.aprovadas
  )}</b><span>Sem nenhum item reprovado</span></div>
<div class="kpi reprovada"><small>Máquinas reprovadas</small><b>${numero(
    indicadores.reprovadas
  )}</b><span>Com pelo menos um item reprovado</span></div>
<div class="kpi"><small>Aprovação</small><b>${percentual(
    indicadores.taxaAprovacao
  )}</b><span>Aprovadas ÷ auditadas</span></div>
</section>

<div class="linha">
<section class="painel">
<h2>Maiores erros encontrados</h2>
<div class="sub" style="margin-bottom:8px">Percentual de máquinas com o erro.</div>
${barras(topErros, 'erro', 'percentual')}
</section>
<section class="painel">
<h2>Evolução mensal</h2>
<div class="sub" style="margin-bottom:8px">Percentual de máquinas aprovadas por mês.</div>
${barras(porMes, 'mes', 'taxa')}
</section>
</div>

<section class="painel" style="margin-bottom:12px">
<h2>Aprovação por setor</h2>
<table><thead><tr><th>Setor</th><th>Máquinas</th><th>Aprovadas</th><th>Reprovadas</th><th>% aprovação</th></tr></thead>
<tbody>${linhasSetor || '<tr><td colspan="5" class="vazio">Sem dados no período.</td></tr>'}</tbody></table>
</section>

<section class="painel" style="margin-bottom:12px">
<h2>Maiores erros por setor</h2>
<div class="sub" style="margin-bottom:8px">Percentual de máquinas do próprio setor afetadas pelo erro.</div>
<div class="blocos">${blocosSetor || '<p class="vazio">Sem erros registrados.</p>'}</div>
</section>

<div class="linha">
<section class="painel">
<h2>Máquinas por mês</h2>
<table><thead><tr><th>Mês</th><th>Máquinas</th><th>Aprovadas</th><th>%</th></tr></thead>
<tbody>${linhasMes || '<tr><td colspan="4" class="vazio">Sem dados.</td></tr>'}</tbody></table>
</section>
<section class="observacao">
<b>Como ler estes números</b><br>
Uma máquina é <b>aprovada</b> quando não teve nenhum item reprovado, mesmo que existam itens em atenção. Ela é <b>reprovada</b> quando teve pelo menos um item reprovado.<br><br>
Neste período, <b>${numero(
    indicadores.comAtencao
  )} máquina(s)</b> têm itens aguardando análise do técnico. Esses itens <b>não entram</b> no percentual de aprovação: o resultado considera apenas aprovadas e reprovadas. Por isso, trate o número como uma fotografia do momento, sujeita à validação técnica.
</section>
</div>

<div class="linha">
<section class="observacao resolvido">
<b>Correções durante a auditoria</b><br>
Todas as reprovações e itens com erro encontrados durante a auditoria foram solucionados pelo técnico durante a avaliação.
</section>
<section class="observacao selo">
<b>Lacre das máquinas</b><br>
Todas as máquinas auditadas foram lacradas com o selo da equipe de T.I.
</section>
</div>

<div class="rodape">
<span>Auditoria TI · Painel gerado a partir das auditorias enviadas à nuvem.</span>
<span>${escapar(meta?.versao || '')}</span>
</div>
</body></html>`;
}

module.exports = { gerarHtml };
