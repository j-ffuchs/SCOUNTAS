const migracoes = require('./migracoesSql');

const migrations = [
  '001-caixas.sql', '002-atividade-secao.sql', '003-caixas-metadados-extrato.sql', '004-caixas-movimentacoes.sql',
  '005-prestacao-eventos.sql',
  '006-prestacao-atividades-compartilhadas.sql',
  '007-solicitacao-recursos.sql',
  '008-caixas-notificacoes.sql',
  '009-caixa-anexo-exclusao.sql',
];

async function migrarCaixas() {
  await migracoes('MIGRACAO_CAIXAS', 1, migrations);
}

module.exports = migrarCaixas;
