import type { ResultadoAuditoria } from './fpApp';

// Mesmas regras de formatação usadas pela interface original (renderer.js).

export function statusOf(item?: ResultadoAuditoria): string {
  return String(item?.Status ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function pct(parte: number, total: number): number {
  return total ? (100 * parte) / total : 0;
}

export function fmtPct(valor: number): string {
  return `${valor.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
}

export function formatDate(valor?: string): string {
  if (!valor) return '—';
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? String(valor) : data.toLocaleString('pt-BR');
}

export function formatarNumero(valor: number): string {
  return valor.toLocaleString('pt-BR');
}
