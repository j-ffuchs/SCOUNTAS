const { createElement: h } = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const montarCabecalho = require('../../frontend/src/components/relatorio/montarCabecalhoRelatorio');
const { abrirNavegador, estilosRelatorio } = require('./reciboCreditoPdf');
const { grupoDoRelatorio } = require('./prestacaoContasService');
const { ler, escopoDe, caixas } = require('./caixaConsulta');
const { documentoId, idObrigatorio, buscar } = require('./caixaDocumentos');
const { linhas, centavos } = require('./caixaDados');
const { fail } = require('./httpError');

const titulos = {
  DOACAO_CONFIRMAR: 'Recibo de recebimento de doação',
  SOLICITACAO_BAIXAR: 'Recibo de liberação de recursos',
  TRANSFERENCIA_EFETIVAR: 'Recibo de transferência entre caixas',
  EVENTO_EFETIVAR: 'Recibo de resultado do evento',
  ATIVIDADE_EFETIVAR: 'Recibo de rateio do resultado da atividade',
  EVENTO_REEMBOLSAR: 'Recibo de pagamento de reembolso',
  ATIVIDADE_REEMBOLSAR: 'Recibo de pagamento de reembolso',
};
const dinheiro = (valor) => Number.isFinite(valor) ? moeda.format(valor / 100) : '—';
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' });
const dia = (valor) => valor?.split('-').reverse().join('/') || '';
const horario = (valor) => valor ? dataHora.format(new Date(valor)) : '';
const percentual = (valor) => Number.isFinite(valor) ? (valor / 100).toLocaleString('pt-BR') + '%' : '—';
const tabela = (titulo, colunas, dados) => dados?.length > 0 && h('section', { key: titulo },
  h('h2', null, titulo), h('table', null,
    h('thead', null, h('tr', null, colunas.map((nome) => h('th', { key: nome, scope: 'col' }, nome)))),
    h('tbody', null, dados.map((row, i) => h('tr', { key: i }, row.map((valor, k) => h('td', { key: k }, valor ?? '—')))))));

function htmlFinanceiro({ titulo, campos, secoes, alerta, assinaturas }, grupo) {
  return '<!DOCTYPE html>' + renderToStaticMarkup(h('html', { lang: 'pt-BR' },
    h('head', null, h('meta', { charSet: 'utf-8' }), h('title', null, titulo),
      h('meta', { httpEquiv: 'Content-Security-Policy', content: "default-src 'none'; font-src data:; img-src data:; style-src 'unsafe-inline'" }),
      h('style', null, estilosRelatorio + `
        @page { size: A4; margin: 16mm; }
        * { box-sizing: border-box; }
        body { color: #143028; font: 11px/1.35 Manrope, "Segoe UI", sans-serif; margin: 0; overflow-wrap: anywhere; }
        dl { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 16px; margin: 12px 0; }
        dt { font-weight: 700; } dd { margin: 0; }
        h2 { font-size: 13px; margin: 12px 0 4px; break-after: avoid; }
        table { width: 100%; border-collapse: collapse; }
        thead { display: table-header-group; }
        th, td { text-align: left; padding: 4px 6px; border-bottom: 1px solid #d5e3db; }
        tr, dl div, .assinaturas { break-inside: avoid; }
        .alerta { border: 1px solid #985a22; padding: 8px; font-weight: 700; }
        .assinaturas { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin-top: 36px; text-align: center; }
        .assinaturas span { border-top: 1px solid #3d5248; padding: 6px; }
      `)),
    h('body', null, h('main', { className: 'relatorio-print' },
      montarCabecalho(h, { titulo: titulo.toUpperCase(), grupo, logoUrl: grupo.logoUrl, emitido: horario(new Date()) }),
      alerta && h('p', { className: 'alerta' }, alerta),
      h('dl', null, campos.filter(([, valor]) => valor != null && valor !== '').map(([nome, valor]) =>
        h('div', { key: nome }, h('dt', null, nome), h('dd', null, valor)))),
      secoes,
      assinaturas && h('div', { className: 'assinaturas' }, h('span', null, 'Responsável financeiro'), h('span', null, 'Conferência')),
    ))));
}

async function pdf(nome, definicao) {
  const html = htmlFinanceiro(definicao, definicao.grupo ?? await grupoDoRelatorio());
  const browser = await abrirNavegador();
  try {
    const pagina = await browser.newPage();
    await pagina.setJavaScriptEnabled(false);
    await pagina.setContent(html, { timeout: 20000 });
    await pagina.evaluate(() => document.fonts.ready);
    return { nome: nome + '.pdf', conteudo: Buffer.from(await pagina.pdf({
      printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font-size:8px;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    })) };
  } finally { await browser.close(); }
}

