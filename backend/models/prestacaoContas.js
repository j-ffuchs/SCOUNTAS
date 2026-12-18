const { DataTypes: T, Op } = require('sequelize');

module.exports = (sequelize) => {
  const id = () => ({ type: T.INTEGER, primaryKey: true, autoIncrement: true });
  const ref = (model, key, allowNull = false, onDelete = 'RESTRICT') => ({
    type: T.INTEGER, allowNull, references: { model, key }, onDelete, onUpdate: 'CASCADE',
  });
  const conta = (allowNull) => ref('USUARIO', 'ID_USUARIO', allowNull);
  const documento = () => ref('PRESTACAOCONTAS', 'ID_PRESTACAOCONTAS');
  const required = (type) => ({ type, allowNull: false });
  const json = () => required(T.JSONB);
  const date = () => required(T.DATE);
  const moeda = () => required(T.DECIMAL(14, 2));
  const define = (name, tableName, fields, indexes = []) =>
    sequelize.define(name, fields, { tableName, timestamps: false, indexes });

  const PrestacaoContas = define('PrestacaoContas', 'PRESTACAOCONTAS', {
    ID_PRESTACAOCONTAS: id(),
    PCO_FK_ATIVIDADE: ref('ATIVIDADE', 'ID_ATIVIDADE'),
    PCO_FK_SESSAO: ref('SESSAO', 'ID_SESSAO'),
    PCO_FK_RESPONSAVEL: conta(),
    PCO_DATA: T.DATEONLY,
    PCO_VALOR_INDIVIDUAL: moeda(),
    PCO_SITUACAO: { ...required(T.STRING(12)), defaultValue: 'RASCUNHO' },
    PCO_OBSERVACAO: T.TEXT,
    PCO_CABECALHO: json(),
    PCO_RESUMO: json(),
    PCO_DIVERGENCIAS: json(),
    PCO_REGULARIZACAO: json(),
    PCO_FINALIZACAO: T.JSONB,
    PCO_REJEICAO: T.JSONB,
    PCO_APROVACAO: T.JSONB,
    PCO_FK_APROVADOR: conta(true),
    PCO_APROVADA_EM: T.DATE,
    PCO_CRIADA_EM: date(),
    PCO_ALTERADA_EM: date(),
    PCO_VERSAO: required(T.INTEGER),
  }, [{
    name: 'uk_prestacao_atividade_ativa', unique: true, fields: ['PCO_FK_ATIVIDADE'],
    where: { PCO_SITUACAO: { [Op.ne]: 'CANCELADA' } },
  }, {
    name: 'idx_prestacao_secao_data', fields: ['PCO_FK_SESSAO', 'PCO_DATA'],
  }]);

  const PrestacaoParticipante = define('PrestacaoParticipante', 'PRESTACAOCONTASPARTICIPANTE', {
    ID_PCP: id(),
    PCP_FK_PRESTACAO: documento(),
    PCP_FK_ASSOCIADO: ref('ASSOCIADO', 'ID_ASSOCIADO'),
    PCP_DADOS: json(),
  }, [{ name: 'uk_prestacao_participante', unique: true, fields: ['PCP_FK_PRESTACAO', 'PCP_FK_ASSOCIADO'] }]);

  const PrestacaoCategoria = define('PrestacaoCategoria', 'PRESTACAOCONTASCATEGORIA', {
    ID_PCC: id(),
    PCC_NOME: { type: T.STRING(100), allowNull: false, unique: true },
    PCC_ATIVA: { type: T.BOOLEAN, defaultValue: true, allowNull: false },
  });

  const PrestacaoDespesa = define('PrestacaoDespesa', 'PRESTACAOCONTASDESPESA', {
    ID_PCD: id(),
    PCD_FK_PRESTACAO: documento(),
    PCD_FK_CATEGORIA: ref('PRESTACAOCONTASCATEGORIA', 'ID_PCC', true),
    PCD_DESCRICAO: required(T.STRING(180)),
    PCD_QUANTIDADE: required(T.DECIMAL(12, 3)),
    PCD_UNITARIO: moeda(),
    PCD_TOTAL: moeda(),
    PCD_DADOS: json(),
  }, [{ name: 'idx_despesa_prestacao', fields: ['PCD_FK_PRESTACAO'] }]);

  const PrestacaoReceita = define('PrestacaoReceita', 'PRESTACAOCONTASRECEITA', {
    ID_PCR: id(),
    PCR_FK_PRESTACAO: documento(),
    PCR_DESCRICAO: required(T.STRING(180)),
    PCR_VALOR: moeda(),
    PCR_DADOS: json(),
  }, [{ name: 'idx_receita_prestacao', fields: ['PCR_FK_PRESTACAO'] }]);

  const PrestacaoAnexo = define('PrestacaoAnexo', 'PRESTACAOCONTASANEXO', {
    ID_PCA: id(),
    PCA_FK_PRESTACAO: documento(),
    PCA_FK_DESPESA: ref('PRESTACAOCONTASDESPESA', 'ID_PCD', true, 'SET NULL'),
    PCA_FK_USUARIO: conta(),
    PCA_NOME: required(T.STRING(180)),
    PCA_TIPO: required(T.STRING(80)),
    PCA_TAMANHO: required(T.INTEGER),
    PCA_CONTEUDO: required(T.BLOB),
    PCA_CRIADO_EM: date(),
  }, [{ name: 'idx_anexo_prestacao', fields: ['PCA_FK_PRESTACAO'] }]);

  const PrestacaoHistorico = define('PrestacaoHistorico', 'PRESTACAOCONTASHISTORICO', {
    ID_PCH: id(),
    PCH_FK_PRESTACAO: documento(),
    PCH_FK_USUARIO: conta(),
    PCH_AUTOR: required(T.STRING(120)),
    PCH_DATA: date(),
    PCH_EVENTO: required(T.STRING(40)),
    PCH_ANTES: T.STRING(12),
    PCH_DEPOIS: required(T.STRING(12)),
    PCH_DESCRICAO: required(T.TEXT),
    PCH_MOTIVO: T.TEXT,
  }, [{ name: 'idx_historico_prestacao', fields: ['PCH_FK_PRESTACAO', 'ID_PCH'] }]);

  return {
    PrestacaoContas, PrestacaoParticipante, PrestacaoCategoria, PrestacaoDespesa,
    PrestacaoReceita, PrestacaoAnexo, PrestacaoHistorico,
  };
};
