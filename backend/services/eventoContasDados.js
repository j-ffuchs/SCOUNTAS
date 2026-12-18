const { LanCredito } = require('../models');
const { linhas, centavos, decimal } = require('./caixaDados');
const { creditoDe, paraCentavos } = require('./creditoService');
const { normalizarDespesas } = require('./prestacaoContasItens');
const { decimal: decimalUnidades } = require('./prestacaoContasCalculo');
const { fail } = require('./httpError');

const vinculo = `($secao::integer IS NULL OR p.autor_id = $autor OR EXISTS (
  SELECT 1 FROM "PRESTACAOEVENTOCAIXA" pc JOIN "CAIXA" c ON c.id = pc.caixa_id
  WHERE pc.prestacao_id = p.id AND c.secao_id = $secao
))`;
const colunas = `p.id, p.evento_id AS "eventoId", p.autor_id AS "autorId", p.situacao, p.versao,
  p.configuracao, p.apuracao, p.efetivacao_id AS "efetivacaoId", p.criado_em AS "criadoEm",
  e."EVE_DESCRICAO" AS evento, e."EVE_DATA_REAL" AS "dataEvento", u."USU_NOME" AS autor`;
const origem = `"PRESTACAOEVENTO" p JOIN "EVENTO" e ON e."ID_EVENTO" = p.evento_id
  JOIN "USUARIO" u ON u."ID_USUARIO" = p.autor_id`;

const diretrizes = (scope) => ({ secao: scope.secaoId ?? null, autor: scope.user.id });

async function buscar(scope, id, transaction, lock = false) {
  const [doc] = await linhas(`SELECT ${colunas} FROM ${origem}
    WHERE p.id = $id AND ${vinculo} ${lock ? 'FOR NO KEY UPDATE OF p' : ''}`, { ...diretrizes(scope), id }, transaction);
  if (!doc) fail(404, 'Prestação de contas do evento não encontrada.');
  return doc;
}

async function listar(scope) {
  const rows = await linhas(`SELECT ${colunas} FROM ${origem} WHERE ${vinculo} ORDER BY p.id DESC`, diretrizes(scope));
  return rows.map(({ configuracao, apuracao, ...doc }) => ({
    ...doc, resumo: scope.financeiro ? apuracao?.resumo ?? null : null,
  }));
}

async function buscarEvento(eventoId, transaction, lock = false) {
  const [evento] = await linhas(`
    SELECT "ID_EVENTO" AS id, "EVE_DESCRICAO" AS nome, "EVE_DATA_REAL" AS data,
      "EVE_ARRECADACAO_COLETIVA" AS habilitado
    FROM "EVENTO" WHERE "ID_EVENTO" = $eventoId ${lock ? 'FOR SHARE' : ''}
  `, { eventoId }, transaction);
  if (!evento?.habilitado) fail(409, 'O evento precisa permitir arrecadação coletiva.');
  return evento;
}

async function catalogoCaixas(transaction) {
  return linhas(`
    SELECT c.id, c.tipo, c.secao_id AS "secaoId", COALESCE(s."SES_NOME", 'Caixa Geral') AS nome,
      COALESCE(s."SES_ATIVO", true) AS ativo,
      (SELECT count(*)::integer FROM "ASSOCIADO" a WHERE a."ASS_FK_SESSAO" = c.secao_id AND a."ASS_ATIVO") AS ativos
    FROM "CAIXA" c LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id ORDER BY c.tipo, nome, c.id
  `, {}, transaction);
}

async function valoresDosCreditos(eventoId, receitas, transaction, lock = false) {
  const ids = receitas.flatMap((r) => r.creditos).sort((a, b) => a - b);
  if (!ids.length) return new Map();
  const rows = await LanCredito.findAll({
    where: { LCR_FK_EVENTO: eventoId, ID_LANCREDITO: ids },
    order: [['ID_LANCREDITO', 'ASC']], transaction, ...(lock && { lock: transaction.LOCK.UPDATE }),
  });
  if (rows.length !== ids.length) fail(400, 'Selecione lançamentos individuais do mesmo evento.');
  const valores = new Map(rows.map((row) => [row.ID_LANCREDITO, paraCentavos(creditoDe(row))]));
  if ([...valores.values()].some((valor) => valor <= 0)) fail(400, 'Selecione lançamentos de crédito com valor positivo.');
  return valores;
}