function enviar(res, { nome, conteudo }) {
  return res.attachment(nome).type('application/pdf').set('X-Content-Type-Options', 'nosniff').send(conteudo);
}

async function movimentos(filtro, ids, transaction) {
  const rows = await linhas(`SELECT m.id, m.caixa_id AS "caixaId", COALESCE(s."SES_NOME",'Caixa Geral') AS caixa, m.natureza,
    m.valor::text, m.saldo_anterior::text AS "saldoAnterior", m.saldo_posterior::text AS "saldoPosterior",
    COALESCE(m.efetivado_em,o.criado_em) AS "dataHora", m.competencia, o.tipo
    FROM "CAIXAMOVIMENTACAO" m JOIN "CAIXAOPERACAO" o ON o.id = m.operacao_id JOIN "CAIXA" c ON c.id = m.caixa_id
    LEFT JOIN "SESSAO" s ON s."ID_SESSAO" = c.secao_id
    WHERE m.caixa_id = ANY($ids::int[]) AND (
      o.id = $operacao::uuid OR o.prestacao_id = $atividade::int OR o.prestacao_evento_id = $evento::int)
    ORDER BY m.id`, { operacao: null, atividade: null, evento: null, ...filtro, ids }, transaction);
  return rows.map(({ valor, saldoAnterior, saldoPosterior, ...m }) => ({
    ...m, valor: centavos(valor), saldoAnterior: centavos(saldoAnterior), saldoPosterior: centavos(saldoPosterior),
  }));
}

const tabelaMovimentos = (dados) => tabela('Movimentações registradas',
  ['Caixa', 'Data e hora', 'Natureza', 'Saldo anterior', 'Valor', 'Saldo posterior'],
  dados.map((m) => [m.caixa, horario(m.dataHora), m.natureza === 'ENTRADA' ? 'Entrada' : 'Saída',
    dinheiro(m.saldoAnterior), dinheiro(m.valor), dinheiro(m.saldoPosterior)]));

