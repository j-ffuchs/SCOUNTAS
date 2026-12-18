const { randomUUID } = require('node:crypto');
const { Transaction } = require('sequelize');
const sequelize = require('../database');
const { MENUS_CAIXAS } = require('../constants/caixas');
const { hasManagementScope } = require('./accessPolicy');
const { transacaoDeSolicitacoes, paraCentavos, creditoDe } = require('./creditoService');
const { LanCredito, Associado } = require('../models');
const { fail } = require('./httpError');
const { linhas } = require('./caixaDados');
const { idObrigatorio, documentoId, meioPagamento, meios, confirmacao } = require('./caixaDocumentos');
const { data, hoje, texto } = require('./prestacaoContasCalculo');
const { lerSegregacao } = require('./caixaOpcoes');
const { normalizar, inteiro, chave } = require('./eventoContasEntrada');
const { calcular } = require('./eventoContasCalculo');
const db = require('./eventoContasDados');
const financeiro = require('./eventoContasFinanceiro');
const { consultarSaldo } = require('./caixaService');

const equipes = ['Chefe de Seção', 'Assistente', 'Chefe Assistente'];
const transicoes = {
  finalizar: [['RASCUNHO'], 'ABERTA'],
  aprovar: [['ABERTA'], 'APROVADA'],
  rejeitar: [['ABERTA'], 'REJEITADA'],
  retornar: [['REJEITADA'], 'RASCUNHO'],
  cancelar: [['RASCUNHO', 'ABERTA', 'REJEITADA'], 'CANCELADA'],
  conciliar: [['ABERTA', 'APROVADA'], null],
  reembolsar: [['APROVADA'], null],
  estornar: [['APROVADA'], 'ESTORNADA'],
};

function acesso(user) {
  if (hasManagementScope(user, MENUS_CAIXAS.EVENTOS)) return { user, financeiro: true };
  if (user?.perfil === 'ASSOCIADO' && equipes.includes(user.categoria) && Number.isInteger(user.sessaoId)) {
    return { user, financeiro: false, secaoId: user.sessaoId };
  }
  fail(403, 'Acesso restrito à equipe autorizada.');
}

const dono = (scope, doc) => scope.financeiro || doc.autorId === scope.user.id;
const caixasProprios = (scope, caixas) => new Set(caixas.filter((c) => c.secaoId === scope.secaoId).map((c) => c.id));
const somenteSecao = (conteudo, ids) => conteudo.operacoes.every((op) => op.caixas.every((c) => ids.has(c.id)))
  && conteudo.despesas.every((d) => !!d.operacao && (!d.caixaExclusivo || ids.has(d.caixaExclusivo)));

function podeEditar(scope, doc, conteudo, caixas) {
  return dono(scope, doc) && (scope.financeiro || (
    somenteSecao(conteudo, caixasProprios(scope, caixas))
    && !conteudo.receitas.some((r) => r.conferido != null || r.recebido > 0 || r.creditos.length)
  ));
}

function versaoDo(doc, body) {
  if (doc.versao !== body.versao) fail(409, 'A prestação mudou. Recarregue o documento.');
}

async function opcoes(scope) {
  const [eventos, caixas, categorias] = await Promise.all([
    linhas(`SELECT "ID_EVENTO" AS id, "EVE_DESCRICAO" AS nome, "EVE_DATA_REAL" AS data FROM "EVENTO"
      WHERE "EVE_ARRECADACAO_COLETIVA" ORDER BY "EVE_DATA_REAL" DESC, "EVE_DESCRICAO"`),
    db.catalogoCaixas(),
    linhas(`SELECT "ID_PCC" AS id, "PCC_NOME" AS nome FROM "PRESTACAOCONTASCATEGORIA" WHERE "PCC_ATIVA" ORDER BY "PCC_NOME"`),
  ]);
  return { eventos, caixas: caixas.filter((c) => c.ativo && (scope.financeiro || c.secaoId === scope.secaoId)),
    categorias, meios, financeiro: scope.financeiro };
}

async function opcoesCreditos(scope, eventoId) {
  if (!scope.financeiro) fail(403, 'A conferência de créditos financiados exige autorização financeira.');
  await db.buscarEvento(eventoId);
  const rows = await LanCredito.findAll({
    where: { LCR_FK_EVENTO: eventoId }, include: [{ model: Associado, attributes: ['ASS_NOME'] }],
    order: [['ID_LANCREDITO', 'DESC']],
  });
  return rows.map((row) => ({
    id: row.ID_LANCREDITO, valor: paraCentavos(creditoDe(row)),
    nome: `Crédito nº ${row.ID_LANCREDITO} · ${row.Associado?.ASS_NOME ?? ''}`,
  })).filter((r) => r.valor > 0);
}

