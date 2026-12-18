const { DataTypes } = require('sequelize');
const sequelize = require('../database');
const { FATOS, ORIGENS } = require('../constants/historicoAssociado');

const Ramo = sequelize.define('Ramo', {
  ID_RAMO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  RAM_NOME: { type: DataTypes.STRING(80), allowNull: false, unique: true },
  RAM_ATIVO: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, { tableName: 'RAMO', timestamps: false, name: { singular: 'Ramo', plural: 'Ramos' } });

const Categoria = sequelize.define('Categoria', {
  ID_CATEGORIA: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  CAT_NOME: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  CAT_DIRIGENTE: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, { tableName: 'CATEGORIA', timestamps: false, name: { singular: 'Categoria', plural: 'Categorias' } });

const Sessao = sequelize.define('Sessao', {
  ID_SESSAO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  SES_NOME: { type: DataTypes.STRING(80), allowNull: false },
  SES_COR: { type: DataTypes.STRING(7), allowNull: true },
  SES_FK_RAMO: { type: DataTypes.INTEGER, allowNull: false },
  SES_ATIVO: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
}, {
  tableName: 'SESSAO',
  timestamps: false,
  name: { singular: 'Sessao', plural: 'Sessoes' },
  indexes: [{ unique: true, name: 'uk_sessao_nome_ramo', fields: ['SES_NOME', 'SES_FK_RAMO'] }],
});

const Associado = sequelize.define('Associado', {
  ID_ASSOCIADO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  ASS_INSCRICAO_UEB: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  ASS_NOME: { type: DataTypes.STRING(120), allowNull: false },
  ASS_NOME_USUAL: { type: DataTypes.STRING(120) },
  ASS_FK_SESSAO: { type: DataTypes.INTEGER, allowNull: false },
  ASS_FK_CATEGORIA: { type: DataTypes.INTEGER, allowNull: false },
  ASS_FK_RESPONSAVEL: { type: DataTypes.INTEGER, allowNull: true },
  ASS_ATIVO: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  ASS_RECEBE_CREDITO: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, { tableName: 'ASSOCIADO', timestamps: false, name: { singular: 'Associado', plural: 'Associados' } });

const HistAssociado = sequelize.define('HistAssociado', {
  ID: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  HAS_FK_ASSOCIADO: { type: DataTypes.INTEGER, allowNull: false },
  HAS_DATA_HORA: { type: DataTypes.DATE, allowNull: false },
  HAS_FATO_GERADOR: { type: DataTypes.ENUM(...Object.values(FATOS)), allowNull: false },
  HAS_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: true },
  HAS_FK_CONTA: { type: DataTypes.INTEGER, allowNull: false },
  HAS_USUARIO_NOME: { type: DataTypes.STRING(120), allowNull: false },
  HAS_TEXTO: { type: DataTypes.TEXT, allowNull: false },
  HAS_TIPO_ORIGEM: { type: DataTypes.ENUM(...Object.values(ORIGENS)), allowNull: false },
  HAS_FK_ORIGEM: { type: DataTypes.INTEGER, allowNull: false },
  HAS_CHAVE_ITEM: { type: DataTypes.STRING(40), allowNull: false, defaultValue: '' },
  HAS_DADOS: { type: DataTypes.JSONB, allowNull: false },
}, {
  tableName: 'HISTASSOCIADO',
  timestamps: false,
  indexes: [
    { name: 'uk_histassociado_ocorrencia', unique: true, fields: [
      'HAS_FK_ASSOCIADO', 'HAS_FATO_GERADOR', 'HAS_TIPO_ORIGEM', 'HAS_FK_ORIGEM', 'HAS_CHAVE_ITEM',
    ] },
    { name: 'idx_histassociado_periodo', fields: ['HAS_FK_ASSOCIADO', 'HAS_DATA_HORA', 'ID'] },
    { name: 'idx_histassociado_fato', fields: ['HAS_FK_ASSOCIADO', 'HAS_FATO_GERADOR', 'HAS_DATA_HORA', 'ID'] },
    { name: 'idx_histassociado_assoc_conta', fields: ['HAS_FK_ASSOCIADO', 'HAS_FK_CONTA', 'HAS_DATA_HORA', 'ID'] },
    { name: 'idx_histassociado_conta', fields: ['HAS_FK_CONTA'] },
    { name: 'idx_histassociado_operador', fields: ['HAS_FK_USUARIO'] },
  ],
});

const RequisicaoCredito = sequelize.define('RequisicaoCredito', {
  RQC_FK_CONTA: { type: DataTypes.INTEGER, primaryKey: true },
  RQC_OPERACAO: { type: DataTypes.STRING(24), primaryKey: true },
  RQC_CHAVE: { type: DataTypes.UUID, primaryKey: true },
  RQC_CONTEUDO: { type: DataTypes.STRING(64), allowNull: false },
  RQC_RESULTADO: { type: DataTypes.JSONB, allowNull: false },
}, { tableName: 'REQUISICAO_CREDITO', timestamps: false });

const Responsavel = sequelize.define('Responsavel', {
  ID_RESPONSAVEL: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  RES_INSCRICAO_UEB: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  RES_NOME: { type: DataTypes.STRING(120), allowNull: false },
}, {
  tableName: 'RESPONSAVEL',
  timestamps: false,
  name: { singular: 'Responsavel', plural: 'Responsaveis' },
});

const Evento = sequelize.define('Evento', {
  ID_EVENTO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  EVE_DESCRICAO: { type: DataTypes.STRING(160), allowNull: false },
  EVE_DATA_REAL: { type: DataTypes.DATEONLY, allowNull: false },
  EVE_VALOR: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  EVE_PERCENTUAL: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
  EVE_GERA_CREDITOS: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  EVE_ARRECADACAO_COLETIVA: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, { tableName: 'EVENTO', timestamps: false, name: { singular: 'Evento', plural: 'Eventos' } });

const Atividade = sequelize.define('Atividade', {
  ID_ATIVIDADE: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  ATI_FK_SESSAO: { type: DataTypes.INTEGER, allowNull: false },
  ATI_DESCRICAO: { type: DataTypes.STRING(160), allowNull: false },
  ATI_DATA_INI: { type: DataTypes.DATEONLY, allowNull: false },
  ATI_DATA_FIN: { type: DataTypes.DATEONLY, allowNull: false },
  ATI_MUNICIPIO_IBGE: { type: DataTypes.INTEGER, allowNull: true },
  ATI_EM_SEDE: { type: DataTypes.BOOLEAN, allowNull: true },
  ATI_HORA_INI: { type: DataTypes.TIME, allowNull: true },
  ATI_HORA_FIN: { type: DataTypes.TIME, allowNull: true },
  ATI_CUSTO_INDIV: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  ATI_SITUACAO: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'ABERTA', validate: { isIn: [['ABERTA', 'CANCELADA']] } },
  ATI_CANCELADA_EM: { type: DataTypes.DATE, allowNull: true },
  ATI_FK_CANCELADOR: { type: DataTypes.INTEGER, allowNull: true },
  ATI_MOTIVO_CANCELAMENTO: { type: DataTypes.TEXT, allowNull: true },
}, { tableName: 'ATIVIDADE', timestamps: false, name: { singular: 'Atividade', plural: 'Atividades' } });

const LanCredito = sequelize.define('LanCredito', {
  ID_LANCREDITO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  LCR_FK_ASSOCIADO: { type: DataTypes.INTEGER, allowNull: false },
  LCR_FK_EVENTO: { type: DataTypes.INTEGER, allowNull: true },
  LCR_FK_PRESTACAO_ATIVIDADE: { type: DataTypes.INTEGER, allowNull: true },
  LCR_ESTORNADO_EM: { type: DataTypes.DATE, allowNull: true },
  LCR_DATA: { type: DataTypes.DATEONLY, allowNull: false },
  LCR_NR_TICKETS: { type: DataTypes.INTEGER, allowNull: true },
  LCR_VALOR: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  LCR_VALOR_TOTAL: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  LCR_PERCENTUAL: { type: DataTypes.DECIMAL(5, 2), allowNull: false },
}, { tableName: 'LANCREDITO', timestamps: false, name: { singular: 'LanCredito', plural: 'LanCreditos' } });

const SolCreditoDoc = sequelize.define('SolCreditoDoc', {
  ID_SOLCREDITO_DOC: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  SCD_DATA: { type: DataTypes.DATEONLY, allowNull: false },
  SCD_FK_CHEFE: { type: DataTypes.INTEGER, allowNull: false },
  SCD_FK_ATIVIDADE: { type: DataTypes.INTEGER, allowNull: false },
  SCD_VALOR: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  SCD_SITUACAO: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'ABERTA' },
  SCD_OBSERVACAO: { type: DataTypes.TEXT, allowNull: true },
  SCD_FK_BAIXA: { type: DataTypes.INTEGER, allowNull: true },
  SCD_FK_ESTORNO: { type: DataTypes.INTEGER, allowNull: true },
  SCD_CANCELADA_COM_ATIVIDADE: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  SCD_FK_DECISOR: { type: DataTypes.INTEGER, allowNull: true },
  SCD_DECIDIDA_EM: { type: DataTypes.DATE, allowNull: true },
  SCD_MOTIVO: { type: DataTypes.TEXT, allowNull: true },
  SCD_LEGADO: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
}, { tableName: 'SOLCREDITO_DOC', timestamps: false });

const NotificacaoCredito = sequelize.define('NotificacaoCredito', {
  ID_NOTIFICACAO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  NTC_FK_CHEFE: { type: DataTypes.INTEGER, allowNull: true },
  NTC_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: true },
  NTC_DADOS: { type: DataTypes.JSONB, allowNull: false },
  NTC_LIDA_EM: { type: DataTypes.DATE, allowNull: true },
}, {
  tableName: 'NOTIFICACAO_CREDITO',
  createdAt: 'NTC_CRIADA_EM',
  updatedAt: false,
  indexes: [
    { name: 'idx_notificacao_credito_chefe_id', fields: ['NTC_FK_CHEFE', 'ID_NOTIFICACAO'] },
    { name: 'idx_notificacao_credito_nao_lidas', fields: ['NTC_FK_CHEFE'], where: { NTC_LIDA_EM: null } },
  ],
});

