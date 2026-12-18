import InfoBadge, { gridBadge } from '../ui/InfoBadge';

const motivoParecer = {
  PENDENTE: 'A diretoria registra o parecer após receber a solicitação.',
  SEM_REGISTRO: 'Esta autorização está sem parecer administrativo registrado.',
};

const decisaoExibida = (decisao, situacao) =>
  decisao ?? (['RASCUNHO', 'DEVOLVIDA', 'DEVOLVIDA_PARA_AJUSTES', 'AGUARDANDO_PARECER'].includes(situacao) ? 'PENDENTE' : 'SEM_REGISTRO');

export function pendenciaDocumental(situacao, decisao, temAssinado) {
  if (situacao === 'AGUARDANDO_ASSINATURAS' || situacao === 'EM_ASSINATURA') {
    return temAssinado ? 'Aguardando a conferência das assinaturas no PDF vigente.' : 'Aguardando o envio do PDF assinado.';
  }
  if (situacao === 'ASSINATURAS_CONCLUIDAS' && decisao !== 'INDEFERIDA') {
    return 'Aguardando a autorização final da Presidência ou do ADMIN.';
  }
  return undefined;
}

export function ParecerAutorizacao({ decisao, situacao }) {
  const valor = decisaoExibida(decisao, situacao);
  return <InfoBadge context="parecerAutorizacao" value={valor} title={motivoParecer[valor]} />;
}

export function SituacaoAutorizacao({ situacao, decisao, temAssinado }) {
  return <InfoBadge context="autorizacaoAtividade" value={situacao}
    title={pendenciaDocumental(situacao, decisao, temAssinado)} />;
}

export const colunaParecer = {
  id: 'decisao', header: 'Parecer administrativo', minWidth: 166,
  accessor: (row) => decisaoExibida(row.decisao, row.situacao),
  ...gridBadge('parecerAutorizacao'),
  format: (_, row) => <ParecerAutorizacao decisao={row.decisao} situacao={row.situacao} />,
};

export const colunaSituacao = {
  id: 'situacao', accessor: (row) => row.fluxoSequencial ? row.situacaoWorkflow : row.situacao, header: 'Situação',
  ...gridBadge('autorizacaoAtividade'),
  format: (situacao, row) => <SituacaoAutorizacao situacao={situacao} decisao={row.decisao} temAssinado={row.temAssinado} />,
};
