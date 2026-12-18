const migracoes = require('./migracoesSql');

module.exports = () => migracoes('MIGRACAO_AUTORIZACOES', 2, [
  '010-autorizacoes-atividades.sql', '011-atividade-em-sede.sql', '012-modelos-autorizacao.sql',
  '013-autorizacoes-compartilhadas.sql',
  '014-workflow-autorizacoes.sql',
  '015-integridade-workflow-autorizacoes.sql',
  '016-tramitacao-sequencial-autorizacoes.sql',
  '017-enquadramento-rascunhos-autorizacoes.sql',
  '018-recuperar-elaboracao-apos-emissao.sql',
  '019-revisoes-ajustes-autorizacoes.sql',
]);
