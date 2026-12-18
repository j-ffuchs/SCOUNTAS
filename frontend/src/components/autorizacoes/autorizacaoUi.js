import axios from 'axios';

export const API = '/api/autorizacoes-atividades';
export const CAMINHO = '/atividades/autorizacoes';
export const ROTULO_ENVIO_DIRETORIA = 'Finalizar e Enviar para a Diretoria';
export const ROTULO_REENVIO_DIRETORIA = 'Reenviar para a Diretoria';
export const devolvidaParaAjustes = (doc) => doc?.situacao === 'DEVOLVIDA_PARA_AJUSTES';
export const semEdicao = { canAdd: false, canEdit: false, canDelete: false };
export const formatarDataHora = (valor) => valor ? new Date(valor).toLocaleString('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
}) : '—';

export const etapasAutorizacao = {
  ELABORACAO: 'Elaboração', ANALISE_DIRETORIA: 'Parecer da diretoria', ASSINATURA_METODOS: 'Métodos Educativos',
  ASSINATURA_PRESIDENCIA: 'Presidência', CONCLUIDA: 'Concluída', REVISAO_ADMINISTRATIVA: 'Revisão administrativa',
};

export function formatarEspera(inicio) {
  if (!inicio) return '—';
  const horas = Math.max(0, Math.floor((Date.now() - new Date(inicio)) / 3600000));
  if (horas < 1) return 'Menos de 1 h';
  if (horas < 24) return `${horas} h`;
  return `${Math.floor(horas / 24)} d ${horas % 24} h`;
}

const dataTexto = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'UTC',
});
const horaTexto = (valor) => valor.replace(':00', 'h').replace(':', 'h');

export function selecionarHorarioRegular(data, horarios = []) {
  const dia = data ? new Date(data).getUTCDay() : null;
  return horarios.find((item) => item.dia === dia) ?? horarios[0];
}

export function sugerirHorario({ dataInicio, dataFim, horaInicio, horaFim }) {
  if (!dataInicio || !dataFim || !horaInicio || !horaFim) return '';
  const inicio = new Date(dataInicio + 'T00:00:00Z');
  const fim = new Date(dataFim + 'T00:00:00Z');
  if (Number.isNaN(inicio.getTime()) || Number.isNaN(fim.getTime())) return '';
  return dataInicio === dataFim
    ? `Das ${horaTexto(horaInicio)} às ${horaTexto(horaFim)} de ${dataTexto.format(inicio)}`
    : `Das ${horaTexto(horaInicio)} de ${dataTexto.format(inicio)} até às ${horaTexto(horaFim)} de ${dataTexto.format(fim)}`;
}

export async function pdfAutorizacao(doc, tipo, visualizar) {
  const { data, headers } = await axios.get(`${API}/${doc.id}/pdf/${tipo}`, {
    responseType: 'blob', params: visualizar ? { visualizar: '1' } : undefined,
  });
  const nome = doc.pdfs?.find((pdf) => pdf.tipo === tipo.toUpperCase())?.nome
    || headers['content-disposition']?.match(/filename="([^"]+)"/)?.[1] || `${doc.numero || 'Rascunho_AAE'}.pdf`;
  if (visualizar) return { blob: data, tipo: 'application/pdf', nome };
  const url = URL.createObjectURL(data);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return null;
}
