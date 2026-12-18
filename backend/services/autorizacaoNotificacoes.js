const { linhas } = require('./caixaDados');
const { hasMenu } = require('./accessPolicy');
const config = require('./autorizacaoConfiguracao');

const TIPO = 'AUTORIZACAO_ATIVIDADE';
const avisos = {
  CONCORDANCIA: 'Uma autorização de atividade aguarda sua concordância.',
  FINALIZADA: 'Uma autorização foi emitida para assinatura.',
  PDF_ANEXADO: 'Há um novo PDF disponível para assinatura.',
  ASSINATURAS_CONCLUIDAS: 'As três assinaturas foram conferidas. Registre a conferência final.',
  INDEFERIMENTO_CONFERIDO: 'As três assinaturas do indeferimento foram conferidas.',
  AUTORIZADA: 'A autorização da atividade foi concedida.',
  CANCELADA: 'A autorização da atividade foi cancelada.',
  PRAZO: 'A atividade está próxima e a autorização continua pendente.',
  ATIVIDADE_ALTERADA: 'Os dados gerais da atividade mudaram. Confira sua autorização.',
  REVISAO_DOCUMENTAL: 'Os dados gerais da atividade mudaram. Emita uma revisão da sua autorização.',
  ATIVIDADE_CANCELADA: 'A atividade compartilhada foi cancelada.',
  ORIGEM_CANCELADA: 'A autorização de origem da atividade foi cancelada.',
  INDEFERIDA: 'Foi registrado um parecer desfavorável para sua autorização.',
  AGUARDANDO_PARECER: 'Uma solicitação foi finalizada e aguarda parecer.',
  DEVOLVIDA: 'Uma solicitação foi devolvida. Consulte o motivo para fazer as correções.',
  DEVOLVIDA_PARA_AJUSTES: 'Uma autorização foi devolvida para ajustes. Consulte o motivo e reenvie a nova revisão.',
  REENVIADA_PARA_PARECER: 'Uma autorização foi reenviada. Analise os ajustes e registre um novo parecer.',
  ASSINATURA_PENDENTE: 'A autorização foi deferida. Assine a última via do PDF e anexe o arquivo atualizado.',
  METODOS_PENDENTE: 'Confira a assinatura da chefia e conclua a etapa de Métodos Educativos.',
  PRESIDENCIA_PENDENTE: 'Confira a assinatura de Métodos Educativos e conclua a autorização pela Presidência.',
  ASSINATURA_REJEITADA: 'Uma assinatura foi rejeitada. Consulte a justificativa na autorização.',
  CONFERENCIA_PENDENTE: 'Um PDF assinado aguarda conferência manual.',
  PDF_EMITIDO: 'A autorização padrão foi emitida. Baixe o PDF, assine e anexe a via assinada.',
};

const sqlEscopo = `($amplo::boolean OR a.secao_id = $secao OR (NOT a.compartilhada AND EXISTS (
  SELECT 1 FROM "AUTORIZACAOATIVIDADESECAO" s WHERE s.autorizacao_id = a.id
    AND s.secao_id = $secao AND s.responsavel_id = $usuario)))`;

async function notificar(doc, destinatarios, evento, referencia, transaction, mensagem = avisos[evento]) {
  const ids = [...new Set(destinatarios.filter(Boolean))];
  if (!ids.length) return;
  const dados = {
    tipo: TIPO, situacao: evento, chave: `${doc.id}:${evento}:${referencia}`, autorizacaoId: doc.id,
    mensagem,
  };
  await linhas(`INSERT INTO "NOTIFICACAO_CREDITO" ("NTC_FK_USUARIO", "NTC_DADOS", "NTC_CRIADA_EM")
    SELECT "ID_USUARIO", $dados::jsonb, clock_timestamp() FROM "USUARIO"
    WHERE "USU_ATIVO" AND "ID_USUARIO" = ANY($ids::int[]) ON CONFLICT DO NOTHING`,
  { dados: JSON.stringify(dados), ids }, transaction);
}

async function signatarios(id, transaction, papeis = ['CHEFE', 'METODOS', 'PRESIDENTE']) {
  const rows = await linhas(`SELECT usuario_id AS "usuarioId" FROM "AUTORIZACAOATIVIDADESIGNATARIO"
    WHERE autorizacao_id = $id AND papel = ANY($papeis::text[])`, { id, papeis }, transaction);
  return rows.map(({ usuarioId }) => usuarioId);
}

async function dirigentes(cfg, incluirAdmins, transaction, incluirMetodos = !incluirAdmins) {
  const ids = [cfg.presidente?.associadoId, ...(incluirMetodos ? [cfg.metodos?.associadoId] : [])].filter(Boolean);
  const pessoas = ids.length ? await config.pessoas({ ids, diretores: true }, transaction) : [];
  const admins = incluirAdmins ? await linhas(`SELECT "ID_USUARIO" AS id FROM "USUARIO" WHERE "USU_ATIVO" AND "USU_PERFIL" = 'ADMIN'`,
    {}, transaction) : [];
  return [...pessoas.map(({ usuarioId }) => usuarioId), ...admins.map(({ id }) => id)];
}

async function chefia(doc, transaction) {
  const [pessoa] = await config.pessoas({ ids: [doc.chefe_id], diretores: true }, transaction);
  return pessoa?.usuarioId;
}

async function notificarPrazos(user) {
  if (!hasMenu(user, config.MENU)) return;
  const cfg = await config.ler();
  const alcance = config.alcances(user, cfg);
  if (!alcance.autorizado || cfg.antecedenciaDias == null) return;
  const hoje = config.hoje();
  const rows = await linhas(`SELECT a.id, a.dados->>'dataInicio' AS "dataInicio" FROM "AUTORIZACAOATIVIDADE" a
    WHERE a.situacao NOT IN ('AUTORIZADA','CANCELADA') AND ${sqlEscopo}
      AND a.parecer->>'decisao' IS DISTINCT FROM 'INDEFERIDA'
      AND ($diretor::boolean OR a.chefe_id = $associado OR EXISTS (
        SELECT 1 FROM "AUTORIZACAOATIVIDADESECAO" s WHERE s.autorizacao_id = a.id AND s.responsavel_id = $usuario))
      AND (a.dados->>'dataInicio')::date BETWEEN $hoje::date AND $hoje::date + $dias::int`,
  { associado: user.associadoId || null, usuario: user.id, diretor: alcance.diretor,
    amplo: alcance.amplo, secao: user.sessaoId || null, hoje, dias: cfg.antecedenciaDias });
  for (const doc of rows) await notificar(doc, [user.id], 'PRAZO', doc.dataInicio);
}

module.exports = { TIPO, notificar, signatarios, dirigentes, chefia, notificarPrazos };