const SolCredito = sequelize.define('SolCredito', {
  ID_SOLCREDITO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  SCR_FK_DOCUMENTO: { type: DataTypes.INTEGER, allowNull: false },
  SCR_FK_CHEFESESSAO: { type: DataTypes.INTEGER, allowNull: false },
  SCR_DATA: { type: DataTypes.DATEONLY, allowNull: false },
  SCR_FK_ASSOCIADO: { type: DataTypes.INTEGER, allowNull: false },
  SCR_FK_ATIVIDADE: { type: DataTypes.INTEGER, allowNull: false },
  SCR_VALOR: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  SCR_SITUACAO: { type: DataTypes.STRING(12), allowNull: false, defaultValue: 'ABERTA' },
  SCR_OBSERVACAO: { type: DataTypes.TEXT, allowNull: true },
  SCR_FK_BAIXA: { type: DataTypes.INTEGER, allowNull: true },
}, { tableName: 'SOLCREDITO', timestamps: false, name: { singular: 'SolCredito', plural: 'SolCreditos' } });

const BaixaCredito = sequelize.define('BaixaCredito', {
  ID_BAIXACREDITO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  BXC_DATA: { type: DataTypes.DATEONLY, allowNull: false },
  BXC_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: false },
  BXC_FK_CHEFE: { type: DataTypes.INTEGER, allowNull: false },
  BXC_VALOR_TOTAL: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  BXC_OBSERVACAO: { type: DataTypes.TEXT, allowNull: true },
  BXC_SITUACAO: { type: DataTypes.STRING(12), allowNull: false },
  BXC_TIPO: { type: DataTypes.STRING(12), allowNull: false },
  BXC_FK_BAIXA_ORIGEM: { type: DataTypes.INTEGER, allowNull: true },
  BXC_CRIADO_EM: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
}, { tableName: 'BAIXACREDITO', timestamps: false, name: { singular: 'BaixaCredito', plural: 'BaixaCreditos' } });

