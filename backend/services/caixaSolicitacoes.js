const { randomUUID } = require('node:crypto');
const financeiro = require('./caixaService');
const { transacaoDeSolicitacoes } = require('./creditoService');
const credito = require('./solicitacaoService');
const docs = require('./caixaDocumentos');
const { FATOS, LIMITE_CENTAVOS } = require('../constants/caixas');
const { idDoFiltro } = require('./userAccessScope');
const { hasMenu } = require('./accessPolicy');
const { data, hoje, texto } = require('./prestacaoContasCalculo');
const { linhas, decimal } = require('./caixaDados');
const { inteiroDecimal, totalDespesa } = require('../../frontend/src/shared/utils/prestacaoCalculos');
const { notificarCaixa } = require('./notificacaoCreditoService');
const { fail } = require('./httpError');

const TIPO = 'SOLICITACAO';
const modalidades = ['ADIANTAMENTO', 'CUSTEIO'];
const formas = ['AO_RESPONSAVEL', 'AO_FORNECEDOR', 'OUTRA'];
const transicoes = {
  abrir: [['RASCUNHO'], 'ABERTA'],
  autorizar: [['ABERTA'], 'AUTORIZADA'],
  rejeitar: [['ABERTA'], 'REJEITADA'],
  baixar: [['AUTORIZADA'], 'BAIXADA'],
  cancelar: [['RASCUNHO', 'ABERTA', 'AUTORIZADA'], 'CANCELADA'],
  encerrarLiberacao: [['AUTORIZADA'], 'BAIXADA'],
  utilizar: [['AUTORIZADA', 'BAIXADA']],
  comprovar: [['AUTORIZADA', 'BAIXADA']],
  aprovarComprovacao: [['AUTORIZADA', 'BAIXADA']],
  rejeitarComprovacao: [['AUTORIZADA', 'BAIXADA']],
  devolver: [['AUTORIZADA', 'BAIXADA']],
  solicitarConversao: [['AUTORIZADA', 'BAIXADA']],
  converter: [['AUTORIZADA', 'BAIXADA']],
};

function opcao(valor, opcoes, campo) {
  if (!valor) return null;
  if (!opcoes.includes(valor)) fail(400, `${campo} inválida.`);
  return valor;
}

async function conferirOrigem(scope, creditoId, atividadeId, secaoId) {
  if (!creditoId) return;
  if (!hasMenu(scope.user, 'solicitacoes', 'solicitacoes-ramo')) fail(403, 'Acesso restrito à solicitação de créditos de origem.');
  const doc = await credito.detalhar(creditoId, scope.user);
  if (doc.atividadeId !== atividadeId || doc.sessaoId !== secaoId) {
    fail(400, 'A atividade e a seção devem corresponder à solicitação de créditos de origem.');
  }
}

async function conferirAtividade(atividadeId, secaoId, transaction) {
  await docs.checarAtividade(atividadeId, secaoId, transaction);
  if (!atividadeId) return;
  const [encerrada] = await linhas(`SELECT 1 FROM "PRESTACAOCONTAS" p
    WHERE p."PCO_FK_ATIVIDADE" = $atividadeId AND p."PCO_SITUACAO" = 'APROVADA'`, { atividadeId }, transaction);
  if (encerrada) fail(409, 'A responsabilidade financeira desta atividade já foi efetivada.');
}

async function conferirRestricoes(itens, finalidade, transaction) {
  for (const item of itens) {
    if (!item.restricaoId) continue;
    const [doacao] = await linhas(`
      SELECT d.finalidade FROM "CAIXADOCUMENTO" d JOIN "CAIXADOCUMENTOITEM" i ON i.documento_id = d.id
      WHERE d.id = $id AND d.tipo = 'DOACAO' AND d.situacao = 'CONFIRMADA'
        AND d.dados->>'restrita' = 'true' AND i.caixa_id = $caixaId
    `, { id: item.restricaoId, caixaId: item.caixaId }, transaction);
    if (!doacao || doacao.finalidade.toLocaleLowerCase('pt-BR') !== finalidade.toLocaleLowerCase('pt-BR')) {
      fail(409, 'A doação vinculada deve estar confirmada e ter a mesma finalidade da solicitação.');
    }
  }
}

