const LIMITE_ARQUIVO = 1024 * 1024;
const objeto = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function inscricaoNormalizada(value) {
  const text = typeof value === 'string' ? value : Number.isSafeInteger(value) && value > 0 ? String(value) : '';
  return text.split('/', 1)[0].replace(/\s/g, '');
}

function inscricaoValida(inscricao) {
  return /^\d{1,40}$/.test(inscricao);
}

function lerArquivo(body) {
  const arquivo = typeof body?.arquivo === 'string' ? body.arquivo.trim().split(/[\\/]/).pop() : '';
  const conteudo = body?.conteudo;
  if (!arquivo || arquivo.length > 255 || arquivo.includes('\0')) {
    return { arquivo: null, erro: 'Selecione um arquivo com extensão .json e nome válido.' };
  }
  if (!/\.json$/i.test(arquivo)) {
    return { arquivo, erro: 'Selecione um arquivo com extensão .json.' };
  }
  if (typeof conteudo !== 'string' || Buffer.byteLength(conteudo, 'utf8') > LIMITE_ARQUIVO) {
    return { arquivo, erro: 'Envie um arquivo JSON de até 1 MB.' };
  }
  if (!conteudo.replace(/^\uFEFF/, '').trim()) {
    return { arquivo, erro: 'O arquivo está vazio. Selecione uma exportação válida antes de confirmar.' };
  }

  let dados;
  try {
    dados = JSON.parse(conteudo.replace(/^\uFEFF/, ''));
  } catch {
    return { arquivo, erro: 'O arquivo não contém JSON válido. Corrija o arquivo e gere outra prévia.' };
  }
  if (!Array.isArray(dados) && !objeto(dados)) {
    return { arquivo, erro: 'O JSON deve conter um objeto ou um array de objetos.' };
  }

  const selecao = body.sessoesPorRamo ?? {};
  if (!objeto(selecao) || Object.entries(selecao).some(([ramo, sessao]) =>
    !/^[1-9]\d*$/.test(ramo) || !Number.isSafeInteger(sessao) || sessao <= 0)) {
    return { arquivo, erro: 'A seleção de seções por ramo é inválida.' };
  }

  const { ramoId, situacao } = body;
  if (!Number.isSafeInteger(ramoId) || ramoId <= 0) {
    return { arquivo, erro: 'Selecione o ramo da importação.' };
  }
  if (situacao !== 'ATIVOS' && situacao !== 'INATIVOS') {
    return { arquivo, erro: 'Selecione a situação dos associados: Ativos ou Inativos.' };
  }

  return { arquivo, conteudo, registros: Array.isArray(dados) ? dados : [dados], selecao, ramoId, situacao };
}

function textoDaLinha(value, campo, minimo, limite, erros) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < minimo || text.length > limite || text.includes('\0')) {
    erros.push(`${campo} deve ser um texto com ${minimo} a ${limite} caracteres.`);
    return '';
  }
  return text;
}

function agruparPor(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return groups;
}

