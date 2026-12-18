const { linhas } = require('./caixaDados');
const { isDeepStrictEqual } = require('node:util');
const { fail } = require('./httpError');

const TABELA = '"AUTORIZACAOATIVIDADEREVISAO"';
const campos = {
  descricao: 'Atividade', objetivo: 'Objetivo', secao: 'Seção responsável', chefe: 'Chefe responsável',
  municipio: 'Município', emSede: 'Atividade em sede', local: 'Local', endereco: 'Endereço', referencia: 'Referência',
  dataInicio: 'Data inicial', dataFim: 'Data final', horaInicio: 'Horário de início', horaFim: 'Horário de retorno',
  horarioDescritivo: 'Horário descritivo', transporte: 'Transporte', observacoes: 'Observações',
  observacoesSecao: 'Observações da seção', descricaoParticipantes: 'Descrição dos participantes',
  somenteAdultos: 'Somente adultos', emergenciaNome: 'Contato de emergência', emergenciaTelefone: 'Telefone de emergência',
};

async function arquivar(doc, membros, arquivos, devolucao, transaction) {
  const retrato = {
    situacao: doc.situacao, etapa: doc.etapa_fluxo, parecer: doc.parecer, atividadeId: doc.atividade_id,
    dados: doc.dados, secoes: doc.secoes, membros, finalizadaEm: doc.finalizada_em, finalizadorId: doc.finalizador_id,
    revisaoDados: doc.revisao_dados, signatarios: arquivos.signatarios,
    documentos: arquivos.versoesDocumentais.filter((p) => p.revisaoAutorizacao === doc.revisao).map((p) => p.id),
  };
  await linhas(`INSERT INTO ${TABELA} (autorizacao_id, revisao, retrato, devolucao)
    VALUES ($id, $revisao, $retrato, $devolucao)`, {
    id: doc.id, revisao: doc.revisao, retrato: JSON.stringify(retrato), devolucao: JSON.stringify(devolucao),
  }, transaction);
}

async function consultar(doc, transaction) {
  return linhas(`SELECT revisao, retrato, devolucao, reenvio FROM ${TABELA}
    WHERE autorizacao_id = $id ORDER BY revisao DESC`, { id: doc.id }, transaction);
}

async function registrarReenvio(doc, reenvio, transaction) {
  const [registro] = await linhas(`UPDATE ${TABELA} SET reenvio = $reenvio
    WHERE autorizacao_id = $id AND revisao = $anterior AND reenvio IS NULL RETURNING revisao`, {
    id: doc.id, anterior: doc.revisao - 1, reenvio: JSON.stringify(reenvio),
  }, transaction);
  if (!registro) fail(409, 'A devolução desta revisão mudou. Recarregue a autorização.');
}

async function descricaoDoReenvio(doc, transaction) {
  const [registro] = await linhas(`SELECT reenvio->>'descricao' AS descricao FROM ${TABELA}
    WHERE autorizacao_id = $id AND revisao = $anterior`, { id: doc.id, anterior: doc.revisao - 1 }, transaction);
  return registro?.descricao;
}

function valorExibido(valor) {
  if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não';
  if (valor?.nome) return `${valor.nome}/${valor.uf}`;
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor.split('-').reverse().join('/');
  return valor || 'Não informado';
}

function comparar(anterior, atual) {
  const alteracoes = Object.entries(campos).flatMap(([chave, informacao]) => {
    const antes = valorExibido(anterior.dados[chave]);
    const depois = valorExibido(atual.dados[chave]);
    return isDeepStrictEqual(antes, depois) ? [] : [{ informacao, antes, depois }];
  });
  const colecoes = [
    ['Participantes', anterior.membros.filter((m) => m.tipo === 'PARTICIPANTE'),
      atual.membros.filter((m) => m.tipo === 'PARTICIPANTE'), (m) => [m.secaoId]],
    ['Chefes assistentes', anterior.membros.filter((m) => m.tipo === 'ASSISTENTE'),
      atual.membros.filter((m) => m.tipo === 'ASSISTENTE'), (m) => [m.nome, m.nomeUsual, m.funcao, m.secaoId],
      (m) => [m.nomeUsual || m.nome, m.funcao].filter(Boolean).join(' · ')],
    ['Seções participantes', anterior.secoes, atual.secoes,
      (s) => [s.nome, s.ramo, s.responsavelId, s.somenteAdultos, [...(s.participantes || [])].sort()],
      (s) => [s.nome, s.ramo, s.responsavel, s.somenteAdultos ? 'Somente adultos' : `${s.participantes?.length || 0} jovens`]
        .filter(Boolean).join(' · ')],
  ];
  for (const [informacao, anteriores, atuais, compararRegistro, rotulo] of colecoes) {
    const porId = new Map(atuais.map((item) => [item.id, item]));
    const idsAnteriores = new Set(anteriores.map((item) => item.id));
    const incluidos = atuais.filter((item) => !idsAnteriores.has(item.id));
    const removidos = anteriores.filter((item) => !porId.has(item.id));
    const modificados = anteriores.filter((item) => porId.has(item.id)
      && !isDeepStrictEqual(compararRegistro(item), compararRegistro(porId.get(item.id))));
    if (!incluidos.length && !removidos.length && !modificados.length) continue;
    const mudancas = [
      ['Inclusões', incluidos, rotulo], ['Remoções', removidos, rotulo],
      ['Alterações', modificados, rotulo && ((item) => `${rotulo(item)} → ${rotulo(porId.get(item.id))}`)],
    ].filter(([, itens]) => itens.length).map(([tipo, itens, descrever]) => `${tipo} (${itens.length})${descrever
      ? ` — ${itens.map(descrever).join('\n')}` : ''}`).join('\n');
    alteracoes.push({ informacao, antes: `${anteriores.length}`, depois: `${atuais.length}`, mudancas });
  }
  return alteracoes.map((item, id) => ({ id, ...item }));
}

module.exports = { arquivar, consultar, registrarReenvio, descricaoDoReenvio, comparar };
