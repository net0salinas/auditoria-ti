// Normaliza os dados do dashboard vindos de duas origens (relatórios locais e
// nuvem) para a mesma estrutura, permitindo somar tudo sem duplicar máquinas.
import type { DashboardData, DadosNuvem } from './fpApp';
import { statusOf } from './format';

export type MaquinaResumo = {
  computador: string;
  setor: string;
  data: string;
  aprovados: number;
  atencao: number;
  reprovados: number;
  informativos: number;
  falhas: string[];
  origem: 'local' | 'nuvem';
};

const NOME_NAO_IDENTIFICADO = 'Verificação não identificada';

export function resumoLocal(dados: DashboardData): MaquinaResumo[] {
  return (dados.maquinas ?? []).map((maquina) => {
    const resultados = maquina.resultados ?? [];
    const contar = (status: string) => resultados.filter((item) => statusOf(item) === status).length;
    const falhas = [
      ...new Set(
        resultados
          .filter((item) => statusOf(item) === 'REPROVADO')
          .map((item) => String(item.Item || item.Categoria || NOME_NAO_IDENTIFICADO))
      )
    ];

    return {
      computador: maquina.computador,
      setor: maquina.setor || '',
      data: maquina.data || '',
      aprovados: contar('APROVADO'),
      atencao: contar('ATENCAO'),
      reprovados: contar('REPROVADO'),
      informativos: contar('INFORMATIVO'),
      falhas,
      origem: 'local' as const
    };
  });
}

export function resumoNuvem(dados: DadosNuvem): MaquinaResumo[] {
  return (dados.maquinas ?? []).map((maquina) => ({
    computador: maquina.computador,
    setor: maquina.setor || '',
    data: maquina.data || '',
    aprovados: Number(maquina.aprovados) || 0,
    atencao: Number(maquina.atencao) || 0,
    reprovados: Number(maquina.reprovados) || 0,
    informativos: Number(maquina.informativos) || 0,
    falhas: Array.isArray(maquina.falhas) ? maquina.falhas : [],
    origem: 'nuvem' as const
  }));
}

// Para cada computador vale a auditoria mais recente, seja local ou da nuvem.
export function mesclarMaquinas(local: MaquinaResumo[], nuvem: MaquinaResumo[]): MaquinaResumo[] {
  const porComputador = new Map<string, MaquinaResumo>();
  for (const maquina of local) {
    porComputador.set(maquina.computador.trim().toUpperCase(), maquina);
  }
  for (const maquina of nuvem) {
    const chave = maquina.computador.trim().toUpperCase();
    const atual = porComputador.get(chave);
    if (!atual || String(maquina.data) >= String(atual.data)) {
      porComputador.set(chave, maquina);
    }
  }
  return [...porComputador.values()];
}