async function dadosRecibo(filtro) {
  const op = documentoId(filtro.operacao);
  return ler(async (transaction) => {
    const [operacao] = await linhas(`SELECT o.id, o.tipo, o.dados, o.descricao, o.documento, o.competencia, o.criado_em AS "dataHora",
      o.prestacao_id AS "prestacaoId", o.prestacao_evento_id AS "prestacaoEventoId",
      a."ATI_DESCRICAO" AS atividade, e."EVE_DESCRICAO" AS evento, u."USU_NOME" AS responsavel,
      h.documento_id AS "documentoId", d.numero, d.dados AS "dadosDocumento", d.finalidade,
      COALESCE(eDespesa.dados->>'pagador', aDespesa."PCD_DADOS"->>'responsavelPagamento') AS "favorecidoDespesa",
      EXISTS (SELECT 1 FROM "CAIXAOPERACAO" x WHERE x.estorno_de = o.id) AS estornado
      FROM "CAIXAOPERACAO" o JOIN "USUARIO" u ON u."ID_USUARIO" = o.usuario_id
      LEFT JOIN "ATIVIDADE" a ON a."ID_ATIVIDADE" = o.atividade_id LEFT JOIN "EVENTO" e ON e."ID_EVENTO" = o.evento_id
      LEFT JOIN "CAIXADOCUMENTOHISTORICO" h ON h.operacao_id = o.id
      LEFT JOIN "CAIXADOCUMENTO" d ON d.id = h.documento_id
      LEFT JOIN "PRESTACAOEVENTOLINHA" eDespesa ON eDespesa.prestacao_id = o.prestacao_evento_id AND eDespesa.chave = o.dados->>'despesa'
      LEFT JOIN "PRESTACAOCONTASDESPESA" aDespesa ON aDespesa."PCD_FK_PRESTACAO" = o.prestacao_id
        AND aDespesa."ID_PCD"::text = o.dados->>'despesa'
      WHERE o.id = $op`, { op }, transaction);
    if (!titulos[operacao?.tipo]) fail(404, 'Recibo indisponível para esta operação.');
    let ids;
    if (filtro.documento) {
      const { scope, tipo, id } = filtro.documento;
      const doc = await buscar(scope, tipo, id, transaction);
      if (operacao.documentoId !== doc.id) fail(404, 'A operação não pertence ao documento.');
      ids = scope.gestor ? operacao.dados.caixas : (await caixas(scope.secaoId, transaction)).map((c) => c.id);
      // O solicitante pode comprovar a liberação que recebeu. Saldos de caixas de terceiros ficam restritos.
      if (!scope.gestor && tipo === 'SOLICITACAO') ids = operacao.dados.caixas;
    } else if (filtro.prestacao) {
      const { doc, tipo, caixaIds } = filtro.prestacao;
      if ((tipo === 'atividade' ? operacao.prestacaoId : operacao.prestacaoEventoId) !== doc.id) fail(404, 'A operação não pertence à prestação.');
      ids = caixaIds;
    } else {
      const id = idObrigatorio(filtro.caixaId, 'o caixa');
      const visiveis = await caixas(escopoDe(filtro.user), transaction);
      if (!visiveis.some((c) => c.id === id)) fail(404, 'Caixa não encontrado.');
      ids = [id];
    }
    const dados = await movimentos({ operacao: op }, ids, transaction);
    const cred = operacao.tipo === 'ATIVIDADE_EFETIVAR' ? await linhas(`SELECT ca."SES_NOME" AS caixa, a."ASS_NOME" AS nome, x.valor
      FROM "PRESTACAOATIVIDADEFINANCEIRO" p
      CROSS JOIN LATERAL jsonb_to_recordset(p.apuracao->'creditos') AS x("caixaId" int, "associadoId" int, valor bigint)
      JOIN "ASSOCIADO" a ON a."ID_ASSOCIADO" = x."associadoId" JOIN "CAIXA" c ON c.id = x."caixaId"
      JOIN "SESSAO" ca ON ca."ID_SESSAO" = c.secao_id
      WHERE p.efetivacao_id = $op AND c.id = ANY($ids::int[])
        AND ($secao::int IS NULL OR a."ASS_FK_SESSAO" = $secao) ORDER BY ca."SES_NOME", a."ASS_NOME"`,
    { op, ids, secao: filtro.prestacao?.secaoId ?? (filtro.user ? escopoDe(filtro.user) : null) }, transaction) : [];
    if (!dados.length && !cred.length) fail(404, 'O recibo não contém valores no seu escopo.');
    const restringir = filtro.documento?.tipo === 'SOLICITACAO' && !filtro.documento.scope.gestor;
    if (restringir) {
      const proprios = new Set((await caixas(filtro.documento.scope.secaoId, transaction)).map((c) => c.id));
      dados.filter((m) => !proprios.has(m.caixaId)).forEach((m) => { m.saldoAnterior = null; m.saldoPosterior = null; });
    }
    const favorecido = operacao.dados.beneficiario || operacao.dados.favorecido || operacao.favorecidoDespesa || operacao.dadosDocumento?.beneficiario
      || (operacao.dadosDocumento?.anonima ? 'Doador anônimo' : operacao.dadosDocumento?.doador);
    return { operacao, dados, cred, favorecido };
  });
}

async function recibo(filtro) {
  const { operacao, dados, cred, favorecido } = await dadosRecibo(filtro);
  const { id, tipo, numero, competencia, documento, responsavel, dataHora: instante, atividade, evento, descricao, finalidade } = operacao;
  const entradas = dados.filter((m) => m.natureza === 'ENTRADA').reduce((s, m) => s + m.valor, 0);
  const saidas = dados.filter((m) => m.natureza === 'SAIDA').reduce((s, m) => s + m.valor, 0);
  const totais = entradas && saidas && tipo !== 'TRANSFERENCIA_EFETIVAR'
    ? [['Entradas registradas', dinheiro(entradas)], ['Saídas registradas', dinheiro(saidas)]]
    : [['Valor movimentado no demonstrativo', dados.length ? dinheiro(saidas || entradas) : null]];
  return pdf(`Recibo_${numero ?? id}`, { titulo: titulos[tipo],
    campos: [['Nº do documento', numero ?? operacao.prestacaoId ?? operacao.prestacaoEventoId], ['Identificador da operação', id], ['Evento', evento], ['Atividade', atividade],
      ['Data de competência', dia(competencia)], ['Registrado em', horario(instante)], ['Responsável', responsavel],
      ['Doador ou favorecido', favorecido], ['Finalidade', finalidade || descricao], ['Comprovante', documento],
      ...totais],
    alerta: operacao.estornado ? 'Operação estornada. Este recibo preserva o registro original.'
      : tipo === 'DOACAO_CONFIRMAR' ? 'Comprovante de recebimento para controle interno do grupo.' : '',
    secoes: [tabelaMovimentos(dados), tabela('Créditos individuais atribuídos', ['Caixa de origem', 'Associado', 'Valor'],
      cred.map((r) => [r.caixa, r.nome, dinheiro(Number(r.valor))]))],
    assinaturas: true });
}

