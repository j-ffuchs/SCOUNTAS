import React from 'react';
import { Chip } from '@mui/material';

const situacoes = {
  ABERTA: ['Aberta', 'info'],
  AUTORIZADA: ['Autorizada', 'success'],
  REJEITADA: ['Rejeitada', 'error'],
  BAIXADA: ['Baixada', 'success'],
  CANCELADA: ['Cancelada', 'error'],
  ESTORNADA: ['Estornada', 'warning'],
  EFETIVADA: ['Efetivada', 'success'],
  RESERVADO: ['Reservado', 'info'],
  CONSUMIDO: ['Consumido', 'success'],
  LIBERADO: ['Liberado', 'default'],
};

export const prioridades = { 1: ['Crítica', 'error'], 2: ['Importante', 'warning'], 3: ['Informativa', 'info'] };
export const situacoesPrestacao = {
  RASCUNHO: ['Rascunho', 'default'], ABERTA: situacoes.ABERTA, APROVADA: ['Aprovada', 'success'],
  REJEITADA: situacoes.REJEITADA, CANCELADA: ['Cancelada', 'default'],
  ESTORNADA: ['Estornada', 'warning'],
};
export const situacoesAutorizacao = {
  RASCUNHO: ['Rascunho', 'default'],
  EM_TRAMITACAO: ['Em tramitação', 'info'],
  DEVOLVIDA_PARA_CORRECAO: ['Devolvida para correção', 'warning'],
  DEVOLVIDA: ['Devolvida para correção', 'warning'],
  DEVOLVIDA_PARA_AJUSTES: ['Devolvida para ajustes', 'warning'],
  AGUARDANDO_PARECER: ['Aguardando parecer', 'info'],
  AGUARDANDO_ASSINATURAS: ['Aguardando assinaturas', 'info'],
  AGUARDANDO_CONFERENCIA: ['Aguardando conferência', 'warning'],
  EM_ASSINATURA: ['Em assinatura', 'warning'],
  ASSINATURAS_CONCLUIDAS: ['Assinaturas concluídas', 'primary'],
  AUTORIZADA: situacoes.AUTORIZADA,
  CANCELADA: situacoes.CANCELADA,
  INDEFERIDA: ['Indeferida', 'error'],
};

const contexts = {
  booleano: { true: ['Sim', 'success'], false: ['Não', 'default'] },
  ativo: { true: ['Ativo', 'success'], false: ['Inativo', 'default'] },
  situacao: situacoes,
  prestacao: situacoesPrestacao,
  autorizacaoAtividade: situacoesAutorizacao,
  parecerAutorizacao: {
    DEFERIDA: ['Deferida', 'success'], INDEFERIDA: ['Indeferida', 'error'], PENDENTE: ['Pendente de parecer', 'default'],
    SEM_REGISTRO: ['Sem registro', 'default'],
  },
  autorizacaoVinculada: {
    ...situacoesAutorizacao,
    INDEFERIDA: ['Indeferida', 'error'],
    EM_ELABORACAO: ['Em elaboração', 'info'],
    NECESSARIA_NAO_EMITIDA: ['Necessária e não emitida', 'warning'],
    NAO_NECESSARIA: ['Não necessária', 'default'],
    AVALIACAO_PENDENTE: ['Não foi possível avaliar', 'default'],
  },
  situacaoGerencial: { ...situacoes, ABERTA: ['Aguardando autorização', 'info'] },
  statusAtividade: {
    PROGRAMADA: ['Programada', 'info'],
    EM_ANDAMENTO: ['Em andamento', 'success'],
    ENCERRADA: ['Encerrada', 'default'],
    CANCELADA: situacoes.CANCELADA,
    NAO_DEFINIDA: ['Não definida', 'default'],
  },
  categoria: {
    Beneficiário: ['Beneficiário', 'info'],
    'Chefe de Seção': ['Chefe de Seção', 'primary'],
    Assistente: ['Assistente', 'secondary'],
    Dirigente: ['Dirigente', 'success'],
    Administrador: ['Administrador', 'primary'],
    Responsável: ['Responsável', 'info'],
  },
  fato: {
    LANCAMENTO_CREDITO: ['Lançamento de crédito', 'success'],
    RESULTADO_ATIVIDADE: ['Resultado de atividade', 'success'],
    ESTORNO_RESULTADO_ATIVIDADE: ['Estorno de resultado de atividade', 'warning'],
    SOLICITACAO_CREDITO: ['Solicitação de crédito', 'info'],
    CREDITO_AUTORIZADO: ['Crédito autorizado', 'success'],
    CREDITO_REJEITADO: ['Crédito rejeitado', 'error'],
    ATIVIDADE_CANCELADA: ['Atividade cancelada', 'warning'],
    BAIXA_CREDITO: ['Baixa de crédito', 'primary'],
    CREDITO_ESTORNADO: ['Crédito estornado', 'warning'],
  },
  disponibilidade: {
    Disponível: ['Disponível', 'success'],
    'Já solicitou': ['Já solicitou', 'info'],
  },
  senha: { Definida: ['Definida', 'success'], 'Não criada': ['Não criada', 'default'] },
  usoCredito: {
    Reservado: situacoes.RESERVADO,
    Consumido: situacoes.CONSUMIDO,
    'Reservado e Consumido': ['Reservado e Consumido', 'info'],
  },
  operacaoCredito: { BAIXA: ['Baixa', 'primary'], ESTORNO: ['Estorno', 'warning'] },
  prioridade: prioridades,
};

export function getInfoBadge(value, context) {
  const values = contexts[context];
  if (values && Object.prototype.hasOwnProperty.call(values, value)) return values[value];
  return [value == null || value === '' ? '—' : String(value), 'default'];
}

export default function InfoBadge({ value, context, title }) {
  const [label, color] = getInfoBadge(value, context);
  return <Chip size="small" variant="outlined" label={label} color={color} title={title ?? label} />;
}

export function gridBadge(context) {
  return {
    align: 'center',
    format: (value) => <InfoBadge value={value} context={context} />,
    textValue: (value) => getInfoBadge(value, context)[0],
  };
}
