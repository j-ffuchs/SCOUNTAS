export function formatCurrency(value) {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function formatDate(value) {
  if (!value) return '';
  return new Date(`${value}T00:00:00`).toLocaleDateString('pt-BR');
}

// Data local em AAAA-MM-DD; toISOString() usaria UTC e poderia avançar um dia à noite.
export function todayLocalISO(timeZone) {
  const now = new Date();
  if (timeZone) return now.toLocaleDateString('sv-SE', { timeZone });
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}
