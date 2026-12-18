const labels = { RESERVADO: 'Reservado', CONSUMIDO: 'Consumido' };

export const SEM_LANCAMENTO = 'Sem lançamento';

export default function formatUsoCredito(usos) {
  return usos.length ? usos.map((uso) => labels[uso]).join(' e ') : 'Sem uso';
}

export const opcoesUsoCredito = [
  formatUsoCredito(['RESERVADO']),
  formatUsoCredito(['CONSUMIDO']),
  formatUsoCredito(['RESERVADO', 'CONSUMIDO']),
  formatUsoCredito([]),
];
