'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  getFpApp,
  type AuditoriaLista,
  type Conta,
  type Pasta,
  type PreviaImportacao,
  type ProgressoNuvem
} from '@/lib/fpApp';
import { formatDate } from '@/lib/format';

const SETORES = [
  'TI',
  'RH',
  'FINANCEIRO',
  'COMPRAS',
  'MARKETING',
  'CONVENIO',
  'GESTAO DE DADOS',
  'CONTABILIDADE',
  'LOGISTICA',
  'REGULATORIOS',
  'FISCAL',
  'OUTROS'
];

const LIMITE = 50;

type Props = {
  conta: Conta;
  pastas: Pasta[];
  onPastasAtualizadas: () => Promise<void>;
  onDadosAlterados: () => Promise<void>;
  importProgresso: ProgressoNuvem | null;
};

export default function HistoricoView({
  conta,
  pastas,
  onPastasAtualizadas,
  onDadosAlterados,
  importProgresso
}: Props) {
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [setor, setSetor] = useState('');
  const [pastaId, setPastaId] = useState('');
  const [computador, setComputador] = useState('');
  const [situacao, setSituacao] = useState('');
  const [ordem, setOrdem] = useState('');

  const [itens, setItens] = useState<AuditoriaLista[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [pastaDestino, setPastaDestino] = useState('');
  const [baixando, setBaixando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [formatos, setFormatos] = useState<string[]>(['html', 'json']);

  // Importação de pasta antiga
  const [previa, setPrevia] = useState<PreviaImportacao | null>(null);
  const [pastaImportacao, setPastaImportacao] = useState('');
  const [novaPasta, setNovaPasta] = useState('');
  const [criandoPasta, setCriandoPasta] = useState(false);
  const [importandoAgora, setImportandoAgora] = useState(false);

  const buscar = useCallback(
    async (
      offset = 0,
      acumular = false,
      extra?: { ordem?: string; situacao?: string }
    ) => {
      setCarregando(true);
      setErro('');
      try {
        const resposta = await getFpApp().auditoriasListar({
          de: de || undefined,
          ate: ate || undefined,
          setor: setor || undefined,
          pastaId: pastaId || undefined,
          computador: computador.trim() || undefined,
          situacao: (extra?.situacao ?? situacao) || undefined,
          ordem: (extra?.ordem ?? ordem) || undefined,
          limite: LIMITE,
          offset
        });
        if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível listar as auditorias.');
        const novos = resposta.itens || [];
        setItens((anteriores) => (acumular ? [...anteriores, ...novos] : novos));
        setTotal(resposta.total || 0);
        if (!acumular) setSelecionados([]);
      } catch (falha) {
        setErro(falha instanceof Error ? falha.message : String(falha));
      } finally {
        setCarregando(false);
      }
    },
    [de, ate, setor, pastaId, computador, situacao, ordem]
  );

  useEffect(() => {
    void buscar(0);
    // Busca inicial apenas; os filtros são aplicados pelo botão Filtrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function alternar(id: string) {
    setSelecionados((atuais) =>
      atuais.includes(id) ? atuais.filter((item) => item !== id) : [...atuais, id]
    );
  }

  function alternarTodos() {
    setSelecionados((atuais) => (atuais.length === itens.length ? [] : itens.map((item) => item.id)));
  }

  function ordenar(campo: string) {
    const numerico = ['aprovados', 'atencao', 'reprovados', 'itens'].includes(campo);
    const atual = ordem.startsWith(`${campo}_`) ? ordem : '';
    let proxima = '';
    if (!atual) proxima = `${campo}_${numerico ? 'desc' : 'asc'}`;
    else if (atual.endsWith('_asc')) proxima = `${campo}_desc`;
    else proxima = '';
    setOrdem(proxima);
    void buscar(0, false, { ordem: proxima });
  }

  function seta(campo: string) {
    if (ordem === `${campo}_asc`) return ' ▲';
    if (ordem === `${campo}_desc`) return ' ▼';
    return '';
  }

  function alternarFormato(formato: string) {
    setFormatos((atuais) =>
      atuais.includes(formato) ? atuais.filter((item) => item !== formato) : [...atuais, formato]
    );
  }

  function filtrosAtuais() {
    return {
      de: de || undefined,
      ate: ate || undefined,
      setor: setor || undefined,
      pastaId: pastaId || undefined,
      computador: computador.trim() || undefined,
      situacao: situacao || undefined,
      ordem: ordem || undefined
    };
  }

  async function mover() {
    if (!selecionados.length) return;
    setMensagem('');
    try {
      const resposta = await getFpApp().auditoriasMover({
        ids: selecionados,
        pastaId: pastaDestino || null
      });
      setMensagem(resposta.message || (resposta.ok ? 'Auditorias movidas.' : 'Não foi possível mover.'));
      if (resposta.ok) {
        await onPastasAtualizadas();
        await buscar(0);
      }
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    }
  }

  async function baixar() {
    if (!selecionados.length) return;
    if (!formatos.length) {
      setMensagem('Escolha ao menos um formato: HTML, JSON ou CSV.');
      return;
    }
    if (selecionados.length > 200) {
      setMensagem('Selecione no máximo 200 auditorias por download. Use os filtros para reduzir.');
      return;
    }
    setBaixando(true);
    setMensagem('');
    try {
      const resposta = await getFpApp().auditoriasBaixar(selecionados, { formatos });
      setMensagem(resposta.message || '');
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setBaixando(false);
    }
  }

  async function exportarExcel() {
    setExportando(true);
    setMensagem('');
    try {
      const resposta = await getFpApp().auditoriasExportar(filtrosAtuais());
      if (!resposta.cancelado) setMensagem(resposta.message || '');
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setExportando(false);
    }
  }

  async function excluir() {
    if (!selecionados.length) return;
    setMensagem('');
    try {
      const resposta = await getFpApp().auditoriasExcluir(selecionados);
      setMensagem(resposta.message || '');
      if (resposta.ok) {
        setSelecionados([]);
        await onDadosAlterados();
        await buscar(0);
      }
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    }
  }

  async function escolherImportacao() {
    setMensagem('');
    setPrevia(null);
    try {
      const resposta = await getFpApp().importarEscolher();
      if (resposta.cancelado) {
        setMensagem(resposta.message || '');
        return;
      }
      if (!resposta.ok) {
        setMensagem(resposta.message || 'Não foi possível ler a pasta.');
        return;
      }
      setPrevia(resposta);
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    }
  }

  async function criarPastaDestino() {
    const nome = novaPasta.trim();
    if (nome.length < 2) {
      setMensagem('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    setCriandoPasta(true);
    try {
      const resposta = await getFpApp().pastasCriar(nome);
      if (!resposta.ok) throw new Error(resposta.message || 'Não foi possível criar a pasta.');
      setNovaPasta('');
      if (resposta.id) setPastaImportacao(resposta.id);
      await onPastasAtualizadas();
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setCriandoPasta(false);
    }
  }

  async function importarAgora() {
    setImportandoAgora(true);
    setMensagem('');
    try {
      const resposta = await getFpApp().importarExecutar(pastaImportacao || undefined);
      setMensagem(resposta.message || '');
      if (resposta.ok) {
        setPrevia(null);
        await onPastasAtualizadas();
        await buscar(0);
      }
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setImportandoAgora(false);
    }
  }

  const todosSelecionados = itens.length > 0 && selecionados.length === itens.length;

  const percentualImportacao = importProgresso
    ? Math.round((importProgresso.feitos / Math.max(1, importProgresso.total)) * 100)
    : 0;

  return (
    <section id="history-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">▤</span>
        <div>
          <h2>Histórico de auditorias</h2>
          <p>
            Consulte auditorias de qualquer período, mova para uma pasta e baixe os relatórios em
            HTML, JSON, CSV e planilha.
          </p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Filtros</h2>
            <p>Use o período para localizar, por exemplo, o primeiro semestre de 2021.</p>
          </div>
          <span className="status-pill">{carregando ? 'CARREGANDO' : `${total} REGISTRO(S)`}</span>
        </div>

        <div className="historico-filtros">
          <div className="campo">
            <label htmlFor="hist-de">De</label>
            <input id="hist-de" type="date" value={de} onChange={(e) => setDe(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="hist-ate">Até</label>
            <input id="hist-ate" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
          </div>
          <div className="campo">
            <label htmlFor="hist-setor">Setor</label>
            <select id="hist-setor" value={setor} onChange={(e) => setSetor(e.target.value)}>
              <option value="">Todos</option>
              {SETORES.map((nome) => (
                <option key={nome} value={nome}>
                  {nome}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="hist-pasta">Pasta</label>
            <select id="hist-pasta" value={pastaId} onChange={(e) => setPastaId(e.target.value)}>
              <option value="">Todas</option>
              {pastas.map((pasta) => (
                <option key={pasta.id} value={pasta.id}>
                  {pasta.nome}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="hist-pc">Computador</label>
            <input
              id="hist-pc"
              value={computador}
              onChange={(e) => setComputador(e.target.value)}
              placeholder="FP-TI-01"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void buscar(0);
              }}
            />
          </div>
          <div className="campo">
            <label htmlFor="hist-situacao">Situação</label>
            <select
              id="hist-situacao"
              value={situacao}
              onChange={(e) => setSituacao(e.target.value)}
            >
              <option value="">Todas</option>
              <option value="com_reprovados">Com itens reprovados</option>
              <option value="sem_reprovados">Sem itens reprovados</option>
              <option value="com_atencao">Com itens em atenção</option>
            </select>
          </div>
          <button className="primary" onClick={() => void buscar(0)} disabled={carregando}>
            {carregando ? 'Buscando...' : 'Filtrar'}
          </button>
        </div>

        <div className="historico-acoes">
          <span className="muted">{selecionados.length} selecionada(s)</span>
          <label htmlFor="hist-destino" className="muted">
            Mover para
          </label>
          <select
            id="hist-destino"
            value={pastaDestino}
            onChange={(e) => setPastaDestino(e.target.value)}
          >
            <option value="">Sem pasta</option>
            {pastas.map((pasta) => (
              <option key={pasta.id} value={pasta.id}>
                {pasta.nome}
              </option>
            ))}
          </select>
          <button className="mini-btn" onClick={() => void mover()} disabled={!selecionados.length}>
            Mover
          </button>
          <span className="formatos-escolha">
            <span className="muted">Formatos</span>
            {[
              ['html', 'HTML'],
              ['json', 'JSON'],
              ['csv', 'CSV']
            ].map(([valor, rotulo]) => (
              <label className="formato-item" key={valor}>
                <input
                  type="checkbox"
                  checked={formatos.includes(valor)}
                  onChange={() => alternarFormato(valor)}
                />
                {rotulo}
              </label>
            ))}
          </span>
          <button
            className="mini-btn"
            onClick={() => void baixar()}
            disabled={!selecionados.length || baixando}
          >
            {baixando ? 'Baixando...' : 'Baixar relatórios'}
          </button>
          <button
            className="mini-btn"
            onClick={() => void exportarExcel()}
            disabled={exportando || carregando}
            title="Exporta todas as auditorias dos filtros atuais para o Excel"
          >
            {exportando ? 'Exportando...' : 'Exportar Excel'}
          </button>
          {conta.papel === 'total' ? (
            <button
              className="mini-btn perigo"
              onClick={() => void excluir()}
              disabled={!selecionados.length}
              title="Somente o acesso total pode excluir auditorias da nuvem"
            >
              Excluir
            </button>
          ) : null}
        </div>

        {erro ? <p className="inline-status erro-texto">{erro}</p> : null}
        {mensagem ? (
          <p className="inline-status" style={{ whiteSpace: 'pre-line' }}>
            {mensagem}
          </p>
        ) : null}

        <div className="table-scroll">
          <table className="user-table">
            <thead>
              <tr>
                <th style={{ width: '34px' }}>
                  <input
                    type="checkbox"
                    checked={todosSelecionados}
                    onChange={alternarTodos}
                    aria-label="Selecionar todos os resultados"
                  />
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('data')}>
                    Data{seta('data')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('computador')}>
                    Computador{seta('computador')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('setor')}>
                    Setor{seta('setor')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('auditado')}>
                    Auditado por{seta('auditado')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('pasta')}>
                    Pasta{seta('pasta')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('aprovados')}>
                    Aprovados{seta('aprovados')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('atencao')}>
                    Atenção{seta('atencao')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('reprovados')}>
                    Reprovados{seta('reprovados')}
                  </button>
                </th>
                <th>
                  <button className="th-ordem" onClick={() => ordenar('itens')}>
                    Itens{seta('itens')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {itens.map((item) => (
                <tr key={item.id}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selecionados.includes(item.id)}
                      onChange={() => alternar(item.id)}
                      aria-label={`Selecionar auditoria de ${item.computador}`}
                    />
                  </td>
                  <td>{formatDate(item.data)}</td>
                  <td>
                    <strong>{item.computador}</strong>
                  </td>
                  <td>{item.setor}</td>
                  <td>
                    {item.auditadoPor || <span className="muted">não registrado</span>}
                  </td>
                  <td>{item.pastaNome || <span className="muted">Sem pasta</span>}</td>
                  <td>{item.aprovados}</td>
                  <td>{item.atencao}</td>
                  <td>
                    <span className="red-text">{item.reprovados}</span>
                  </td>
                  <td>{item.totalItens}</td>
                </tr>
              ))}
              {!carregando && !itens.length ? (
                <tr>
                  <td colSpan={10} className="empty-state">
                    Nenhuma auditoria encontrada com estes filtros.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="historico-rodape">
          <span className="muted">
            Mostrando {itens.length} de {total}.
          </span>
          {itens.length < total ? (
            <button
              className="text-button"
              onClick={() => void buscar(itens.length, true)}
              disabled={carregando}
            >
              Carregar mais
            </button>
          ) : null}
        </div>
      </div>

      <div className="panel" style={{ marginTop: '18px' }}>
        <div className="panel-head">
          <div>
            <h2>Importar auditorias antigas</h2>
            <p>
              Envie para a nuvem os relatórios de outra pasta, como o acervo do primeiro semestre de
              2021.
            </p>
          </div>
          <span className="status-pill">{importandoAgora ? 'IMPORTANDO' : 'OPCIONAL'}</span>
        </div>

        {!previa ? (
          <div className="cloud-actions">
            <button className="primary" onClick={() => void escolherImportacao()} disabled={importandoAgora}>
              Escolher pasta para importar
            </button>
            <span className="muted">
              A pasta original não é alterada. Relatórios já enviados são ignorados pelo código único.
            </span>
          </div>
        ) : (
          <div className="pasta-escolha">
            <p className="muted">
              <b>{previa.validos}</b> relatório(s) válido(s) em <b>{previa.raiz}</b>
              {previa.ignorados ? ` · ${previa.ignorados} arquivo(s) ignorado(s)` : ''}
              {previa.truncado ? ' · limite de 5000 arquivos atingido' : ''}
            </p>

            <div className="pasta-nova">
              <select
                value={pastaImportacao}
                onChange={(evento) => setPastaImportacao(evento.target.value)}
                disabled={importandoAgora}
              >
                <option value="">Sem pasta</option>
                {pastas.map((pasta) => (
                  <option key={pasta.id} value={pasta.id}>
                    {pasta.nome}
                  </option>
                ))}
              </select>
              <input
                value={novaPasta}
                onChange={(evento) => setNovaPasta(evento.target.value)}
                placeholder="Nome da nova pasta (ex.: Acervo 2021)"
                maxLength={60}
                disabled={importandoAgora || criandoPasta}
              />
              <button
                className="mini-btn"
                type="button"
                onClick={() => void criarPastaDestino()}
                disabled={importandoAgora || criandoPasta}
              >
                {criandoPasta ? 'Criando...' : 'Criar pasta'}
              </button>
            </div>

            {importandoAgora ? (
              <div className="progress-card" style={{ marginTop: '12px' }}>
                <div className="progress-top">
                  <b>Progresso da importação</b>
                  <strong>{percentualImportacao}%</strong>
                </div>
                <div className="progress-track">
                  <div style={{ width: `${percentualImportacao}%` }} />
                </div>
                <p>
                  {importProgresso
                    ? `${importProgresso.feitos} de ${importProgresso.total} · ${importProgresso.arquivo}`
                    : 'Preparando...'}
                </p>
              </div>
            ) : null}

            <div className="cloud-actions">
              <button
                className="primary"
                onClick={() => void importarAgora()}
                disabled={importandoAgora}
              >
                {importandoAgora ? 'Importando...' : 'Importar para a nuvem'}
              </button>
              <button
                className="text-button"
                type="button"
                onClick={() => setPrevia(null)}
                disabled={importandoAgora}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