function selecionarCaixas(catalogo, scope, secaoId) {
  const id = secaoId ? idObrigatorio(secaoId, 'a seção') : null;
  const visiveis = catalogo.filter((c) => scope.financeiro || c.secaoId === scope.secaoId);
  const selecionados = id ? visiveis.filter((c) => c.secaoId === id) : visiveis;
  if (id && !selecionados.length) fail(404, 'Demonstrativo indisponível para esta seção.');
  return selecionados;
}

const criterios = {
  IGUALITARIO: 'Igualitário', PARTICIPANTES: 'Participantes', CONVIDADOS: 'Convidados',
  PARTICIPANTES_E_CONVIDADOS: 'Participantes e convidados', ASSOCIADOS_ATIVOS: 'Associados ativos',
  RECEITAS: 'Receitas atribuídas', PERCENTUAL: 'Percentual manual', VALOR: 'Valor manual', EXCLUSIVO: 'Exclusivo',
  CONTRIBUICAO: 'Contribuição efetiva', PESOS: 'Pesos personalizados',
};

async function contextoPrestacao(tipo, id, user, secaoId) {
  if (tipo === 'atividade') {
    const doc = await require('./prestacaoContasService').detalhar(id, user, { incluirGrupo: true });
    if (!doc.financeiroAtividade?.apuracao || !['ABERTA', 'APROVADA', 'ESTORNADA'].includes(doc.situacao)) {
      fail(404, 'Demonstrativo financeiro indisponível nesta situação.');
    }
    const financeiro = require('./prestacaoContasPolitica').podeRevisar(user);
    const catalogo = doc.financeiroAtividade.caixas;
    const selecionados = selecionarCaixas(catalogo, { financeiro, secaoId: user.sessaoId }, secaoId);
    return { doc, catalogo, selecionados, financeiro };
  }
  const service = require('./eventoContasService');
  const scope = service.acesso(user);
  const doc = await service.detalhar(scope, idObrigatorio(id, 'a prestação'));
  if (!doc.apuracao || !['ABERTA', 'APROVADA', 'ESTORNADA'].includes(doc.situacao)) fail(404, 'Demonstrativo indisponível nesta situação.');
  const { catalogoCaixas } = require('./eventoContasDados');
  const catalogo = scope.financeiro ? await catalogoCaixas() : doc.caixas;
  const selecionados = selecionarCaixas(catalogo, scope, secaoId);
  if (secaoId && !doc.apuracao.caixas.some((c) => selecionados.some((caixa) => caixa.id === c.id))) {
    fail(404, 'A seção não participa do evento.');
  }
  return { doc, catalogo, selecionados, financeiro: scope.financeiro };
}

