const { createHash } = require('node:crypto');
const { RequisicaoCredito, sequelize } = require('../models');
const { fail } = require('./httpError');

const OPERACOES = Object.freeze({
  LANCAMENTO: 'LANCAMENTO',
  LOTE: 'LOTE_LANCAMENTO',
  SOLICITACAO: 'SOLICITACAO',
});

async function registrarUmaVez({ chave, contaId, operacao, entrada }, transaction, criar) {
  if (chave == null) return criar();
  if (typeof chave !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(chave)) {
    fail(400, 'Chave de idempotência inválida.');
  }
  const where = { RQC_FK_CONTA: contaId, RQC_OPERACAO: operacao, RQC_CHAVE: chave.toLowerCase() };
  const conteudo = createHash('sha256').update(JSON.stringify(entrada)).digest('hex');
  await sequelize.query('SELECT pg_advisory_xact_lock(196630, hashtext(:chave))', {
    replacements: { chave: JSON.stringify(where) }, transaction,
  });
  const registro = await RequisicaoCredito.findOne({ where, transaction });
  if (registro) {
    if (registro.RQC_CONTEUDO !== conteudo) fail(409, 'Esta chave já foi utilizada com outros dados.');
    return registro.RQC_RESULTADO;
  }
  const resultado = await criar();
  await RequisicaoCredito.create({ ...where, RQC_CONTEUDO: conteudo, RQC_RESULTADO: resultado }, { transaction });
  return resultado;
}

module.exports = { OPERACOES, registrarUmaVez };
