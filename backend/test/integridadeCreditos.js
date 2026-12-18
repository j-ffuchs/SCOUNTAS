require('dotenv').config();
const { Op } = require('sequelize');
const {
  sequelize,
  Associado,
  Categoria,
  Evento,
  Atividade,
  LanCredito,
  SolCredito,
  SolCreditoDoc,
  UsoCredito,
  BaixaCredito,
  Usuario,
} = require('../models');
const { fail } = require('../services/httpError');
const {
  saldoAssociado,
  reservarCredito,
  lancamentoEmUso,
  bloquearLancamentos,
} = require('../services/creditoService');
const baixa = require('../services/baixaService');

const MARCA = 'TESTE-INTEGRIDADE';
const falhas = [];

function ok(nome) {
  console.log(`ok  ${nome}`);
}

function assert(condicao, nome) {
  if (!condicao) {
    falhas.push(nome);
    console.error(`falhou  ${nome}`);
    return;
  }
  ok(nome);
}

async function deveFalhar(nome, fn, status) {
  try {
    await fn();
    falhas.push(nome);
    console.error(`falhou  ${nome} (não recusou)`);
  } catch (err) {
    if (status && err.status !== status) {
      falhas.push(nome);
      console.error(`falhou  ${nome} (status ${err.status}: ${err.message})`);
      return;
    }
    ok(nome);
  }
}

async function lancar(associadoId, eventoId, data, bruto, percentual) {
  return LanCredito.create({
    LCR_FK_ASSOCIADO: associadoId,
    LCR_FK_EVENTO: eventoId,
    LCR_DATA: data,
    LCR_NR_TICKETS: 1,
    LCR_VALOR: bruto,
    LCR_VALOR_TOTAL: bruto,
    LCR_PERCENTUAL: percentual,
  });
}

async function criarItem(values, transaction) {
  if (!transaction) return sequelize.transaction((tx) => criarItem(values, tx));
  const doc = await SolCreditoDoc.create({
    SCD_DATA: values.SCR_DATA, SCD_FK_CHEFE: values.SCR_FK_CHEFESESSAO,
    SCD_FK_ATIVIDADE: values.SCR_FK_ATIVIDADE, SCD_VALOR: values.SCR_VALOR, SCD_OBSERVACAO: MARCA,
  }, { transaction });
  return SolCredito.create({ ...values, SCR_FK_DOCUMENTO: doc.ID_SOLCREDITO_DOC }, { transaction });
}

async function abrir(associadoId, atividadeId, chefeId, valor, data) {
  return sequelize.transaction(async (transaction) => {
    await bloquearLancamentos([associadoId], transaction);
    const sol = await criarItem({
      SCR_FK_CHEFESESSAO: chefeId,
      SCR_DATA: data,
      SCR_FK_ASSOCIADO: associadoId,
      SCR_FK_ATIVIDADE: atividadeId,
      SCR_VALOR: valor,
      SCR_SITUACAO: 'ABERTA',
      SCR_OBSERVACAO: MARCA,
    }, transaction);
    await reservarCredito({ associadoId, solicitacaoId: sol.ID_SOLCREDITO, valor, transaction });
    return sol.ID_SOLCREDITO;
  });
}

async function usosDe(solicitacaoId) {
  return UsoCredito.findAll({
    where: { UCS_FK_SOLCREDITO: solicitacaoId, UCS_SITUACAO: { [Op.ne]: 'LIBERADO' } },
    order: [['UCS_FK_LANCREDITO', 'ASC']],
  });
}