async function vincularCreditos(id, receitas, creditos, transaction) {
  for (const r of receitas) {
    for (const credito of r.creditos) {
      await linhas(`INSERT INTO "PRESTACAOEVENTOCREDITO" (prestacao_id, receita, credito_id, valor)
        VALUES ($id, $receita, $credito, $valor)`,
      { id, receita: r.chave, credito, valor: decimal(creditos.get(credito)) }, transaction);
    }
  }
}

async function carregar(doc, transaction) {
  const bind = { id: doc.id };
  const operacoes = await linhas(`SELECT chave, descricao, dados FROM "PRESTACAOEVENTOOPERACAO"
    WHERE prestacao_id = $id ORDER BY chave`, bind, transaction);
  const caixas = await linhas(`SELECT operacao, caixa_id AS id, participantes, convidados
    FROM "PRESTACAOEVENTOCAIXA" WHERE prestacao_id = $id ORDER BY caixa_id`, bind, transaction);
  const itens = await linhas(`SELECT l.chave, l.tipo, l.operacao, l.valor::text, l.categoria_id AS "categoriaId",
    c."PCC_NOME" AS "categoriaNome", l.dados FROM "PRESTACAOEVENTOLINHA" l
    LEFT JOIN "PRESTACAOCONTASCATEGORIA" c ON c."ID_PCC" = l.categoria_id
    WHERE l.prestacao_id = $id ORDER BY l.chave`, bind, transaction);
  const receitas = itens.filter((item) => item.tipo === 'RECEITA').map(({ dados, chave, operacao, valor }) => ({
    ...dados, chave, operacao, bruto: centavos(valor),
  }));
  const despesas = itens.filter((item) => item.tipo === 'DESPESA').map(({ dados, chave, operacao, valor, categoriaId, categoriaNome }) => ({
    ...dados, chave, operacao, total: centavos(valor), categoriaId, categoriaNome,
  }));
  return {
    ...doc.configuracao,
    operacoes: operacoes.map(({ dados, ...op }) => ({
      ...dados, ...op, caixas: caixas.filter((c) => c.operacao === op.chave).map(({ operacao, ...item }) => item),
    })),
    receitas, despesas,
  };
}

async function gravarLinhas(id, conteudo, transaction) {
  // O catálogo é compartilhado com a prestação de atividades. O chamador usa o mesmo bloqueio.
  const normalizadas = await normalizarDespesas(conteudo.despesas.map((d) => ({
    descricao: d.descricao, quantidade: decimalUnidades(d.quantidadeMil, 3), unitario: decimal(d.unitario),
    ...(d.categoriaId ? { categoriaId: d.categoriaId } : d.categoriaNome ? { categoriaNome: d.categoriaNome } : {}),
  })), [], transaction);
  await linhas('DELETE FROM "PRESTACAOEVENTOLINHA" WHERE prestacao_id = $id', { id }, transaction);
  await linhas('DELETE FROM "PRESTACAOEVENTOCAIXA" WHERE prestacao_id = $id', { id }, transaction);
  await linhas('DELETE FROM "PRESTACAOEVENTOOPERACAO" WHERE prestacao_id = $id', { id }, transaction);
  for (const { chave, descricao, caixas, ...dados } of conteudo.operacoes) {
    await linhas(`INSERT INTO "PRESTACAOEVENTOOPERACAO" VALUES ($id, $chave, $descricao, $dados::jsonb)`,
      { id, chave, descricao, dados: JSON.stringify(dados) }, transaction);
    for (const { id: caixa, participantes, convidados } of caixas) {
      await linhas(`INSERT INTO "PRESTACAOEVENTOCAIXA" VALUES ($id, $chave, $caixa, $participantes, $convidados)`,
        { id, chave, caixa, participantes, convidados }, transaction);
    }
  }
  async function inserir(tipo, { chave, operacao, ...dados }, valor, categoriaId) {
    await linhas(`INSERT INTO "PRESTACAOEVENTOLINHA"
      (prestacao_id, chave, tipo, operacao, valor, categoria_id, dados)
      VALUES ($id, $chave, $tipo, $operacao, $valor, $categoriaId, $dados::jsonb)`,
    { id, chave, tipo, operacao, valor: decimal(valor), categoriaId, dados: JSON.stringify(dados) }, transaction);
  }
  for (const { bruto, ...r } of conteudo.receitas) await inserir('RECEITA', r, bruto, null);
  for (const [i, { total, categoriaId, categoriaNome, ...d }] of conteudo.despesas.entries()) {
    await inserir('DESPESA', d, total, normalizadas[i].categoriaId);
  }
}

