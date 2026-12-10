'use client';

import { useCallback, useEffect, useState } from 'react';
import { getFpApp, type AuditoriaLista, type Pasta } from '@/lib/fpApp';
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
  pastas: Pasta[];
  onPastasAtualizadas: () => Promise<void>;
};

export default function HistoricoView({ pastas, onPastasAtualizadas }: Props) {
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [setor, setSetor] = useState('');
  const [pastaId, setPastaId] = useState('');
  const [computador, setComputador] = useState('');

  const [itens, setItens] = useState<AuditoriaLista[]>([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [selecionados, setSelecionados] = useState<string[]>([]);
  const [pastaDestino, setPastaDestino] = useState('');
  const [baixando, setBaixando] = useState(false);

  const buscar = useCallback(
    async (offset = 0, acumular = false) => {
      setCarregando(true);
      setErro('');
      try {
        const resposta = await getFpApp().auditoriasListar({
          de: de || undefined,
          ate: ate || undefined,
          setor: setor || undefined,
          pastaId: pastaId || undefined,
          computador: computador.trim() || undefined,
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
    [de, ate, setor, pastaId, computador]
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
    if (selecionados.length > 200) {
      setMensagem('Selecione no máximo 200 auditorias por download. Use os filtros para reduzir.');
      return;
    }
    setBaixando(true);
    setMensagem('');
    try {
      const resposta = await getFpApp().auditoriasBaixar(selecionados);
      setMensagem(resposta.message || '');
    } catch (falha) {
      setMensagem(falha instanceof Error ? falha.message : String(falha));
    } finally {
      setBaixando(false);
    }
  }

  const todosSelecionados = itens.length > 0 && selecionados.length === itens.length;

  return (
    <section id="history-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">▤</span>
        <div>
          <h2>Histórico de auditorias</h2>
          <p>
            Consulte auditorias de qualquer período, mova para uma pasta e baixe os relatórios em
            JSON e planilha.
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
          <button
            className="mini-btn"
            onClick={() => void baixar()}
            disabled={!selecionados.length || baixando}
          >
            {baixando ? 'Baixando...' : 'Baixar relatórios'}
          </button>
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
                <th>Data</th>
                <th>Computador</th>
                <th>Setor</th>
                <th>Pasta</th>
                <th>Aprovados</th>
                <th>Atenção</th>
                <th>Reprovados</th>
                <th>Itens</th>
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
                  <td colSpan={9} className="empty-state">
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
    </section>
  );
}
