'use client';

import type { ChangeEvent } from 'react';

const SETORES: Array<{ valor: string; nome: string }> = [
  { valor: '8', nome: 'TI' },
  { valor: '1', nome: 'RH' },
  { valor: '2', nome: 'FINANCEIRO' },
  { valor: '3', nome: 'COMPRAS' },
  { valor: '4', nome: 'MARKETING' },
  { valor: '10', nome: 'REGULATÓRIOS' },
  { valor: '5', nome: 'CONVÊNIO' },
  { valor: '6', nome: 'GESTÃO DE DADOS' },
  { valor: '7', nome: 'CONTABILIDADE' },
  { valor: '11', nome: 'FISCAL' },
  { valor: '9', nome: 'LOGÍSTICA' },
  { valor: '0', nome: 'OUTROS' }
];

const ETAPAS = [
  'Domínio e canal seguro',
  'Programas instalados',
  'Antivírus e agente GLPI',
  'Serviços automáticos',
  'Windows Update',
  'Configuração de rede',
  'Administradores locais',
  'Licenciamento Windows',
  'Conta Administrador e senha'
];

type Props = {
  setor: string;
  onSetor: (valor: string) => void;
  status: string;
  percent: number;
  mensagem: string;
  rotuloBotao: string;
  desabilitado: boolean;
  onIniciar: () => void;
};

export default function AuditView({
  setor,
  onSetor,
  status,
  percent,
  mensagem,
  rotuloBotao,
  desabilitado,
  onIniciar
}: Props) {
  return (
    <section id="audit-page" className="page">
      <div className="page-intro">
        <span className="intro-icon">◉</span>
        <div>
          <h2>Executar nova auditoria</h2>
          <p>Identifique o setor e inicie a coleta de informações deste computador.</p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <div>
            <h2>Configuração da auditoria</h2>
            <p>Selecione o setor correspondente a este equipamento.</p>
          </div>
          <span className="status-pill" id="audit-status">
            {status}
          </span>
        </div>

        <label htmlFor="sector">Setor da máquina</label>
        <select
          id="sector"
          value={setor}
          onChange={(evento: ChangeEvent<HTMLSelectElement>) => onSetor(evento.target.value)}
        >
          {SETORES.map((item) => (
            <option key={item.valor} value={item.valor}>
              {item.nome}
            </option>
          ))}
        </select>

        <div className="run-row">
          <button className="primary" id="start-audit" onClick={onIniciar} disabled={desabilitado}>
            {rotuloBotao}
          </button>
          <span className="muted">O processo pode levar alguns minutos.</span>
        </div>

        <div className="progress-card">
          <div className="progress-top">
            <b>Progresso da auditoria</b>
            <strong id="percent">{percent}%</strong>
          </div>
          <div className="progress-track">
            <div id="progress-bar" style={{ width: `${percent}%` }} />
          </div>
          <p id="progress-status">{mensagem}</p>
        </div>

        <h3 className="subheading">Etapas da coleta</h3>
        <div className="steps">
          {ETAPAS.map((etapa, indice) => (
            <div key={etapa}>
              <span>{String(indice + 1).padStart(2, '0')}</span> {etapa}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