function vistaSecao(doc, conteudo, caixas, scope, editavel) {
  const proprios = caixasProprios(scope, caixas);
  const ops = conteudo.operacoes.filter((op) => op.caixas.some(({ id }) => proprios.has(id)));
  const chaves = new Set(ops.map((op) => op.chave));
  const despesasAutorizadas = new Set(doc.apuracao?.despesas.filter((d) => d.rateio.some((item) => proprios.has(item.caixaId)))
    .map((d) => d.chave) ?? []);
  const receitas = conteudo.receitas.filter((r) => chaves.has(r.operacao));
  const despesas = conteudo.despesas.filter((d) => chaves.has(d.operacao) || despesasAutorizadas.has(d.chave));
  const resumo = doc.apuracao?.caixas.find((item) => proprios.has(item.id));
  return {
    conteudo: {
      ...conteudo, operacoes: ops, receitas: receitas.map((r) => ({ ...r, creditos: editavel ? r.creditos : [] })),
      despesas, coberturas: [], distribuicao: null,
    },
    apuracao: doc.apuracao ? {
      resumo: resumo || null, caixas: doc.apuracao.caixas.filter((item) => proprios.has(item.id)),
      operacoes: doc.apuracao.operacoes.filter((item) => chaves.has(item.id)),
      receitas: doc.apuracao.receitas.filter((r) => receitas.some((item) => item.chave === r.chave)),
      despesas: doc.apuracao.despesas.filter((d) => despesas.some((item) => item.chave === d.chave)),
      insuficiencias: [], distribuicao: null,
    } : null,
    caixas: caixas.filter((c) => proprios.has(c.id) || ops.some((op) => op.caixas.some(({ id }) => id === c.id))),
  };
}

async function detalhar(scope, id) {
  return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, async (transaction) => {
    const doc = await db.buscar(scope, id, transaction);
    const conteudo = await db.carregar(doc, transaction);
    const caixas = await db.catalogoCaixas(transaction);
    const editavel = doc.situacao === 'RASCUNHO' && podeEditar(scope, doc, conteudo, caixas);
    const { configuracao, apuracao, ...campos } = doc;
    const view = scope.financeiro ? { conteudo, apuracao, caixas } : vistaSecao(doc, conteudo, caixas, scope, editavel);
    const historia = await db.historico(id, transaction);
    const anexos = scope.financeiro || (doc.autorId === scope.user.id && somenteSecao(conteudo, caixasProprios(scope, caixas)))
      ? await linhas(`SELECT id, nome, tipo FROM "PRESTACAOEVENTOANEXO" WHERE prestacao_id = $id ORDER BY id`, { id }, transaction)
      : [];
    const reservas = (await db.reservas(id, transaction)).filter((item) => scope.financeiro || caixasProprios(scope, caixas).has(item.caixaId));
    const acoes = Object.entries(transicoes).filter(([acao, [estados]]) => estados.includes(doc.situacao)
      && (scope.financeiro || (['finalizar', 'cancelar'].includes(acao) && podeEditar(scope, doc, conteudo, caixas)))
      && (acao !== 'reembolsar' || (!!doc.efetivacaoId && reservas.some((r) => r.pendente)))
      && (acao !== 'conciliar' || (!doc.efetivacaoId && !!apuracao?.resumo.pendente))).map(([acao]) => acao);
    return {
      ...campos, ...view, editavel, financeiro: scope.financeiro, acoes, anexos, reservas,
      recibos: await linhas(`SELECT DISTINCT o.id, o.tipo, o.criado_em AS "dataHora"
        FROM "CAIXAOPERACAO" o JOIN "CAIXAMOVIMENTACAO" m ON m.operacao_id = o.id
        WHERE o.prestacao_evento_id = $id AND o.tipo IN ('EVENTO_EFETIVAR','EVENTO_REEMBOLSAR')
          AND ($financeiro::boolean OR m.caixa_id = ANY($ids::int[])) ORDER BY "dataHora", o.id`,
      { id, financeiro: scope.financeiro, ids: [...caixasProprios(scope, caixas)] }, transaction),
      historico: scope.financeiro ? historia : historia.map(({ dados, ...evento }) => ({ ...evento, dados: { motivo: dados.motivo } })),
    };
  });
}

function prepararEntrada(scope, body, anterior) {
  return normalizar({ operacoes: [], receitas: [], despesas: [], coberturas: [], ...body }, scope.financeiro, anterior);
}