async function criar(scope, chave, body) {
  const secaoId = scope.gestor ? docs.idObrigatorio(body.secaoId ?? scope.user.sessaoId, 'a seção solicitante') : scope.secaoId;
  const atividadeId = idDoFiltro(body.atividadeId, 'Atividade');
  const creditoOrigemId = idDoFiltro(body.creditoOrigemId, 'Solicitação de créditos');
  const finalidade = texto(body.finalidade, 'finalidade', 240, true);
  const cab = docs.cabecalho(scope.user, chave, body);
  const modalidade = opcao(body.modalidade, modalidades, 'Modalidade');
  const formaLiberacao = opcao(body.formaLiberacao, formas, 'Forma de liberação');
  const categoriaId = idDoFiltro(body.categoriaId, 'Categoria');
  const utilizacaoPrevista = data(body.utilizacaoPrevista, 'Data prevista de utilização');
  const descricao = texto(body.descricao, 'descrição detalhada', 2000);
  const dados = {
    exigePrestacao: body.exigePrestacao === true || !!atividadeId || !!modalidade,
    beneficiario: texto(body.beneficiario, 'beneficiário', 160),
    ...(modalidade && { modalidade }), ...(formaLiberacao && { formaLiberacao }),
    ...(categoriaId && { categoriaId }), ...(utilizacaoPrevista && { utilizacaoPrevista }), ...(descricao && { descricao }),
  };
  const prazo = data(body.prazo, 'Prazo de prestação de contas');
  const situacao = body.rascunho === true ? 'RASCUNHO' : 'ABERTA';
  if (prazo && prazo < cab.competencia) fail(400, 'O prazo deve ser igual ou posterior à data da solicitação.');
  if (modalidade && prazo && utilizacaoPrevista && prazo < utilizacaoPrevista) {
    fail(400, 'O prazo de comprovação deve ser igual ou posterior à data prevista de utilização.');
  }
  if (!dados.exigePrestacao && prazo) fail(400, 'Informe prazo somente para solicitações com prestação de contas.');
  if (!Array.isArray(body.itens) || !body.itens.length || body.itens.length > 100) fail(400, 'Informe as parcelas da solicitação.');
  const itens = body.itens.map((item) => ({
    caixaId: docs.idObrigatorio(item?.caixaId, 'o caixa de origem'),
    valor: docs.valorEmCentavos(item?.valor),
    restricaoId: item?.restricaoId ? docs.documentoId(item.restricaoId) : null,
  })).sort((a, b) => a.caixaId - b.caixaId || (a.restricaoId ?? '').localeCompare(b.restricaoId ?? ''));
  if (new Set(itens.map((i) => i.caixaId + '/' + i.restricaoId)).size !== itens.length) fail(400, 'Combine parcelas de uma mesma fonte.');
  const valor = docs.somarValores(itens);
  const ids = itens.map(({ caixaId }) => caixaId);
  const op = await transacaoDeSolicitacoes((transaction) => financeiro.executar({
    ...cab, tipo: 'SOLICITACAO_REGISTRAR', caixas: ids, descricao: finalidade, atividadeId,
    dados: { ...dados, secaoId, prazo, itens, ...(creditoOrigemId && { creditoOrigemId }), ...(situacao === 'RASCUNHO' && { rascunho: true }) },
  }, async (ctx) => {
    const caixas = await docs.checarCaixas(ids, ctx.transaction);
    const [secao] = await linhas('SELECT 1 FROM "SESSAO" WHERE "ID_SESSAO" = $secaoId AND "SES_ATIVO"', { secaoId }, ctx.transaction);
    if (!secao) fail(400, 'Selecione uma seção ativa.');
    if (!scope.gestor && caixas.some((c) => c.tipo !== 'GERAL' && c.secaoId !== secaoId)) {
      fail(403, 'Solicite apenas recursos da sua seção ou do Caixa Geral.');
    }
    await conferirAtividade(atividadeId, secaoId, ctx.transaction);
    await conferirOrigem(scope, creditoOrigemId, atividadeId, secaoId);
    if (atividadeId && modalidade && caixas.some((c) => c.tipo !== 'GERAL' && c.secaoId !== secaoId)) {
      fail(400, 'Selecione o caixa da seção solicitante para esta atividade.');
    }
    await conferirCategoria(categoriaId, ctx.transaction);
    await conferirRestricoes(itens, finalidade, ctx.transaction);
    await docs.criar(ctx, { tipo: TIPO, situacao, secaoId, finalidade, valor, dados, prazo, itens, creditoOrigemId });
    if (situacao === 'ABERTA') await notificarCaixa(ctx, await docs.buscar(scope, TIPO, ctx.id, ctx.transaction), 'ABERTA');
  }, transaction));
  return { id: op.id, repetida: op.repetida };
}

