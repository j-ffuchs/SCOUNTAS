import axios from 'axios';
import { formatCurrency } from '../ui/format';
export { situacoesPrestacao as situacoes } from '../ui/InfoBadge';

export const API = '/api/prestacoes-contas';
export const ROTA = '/atividades/prestacoes';
export const semEdicao = { canAdd: false, canEdit: false, canDelete: false };
export const moeda = (centavos) => formatCurrency(centavos / 100);
export const corSaldo = (centavos) => centavos > 0 ? 'success.main' : centavos < 0 ? 'error.main' : 'text.primary';
export const decimal = (valor, casas = 2) => (valor / 10 ** casas).toFixed(casas);
export const horario = (valor) => valor && new Date(valor).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
let numeroLinha = 0;
export function chaveLinhaNova() {
  numeroLinha += 1;
  return `nova-${numeroLinha}`;
}
export const totais = [
  ['participantes', 'Participantes'], ['creditos', 'Créditos utilizados'], ['pagos', 'Valores pagos'],
  ['outrasReceitas', 'Outras receitas'], ['receitas', 'Total das receitas'], ['despesas', 'Total das despesas'],
  ['saldo', 'Saldo'], ['pendentes', 'Pagamentos pendentes'],
];

export function colunaMoeda(id, header, obterCentavos, extra = {}) {
  return { id, header, accessor: (row) => (obterCentavos(row) ?? 0) / 100, valueType: 'currency', align: 'right', ...extra };
}

export async function baixar(url, nome) {
  try {
    const { data } = await axios.get(url, { responseType: 'blob' });
    const local = URL.createObjectURL(data);
    const link = document.createElement('a');
    link.href = local;
    link.download = nome;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(local), 1000);
  } catch (erro) {
    if (erro.response?.data instanceof Blob) {
      const texto = await erro.response.data.text();
      try { erro.response.data = JSON.parse(texto); } catch { erro.response.data = null; }
    }
    throw erro;
  }
}
