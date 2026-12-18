const { DataTypes } = require('sequelize');

module.exports = (sequelize, { BaixaCredito, SolCreditoDoc, Associado, Usuario }) => {
  const ReciboCreditoLote = sequelize.define('ReciboCreditoLote', {
    RCL_FK_BAIXA: { type: DataTypes.INTEGER, primaryKey: true },
    RCL_GRUPO: { type: DataTypes.JSONB, allowNull: false },
  }, { tableName: 'RECIBO_CREDITO_LOTE', timestamps: false });

  const ReciboCredito = sequelize.define('ReciboCredito', {
    ID_RECIBO_CREDITO: { type: DataTypes.BIGINT, primaryKey: true, autoIncrement: true },
    RCC_ANO: { type: DataTypes.INTEGER, allowNull: false },
    RCC_EMITIDO_EM: { type: DataTypes.DATE, allowNull: false },
    RCC_FK_DOCUMENTO: { type: DataTypes.INTEGER, allowNull: false },
    RCC_FK_ASSOCIADO: { type: DataTypes.INTEGER, allowNull: false },
    RCC_FK_BAIXA: { type: DataTypes.INTEGER, allowNull: false },
    RCC_FK_OPERADOR: { type: DataTypes.INTEGER, allowNull: false },
    RCC_DADOS: { type: DataTypes.JSONB, allowNull: false },
    RCC_ORIGENS: { type: DataTypes.JSONB, allowNull: false },
  }, {
    tableName: 'RECIBO_CREDITO', timestamps: false,
    indexes: [{ name: 'uk_recibo_credito_doc_associado', unique: true, fields: ['RCC_FK_DOCUMENTO', 'RCC_FK_ASSOCIADO'] }],
  });

  const ReciboCreditoPdf = sequelize.define('ReciboCreditoPdf', {
    RCP_FK_RECIBO: { type: DataTypes.BIGINT, primaryKey: true },
    RCP_ESTORNADO: { type: DataTypes.BOOLEAN, primaryKey: true },
    RCP_ARQUIVO: { type: DataTypes.BLOB, allowNull: false },
  }, { tableName: 'RECIBO_CREDITO_PDF', timestamps: false });

  ReciboCreditoLote.belongsTo(BaixaCredito, { foreignKey: 'RCL_FK_BAIXA', onDelete: 'RESTRICT' });
  ReciboCredito.belongsTo(ReciboCreditoLote, { foreignKey: 'RCC_FK_BAIXA', onDelete: 'RESTRICT' });
  ReciboCredito.belongsTo(SolCreditoDoc, { foreignKey: 'RCC_FK_DOCUMENTO', onDelete: 'RESTRICT' });
  ReciboCredito.belongsTo(Associado, { foreignKey: 'RCC_FK_ASSOCIADO', onDelete: 'RESTRICT' });
  ReciboCredito.belongsTo(Usuario, { foreignKey: 'RCC_FK_OPERADOR', onDelete: 'RESTRICT' });
  ReciboCreditoPdf.belongsTo(ReciboCredito, { foreignKey: 'RCP_FK_RECIBO', onDelete: 'RESTRICT' });

  return { ReciboCreditoLote, ReciboCredito, ReciboCreditoPdf };
};