async function conferirCategoria(id, transaction) {
  if (!id) return;
  const [categoria] = await linhas('SELECT 1 FROM "PRESTACAOCONTASCATEGORIA" WHERE "ID_PCC" = $id AND "PCC_ATIVA"', { id }, transaction);
  if (!categoria) fail(400, 'Selecione uma categoria de despesa ativa.');
}

function prepararAcao(scope, id, acao, chave, body) {
  const cmd = {
    ...docs.cabecalho(scope.user, chave, body), tipo: 'SOLICITACAO_' + acao.toUpperCase(),
    descricao: texto(body.justificativa, 'justificativa', 1000,
      ['rejeitar', 'cancelar', 'devolver', 'estornar', 'encerrarLiberacao', 'solicitarConversao', 'converter', 'rejeitarComprovacao'].includes(acao)) || ({
      autorizar: 'Autorização de recursos', baixar: 'Liberação financeira', utilizar: 'Utilização comprovada do recurso',
      abrir: 'Envio para autorização', comprovar: 'Comprovante de utilização enviado', aprovarComprovacao: 'Comprovação aprovada',
    }[acao]),
    dados: { id },
  };
  if (['baixar', 'devolver', 'estornar'].includes(acao)) cmd.documento = docs.confirmacao(body);
  if (acao === 'baixar') {
    cmd.dados.meio = docs.meioPagamento(body.meio);
    cmd.dados.beneficiario = texto(body.beneficiario, 'favorecido', 160, true);
    const formaLiberacao = opcao(body.formaLiberacao, formas, 'Forma de liberação');
    if (formaLiberacao) cmd.dados.formaLiberacao = formaLiberacao;
  }
  if (['utilizar', 'comprovar'].includes(acao)) cmd.documento = docs.referencia(body);
  if (['autorizar', 'baixar'].includes(acao) && body.valor != null && body.valor !== '') {
    cmd.dados.itemId = docs.idObrigatorio(body.itemId, 'a parcela');
    cmd.dados.valor = docs.valorEmCentavos(body.valor);
  }
  if (acao === 'autorizar' && body.parcelas != null) {
    if (cmd.dados.itemId || !Array.isArray(body.parcelas) || !body.parcelas.length || body.parcelas.length > 100) {
      fail(400, 'Informe as parcelas a autorizar.');
    }
    cmd.dados.parcelas = body.parcelas.map((i) => ({ id: docs.idObrigatorio(i?.itemId, 'a parcela'), valor: docs.valorEmCentavos(i?.valor) }))
      .sort((a, b) => a.id - b.id);
  }
  if (['devolver', 'utilizar', 'comprovar', 'solicitarConversao'].includes(acao)) {
    cmd.dados.itemId = docs.idObrigatorio(body.itemId, 'a parcela');
    if (acao !== 'comprovar') cmd.dados.valor = docs.valorEmCentavos(body.valor);
    if (acao === 'devolver' && body.devolverValorUtilizado === true) cmd.dados.devolverValorUtilizado = true;
  }
  if (acao === 'comprovar') {
    const quantidade = inteiroDecimal(body.quantidade, 3, 999_999_999);
    if (!quantidade) fail(400, 'Informe a quantidade da despesa.');
    const unitario = docs.valorEmCentavos(body.valorUnitario);
    const valor = totalDespesa(quantidade, unitario);
    if (!valor || valor > LIMITE_CENTAVOS) fail(400, 'Confira o total da despesa.');
    Object.assign(cmd.dados, { quantidade, unitario, valor, descricao: texto(body.descricao, 'descrição da despesa', 240, true),
      fornecedor: texto(body.fornecedor, 'fornecedor', 160), categoriaId: idDoFiltro(body.categoriaId, 'Categoria') });
    if (body.anexoId != null) cmd.dados.anexoId = docs.idObrigatorio(body.anexoId, 'o anexo');
  }
  if (['aprovarComprovacao', 'rejeitarComprovacao', 'converter'].includes(acao)) cmd.dados.eventoId = docs.documentoId(body.eventoId);
  return cmd;
}

