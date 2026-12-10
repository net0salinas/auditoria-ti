'use strict';
// Reconstrói os relatórios de uma auditoria que está na nuvem.
//
// O HTML segue o mesmo modelo gerado pelo AUDITORIA.ps1 (arquivo autocontido,
// com os dados embutidos em JSON), para que o técnico continue analisando o
// relatório do mesmo jeito. O sistema operacional não fica guardado na nuvem,
// então aparece como "não registrado".
const STATUS_VALIDOS = new Set(['APROVADO', 'ATENCAO', 'REPROVADO', 'INFORMATIVO']);

function nomeSeguro(texto) {
  return (
    String(texto || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'sem_nome'
  );
}

function partesData(valor) {
  const data = valor ? new Date(valor) : null;
  if (!data || Number.isNaN(data.getTime())) {
    return { dia: 'sem-data', hora: '000000', carimbo: 'semdata', legivel: '' };
  }
  const dois = (numero) => String(numero).padStart(2, '0');
  return {
    dia: `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`,
    hora: `${dois(data.getHours())}${dois(data.getMinutes())}${dois(data.getSeconds())}`,
    carimbo: `${data.getFullYear()}${dois(data.getMonth() + 1)}${dois(data.getDate())}_${dois(data.getHours())}${dois(data.getMinutes())}${dois(data.getSeconds())}`,
    legivel: data.toLocaleString('pt-BR')
  };
}

function statusDe(item) {
  const valor = String(item?.status ?? '').trim().toUpperCase();
  return STATUS_VALIDOS.has(valor) ? valor : 'INFORMATIVO';
}

function itensDe(auditoria) {
  return Array.isArray(auditoria?.itens) ? auditoria.itens.filter(Boolean) : [];
}

function contar(auditoria, status) {
  return itensDe(auditoria).filter((item) => statusDe(item) === status).length;
}

// Mesmo formato do JSON gerado pelo AUDITORIA.ps1.
function documentoJson(auditoria) {
  const itens = itensDe(auditoria);
  return {
    SchemaVersion: auditoria?.schema || '1.0',
    Relatorio: auditoria?.relatorio || auditoria?.computador || '',
    DataHoraGeracao: auditoria?.data || '',
    Computador: auditoria?.computador || '',
    Setor: auditoria?.setor || '',
    AuditadoPor: auditoria?.auditadoPor || '',
    UsuarioExecucao: auditoria?.usuario || '',
    ExecucaoElevada: Boolean(auditoria?.elevada),
    Resumo: {
      Total: itens.length,
      PorStatus: {
        APROVADO: contar(auditoria, 'APROVADO'),
        INFORMATIVO: contar(auditoria, 'INFORMATIVO'),
        ATENCAO: contar(auditoria, 'ATENCAO'),
        REPROVADO: contar(auditoria, 'REPROVADO')
      }
    },
    Resultados: itens.map((item) => ({
      DataHora: item.dataHora || auditoria?.data || '',
      Computador: auditoria?.computador || '',
      Setor: auditoria?.setor || '',
      UsuarioExecucao: auditoria?.usuario || '',
      Categoria: item.categoria || '',
      Item: item.item || '',
      Status: statusDe(item),
      Detalhes: item.detalhes || ''
    }))
  };
}

function prioridade(status) {
  if (status === 'REPROVADO') return 'Alta';
  if (status === 'ATENCAO') return 'Revisar';
  if (status === 'APROVADO') return 'Conforme';
  return 'Informativo';
}

function escaparHtml(valor) {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const MODELO = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Auditoria de TI - Farma Ponte</title>
<style>
:root{--bg:#f3f6fb;--panel:#fff;--ink:#172338;--muted:#64748b;--line:#e5eaf2;--blue:#2457c5;--green:#16845b;--red:#c43d4b;--amber:#a96b08;--slate:#526174}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 "Segoe UI",Arial,sans-serif}.wrap{max-width:1440px;margin:auto;padding:30px 24px 48px}
header{display:flex;justify-content:space-between;gap:20px;align-items:flex-start;margin-bottom:22px}.eyebrow{color:var(--blue);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:11px}h1{font-size:27px;margin:4px 0 3px} .sub{color:var(--muted)}
.meta{display:grid;grid-template-columns:repeat(4,minmax(130px,1fr));gap:10px;margin:20px 0}.meta div,.card,.panel{background:var(--panel);border:1px solid var(--line);border-radius:13px}.meta div{padding:12px 14px}.meta small{display:block;color:var(--muted);font-size:11px}.meta small.meta-sub{font-size:10px;font-weight:400;margin-top:5px}.meta strong{display:block;margin-top:3px;overflow-wrap:anywhere}
.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:18px 0}.card{padding:17px}.card small{color:var(--muted);font-weight:600}.number{font-size:30px;font-weight:750;line-height:1.25;margin-top:6px}.card.approved{border-top:3px solid var(--green)}.card.failed{border-top:3px solid var(--red)}.card.attention{border-top:3px solid var(--amber)}.card.info{border-top:3px solid var(--slate)}
.overview{display:grid;grid-template-columns:1fr 2fr;gap:12px;margin-bottom:18px}.panel{padding:18px}.panel h2{font-size:16px;margin:0 0 12px}.scoreline{display:flex;align-items:baseline;gap:8px}.score{font-size:34px;font-weight:800}.track{height:9px;background:#e9eef6;border-radius:20px;overflow:hidden;margin:10px 0}.track span{display:block;height:100%;background:var(--green);width:0}.note{font-size:12px;color:var(--muted)}.category-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.category{background:#f7f9fc;border:1px solid var(--line);padding:10px;border-radius:9px}.category b{display:block;font-size:17px}.category span{font-size:12px;color:var(--muted)}
.toolbar{display:flex;gap:10px;flex-wrap:wrap;margin:15px 0}.toolbar input,.toolbar select{background:white;border:1px solid #d6deea;border-radius:8px;padding:10px 12px;color:var(--ink);font:inherit}.toolbar input{flex:1;min-width:220px}.toolbar select{min-width:170px}
.table-wrap{overflow:auto;border:1px solid var(--line);border-radius:12px;background:white}table{width:100%;border-collapse:collapse;min-width:850px}th{text-align:left;background:#f7f9fc;color:#526174;font-size:11px;text-transform:uppercase;letter-spacing:.04em;padding:12px 14px;position:sticky;top:0}td{padding:13px 14px;border-top:1px solid var(--line);vertical-align:top}tbody tr:hover{background:#fafcff}.item{font-weight:700}.details{color:#5c687a;max-width:560px;overflow-wrap:anywhere}.pill{display:inline-block;border-radius:20px;padding:4px 9px;font-size:11px;font-weight:750;white-space:nowrap}.p-APROVADO{background:#e6f5ee;color:#126b49}.p-REPROVADO{background:#fdebed;color:#a92c3a}.p-ATENCAO{background:#fff3dc;color:#8b5a05}.p-INFORMATIVO{background:#edf1f6;color:#526174}.empty{text-align:center;color:var(--muted);padding:28px}.footer{color:var(--muted);font-size:12px;margin-top:16px}
@media(max-width:850px){.wrap{padding:18px 12px}.meta{grid-template-columns:repeat(2,1fr)}.cards{grid-template-columns:repeat(2,1fr)}.overview{grid-template-columns:1fr}.category-list{grid-template-columns:repeat(2,1fr)}header{display:block}}
@media print{body{background:white}.wrap{max-width:none;padding:0}.toolbar{display:none}.panel,.card,.meta div{break-inside:avoid}.table-wrap{overflow:visible}table{min-width:0}th{position:static}}
</style></head>
<body><main class="wrap">
<header><div><div class="eyebrow">Farma Ponte · Tecnologia da Informação</div><h1>Relatório de auditoria</h1><div class="sub">Visão geral da conformidade e dos pontos que precisam de validação.</div></div><div class="sub">Gerado em <strong>__GENERATED__</strong></div></header>
<section class="meta">
<div><small>Equipamento</small><strong>__COMPUTER__</strong></div><div><small>Auditado por</small><strong>__AUDITOR__</strong><small class="meta-sub">Conta do Windows: __USER__</small></div><div><small>Sistema operacional</small><strong>__OS__</strong></div><div><small>Executado como administrador</small><strong>__ADMIN__</strong></div>
</section>
<section class="cards">
<div class="card approved"><small>APROVADOS</small><div class="number" id="approved">0</div></div>
<div class="card failed"><small>REPROVADOS</small><div class="number" id="failed">0</div></div>
<div class="card attention"><small>PRECISAM DE ATENÇÃO</small><div class="number" id="attention">0</div></div>
<div class="card info"><small>INFORMATIVOS</small><div class="number" id="informative">0</div></div>
</section>
<section class="overview">
<div class="panel"><h2>Índice de conformidade</h2><div class="scoreline"><div class="score" id="score">—</div><span class="note">dos itens avaliáveis aprovados</span></div><div class="track"><span id="scorebar"></span></div><div class="note">Cálculo: aprovados ÷ (aprovados + reprovados + atenção). Itens informativos não entram no cálculo.</div></div>
<div class="panel"><h2>Resultados por categoria</h2><div class="category-list" id="categories"></div></div>
</section>
<section class="panel"><h2>Verificações realizadas</h2><div class="note">Use a busca e os filtros para localizar rapidamente o que precisa ser tratado.</div>
<div class="toolbar"><input id="search" type="search" placeholder="Buscar por item, categoria ou detalhe..."><select id="status"><option value="">Todos os status</option><option>REPROVADO</option><option>ATENCAO</option><option>APROVADO</option><option>INFORMATIVO</option></select><select id="category"><option value="">Todas as categorias</option></select></div>
<div class="table-wrap"><table><thead><tr><th>Status</th><th>Categoria</th><th>Verificação</th><th>Detalhes / resultado encontrado</th></tr></thead><tbody id="rows"></tbody></table><div id="empty" class="empty" hidden>Nenhum resultado corresponde aos filtros.</div></div>
</section>
<div class="footer">Relatório gerado localmente pelo script de auditoria. “Atenção” indica necessidade de validação humana e não comprova, isoladamente, uma falha ou ameaça. A análise depende das regras e limitações descritas no arquivo LEIA-ME.</div>
</main>
<script id="audit-data" type="application/json">__DATA__</script>
<script>
const data=JSON.parse(document.getElementById('audit-data').textContent);
const count=s=>data.filter(x=>x.Status===s).length;
const nA=count('APROVADO'),nR=count('REPROVADO'),nT=count('ATENCAO'),nI=count('INFORMATIVO'),den=nA+nR+nT;
document.getElementById('approved').textContent=nA;document.getElementById('failed').textContent=nR;document.getElementById('attention').textContent=nT;document.getElementById('informative').textContent=nI;
const pct=den?Math.round(nA/den*100):null;document.getElementById('score').textContent=pct===null?'N/A':pct+'%';document.getElementById('scorebar').style.width=(pct||0)+'%';
const cats=[...new Set(data.map(x=>x.Categoria))].sort();const catSelect=document.getElementById('category');cats.forEach(c=>{const o=document.createElement('option');o.value=c;o.textContent=c;catSelect.appendChild(o)});
const catBox=document.getElementById('categories');cats.forEach(c=>{const group=data.filter(x=>x.Categoria===c);const bad=group.filter(x=>x.Status==='REPROVADO').length,att=group.filter(x=>x.Status==='ATENCAO').length;const el=document.createElement('div');el.className='category';const b=document.createElement('b');b.textContent=group.length+' verificações';const span=document.createElement('span');span.textContent=c+' · '+bad+' reprovado(s) · '+att+' atenção';el.append(b,span);catBox.appendChild(el)});
function render(){const q=document.getElementById('search').value.toLocaleLowerCase('pt-BR'),s=document.getElementById('status').value,c=document.getElementById('category').value;const filtered=data.filter(x=>(!s||x.Status===s)&&(!c||x.Categoria===c)&&[x.Item,x.Categoria,x.Detalhes].join(' ').toLocaleLowerCase('pt-BR').includes(q));const body=document.getElementById('rows');body.replaceChildren();filtered.forEach(x=>{const tr=document.createElement('tr');const values=[x.Status,x.Categoria,x.Item,x.Detalhes];values.forEach((v,i)=>{const td=document.createElement('td');if(i===0){const p=document.createElement('span');p.className='pill p-'+x.Status;p.textContent=x.Status==='ATENCAO'?'ATENÇÃO':x.Status;td.appendChild(p)}else{td.textContent=v||'—';if(i===2)td.className='item';if(i===3)td.className='details'}tr.appendChild(td)});body.appendChild(tr)});document.getElementById('empty').hidden=filtered.length!==0}
['search','status','category'].forEach(id=>document.getElementById(id).addEventListener(id==='search'?'input':'change',render));render();
</script></body></html>`;

// Troca os marcadores __NOME__ do modelo sem reinterpretar o texto inserido.
function preencher(modelo, valores) {
  return modelo.replace(/__([A-Z]+)__/g, (marcador, chave) =>
    Object.prototype.hasOwnProperty.call(valores, chave) ? valores[chave] : marcador
  );
}

function gerarHtml(auditoria) {
  const linhas = itensDe(auditoria).map((item) => {
    const status = statusDe(item);
    return {
      DataHora: item.dataHora || auditoria?.data || '',
      Setor: auditoria?.setor || '',
      Categoria: item.categoria || '',
      Item: item.item || '',
      Status: status,
      Prioridade: prioridade(status),
      Detalhes: item.detalhes || ''
    };
  });
  const dados = JSON.stringify(linhas)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
  const gerado = new Date().toLocaleString('pt-BR');
  // A troca com função evita que um valor contendo "$&", "$$" ou "$`" seja
  // interpretado como padrão especial pelo replace e corrompa o relatório.
  return preencher(MODELO, {
    GENERATED: escaparHtml(gerado),
    COMPUTER: escaparHtml(auditoria?.computador || ''),
    AUDITOR: escaparHtml(auditoria?.auditadoPor || 'não registrado'),
    USER: escaparHtml(auditoria?.usuario || 'não registrado'),
    OS: 'não registrado',
    ADMIN: auditoria?.elevada ? 'Sim' : 'Não',
    DATA: dados
  });
}

function linhasCsv(auditoria) {
  return itensDe(auditoria).map((item) => [
    auditoria?.data || '',
    auditoria?.computador || '',
    auditoria?.setor || '',
    auditoria?.pasta || 'Sem pasta',
    item.categoria || '',
    item.item || '',
    statusDe(item),
    item.detalhes || '',
    auditoria?.auditadoPor || ''
  ]);
}

function nomeBase(auditoria) {
  const { carimbo } = partesData(auditoria?.data);
  return `Auditoria_${nomeSeguro(auditoria?.computador)}_${carimbo}`;
}

module.exports = {
  nomeSeguro,
  partesData,
  documentoJson,
  gerarHtml,
  linhasCsv,
  nomeBase,
  itensDe,
  contar
};