async function relatorioPrestacao(tipo, id, user, secaoId, operacao) {
  const { doc, catalogo, selecionados, financeiro } = await contextoPrestacao(tipo, id, user, secaoId);
  const atividade = tipo === 'atividade';
  const caixaIds = selecionados.map((c) => c.id);
  if (operacao) return recibo({ operacao, prestacao: { doc, tipo, caixaIds, secaoId: secaoId || (!financeiro ? user.sessaoId : null) } });
  const caixaNome = (id) => catalogo.find((c) => c.id === id)?.nome || 'Caixa ' + id;
  const dados = await movimentos({ [tipo]: doc.id }, caixaIds);
  const apuracao = atividade ? doc.financeiroAtividade.apuracao : doc.apuracao;
  const resultado = apuracao.caixas.filter((r) => caixaIds.includes(atividade ? r.caixaId : r.id));
  const rateios = [['Receita', apuracao.receitas], ['Despesa', apuracao.despesas]].flatMap(([natureza, itens]) =>
    itens.flatMap((item) => item.rateio.filter((r) => caixaIds.includes(r.caixaId ?? r.id)).map((r) => {
      const linha = (natureza === 'Receita' ? doc.conteudo?.receitas : doc.conteudo?.despesas)?.find((l) => l.chave === item.chave);
      const op = doc.conteudo?.operacoes.find((o) => o.chave === (r.operacao ?? linha?.operacao));
      const regra = item.criterio ?? (linha?.caixaExclusivo || op?.caixas.length === 1 ? 'EXCLUSIVO'
        : linha?.rateio?.criterio ?? (natureza === 'Receita' ? op?.rateioReceitas?.criterio : op?.rateioDespesas?.criterio));
      return [natureza, item.descricao || linha?.descricao || item.chave, caixaNome(r.caixaId ?? r.id),
        criterios[regra] || 'Igualitário', r.base, percentual(r.percentual), dinheiro(r.valor ?? r.bruto)];
    })));
  const reembolsos = (atividade ? doc.financeiroAtividade.reembolsos : doc.reservas).filter((r) => caixaIds.includes(r.caixaId));
  const participantes = atividade ? doc.secoes.map((c) => [c.nome, c.ramo, c.organizadora ? 'Organizadora' : 'Participante',
    c.financeira ? 'Financeira' : 'Operacional', c.responsavel || (c.organizadora ? doc.responsavel : null)])
    : doc.conteudo.operacoes.flatMap((o) => o.caixas.map((c) =>
    [caixaNome(c.id), o.descricao, c.participantes, c.convidados]));
  const soma = (fn) => resultado.reduce((s, r) => s + fn(r), 0);
  const receitas = soma((r) => atividade ? r.receitas : r.bruto);
  const despesas = soma((r) => atividade ? r.despesas : r.despesas + r.compartilhadas);
  const aprovacoes = atividade ? doc.aprovacao && [['Aprovação', doc.aprovacao.usuario, horario(doc.aprovacao.data)]]
    : doc.historico.filter((r) => ['finalizar', 'aprovar', 'rejeitar', 'estornar'].includes(r.acao))
      .map((r) => [{ finalizar: 'Finalização', aprovar: 'Aprovação', rejeitar: 'Rejeição', estornar: 'Estorno' }[r.acao], r.usuario, horario(r.dataHora)]);
  return pdf(`Demonstrativo_${tipo}_${doc.id}${secaoId ? '_secao_' + secaoId : ''}`, {
    titulo: secaoId ? 'Demonstrativo financeiro da seção' : 'Demonstrativo financeiro da ' + (atividade ? 'atividade' : 'prestação de evento'),
    grupo: doc.aprovacao?.grupo,
    campos: [['Nº da prestação', doc.numero ?? doc.id], [atividade ? 'Atividade' : 'Evento', doc.atividade ?? doc.evento],
      ['Responsável', doc.responsavel ?? doc.autor], ['Data', dia(doc.data ?? doc.dataEvento)], ['Situação', doc.situacao],
      ['Seção', secaoId ? selecionados[0].nome : null], ['Receitas no demonstrativo', dinheiro(receitas)],
      ['Despesas no demonstrativo', dinheiro(despesas)], ['Resultado no demonstrativo', dinheiro(soma((r) => r.resultado))]],
    alerta: doc.situacao === 'ESTORNADA' ? 'Prestação estornada. A apuração original é exibida para conferência.'
      : doc.situacao === 'ABERTA' ? 'Prestação em análise. Valores sujeitos à aprovação.' : '',
    secoes: [
      tabela('Participação', atividade ? ['Seção', 'Ramo', 'Papel', 'Responsabilidade', 'Representante']
        : ['Caixa', 'Operação', 'Participantes', 'Convidados'], participantes),
      tabela('Resultado por caixa', ['Caixa', 'Receitas', 'Despesas', 'Resultado', 'Créditos'],
        resultado.map((r) => [caixaNome(r.caixaId ?? r.id), dinheiro(atividade ? r.receitas : r.bruto),
          dinheiro(atividade ? r.despesas : r.despesas + r.compartilhadas), dinheiro(r.resultado), dinheiro(r.paraCreditos ?? r.creditos)])),
      tabela('Composição dos rateios', ['Natureza', 'Lançamento', 'Caixa', 'Critério', 'Base', 'Parcela', 'Valor'], rateios),
      tabelaMovimentos(dados),
      tabela('Reembolsos', ['Despesa', 'Favorecido', 'Caixa', 'Devido', 'Pago registrado', 'Pendente'],
        reembolsos.map((r) => {
          const item = doc.conteudo?.despesas.find((d) => d.chave === r.despesa);
          return [item?.descricao || r.despesa, r.favorecido || item?.pagador, caixaNome(r.caixaId), dinheiro(r.devido), dinheiro(r.pago), dinheiro(r.pendente)];
        })),
      tabela('Aprovação e análise', ['Ação', 'Responsável', 'Data e hora'], aprovacoes),
      tabela('Manifestações', ['Seção', 'Decisão', 'Responsável', 'Data e hora', 'Justificativa'],
        doc.financeiroAtividade?.ciencias.map((r) => [doc.secoes.find((s) => s.id === r.secaoId)?.nome,
          ({ CIENTE: 'Ciência', CONCORDO: 'Concordância', CONTESTO: 'Contestação' })[r.decisao], r.usuario, horario(r.dataHora), r.motivo])),
    ],
  });
}

module.exports = { enviar, pdf, recibo, dadosRecibo, titulos, movimentos, relatorioPrestacao };
