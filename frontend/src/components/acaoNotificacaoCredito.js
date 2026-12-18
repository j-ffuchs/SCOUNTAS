export function acaoNotificacaoCredito(item) {
  if (item.tipo === 'AUTORIZACAO_ATIVIDADE') {
    const id = item.autorizacaoId;
    if (!Number.isInteger(id) || id < 1 || id > 2147483647) return null;
    return { rotulo: 'Consultar autorização', destino: `/atividades/autorizacoes?documento=${id}` };
  }
  if (item.tipo === 'CAIXA') {
    const id = item.documentoId;
    const inteiro = Number.isInteger(id) && id > 0 && id <= 2147483647;
    const uuid = typeof id === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
    if (item.origem === 'prestacao' && inteiro) return { rotulo: 'Consultar prestação de contas', destino: '/atividades/prestacoes',
      state: { consultarPrestacao: id } };
    if (item.origem === 'atividade' && inteiro) return { rotulo: 'Consultar atividade', destino: `/atividades?documento=${id}` };
    if (item.origem === 'evento' && inteiro) return { rotulo: 'Consultar prestação do evento', destino: `/caixas/prestacao-eventos?documento=${id}` };
    if (item.origem === 'doacao' && uuid) return { rotulo: 'Consultar doação', destino: `/caixas/doacoes?documento=${id}` };
    if (item.origem === 'extrato' && uuid && Number.isInteger(item.caixaId) && item.caixaId > 0) {
      return { rotulo: 'Consultar movimentação', destino: `/caixas/extrato?caixa=${item.caixaId}&operacao=${id}` };
    }
    return null;
  }
  if (item.tipo === 'CAIXA') {
    const id = item.documentoId;
    const inteiro = Number.isInteger(id) && id > 0 && id <= 2147483647;
    const uuid = typeof id === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
    if (item.origem === 'prestacao' && inteiro) return { rotulo: 'Consultar prestação de contas', destino: '/atividades/prestacoes',
      state: { consultarPrestacao: id } };
    if (item.origem === 'atividade' && inteiro) return { rotulo: 'Consultar atividade', destino: `/atividades?documento=${id}` };
    if (item.origem === 'evento' && inteiro) return { rotulo: 'Consultar prestação do evento', destino: `/caixas/prestacao-eventos?documento=${id}` };
    if (item.origem === 'doacao' && uuid) return { rotulo: 'Consultar doação', destino: `/caixas/doacoes?documento=${id}` };
    if (item.origem === 'extrato' && uuid && Number.isInteger(item.caixaId) && item.caixaId > 0) {
      return { rotulo: 'Consultar movimentação', destino: `/caixas/extrato?caixa=${item.caixaId}&operacao=${id}` };
    }
    return null;
  }
  if (item.tipo === 'SOLICITACAO_CAIXA') {
    const id = item.caixaSolicitacaoId;
    if (typeof id !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) return null;
    const tela = item.financeiro ? 'autorizacao' : 'solicitacoes';
    return { rotulo: 'Consultar solicitação de recursos', destino: `/caixas/${tela}?documento=${id}` };
  }
  if (item.tipo === 'PRESTACAO_CONTAS') {
    if (!Number.isInteger(item.prestacaoId) || item.prestacaoId <= 0 || item.prestacaoId > 2147483647) return null;
    return { rotulo: 'Consultar prestação de contas', destino: '/atividades/prestacoes', state: { consultarPrestacao: item.prestacaoId } };
  }
  const id = item.solicitacaoId;
  if (!['AUTORIZADA', 'REJEITADA', 'PAGA'].includes(item.situacao)
      || !Number.isInteger(id) || id <= 0 || id > 2147483647) return null;
  return { rotulo: 'Consultar solicitação', destino: '/solicitacoes', state: { consultarSolicitacao: id } };
}
