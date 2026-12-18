const { fail } = require('./httpError');

const horaValida = (valor) => typeof valor === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(valor);
const dataValida = (valor) => typeof valor === 'string' && /^[1-9]\d{3}-\d{2}-\d{2}$/.test(valor)
  && Number.isFinite(Date.parse(valor)) && new Date(valor).toISOString().slice(0, 10) === valor;
const diaDaSemana = (data) => new Date(data).getUTCDay();
const MS_DIA = 86400000;
const hoje = (agora = new Date()) => agora.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

function normalizarEmSede(valor) {
  if (valor == null) return null;
  if (typeof valor !== 'boolean') fail(400, 'Informe se a atividade será realizada na sede do Grupo Escoteiro.');
  return valor;
}

function validarHorarios(horarios) {
  if (!Array.isArray(horarios) || horarios.length > 100) fail(400, 'Confira os horários regulares.');
  const resultado = horarios.map((item) => {
    if (!Number.isInteger(item?.dia) || item.dia < 0 || item.dia > 6 || typeof item.ativo !== 'boolean'
      || !horaValida(item.inicio) || !horaValida(item.fim) || item.inicio >= item.fim) {
      fail(400, 'Cada horário regular precisa de dia da semana e término posterior ao início.');
    }
    return { dia: item.dia, inicio: item.inicio, fim: item.fim, ativo: item.ativo };
  }).sort((a, b) => a.dia - b.dia || a.inicio.localeCompare(b.inicio));
  const ativos = resultado.filter((item) => item.ativo);
  if (ativos.some((item, i) => i > 0 && ativos[i - 1].dia === item.dia && ativos[i - 1].fim > item.inicio)) {
    fail(400, 'Há horários regulares ativos sobrepostos.');
  }
  return resultado;
}

function avaliar({ dataInicio, horaInicio, dataFim, horaFim, municipioId, emSede }, config, dataAtual = hoje()) {
  const ativos = (config.horarios || []).filter((item) => item.ativo);
  const distrito = config.municipiosDistrito || [];
  const municipioSede = config.sedeId && municipioId === config.sedeId;
  const foraDoMunicipioSede = Boolean(config.sedeId && municipioId && !municipioSede);
  const naSede = emSede ?? (foraDoMunicipioSede ? false : null);
  const localInvalido = naSede === true && foraDoMunicipioSede;
  const configuracaoIncompleta = !config.sedeId || (foraDoMunicipioSede && !distrito.length)
    || (naSede === true && !ativos.length);
  const datasValidas = dataValida(dataInicio) && dataValida(dataFim);
  const horasValidas = horaValida(horaInicio) && horaValida(horaFim);
  const periodoValido = datasValidas && horasValidas && dataInicio + horaInicio < dataFim + horaFim;
  const dadosIncompletos = !periodoValido || !municipioId || naSede == null;
  const dia = datasValidas ? diaDaSemana(dataInicio) : null;
  const diasNoPeriodo = datasValidas && dataInicio <= dataFim
    ? Math.min(7, (Date.parse(dataFim) - Date.parse(dataInicio)) / MS_DIA + 1) : 0;
  const diasRegulares = new Set(ativos.map((item) => item.dia));
  const intervalos = ativos.filter((item) => item.dia === dia);
  const motivos = [];
  if (naSede === true && ativos.length && Array.from({ length: diasNoPeriodo }, (_, indice) => (dia + indice) % 7)
    .some((d) => !diasRegulares.has(d))) {
    motivos.push({ codigo: 'DIA_IRREGULAR', mensagem: 'A atividade ocorre em dia sem horário regular.' });
  }
  if (naSede === true && periodoValido && ativos.length && (dataInicio !== dataFim
    || (intervalos.length && !intervalos.some((item) => horaInicio >= item.inicio && horaFim <= item.fim)))) {
    motivos.push({ codigo: 'FORA_DO_INTERVALO', mensagem: 'O período da atividade não cabe inteiro em um único horário regular.' });
  }
  let prazo = null;
  if (!localInvalido && foraDoMunicipioSede && distrito.length && !distrito.includes(municipioId)) {
    motivos.push({ codigo: 'FORA_DO_DISTRITO', mensagem: 'O município não pertence ao distrito escoteiro.' });
    prazo = 21;
  } else if (!configuracaoIncompleta && municipioId && naSede === false) {
    motivos.push({ codigo: 'FORA_DA_SEDE', mensagem: 'A atividade será realizada fora da sede do Grupo Escoteiro.' });
    prazo = 15;
  } else if (!localInvalido && municipioSede && naSede === true && ativos.length && periodoValido) {
    prazo = motivos.length ? 7 : 0;
  }

  const dataLimite = prazo > 0 && dataValida(dataInicio)
    ? new Date(Date.parse(dataInicio) - prazo * MS_DIA).toISOString().slice(0, 10) : null;
  let erroGravacao = null;
  if (localInvalido) erroGravacao = 'Uma atividade na sede deve usar o município sede configurado para o Grupo Escoteiro.';
  else if (!periodoValido || !municipioId) erroGravacao = 'Informe o município e as datas e horários de início e término da atividade.';
  else if (configuracaoIncompleta) erroGravacao = 'Complete a configuração de sede, distrito ou horários regulares em Atividades e Autorizações.';
  else if (naSede == null) erroGravacao = 'Informe se a atividade será realizada na sede ou fora da sede do Grupo Escoteiro.';
  else if (dataLimite && dataAtual > dataLimite) {
    const limite = dataLimite.split('-').reverse().join('/');
    erroGravacao = `Prazo encerrado. A autorização exige ${prazo} dias de antecedência e deve ser solicitada até ${limite}.`;
  }
  return {
    obrigatoria: prazo == null ? null : prazo > 0, motivos, configuracaoIncompleta, dadosIncompletos, localInvalido,
    antecedenciaMinimaDias: prazo, dataLimite, erroGravacao,
    avaliado: { dia, dataInicio, horaInicio, dataFim, horaFim, municipioId, emSede: naSede, intervalos, municipiosDistrito: distrito },
  };
}

function exigirPrazo(campos, config, dataAtual) {
  const avaliacao = avaliar(campos, config, dataAtual);
  if (avaliacao.erroGravacao) fail(400, avaliacao.erroGravacao);
  return avaliacao;
}

module.exports = { horaValida, dataValida, hoje, normalizarEmSede, validarHorarios, avaliar, exigirPrazo };
