const { createHash } = require('node:crypto');
const { Transaction } = require('sequelize');
const { Associado, Categoria, ImportacaoPaxtu, Ramo, Sessao, sequelize } = require('../models');
const { lerArquivo, planejarImportacao } = require('./paxtuPlano');

async function carregarCadastros(transaction) {
  const options = { raw: true, transaction };
  const ramos = await Ramo.findAll({ ...options, attributes: ['ID_RAMO', 'RAM_NOME'], order: [['ID_RAMO', 'ASC']] });
  const categorias = await Categoria.findAll({ ...options, order: [['ID_CATEGORIA', 'ASC']] });
  const sessoes = await Sessao.findAll({ ...options, order: [['SES_NOME', 'ASC'], ['ID_SESSAO', 'ASC']] });
  const associados = await Associado.findAll({
    ...options,
    attributes: ['ID_ASSOCIADO', 'ASS_INSCRICAO_UEB', 'ASS_NOME', 'ASS_FK_SESSAO', 'ASS_FK_CATEGORIA', 'ASS_ATIVO'],
    order: [['ID_ASSOCIADO', 'ASC']],
  });
  return { ramos, categorias, sessoes, associados };
}

async function registrarImportacao(arquivo, userId, resultado, dados, transaction) {
  return ImportacaoPaxtu.create({
    IPT_FK_USUARIO: userId,
    IPT_ARQUIVO: arquivo,
    IPT_RESULTADO: resultado,
    IPT_RELATORIO: dados,
  }, { transaction });
}

async function importarPaxtu(body, userId, confirmar) {
  const entrada = lerArquivo(body);
  if (entrada.erro) {
    const dados = { message: entrada.erro };
    if (confirmar) await registrarImportacao(entrada.arquivo, userId, 'REJEITADA', dados);
    return { status: 422, dados };
  }

  const { arquivo, conteudo, registros, selecao } = entrada;
  let relatorioTentativa;
  try {
    const isolationLevel = confirmar ? Transaction.ISOLATION_LEVELS.READ_COMMITTED : Transaction.ISOLATION_LEVELS.REPEATABLE_READ;
    return await sequelize.transaction({ isolationLevel }, async (transaction) => {
      if (confirmar) {
        // Impede alterações nos destinos e serializa a gravação com o cadastro de associados.
        await sequelize.query('LOCK TABLE "RAMO", "CATEGORIA", "SESSAO" IN SHARE MODE', { transaction });
        await sequelize.query('LOCK TABLE "ASSOCIADO" IN SHARE ROW EXCLUSIVE MODE', { transaction });
      }

      const plano = planejarImportacao(entrada, await carregarCadastros(transaction));
      const token = createHash('sha256').update(JSON.stringify([arquivo, conteudo, entrada.ramoId, entrada.situacao, selecao, plano])).digest('hex');
      const previa = { ...plano.previa, token };
      if (!confirmar) return { status: 200, dados: previa };
      relatorioTentativa = previa.relatorio;

      async function rejeitar(status, message) {
        await registrarImportacao(arquivo, userId, 'REJEITADA', { message, previa: previa.relatorio }, transaction);
        return { status, dados: { message, previa } };
      }

      if (previa.bloqueio) return rejeitar(422, previa.bloqueio);
      if (body.token !== token) {
        return rejeitar(409, 'A prévia expirou ou o cadastro mudou. Revise a nova prévia antes de confirmar.');
      }

      const inativar = entrada.situacao === 'ATIVOS' && body.inativarAusentes === true;
      if (inativar && previa.inativacao.motivosConfirmacao.length && body.confirmarInativacaoEmMassa !== true) {
        return rejeitar(409, 'Confirme explicitamente a inativação em massa antes de importar.');
      }

      if (plano.criar.length) await Associado.bulkCreate(plano.criar, { transaction });
      for (const { id, dados } of plano.atualizar) {
        await Associado.update(dados, { where: { ID_ASSOCIADO: id }, transaction });
      }
      if (inativar && plano.inativar.length) {
        await Associado.update({ ASS_ATIVO: false }, { where: { ID_ASSOCIADO: plano.inativar }, transaction });
      }

      const relatorio = { ...previa.relatorio };
      if (!inativar) {
        relatorio.ausentesSemInativacao = relatorio.totais.inativados;
        relatorio.totais = { ...relatorio.totais, inativados: 0 };
        relatorio.inativados = [];
      }
      const log = await registrarImportacao(arquivo, userId, 'CONCLUIDA', relatorio, transaction);
      return {
        status: 200,
        dados: { relatorio, importacaoId: log.ID_IMPORTACAO_PAXTU, dataHora: log.createdAt },
      };
    });
  } catch (error) {
    if (confirmar) {
      try {
        await registrarImportacao(arquivo, userId, 'FALHOU', {
          message: 'A importação falhou e as alterações foram revertidas.',
          previa: relatorioTentativa ?? { totais: { lidos: registros.length } },
        });
      } catch {
        console.error('Falha ao registrar o resultado da importação PAXTU.');
      }
    }
    throw error;
  }
}

module.exports = { importarPaxtu };