const UsoCredito = sequelize.define('UsoCredito', {
  ID_USOCREDITO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  UCS_FK_SOLCREDITO: { type: DataTypes.INTEGER, allowNull: false },
  UCS_FK_LANCREDITO: { type: DataTypes.INTEGER, allowNull: false },
  UCS_VALOR: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
  UCS_SITUACAO: { type: DataTypes.STRING(12), allowNull: false },
  UCS_FK_USO_ORIGEM: { type: DataTypes.INTEGER, allowNull: true },
}, { tableName: 'USOCREDITO', timestamps: false, name: { singular: 'UsoCredito', plural: 'UsoCreditos' } });

const Parametro = sequelize.define('Parametro', {
  ID_PARAMETRO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  PAR_CHAVE: { type: DataTypes.STRING(60), allowNull: false, unique: true },
  PAR_VALOR: { type: DataTypes.TEXT, allowNull: false },
}, { tableName: 'PARAMETRO', timestamps: false });

const Usuario = sequelize.define('Usuario', {
  ID_USUARIO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  USU_LOGIN: { type: DataTypes.STRING(40), allowNull: false, unique: true },
  USU_NOME: { type: DataTypes.STRING(120), allowNull: false },
  USU_SENHA_HASH: { type: DataTypes.STRING(255), allowNull: true },
  USU_PERFIL: { type: DataTypes.STRING(20), allowNull: false },
  USU_FK_ASSOCIADO: { type: DataTypes.INTEGER, allowNull: true },
  USU_ATIVO: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  USU_ULTIMO_LOGIN: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'USUARIO' });