function validarEscopoEntrada(scope, conteudo, caixas) {
  const ids = new Set(conteudo.operacoes.flatMap((op) => op.caixas.map((item) => item.id)));
  if ([...ids].some((id) => !caixas.some((c) => c.id === id && c.ativo))) fail(400, 'Use caixas de seções ativas ou o Caixa Geral.');
  if (!scope.financeiro && !somenteSecao(conteudo, caixasProprios(scope, caixas))) fail(403, 'Registre somente operações e despesas da sua seção.');
}

async function apurar(conteudo, eventoId, caixas, transaction, travar = false) {
  const creditos = await db.valoresDosCreditos(eventoId, conteudo.receitas, transaction, travar);
  const apuracao = calcular(conteudo, { caixas, creditos });
  if (apuracao.distribuicao) {
    const { origemId, valor } = apuracao.distribuicao;
    const { saldoTotal } = await consultarSaldo(origemId, transaction);
    const geral = apuracao.caixas.find(({ id }) => id === origemId);
    const coberturas = conteudo.coberturas.filter((c) => c.origemId === origemId && c.caixaId !== origemId);
    const antes = saldoTotal + geral.resultado + geral.reembolsos - coberturas.reduce((total, item) => total + item.valor, 0);
    apuracao.distribuicao.saldoAnterior = antes;
    apuracao.distribuicao.saldoResultante = antes - valor;
  }
  return { apuracao, creditos };
}

async function prever(scope, body) {
  const eventoId = idObrigatorio(body.eventoId, 'o evento');
  return sequelize.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ }, async (transaction) => {
    await db.buscarEvento(eventoId, transaction);
    const caixas = await db.catalogoCaixas(transaction);
    const anterior = body.prestacaoId == null ? undefined
      : await rascunhoParaEditar(scope, idObrigatorio(body.prestacaoId, 'a prestação'), eventoId, body, transaction, caixas);
    const conteudo = prepararEntrada(scope, body, anterior?.conteudo);
    validarEscopoEntrada(scope, conteudo, caixas);
    return (await apurar(conteudo, eventoId, caixas, transaction)).apuracao;
  });
}

async function rascunhoParaEditar(scope, id, eventoId, body, transaction, caixas, travar = false) {
  const doc = await db.buscar(scope, id, transaction, travar);
  const conteudo = await db.carregar(doc, transaction);
  if (!podeEditar(scope, doc, conteudo, caixas)) fail(403, 'A edição está restrita ao responsável autorizado.');
  versaoDo(doc, body);
  if (doc.situacao !== 'RASCUNHO' || doc.eventoId !== eventoId) fail(409, 'Somente rascunhos permitem alterações.');
  return { doc, conteudo };
}

async function gravar(scope, id, body, chaveReq) {
  const chaveIdem = id ? randomUUID() : documentoId(chaveReq);
  const eventoId = idObrigatorio(body.eventoId, 'o evento');
  const resposta = await transacaoDeSolicitacoes(async (transaction) => {
    const caixas = await db.catalogoCaixas(transaction);
    let doc;
    let conteudo;
    if (id) {
      const anterior = await rascunhoParaEditar(scope, id, eventoId, body, transaction, caixas, true);
      doc = anterior.doc;
      conteudo = prepararEntrada(scope, body, anterior.conteudo);
    } else {
      conteudo = prepararEntrada(scope, body);
      const [nova] = await linhas(`INSERT INTO "PRESTACAOEVENTO" (evento_id, autor_id, chave)
        VALUES ($eventoId, $autor, $chave) ON CONFLICT (autor_id, chave) DO NOTHING RETURNING id, situacao`,
      { eventoId, autor: scope.user.id, chave: chaveIdem }, transaction);
      if (!nova) {
        const [anterior] = await linhas(`SELECT id FROM "PRESTACAOEVENTO" WHERE autor_id = $autor AND chave = $chave`,
          { autor: scope.user.id, chave: chaveIdem }, transaction);
        await db.repetido(anterior.id, scope.user.id, chaveIdem, 'CRIAR', { eventoId, conteudo }, transaction);
        return anterior.id;
      }
      doc = nova;
    }
    await db.buscarEvento(eventoId, transaction, true);
    validarEscopoEntrada(scope, conteudo, caixas);
    const { apuracao } = await apurar(conteudo, eventoId, caixas, transaction);
    await db.gravarLinhas(doc.id, conteudo, transaction);
    const { operacoes, receitas, despesas, ...configuracao } = conteudo;
    await linhas(`UPDATE "PRESTACAOEVENTO" SET configuracao = $cfg::jsonb, apuracao = $apuracao::jsonb,
      versao = versao + $incremento WHERE id = $id`, {
      id: doc.id, cfg: JSON.stringify(configuracao), apuracao: JSON.stringify(apuracao), incremento: id ? 1 : 0,
    }, transaction);
    await db.registrar(doc, scope.user.id, chaveIdem, id ? 'SALVAR' : 'CRIAR', id ? {} : { eventoId, conteudo }, {}, transaction);
    return doc.id;
  });
  return detalhar(scope, resposta);
}