async function registrarAplicacao(ctx, doc, itens, cmd, acao) {
  const item = itens.find((parcela) => parcela.id === cmd.dados.itemId);
  const devolverUtilizado = cmd.dados.devolverValorUtilizado === true;
  const limite = item && (devolverUtilizado ? item.utilizado : item.pendente);
  if (!item || cmd.dados.valor > limite || (devolverUtilizado && !doc.atividadeId)) {
    fail(409, 'O valor excede o saldo da parcela liberada.');
  }
  if (acao === 'devolver') await financeiro.movimentar(ctx, {
    caixaId: item.caixaId, valor: cmd.dados.valor, restricaoId: item.restricaoId, natureza: 'ENTRADA', fato: FATOS.DEVOLUCAO,
  });
  const coluna = acao === 'devolver' ? 'devolvido' : 'utilizado';
  const baixarUtilizacao = devolverUtilizado ? ', utilizado = utilizado - $valor' : '';
  await linhas(`UPDATE "CAIXADOCUMENTOITEM" SET ${coluna} = ${coluna} + $valor${baixarUtilizacao} WHERE id = $id`, {
    valor: decimal(cmd.dados.valor), id: item.id,
  }, ctx.transaction);
}

function adiantamentoVinculado(doc) {
  return doc.atividadeId && doc.dados.modalidade === 'ADIANTAMENTO';
}

async function conferirEvento(doc, dados, tipo, transaction) {
  const [evento] = await linhas(`SELECT o.dados FROM "CAIXADOCUMENTOHISTORICO" h JOIN "CAIXAOPERACAO" o ON o.id = h.operacao_id
    WHERE h.documento_id = $id AND o.id = $eventoId AND o.tipo = $tipo AND NOT EXISTS (
      SELECT 1 FROM "CAIXADOCUMENTOHISTORICO" h2 JOIN "CAIXAOPERACAO" o2 ON o2.id = h2.operacao_id
      WHERE h2.documento_id = h.documento_id AND o2.dados->>'eventoId' = $eventoId::text
    )`, { id: doc.id, eventoId: dados.eventoId, tipo }, transaction);
  if (!evento) fail(409, 'O registro não pertence à solicitação ou já foi analisado.');
  return evento.dados;
}