function planejarImportacao({ registros, selecao, ramoId, situacao }, { associados, ramos, categorias, sessoes }) {
  const ativo = situacao === 'ATIVOS';
  const ramoPorNome = new Map(ramos.map((row) => [row.RAM_NOME, row]));
  const ramoPorId = new Map(ramos.map((row) => [row.ID_RAMO, row.RAM_NOME]));
  const ramoSelecionado = ramoPorId.get(ramoId);
  const categoriaPorNome = new Map(categorias.map((row) => [row.CAT_NOME, row]));
  const categoriaPorId = new Map(categorias.map((row) => [row.ID_CATEGORIA, row.CAT_NOME]));
  const sessaoPorId = new Map(sessoes.map((row) => [row.ID_SESSAO, row]));
  const sessoesAtivasPorRamo = agruparPor(sessoes.filter((row) => row.SES_ATIVO), (row) => row.SES_FK_RAMO);
  const existentes = agruparPor(associados, (row) => inscricaoNormalizada(row.ASS_INSCRICAO_UEB));
  const linhas = registros.map((row, index) => ({
    row, indice: index + 1, inscricao: inscricaoNormalizada(row?.ASS_INSCRICAO_UEB),
  }));
  const presentes = agruparPor(linhas.filter(({ inscricao }) => inscricaoValida(inscricao)), ({ inscricao }) => inscricao);
  const relatorio = {
    totais: { lidos: linhas.length, criados: 0, atualizados: 0, inativados: 0, ignorados: 0, erros: 0 },
    ramo: ramoSelecionado ?? null,
    situacao,
    criados: [], atualizados: [], inativados: [], ignorados: [], erros: [],
  };
  const opcoes = new Map();
  const criar = [];
  const atualizar = [];
  let validos = 0;

  for (const { row, indice, inscricao } of linhas) {
    const erros = [];
    if (!ramoSelecionado) erros.push('O ramo selecionado não está cadastrado.');
    if (!objeto(row)) erros.push('O registro deve ser um objeto.');
    if (!inscricaoValida(inscricao)) erros.push('Inscrição UEB inválida ou reservada.');
    if (presentes.get(inscricao)?.length > 1) erros.push('Inscrição UEB duplicada no arquivo.');
    const candidatos = existentes.get(inscricao) || [];
    if (candidatos.length > 1) erros.push('A inscrição corresponde a mais de um associado no cadastro.');

    const nome = textoDaLinha(row?.ASS_NOME, 'ASS_NOME', 2, 120, erros);
    const ramoInformado = textoDaLinha(row?.RAM_NOME, 'RAM_NOME', 1, 80, erros);
    const ramoNome = ramoInformado === 'Não se aplica' ? ramoSelecionado : ramoInformado;
    const funcao = typeof row?.ASS_FK_CATEGORIA === 'string' ? row.ASS_FK_CATEGORIA.trim() : '';
    let categoriaMapeada = funcao;
    if (funcao === 'Não se aplica') categoriaMapeada = 'Beneficiário';
    else if (!funcao.includes('\0') && /\bdiretor\b/i.test(funcao)) categoriaMapeada = 'Dirigente';
    const categoriaNome = textoDaLinha(categoriaMapeada, 'ASS_FK_CATEGORIA', 1, 40, erros);
    const ramo = ramoPorNome.get(ramoNome);
    const categoria = categoriaPorNome.get(categoriaNome);
    if (ramoNome && !ramo) erros.push(`Ramo "${ramoNome}" não cadastrado.`);
    if (ramo && ramoSelecionado && ramo.ID_RAMO !== ramoId) {
      erros.push(`O ramo "${ramoNome}" do registro é diferente do ramo selecionado "${ramoSelecionado}".`);
    }
    if (categoriaNome && !categoria) erros.push(`Categoria "${categoriaNome}" não cadastrada.`);

    const atual = candidatos[0];
    const sessaoAtual = sessaoPorId.get(atual?.ASS_FK_SESSAO);
    let sessaoId;
    if (!erros.length) {
      const ramoId = ramo.ID_RAMO;
      if (sessaoAtual?.SES_FK_RAMO === ramoId) {
        sessaoId = sessaoAtual.ID_SESSAO;
      } else {
        const destinos = sessoesAtivasPorRamo.get(ramoId) || [];
        const escolhida = selecao[ramoId];
        if (destinos.length > 1) {
          opcoes.set(ramoId, {
            ramoId, ramoNome, sessoes: destinos.map((s) => ({ id: s.ID_SESSAO, nome: s.SES_NOME })),
          });
        }
        if (escolhida !== undefined && !destinos.some((s) => s.ID_SESSAO === escolhida)) {
          erros.push(`A seção selecionada não está ativa no ramo "${ramoNome}".`);
        } else if (destinos.length === 1) {
          sessaoId = destinos[0].ID_SESSAO;
        } else if (escolhida !== undefined) {
          sessaoId = escolhida;
        } else if (destinos.length > 1) {
          erros.push(`Escolha uma seção de destino para o ramo "${ramoNome}".`);
        } else {
          erros.push(`O ramo "${ramoNome}" não tem seção ativa para receber o associado.`);
        }
      }
    }

    const item = { indice, inscricao: inscricaoValida(inscricao) ? inscricao : null, nome: nome || null };
    if (erros.length) {
      relatorio.erros.push({ ...item, motivo: erros.join(' ') });
      continue;
    }

    validos += 1;
    const dados = {
      ASS_NOME: nome, ASS_FK_SESSAO: sessaoId, ASS_FK_CATEGORIA: categoria.ID_CATEGORIA, ASS_ATIVO: ativo,
    };
    const sessaoNome = sessaoPorId.get(sessaoId).SES_NOME;
    if (!atual) {
      criar.push({ ...dados, ASS_INSCRICAO_UEB: inscricao, ASS_RECEBE_CREDITO: categoriaNome === 'Beneficiário' });
      relatorio.criados.push({ ...item, ramo: ramoNome, sessao: sessaoNome, categoria: categoriaNome });
      continue;
    }

    const mudancas = [];
    if (atual.ASS_NOME !== nome) mudancas.push({ campo: 'Nome', anterior: atual.ASS_NOME, novo: nome });
    if (sessaoAtual?.SES_FK_RAMO !== ramo.ID_RAMO) {
      mudancas.push({ campo: 'Ramo', anterior: ramoPorId.get(sessaoAtual?.SES_FK_RAMO) ?? null, novo: ramoNome });
      mudancas.push({ campo: 'Seção', anterior: sessaoAtual?.SES_NOME ?? null, novo: sessaoNome });
    }
    if (atual.ASS_FK_CATEGORIA !== categoria.ID_CATEGORIA) {
      mudancas.push({ campo: 'Categoria', anterior: categoriaPorId.get(atual.ASS_FK_CATEGORIA) ?? null, novo: categoriaNome });
    }
    if (atual.ASS_ATIVO !== ativo) {
      mudancas.push({ campo: 'Situação', anterior: ativo ? 'Inativo' : 'Ativo', novo: ativo ? 'Ativo' : 'Inativo' });
    }

    if (mudancas.length) {
      atualizar.push({ id: atual.ID_ASSOCIADO, dados });
      relatorio.atualizados.push({ ...item, mudancas });
    } else {
      relatorio.ignorados.push({ ...item, motivo: 'Cadastro já está atualizado.' });
    }
  }

  const ativos = ativo && ramoSelecionado
    ? associados.filter((row) => row.ASS_ATIVO && sessaoPorId.get(row.ASS_FK_SESSAO)?.SES_FK_RAMO === ramoId)
    : [];
  const ausentes = ativos.filter((row) => !presentes.has(inscricaoNormalizada(row.ASS_INSCRICAO_UEB)));
  const inativar = ausentes.map((row) => row.ID_ASSOCIADO);
  relatorio.inativados = ausentes.map((row) => ({
    inscricao: inscricaoNormalizada(row.ASS_INSCRICAO_UEB), nome: row.ASS_NOME,
  }));
  relatorio.totais = {
    lidos: linhas.length, criados: criar.length, atualizados: atualizar.length, inativados: inativar.length,
    ignorados: relatorio.ignorados.length, erros: relatorio.erros.length,
  };

  const motivosConfirmacao = [];
  if (inativar.length && validos * 2 < ativos.length) {
    motivosConfirmacao.push('Os registros válidos são menos de 50% dos associados ativos do ramo.');
  }
  if (inativar.length && inativar.length === ativos.length) {
    motivosConfirmacao.push('Todos os associados ativos do ramo estão ausentes neste arquivo.');
  }
  if (inativar.length && linhas.some(({ inscricao }) => !inscricaoValida(inscricao))) {
    motivosConfirmacao.push('Há registros sem inscrição UEB utilizável para verificar a presença.');
  }
  let bloqueio = null;
  if (!ramoSelecionado) bloqueio = 'O ramo selecionado não está cadastrado.';
  else if (!linhas.length) bloqueio = 'O arquivo não tem registros. Selecione uma exportação válida antes de confirmar.';
  else if (!validos) bloqueio = 'Nenhum registro válido. Resolva os erros e gere uma nova prévia antes de confirmar.';

  return {
    criar, atualizar, inativar,
    previa: { relatorio, sessoesPorRamo: [...opcoes.values()], inativacao: { ativos: ativos.length, motivosConfirmacao }, bloqueio },
  };
}

module.exports = { lerArquivo, planejarImportacao };