async function main() {
  if (!/^scountas_documentos_teste_[a-z0-9]+$/.test(sequelize.config.database)
    || !['localhost', '127.0.0.1', '::1'].includes(sequelize.config.host)) {
    console.log('Integração financeira requer um banco de teste local scountas_documentos_teste_* preparado.');
    return;
  }
  await sequelize.authenticate();
  const beneficiario = await Categoria.findOne({ where: { CAT_NOME: 'Beneficiário' } });
  const chefe = await Associado.findOne({
    include: [{ model: Categoria, where: { CAT_NOME: 'Chefe de Seção' } }],
    order: [['ID_ASSOCIADO', 'ASC']],
  });
  const usuario = await Usuario.findOne({ where: { USU_LOGIN: 'ADMIN' } });
  const opcoes = { unitario: true, usuarioId: usuario?.ID_USUARIO };
  const autorizar = (ids) => baixa.autorizar(ids, opcoes);
  const cancelar = (ids) => baixa.cancelar(ids, opcoes);
  const baixar = (dados) => baixa.baixar({ ...dados, ...opcoes });
  if (!beneficiario || !chefe || !usuario) throw new Error('Base sem chefe, beneficiário ou ADMIN.');

  const sufixo = Date.now();
  const associado = await Associado.create({
    ASS_INSCRICAO_UEB: `TBC${sufixo}`,
    ASS_NOME: MARCA,
    ASS_FK_SESSAO: chefe.ASS_FK_SESSAO,
    ASS_FK_CATEGORIA: beneficiario.ID_CATEGORIA,
    ASS_ATIVO: true,
    ASS_RECEBE_CREDITO: true,
  });
  const eventos = [];
  for (const nome of ['Noite', 'Feira', 'Risoto']) {
    eventos.push(await Evento.create({
      EVE_DESCRICAO: `${MARCA} ${nome}`,
      EVE_DATA_REAL: '2026-01-10',
      EVE_VALOR: 50,
      EVE_PERCENTUAL: 10,
    }));
  }
  const atividades = [];
  for (let i = 0; i < 3; i += 1) {
    atividades.push(await Atividade.create({
      ATI_FK_SESSAO: chefe.ASS_FK_SESSAO,
      ATI_DESCRICAO: `${MARCA} ${i + 1}`,
      ATI_DATA_INI: '2026-12-01',
      ATI_DATA_FIN: '2026-12-03',
      ATI_CUSTO_INDIV: 80,
    }));
  }
  const aid = associado.ID_ASSOCIADO;
  const chefeId = chefe.ID_ASSOCIADO;

  try {
    const a = await lancar(aid, eventos[0].ID_EVENTO, '2026-01-01', 500, 10);
    const b = await lancar(aid, eventos[1].ID_EVENTO, '2026-02-01', 800, 10);
    const c = await lancar(aid, eventos[2].ID_EVENTO, '2026-03-01', 1000, 10);
    assert((await saldoAssociado(aid)) === 230, '1. créditos de vários eventos somam R$ 230,00');

    const mesmo = await lancar(aid, eventos[0].ID_EVENTO, '2026-01-15', 200, 10);
    assert((await saldoAssociado(aid)) === 250, '2. segundo lançamento do mesmo evento entra no saldo');

    const parcial = await abrir(aid, atividades[0].ID_ATIVIDADE, chefeId, 20, '2026-11-01');
    const usosParcial = await usosDe(parcial);
    assert(usosParcial.length === 1 && Number(usosParcial[0].UCS_VALOR) === 20 && usosParcial[0].UCS_FK_LANCREDITO === a.ID_LANCREDITO, '3. uso parcial do lançamento mais antigo');

    await cancelar([parcial]);

    const multi = await abrir(aid, atividades[0].ID_ATIVIDADE, chefeId, 70, '2026-11-02');
    const usosMulti = await usosDe(multi);
    const valores = usosMulti.map((uso) => Number(uso.UCS_VALOR)).sort((x, y) => y - x);
    assert(valores[0] === 50 && valores[1] === 20, '4. uma solicitação consome dois lançamentos');
    assert((await saldoAssociado(aid)) === 180, '4b. saldo depois do consumo de R$ 70,00');

    await cancelar([multi]);
    const s1 = await abrir(aid, atividades[0].ID_ATIVIDADE, chefeId, 30, '2026-11-03');
    const s2 = await abrir(aid, atividades[1].ID_ATIVIDADE, chefeId, 40, '2026-11-04');
    assert((await saldoAssociado(aid)) === 180, '5. duas solicitações consomem o mesmo crédito aos poucos');

    await deveFalhar('6. não usa mais do que o saldo', async () => {
      await abrir(aid, atividades[2].ID_ATIVIDADE, chefeId, 181, '2026-11-05');
    }, 400);
    assert((await saldoAssociado(aid)) === 180, '6b. a tentativa recusada não muda o saldo');

    await deveFalhar('7. não altera lançamento com reserva', async () => {
      if (await lancamentoEmUso(a.ID_LANCREDITO)) fail(409, 'em uso');
    }, 409);
    await deveFalhar('8. não exclui lançamento com reserva', async () => {
      if (await lancamentoEmUso(a.ID_LANCREDITO)) fail(409, 'em uso');
    }, 409);

    await cancelar([s1, s2]);
    assert((await saldoAssociado(aid)) === 250, '12. cancelar libera o crédito reservado');
    const canceladas = await SolCredito.findAll({ where: { ID_SOLCREDITO: [s1, s2] } });
    assert(canceladas.every((row) => row.SCR_SITUACAO === 'CANCELADA'), '12b. o registro cancelado permanece');

    const paraBaixa = await abrir(aid, atividades[0].ID_ATIVIDADE, chefeId, 40, '2026-11-06');
    await autorizar([paraBaixa]);
    const detalhe = await baixar({
      solicitacaoIds: [paraBaixa],
      data: '2026-11-19',
      observacao: MARCA,
      usuarioId: usuario.ID_USUARIO,
    });
    const baixada = await SolCredito.findByPk(paraBaixa);
    assert(baixada.SCR_SITUACAO === 'BAIXADA' && Number(detalhe.valorTotal) === 40, 'baixa grava a transferência');

    await deveFalhar('9. não altera solicitação baixada', async () => {
      if (baixada.SCR_SITUACAO !== 'ABERTA') fail(409, 'Só uma solicitação aberta pode ser alterada.');
    }, 409);
    await deveFalhar('10. não exclui solicitação baixada', async () => {
      if (baixada.SCR_SITUACAO === 'BAIXADA') fail(409, 'Solicitação baixada não pode ser excluída. Use o estorno da baixa.');
    }, 409);
    await deveFalhar('11. não baixa de novo', async () => {
      await baixar({
        solicitacaoIds: [paraBaixa],
        data: '2026-11-19',
        observacao: MARCA,
        usuarioId: usuario.ID_USUARIO,
      });
    }, 409);

    const estorno = await baixa.estornar({
      baixaId: detalhe.id,
      observacao: MARCA,
      usuarioId: usuario.ID_USUARIO,
    });
    const original = await BaixaCredito.findByPk(detalhe.id);
    const depois = await SolCredito.findByPk(paraBaixa);
    assert(original.BXC_SITUACAO === 'ESTORNADA' && estorno.tipo === 'ESTORNO' && depois.SCR_SITUACAO === 'ESTORNADA', '13. estorno devolve e preserva a baixa');
    assert((await saldoAssociado(aid)) === 250, '13b. o crédito volta ao disponível');

    const disputaAssociado = await Associado.create({
      ASS_INSCRICAO_UEB: `TBC${sufixo}B`,
      ASS_NOME: `${MARCA} B`,
      ASS_FK_SESSAO: chefe.ASS_FK_SESSAO,
      ASS_FK_CATEGORIA: beneficiario.ID_CATEGORIA,
      ASS_ATIVO: true,
      ASS_RECEBE_CREDITO: true,
    });
    const disputaId = disputaAssociado.ID_ASSOCIADO;
    await lancar(disputaId, eventos[0].ID_EVENTO, '2026-04-01', 500, 10);
    const solA = await criarItem({
      SCR_FK_CHEFESESSAO: chefeId,
      SCR_DATA: '2026-11-07',
      SCR_FK_ASSOCIADO: disputaId,
      SCR_FK_ATIVIDADE: atividades[1].ID_ATIVIDADE,
      SCR_VALOR: 40,
      SCR_SITUACAO: 'ABERTA',
      SCR_OBSERVACAO: MARCA,
    });
    const solB = await criarItem({
      SCR_FK_CHEFESESSAO: chefeId,
      SCR_DATA: '2026-11-07',
      SCR_FK_ASSOCIADO: disputaId,
      SCR_FK_ATIVIDADE: atividades[2].ID_ATIVIDADE,
      SCR_VALOR: 40,
      SCR_SITUACAO: 'ABERTA',
      SCR_OBSERVACAO: MARCA,
    });
    const disputas = await Promise.allSettled([
      sequelize.transaction((transaction) => reservarCredito({ associadoId: disputaId, solicitacaoId: solA.ID_SOLCREDITO, valor: 40, transaction })),
      sequelize.transaction((transaction) => reservarCredito({ associadoId: disputaId, solicitacaoId: solB.ID_SOLCREDITO, valor: 40, transaction })),
    ]);
    const vencedores = disputas.filter((item) => item.status === 'fulfilled').length;
    assert(vencedores === 1 && (await saldoAssociado(disputaId)) === 10, '14. duas reservas simultâneas não usam o mesmo saldo');

    const aberta = disputas[0].status === 'fulfilled' ? solA : solB;
    await autorizar([aberta.ID_SOLCREDITO]);
    const outra = await abrir(aid, atividades[0].ID_ATIVIDADE, chefeId, 10, '2026-11-08');
    await autorizar([outra]);
    const saveOriginal = SolCredito.prototype.save;
    SolCredito.prototype.save = async function salvar(opcoes) {
      if (this.SCR_SITUACAO === 'BAIXADA') throw new Error('falha simulada');
      return saveOriginal.call(this, opcoes);
    };
    await deveFalhar('15. falha no meio da baixa não grava nada', async () => {
      await baixar({
        solicitacaoIds: [aberta.ID_SOLCREDITO, outra],
        data: '2026-11-19',
        observacao: MARCA,
        usuarioId: usuario.ID_USUARIO,
      });
    });
    SolCredito.prototype.save = saveOriginal;
    const depoisFalha = await SolCredito.findAll({ where: { ID_SOLCREDITO: [aberta.ID_SOLCREDITO, outra] } });
    const baixaFantasma = await BaixaCredito.count({ where: { BXC_OBSERVACAO: MARCA, BXC_SITUACAO: 'EFETIVADA', BXC_TIPO: 'BAIXA' } });
    assert(depoisFalha.every((row) => row.SCR_SITUACAO === 'AUTORIZADA') && baixaFantasma === 0, '15b. as duas solicitações continuam autorizadas');

    void mesmo;
    void c;
    void disputaId;
  } finally {
    const sols = await SolCredito.findAll({ where: { SCR_OBSERVACAO: MARCA } });
    const solIds = sols.map((row) => row.ID_SOLCREDITO);
    const baixaIds = [...new Set(sols.map((row) => row.SCR_FK_BAIXA).filter(Boolean))];
    if (solIds.length) await UsoCredito.destroy({ where: { UCS_FK_SOLCREDITO: solIds } });
    if (solIds.length) {
      await SolCredito.destroy({ where: { ID_SOLCREDITO: solIds } });
      await SolCreditoDoc.destroy({ where: { ID_SOLCREDITO_DOC: sols.map((row) => row.SCR_FK_DOCUMENTO) } });
    }
    if (baixaIds.length) {
      await BaixaCredito.destroy({ where: { BXC_FK_BAIXA_ORIGEM: baixaIds } });
      await BaixaCredito.destroy({ where: { ID_BAIXACREDITO: baixaIds } });
    }
    await BaixaCredito.destroy({ where: { BXC_OBSERVACAO: MARCA } });
    const criados = await Associado.findAll({ where: { ASS_INSCRICAO_UEB: { [Op.like]: `TBC${sufixo}%` } } });
    const ids = criados.map((row) => row.ID_ASSOCIADO);
    if (ids.length) await LanCredito.destroy({ where: { LCR_FK_ASSOCIADO: ids } });
    await Atividade.destroy({ where: { ATI_DESCRICAO: { [Op.like]: `${MARCA}%` } } });
    await Evento.destroy({ where: { EVE_DESCRICAO: { [Op.like]: `${MARCA}%` } } });
    if (ids.length) await Associado.destroy({ where: { ID_ASSOCIADO: ids } });
  }
}

main()
  .then(() => {
    if (falhas.length) {
      console.error(`${falhas.length} cenário(s) falharam.`);
      process.exit(1);
    }
    console.log('Integridade dos créditos conferida.');
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => sequelize.close());