const SessaoAcesso = sequelize.define('SessaoAcesso', {
  ID_SESSAO_ACESSO: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  SEA_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: false },
  SEA_TOKEN_HASH: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  SEA_EXPIRA_EM: { type: DataTypes.DATE, allowNull: false },
  SEA_ULTIMA_ATIVIDADE: { type: DataTypes.DATE, allowNull: false },
  SEA_IP: { type: DataTypes.STRING(64), allowNull: true },
  SEA_AGENTE: { type: DataTypes.STRING(255), allowNull: true },
  SEA_REVOGADA_EM: { type: DataTypes.DATE, allowNull: true },
}, { tableName: 'SESSAO_ACESSO' });

const UsuarioPreferenciaGrid = sequelize.define('UsuarioPreferenciaGrid', {
  FK_USUARIO: { type: DataTypes.INTEGER, allowNull: false, primaryKey: true },
  GRID_ID: { type: DataTypes.STRING(80), primaryKey: true },
  STATE_VERSION: { type: DataTypes.INTEGER, allowNull: false },
  REVISAO: { type: DataTypes.UUID, allowNull: false },
  CONFIGURACAO_LAYOUT: DataTypes.JSONB,
  CONFIGURACAO_CONSULTA: DataTypes.JSONB,
}, { tableName: 'USUARIO_PREFERENCIA_GRID', createdAt: 'DATA_CRIACAO', updatedAt: 'DATA_ALTERACAO' });

const Auditoria = sequelize.define('Auditoria', {
  ID_AUDITORIA: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  AUD_ACAO: { type: DataTypes.STRING(60), allowNull: false },
  AUD_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: true },
  AUD_IP: { type: DataTypes.STRING(64), allowNull: true },
  AUD_AGENTE: { type: DataTypes.STRING(255), allowNull: true },
  AUD_DADOS: { type: DataTypes.JSONB, allowNull: true },
}, { tableName: 'AUDITORIA', updatedAt: false });

const ImportacaoPaxtu = sequelize.define('ImportacaoPaxtu', {
  ID_IMPORTACAO_PAXTU: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  IPT_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: false },
  IPT_ARQUIVO: { type: DataTypes.STRING(255), allowNull: true },
  IPT_RESULTADO: { type: DataTypes.STRING(12), allowNull: false },
  IPT_RELATORIO: { type: DataTypes.JSONB, allowNull: false },
}, { tableName: 'IMPORTACAO_PAXTU', updatedAt: false });