async function historico(id, transaction) {
  return linhas(`
    SELECT h.id, h.acao, h.anterior, h.situacao, h.dados, h.operacao_id AS "operacaoId",
      h.criado_em AS "dataHora", u."USU_NOME" AS usuario
    FROM "PRESTACAOEVENTOACAO" h JOIN "USUARIO" u ON u."ID_USUARIO" = h.usuario_id
    WHERE h.prestacao_id = $id ORDER BY h.id
  `, { id }, transaction);
}

async function registrar(doc, usuario, chave, acao, entrada, { situacao = doc.situacao, operacaoId = null, dados = {} } = {}, transaction) {
  await linhas(`INSERT INTO "PRESTACAOEVENTOACAO"
    (prestacao_id, usuario_id, chave, acao, anterior, situacao, operacao_id, entrada, dados)
    VALUES ($id, $usuario, $chave, $acao, $anterior, $situacao, $operacaoId, $entrada::jsonb, $dados::jsonb)`, {
    id: doc.id, usuario, chave, acao, anterior: doc.situacao, situacao, operacaoId,
    entrada: JSON.stringify(entrada), dados: JSON.stringify(dados),
  }, transaction);
}

async function repetido(id, usuario, chave, acao, entrada, transaction) {
  const [row] = await linhas(`SELECT acao = $acao AND entrada = $entrada::jsonb AS igual
    FROM "PRESTACAOEVENTOACAO" WHERE prestacao_id = $id AND usuario_id = $usuario AND chave = $chave`,
  { id, usuario, chave, acao, entrada: JSON.stringify(entrada) }, transaction);
  if (row && !row.igual) fail(409, 'A chave já foi utilizada com outros dados.');
  return !!row;
}

async function reservas(id, transaction) {
  const rows = await linhas(`
    SELECT p.despesa, p.caixa_id AS "caixaId", r.id AS "reservaId", r.valor::text AS devido,
      COALESCE(sum(e.valor) FILTER (WHERE e.tipo = 'BAIXA'), 0)::text AS pago,
      COALESCE(sum(e.valor), 0)::text AS consumido
    FROM "PRESTACAOEVENTOREEMBOLSO" p JOIN "CAIXARESERVA" r ON r.id = p.reserva_id
    LEFT JOIN "CAIXARESERVAEVENTO" e ON e.reserva_id = r.id
    WHERE p.prestacao_id = $id GROUP BY p.despesa, p.caixa_id, r.id ORDER BY p.caixa_id, p.despesa
  `, { id }, transaction);
  return rows.map(({ devido, pago, consumido, ...row }) => ({
    ...row, devido: centavos(devido), pago: centavos(pago), pendente: centavos(devido) - centavos(consumido),
  }));
}

module.exports = {
  buscar, listar, buscarEvento, catalogoCaixas, valoresDosCreditos, vincularCreditos, carregar, gravarLinhas,
  historico, registrar, repetido, reservas,
};