function dadosAcao(acao, body) {
  const competencia = data(body.competencia ?? hoje(), 'Data da operação', true);
  if (competencia > hoje()) fail(400, 'A data deve ser igual ou anterior a hoje.');
  const entrada = {
    competencia,
    motivo: texto(body.motivo, 'justificativa', 1000, ['rejeitar', 'cancelar', 'estornar'].includes(acao)),
    documento: ['conciliar', 'reembolsar', 'estornar'].includes(acao) ? confirmacao(body) : texto(body.documento, 'referência', 240),
  };
  if (acao === 'reembolsar') {
    entrada.despesa = chave(body.despesa, 'a despesa');
    entrada.valor = inteiro(body.valor, 'o valor pago', 1);
    entrada.meio = meioPagamento(body.meio);
  }
  if (acao === 'conciliar') {
    entrada.receita = chave(body.receita, 'a receita');
    entrada.recebido = inteiro(body.recebido, 'o total efetivamente recebido', 1);
  }
  if (acao === 'estornar') entrada.reembolsosDevolvidos = body.reembolsosDevolvidos === true;
  return entrada;
}

async function agir(scope, id, acao, body, chaveReq) {
  if (!Object.hasOwn(transicoes, acao)) fail(404, 'Ação de prestação de contas desconhecida.');
  const chaveIdem = documentoId(chaveReq);
  const entrada = dadosAcao(acao, body);
  let faltaDeSaldo;
  await transacaoDeSolicitacoes(async (transaction) => {
    const doc = await db.buscar(scope, id, transaction, true);
    if (await db.repetido(id, scope.user.id, chaveIdem, acao, entrada, transaction)) return;
    const [permitidas, destino] = transicoes[acao];
    versaoDo(doc, body);
    if (!permitidas.includes(doc.situacao)) fail(409, 'A situação atual impede esta ação.');
    const caixas = await db.catalogoCaixas(transaction);
    const conteudo = await db.carregar(doc, transaction);
    if (!scope.financeiro && (!['cancelar', 'finalizar'].includes(acao) || !podeEditar(scope, doc, conteudo, caixas))) {
      fail(403, 'Ação reservada à diretoria financeira.');
    }
    let apuracao = doc.apuracao;
    let operacaoId = null;
    let efetivacaoId = doc.efetivacaoId;
    const comando = {
      usuarioId: scope.user.id, chave: chaveIdem, competencia: entrada.competencia,
      documento: entrada.documento || `Prestação de contas de evento nº ${id}`,
      descricao: entrada.motivo || doc.evento, dados: { ...entrada, id },
    };
    const efetivar = () => financeiro.efetivar(doc, apuracao, conteudo, comando, transaction).catch((error) => {
      if (error.dadosPublicos?.saldoDisponivel != null) faltaDeSaldo = {
        doc, secoes: caixas.filter((c) => c.id === error.dadosPublicos.caixaId && c.secaoId).map((c) => c.secaoId),
      };
      throw error;
    });
    if (acao === 'finalizar') {
      await db.buscarEvento(doc.eventoId, transaction, true);
      validarEscopoEntrada(scope, conteudo, caixas);
      if (!conteudo.operacoes.length) fail(400, 'Cadastre ao menos uma operação de arrecadação.');
      if (conteudo.receitas.some((r) => r.origem === 'MISTA' && !r.creditos.length)) fail(400, 'Vincule os créditos individuais financiados por cada receita mista.');
      const resultado = await apurar(conteudo, doc.eventoId, caixas, transaction, true);
      apuracao = resultado.apuracao;
      await db.vincularCreditos(id, conteudo.receitas, resultado.creditos, transaction);
    }
    if (acao === 'aprovar') {
      await db.buscarEvento(doc.eventoId, transaction, true);
      if (doc.autorId === scope.user.id && await lerSegregacao(transaction)) fail(403, 'Outro usuário autorizado deve aprovar.');
      if (apuracao.insuficiencias.length) fail(409, 'Defina a cobertura integral dos déficits antes de aprovar.', { faltas: apuracao.insuficiencias });
      if (conteudo.coberturas.some((item) => !item.origemId && !item.confirmada)) fail(409, 'Comprove o recebimento das coberturas externas antes da aprovação.');
      if (!apuracao.resumo.pendente) operacaoId = efetivacaoId = await efetivar();
    }
    if (acao === 'conciliar') {
      const r = conteudo.receitas.find((item) => item.chave === entrada.receita);
      const liquido = r ? (r.conferido ?? r.bruto) - r.taxas : 0;
      if (efetivacaoId || !r || entrada.recebido <= r.recebido || entrada.recebido > liquido) {
        fail(409, 'O novo total recebido deve aumentar sem exceder o líquido conciliado.');
      }
      financeiro.recebimento(apuracao, r, entrada.recebido);
      await linhas(`UPDATE "PRESTACAOEVENTOLINHA" SET dados = jsonb_set(dados, '{recebido}', to_jsonb($valor::bigint))
        WHERE prestacao_id = $id AND chave = $chave`, { valor: entrada.recebido, id, chave: r.chave }, transaction);
      if (doc.situacao === 'APROVADA' && !apuracao.resumo.pendente) {
        operacaoId = efetivacaoId = await efetivar();
      }
    }
    if (acao === 'reembolsar') {
      if (!efetivacaoId) fail(409, 'Conclua a liquidação das receitas antes de pagar reembolsos.');
      operacaoId = await financeiro.pagar(doc, entrada, comando, transaction);
    }
    if (acao === 'estornar') operacaoId = await financeiro.estornar(doc, comando, transaction);
    if (['retornar', 'cancelar'].includes(acao)) await linhas('DELETE FROM "PRESTACAOEVENTOCREDITO" WHERE prestacao_id = $id', { id }, transaction);
    await linhas(`UPDATE "PRESTACAOEVENTO" SET situacao = $situacao, apuracao = $apuracao::jsonb,
      efetivacao_id = $efetivacaoId, versao = versao + 1 WHERE id = $id`, {
      id, situacao: destino ?? doc.situacao, apuracao: JSON.stringify(apuracao), efetivacaoId,
    }, transaction);
    await db.registrar(doc, scope.user.id, chaveIdem, acao, entrada, {
      situacao: destino ?? doc.situacao, operacaoId, dados: { ...entrada, ...(acao === 'finalizar' && { apuracao }) },
    }, transaction);
    const avisos = require('./caixaNotificacoes');
    const ids = new Set(conteudo.operacoes.flatMap((o) => o.caixas.map((c) => c.id)));
    const secoes = caixas.filter((c) => c.secaoId && ids.has(c.id)).map((c) => c.secaoId);
    if (doc.situacao === 'ABERTA' && destino) await avisos.encerrar('evento', id, ['PRESTACAO_EM_ANALISE'], transaction);
    if ((apuracao && !apuracao.resumo.pendente && !apuracao.insuficiencias.length) || ['rejeitar', 'cancelar', 'estornar'].includes(acao)) {
      await avisos.encerrar('evento', id, ['DIVERGENCIA_CAIXA', 'SALDO_INSUFICIENTE'], transaction);
    }
    if (acao === 'estornar' || (acao === 'reembolsar' && !(await db.reservas(id, transaction)).some((r) => r.pendente))) {
      await avisos.encerrar('evento', id, ['REEMBOLSO_PENDENTE'], transaction);
    }
    if (acao === 'finalizar') {
      await avisos.evento(doc, 'PRESTACAO_EM_ANALISE', secoes, transaction, true);
      if (apuracao.insuficiencias.length || apuracao.resumo.pendente) await avisos.evento(doc, 'DIVERGENCIA_CAIXA', secoes, transaction, true);
    }
    if (['aprovar', 'rejeitar', 'estornar'].includes(acao)) {
      await avisos.evento(doc, { aprovar: 'PRESTACAO_APROVADA', rejeitar: 'PRESTACAO_REJEITADA', estornar: 'PRESTACAO_ESTORNADA' }[acao],
        secoes, transaction);
    }
    if (operacaoId && operacaoId === efetivacaoId && apuracao.caixas.some((c) => c.reembolsos > 0)) {
      await avisos.evento(doc, 'REEMBOLSO_PENDENTE', secoes, transaction, true);
    }
  }).catch(async (error) => {
    if (faltaDeSaldo) await require('./caixaNotificacoes').evento(faltaDeSaldo.doc, 'SALDO_INSUFICIENTE',
      faltaDeSaldo.secoes, undefined, true, faltaDeSaldo.doc.versao, true).catch(console.error);
    throw error;
  });
  return detalhar(scope, id);
}

module.exports = { acesso, opcoes, opcoesCreditos, listar: db.listar, detalhar, prever, gravar, agir, podeEditar };