const AcessoMenu = sequelize.define('AcessoMenu', {
  ID_ACESSO_MENU: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
  ACM_ESCOPO: { type: DataTypes.STRING(12), allowNull: false },
  ACM_FK_CATEGORIA: { type: DataTypes.INTEGER, allowNull: true },
  ACM_FK_ASSOCIADO: { type: DataTypes.INTEGER, allowNull: true },
  ACM_FK_USUARIO: { type: DataTypes.INTEGER, allowNull: true },
  ACM_MENU: { type: DataTypes.STRING(40), allowNull: false },
  ACM_PERMITIDO: { type: DataTypes.BOOLEAN, allowNull: false },
}, { tableName: 'ACESSO_MENU', timestamps: false });

Ramo.hasMany(Sessao, { foreignKey: 'SES_FK_RAMO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
Sessao.belongsTo(Ramo, { foreignKey: 'SES_FK_RAMO' });

Sessao.hasMany(Associado, { foreignKey: 'ASS_FK_SESSAO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
Associado.belongsTo(Sessao, { foreignKey: 'ASS_FK_SESSAO' });

Categoria.hasMany(Associado, { foreignKey: 'ASS_FK_CATEGORIA', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
Associado.belongsTo(Categoria, { foreignKey: 'ASS_FK_CATEGORIA' });

Responsavel.hasMany(Associado, { foreignKey: 'ASS_FK_RESPONSAVEL', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
Associado.belongsTo(Responsavel, { foreignKey: 'ASS_FK_RESPONSAVEL' });

Sessao.hasMany(Atividade, { foreignKey: 'ATI_FK_SESSAO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
Atividade.belongsTo(Sessao, { foreignKey: 'ATI_FK_SESSAO' });
Atividade.belongsTo(Usuario, { as: 'Cancelador', foreignKey: 'ATI_FK_CANCELADOR', onDelete: 'RESTRICT' });

Associado.hasMany(LanCredito, { foreignKey: 'LCR_FK_ASSOCIADO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
LanCredito.belongsTo(Associado, { foreignKey: 'LCR_FK_ASSOCIADO' });
Evento.hasMany(LanCredito, { foreignKey: 'LCR_FK_EVENTO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
LanCredito.belongsTo(Evento, { foreignKey: 'LCR_FK_EVENTO' });

SolCreditoDoc.hasMany(SolCredito, { as: 'Itens', foreignKey: 'SCR_FK_DOCUMENTO', constraints: false });
SolCredito.belongsTo(SolCreditoDoc, { as: 'Documento', foreignKey: 'SCR_FK_DOCUMENTO', constraints: false });
SolCreditoDoc.belongsTo(Associado, { as: 'Chefe', foreignKey: 'SCD_FK_CHEFE' });
SolCreditoDoc.belongsTo(Atividade, { foreignKey: 'SCD_FK_ATIVIDADE' });
SolCreditoDoc.belongsTo(BaixaCredito, { foreignKey: 'SCD_FK_BAIXA' });
SolCreditoDoc.belongsTo(BaixaCredito, { as: 'Estorno', foreignKey: 'SCD_FK_ESTORNO', onDelete: 'RESTRICT' });
SolCreditoDoc.belongsTo(Usuario, { as: 'Decisor', foreignKey: 'SCD_FK_DECISOR', constraints: false });
NotificacaoCredito.belongsTo(Associado, { foreignKey: 'NTC_FK_CHEFE', onDelete: 'CASCADE' });
NotificacaoCredito.belongsTo(Usuario, { foreignKey: 'NTC_FK_USUARIO', onDelete: 'CASCADE' });

Associado.hasMany(SolCredito, { foreignKey: 'SCR_FK_ASSOCIADO', as: 'Solicitacoes', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
SolCredito.belongsTo(Associado, { foreignKey: 'SCR_FK_ASSOCIADO', as: 'Beneficiario' });
Associado.hasMany(SolCredito, { foreignKey: 'SCR_FK_CHEFESESSAO', as: 'SolicitacoesComoChefe', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
SolCredito.belongsTo(Associado, { foreignKey: 'SCR_FK_CHEFESESSAO', as: 'Chefe' });
Atividade.hasMany(SolCredito, { foreignKey: 'SCR_FK_ATIVIDADE', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
SolCredito.belongsTo(Atividade, { foreignKey: 'SCR_FK_ATIVIDADE' });

Associado.hasMany(BaixaCredito, { foreignKey: 'BXC_FK_CHEFE', as: 'BaixasRecebidas', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
BaixaCredito.belongsTo(Associado, { foreignKey: 'BXC_FK_CHEFE', as: 'Chefe' });
Usuario.hasMany(BaixaCredito, { foreignKey: 'BXC_FK_USUARIO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
BaixaCredito.belongsTo(Usuario, { foreignKey: 'BXC_FK_USUARIO' });
BaixaCredito.belongsTo(BaixaCredito, { foreignKey: 'BXC_FK_BAIXA_ORIGEM', as: 'Origem' });
BaixaCredito.hasMany(SolCredito, { foreignKey: 'SCR_FK_BAIXA', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
SolCredito.belongsTo(BaixaCredito, { foreignKey: 'SCR_FK_BAIXA' });

SolCredito.hasMany(UsoCredito, { foreignKey: 'UCS_FK_SOLCREDITO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
UsoCredito.belongsTo(SolCredito, { foreignKey: 'UCS_FK_SOLCREDITO' });
LanCredito.hasMany(UsoCredito, { foreignKey: 'UCS_FK_LANCREDITO', onDelete: 'RESTRICT', onUpdate: 'CASCADE' });
UsoCredito.belongsTo(LanCredito, { foreignKey: 'UCS_FK_LANCREDITO' });
UsoCredito.belongsTo(UsoCredito, { as: 'Origem', foreignKey: 'UCS_FK_USO_ORIGEM', onDelete: 'RESTRICT' });

Usuario.belongsTo(Associado, { foreignKey: 'USU_FK_ASSOCIADO', constraints: false });
SessaoAcesso.belongsTo(Usuario, { foreignKey: 'SEA_FK_USUARIO', onDelete: 'CASCADE' });
UsuarioPreferenciaGrid.belongsTo(Usuario, { foreignKey: 'FK_USUARIO', onDelete: 'CASCADE' });
Usuario.hasMany(SessaoAcesso, { foreignKey: 'SEA_FK_USUARIO' });
Auditoria.belongsTo(Usuario, { foreignKey: 'AUD_FK_USUARIO', constraints: false });
HistAssociado.belongsTo(Associado, { as: 'Beneficiario', foreignKey: 'HAS_FK_ASSOCIADO', onDelete: 'RESTRICT' });
HistAssociado.belongsTo(Associado, { as: 'Operador', foreignKey: 'HAS_FK_USUARIO', onDelete: 'RESTRICT' });
HistAssociado.belongsTo(Usuario, { as: 'Conta', foreignKey: 'HAS_FK_CONTA', onDelete: 'RESTRICT' });
AcessoMenu.belongsTo(Categoria, { foreignKey: 'ACM_FK_CATEGORIA', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
AcessoMenu.belongsTo(Associado, { foreignKey: 'ACM_FK_ASSOCIADO', onDelete: 'CASCADE', onUpdate: 'CASCADE' });
AcessoMenu.belongsTo(Usuario, { foreignKey: 'ACM_FK_USUARIO', onDelete: 'CASCADE', onUpdate: 'CASCADE' });

module.exports = {
  ...require('./reciboCredito')(sequelize, { BaixaCredito, SolCreditoDoc, Associado, Usuario }),
  ...require('./prestacaoContas')(sequelize),
  sequelize,
  Ramo,
  Categoria,
  Sessao,
  Associado,
  HistAssociado,
  RequisicaoCredito,
  Responsavel,
  Evento,
  Atividade,
  LanCredito,
  SolCredito,
  SolCreditoDoc,
  BaixaCredito,
  NotificacaoCredito,
  UsoCredito,
  Parametro,
  Usuario,
  UsuarioPreferenciaGrid,
  SessaoAcesso,
  Auditoria,
  ImportacaoPaxtu,
  AcessoMenu,
};