async function decidir(scope, id, acao, chave, body) {
  if (acao !== 'estornar' && !Object.hasOwn(transicoes, acao)) fail(404, 'Ação desconhecida.');
  if (!['abrir', 'cancelar', 'comprovar', 'solicitarConversao'].includes(acao) && !scope.gestor) {
    fail(403, 'Ação reservada à diretoria financeira.');
  }
  const cmd = prepararAcao(scope, id, acao, chave, body);
  return transacaoDeSolicitacoes(async (transaction) => {
    const doc = await docs.buscar(scope, TIPO, id, transaction, true);
    const itens = await docs.itens(doc.id, transaction);
    await financeiro.executar({
      ...cmd, atividadeId: doc.atividadeId, caixas: itens.map((item) => item.caixaId),
    }, async (ctx) => {
      if (acao === 'estornar') {
        if (!doc.liberado || doc.devolvido || doc.utilizado || doc.situacao === 'ESTORNADA') {
          fail(409, 'A solicitação exige regularização dos valores utilizados ou já devolvidos.');
        }
        const baixas = await linhas(`SELECT o.id FROM "CAIXADOCUMENTOHISTORICO" h JOIN "CAIXAOPERACAO" o ON o.id = h.operacao_id
          WHERE h.documento_id = $id AND o.tipo = 'SOLICITACAO_BAIXAR' ORDER BY o.criado_em, o.id`, { id }, transaction);
        for (const baixa of baixas) {
          await financeiro.estornar({ ...cmd, chave: randomUUID() }, baixa.id, transaction, {
            baixaSolicitacao: true, aoGravar: (estorno) => docs.historico(estorno, doc.id, doc.situacao, doc.situacao),
          });
        }
        await liberarRestante(ctx, itens);
        await docs.mudar(ctx, doc, 'ESTORNADA');
        await notificarCaixa(ctx, doc, 'ESTORNADA');
        return;
      }
      const [permitidas, proximo = doc.situacao] = transicoes[acao];
      let destino = proximo;
      let aviso;
      if (!permitidas.includes(doc.situacao) || (acao === 'cancelar' && doc.situacao === 'AUTORIZADA' && !scope.gestor)) {
        fail(409, 'A situação ou a autorização da solicitação impede esta ação.');
      }
      if (acao === 'cancelar' && doc.liberado) fail(409, 'Regularize os recursos liberados antes de encerrar a solicitação.');
      if (acao === 'abrir') await conferirAtividade(doc.atividadeId, doc.secaoId, transaction);
      if (acao === 'comprovar' || acao === 'solicitarConversao') {
        const item = itens.find((i) => i.id === cmd.dados.itemId);
        if (acao === 'solicitarConversao' && !adiantamentoVinculado(doc)) fail(409, 'A conversão aplica-se a adiantamentos vinculados.');
        if (!item || cmd.dados.valor > (acao === 'comprovar' ? item.liberado : item.pendente)) {
          fail(409, 'O valor excede o saldo da parcela liberada.');
        }
        await conferirCategoria(cmd.dados.categoriaId, transaction);
        if (cmd.dados.anexoId) {
          const [anexo] = await linhas('SELECT 1 FROM "CAIXAANEXO_ATIVO" WHERE id = $anexo AND documento_id = $doc',
            { anexo: cmd.dados.anexoId, doc: doc.id }, transaction);
          if (!anexo) fail(400, 'O comprovante deve pertencer à solicitação.');
        }
        aviso = acao === 'comprovar' ? 'COMPROVACAO_ENVIADA' : 'CONVERSAO_SOLICITADA';
      }
      if (['aprovarComprovacao', 'rejeitarComprovacao', 'converter'].includes(acao)) {
        const tipoEvento = acao === 'converter' ? 'SOLICITACAO_SOLICITARCONVERSAO' : 'SOLICITACAO_COMPROVAR';
        const dados = await conferirEvento(doc, cmd.dados, tipoEvento, transaction);
        if (acao === 'converter' || (acao === 'aprovarComprovacao' && !adiantamentoVinculado(doc))) {
          await docs.exigirOutroAprovador(scope, doc, transaction);
          await registrarAplicacao(ctx, doc, itens, { dados }, 'utilizar');
        }
        if (acao === 'aprovarComprovacao' && adiantamentoVinculado(doc)) {
          const [{ total }] = await linhas(`SELECT COALESCE(sum(centavos), 0)::text AS total FROM (${docs.comprovacoesAprovadas}) c
            WHERE c.documento_id = $id AND item_id = $itemId`, { id: doc.id, itemId: dados.itemId }, transaction);
          const item = itens.find((i) => i.id === dados.itemId);
          if (!item || Number(total) + dados.valor > item.liberado) fail(409, 'A comprovação excede o total liberado da parcela.');
        }
        aviso = { aprovarComprovacao: 'COMPROVACAO_APROVADA', rejeitarComprovacao: 'COMPROVACAO_REJEITADA', converter: 'CONVERSAO_AUTORIZADA' }[acao];
      }
      if (acao === 'utilizar' && doc.dados.modalidade) {
        fail(409, 'Envie e aprove a comprovação pelo fluxo da solicitação.');
      }
      if (['utilizar', 'devolver'].includes(acao)) await registrarAplicacao(ctx, doc, itens, cmd, acao);
      if (acao === 'autorizar') {
        await docs.exigirOutroAprovador(scope, doc, transaction);
        await conferirAtividade(doc.atividadeId, doc.secaoId, transaction);
        await docs.checarCaixas(itens.map(({ caixaId }) => caixaId), transaction);
        await conferirRestricoes(itens, doc.finalidade, transaction);
        const valores = cmd.dados.parcelas ?? (cmd.dados.itemId ? [{ id: cmd.dados.itemId, valor: cmd.dados.valor }] : itens);
        if (new Set(valores.map((i) => i.id)).size !== valores.length) fail(400, 'Informe cada parcela uma única vez.');
        if (docs.somarValores(valores) < doc.valor) texto(body.justificativa, 'justificativa para autorização parcial', 1000, true);
        for (const parcela of valores) {
          const item = itens.find((i) => i.id === parcela.id);
          if (!item || parcela.valor > item.valor) fail(400, 'O valor autorizado excede a parcela solicitada ou é de outro documento.');
          const reserva = await financeiro.reservar(ctx, { ...item, valor: parcela.valor });
          await linhas('UPDATE "CAIXADOCUMENTOITEM" SET reserva_id = $reserva WHERE id = $id', { reserva, id: item.id }, transaction);
        }
      }
      if (acao === 'baixar') {
        await conferirAtividade(doc.atividadeId, doc.secaoId, transaction);
        const selecionada = itens.find((i) => i.id === cmd.dados.itemId);
        const parcelas = cmd.dados.itemId ? [{ ...selecionada, reservado: cmd.dados.valor }] : itens.filter((i) => i.reservado);
        if (!parcelas.length || (cmd.dados.itemId && (!selecionada || cmd.dados.valor > selecionada.reservado))) {
          fail(409, 'O pagamento excede a reserva vigente.');
        }
        const liberacao = parcelas.reduce((s, i) => s + i.reservado, 0);
        for (const { reservaId, reservado } of parcelas) await financeiro.efetivar(ctx, { reservaId, valor: reservado });
        if (liberacao < doc.reservado) destino = 'AUTORIZADA';
        aviso = destino === 'BAIXADA' ? 'LIBERADA' : 'PARCIALMENTE_LIBERADA';
      }
      if (acao === 'encerrarLiberacao' && !doc.liberado) fail(409, 'Cancele a autorização sem pagamentos.');
      if (['cancelar', 'encerrarLiberacao'].includes(acao)) {
        await liberarRestante(ctx, itens);
      }
      await docs.mudar(ctx, doc, destino, acao === 'baixar' ? ctx.id : null);
      aviso ??= { abrir: 'ABERTA', autorizar: 'AUTORIZADA', rejeitar: 'REJEITADA', cancelar: 'CANCELADA',
        utilizar: 'COMPROVACAO_APROVADA', encerrarLiberacao: 'LIBERACAO_ENCERRADA', devolver: 'DEVOLUCAO_CONFIRMADA' }[acao];
      if (aviso) await notificarCaixa(ctx, doc, aviso);
      if (acao === 'devolver' || acao === 'aprovarComprovacao') {
        const atual = await docs.buscar(scope, TIPO, id, transaction);
        if (atual.pendente && (atual.devolvido || (adiantamentoVinculado(atual) && atual.comprovado >= atual.liberado))) {
          await notificarCaixa(ctx, atual, 'DEVOLUCAO_PENDENTE');
        }
      }
    }, transaction);
    return { id: doc.id };
  });
}

async function liberarRestante(ctx, itens) {
  for (const item of itens.filter((i) => i.reservado)) await financeiro.liberar(ctx, { reservaId: item.reservaId, valor: item.reservado });
}

async function encerrarPorCancelamento(atividadeId, recursos, user, motivo, transaction) {
  for (const doc of recursos) {
    if (doc.liberado > doc.devolvido || !transicoes.cancelar[0].includes(doc.situacao)) continue;
    const itens = await docs.itens(doc.id, transaction);
    const destino = doc.liberado ? 'BAIXADA' : 'CANCELADA';
    await financeiro.executar({ usuarioId: user.id, chave: randomUUID(), competencia: hoje(), atividadeId,
      caixas: itens.map((i) => i.caixaId), tipo: 'SOLICITACAO_CANCELAR_ATIVIDADE', descricao: motivo, dados: { id: doc.id },
    }, async (ctx) => {
      await liberarRestante(ctx, itens);
      await docs.mudar(ctx, doc, destino);
      await notificarCaixa(ctx, doc, destino === 'BAIXADA' ? 'LIBERACAO_ENCERRADA' : 'CANCELADA');
    }, transaction);
  }
}

module.exports = { criar, decidir, encerrarPorCancelamento, conferirOrigem };
