const test = require('node:test');
const assert = require('node:assert/strict');
const { avaliar, hoje, validarHorarios } = require('../services/autorizacaoObrigatoriedade');

const sabado = { dia: 6, inicio: '14:30', fim: '17:30', ativo: true };
const config = { sedeId: 4202404, municipiosDistrito: [4202404, 4205902], horarios: [sabado] };
const regular = { dataInicio: '2026-12-12', dataFim: '2026-12-12', horaInicio: '14:30', horaFim: '17:30', municipioId: 4202404, emSede: true };

for (const [nome, entrada, codigos] of [
  ['Blumenau, sábado no horário padrão', {}, []],
  ['fora da sede no mesmo município', { emSede: false }, ['FORA_DA_SEDE']],
  ['Gaspar, sábado no horário padrão', { municipioId: 4205902, emSede: false }, ['FORA_DA_SEDE']],
  ['fora do distrito', { municipioId: 4209102, emSede: false }, ['FORA_DO_DISTRITO']],
  ['início antes do horário', { horaInicio: '14:29' }, ['FORA_DO_INTERVALO']],
  ['fim depois do horário', { horaFim: '17:31' }, ['FORA_DO_INTERVALO']],
  ['domingo', { dataInicio: '2026-12-13', dataFim: '2026-12-13' }, ['DIA_IRREGULAR']],
  ['atividade de vários dias', { dataFim: '2026-12-15' }, ['DIA_IRREGULAR', 'FORA_DO_INTERVALO']],
  ['atravessa uma semana com sábado regular nas pontas', { dataFim: '2026-12-19' }, ['DIA_IRREGULAR', 'FORA_DO_INTERVALO']],
]) {
  test(nome, () => {
    const resultado = avaliar({ ...regular, ...entrada }, config);
    assert.equal(resultado.obrigatoria, codigos.length > 0);
    assert.deepEqual(resultado.motivos.map((item) => item.codigo), codigos);
  });
}

test('configuração incompleta ou atividade legada exigem avaliação pendente', () => {
  assert.equal(avaliar(regular, {}).obrigatoria, null);
  assert.equal(avaliar(regular, {}).configuracaoIncompleta, true);
  assert.equal(avaliar({ ...regular, horaInicio: null }, config).obrigatoria, null);
  assert.equal(avaliar({ ...regular, horaInicio: null }, config).dadosIncompletos, true);
  assert.equal(avaliar({ ...regular, municipioId: 4209102, emSede: null }, { ...config, horarios: [] }).obrigatoria, true);
  assert.equal(avaliar({ ...regular, emSede: null }, config).obrigatoria, null);
  assert.match(avaliar({ ...regular, municipioId: 4209102 }, config).erroGravacao, /município sede/);
});

for (const [prazo, alteracoes, ultimoDia, diaPosterior] of [
  [7, { horaInicio: '14:29' }, '2026-12-05', '2026-12-06'],
  [15, { emSede: false, horaInicio: '14:29' }, '2026-11-27', '2026-11-28'],
  [21, { municipioId: 4209102, emSede: false, horaInicio: '14:29' }, '2026-11-21', '2026-11-22'],
]) {
  test(`aceita o prazo exato de ${prazo} dias e bloqueia a partir do dia seguinte`, () => {
    const atividade = { ...regular, ...alteracoes };
    const noPrazo = avaliar(atividade, config, ultimoDia);
    assert.equal(noPrazo.antecedenciaMinimaDias, prazo);
    assert.equal(noPrazo.dataLimite, ultimoDia);
    assert.equal(noPrazo.erroGravacao, null);
    assert.match(avaliar(atividade, config, diaPosterior).erroGravacao, new RegExp(`${prazo} dias de antecedência`));
  });
}

test('atividade regular na sede pode ser gravada no dia e o prazo segue a data de São Paulo', () => {
  const resultado = avaliar(regular, config, regular.dataInicio);
  assert.equal(resultado.antecedenciaMinimaDias, 0);
  assert.equal(resultado.erroGravacao, null);
  assert.equal(hoje(new Date('2026-12-06T02:59:59Z')), '2026-12-05');
  assert.equal(hoje(new Date('2026-12-06T03:00:00Z')), '2026-12-06');
});

test('horários ativos distintos podem ser contíguos, mas a atividade exige um único intervalo', () => {
  const intervalo = { ...sabado, inicio: '17:30', fim: '18:00' };
  assert.doesNotThrow(() => validarHorarios([sabado, intervalo]));
  assert.throws(() => validarHorarios([sabado, { ...intervalo, inicio: '17:29' }]), /sobrepostos/);
  assert.throws(() => validarHorarios([{ ...sabado, fim: '14:30' }]), /término/);
  assert.equal(avaliar({ ...regular, horaFim: '17:45' }, { ...config, horarios: [sabado, intervalo] }).obrigatoria, true);
});

test('mesmo com todos os dias regulares a atividade de vários dias extrapola o intervalo', () => {
  const horarios = Array.from({ length: 7 }, (_, dia) => ({ ...sabado, dia }));
  const resultado = avaliar({ ...regular, dataFim: '2026-12-19' }, { ...config, horarios });
  assert.deepEqual(resultado.motivos.map((item) => item.codigo), ['FORA_DO_INTERVALO']);
});
