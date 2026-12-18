import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Chip } from '@mui/material';
import { apiError } from '../../api/http';

export const fatos = {
  SALDO_INICIAL: 'Saldo inicial', AJUSTE: 'Ajuste de saldo', DOACAO: 'Doação', RESULTADO_EVENTO: 'Resultado de evento',
  RESULTADO_ATIVIDADE: 'Resultado de atividade', COBERTURA_DEFICIT: 'Cobertura de déficit',
  TRANSFERENCIA_ENVIADA: 'Transferência enviada', TRANSFERENCIA_RECEBIDA: 'Transferência recebida',
  UTILIZACAO: 'Utilização de recursos', DEVOLUCAO: 'Devolução de recursos', ESTORNO: 'Estorno',
};

export const estados = {
  RASCUNHO: ['Rascunho', 'default'], PARCIAL: ['Parcialmente liberada', 'warning'], CONCILIADA: ['Conciliada', 'success'],
  ABERTA: ['Aberta', 'info'], AUTORIZADA: ['Autorizada', 'primary'], CONFIRMADA: ['Confirmada', 'success'],
  EFETIVADA: ['Efetivada', 'success'], BAIXADA: ['Liberada', 'success'], CANCELADA: ['Cancelada', 'default'],
  REJEITADA: ['Rejeitada', 'error'], ESTORNADA: ['Estornada', 'warning'],
};

export function Situacao({ status }) {
  const [label, color] = estados[status] || [status, 'default'];
  return <Chip size="small" label={label} color={color} variant="outlined" />;
}

export function situacaoRecursos(doc) {
  if (doc.situacao === 'AUTORIZADA' && doc.liberado) return 'PARCIAL';
  if (doc.situacao === 'BAIXADA' && doc.liberado && !doc.pendente) return 'CONCILIADA';
  return doc.situacao;
}

export function useConsulta(url, query = {}, revisao = 0) {
  const termos = new URLSearchParams(Object.entries(query).filter(([, value]) => value != null && value !== '')).toString();
  const [resposta, setResposta] = useState({});
  useEffect(() => {
    if (!url) return undefined;
    const controller = new AbortController();
    axios.get(termos ? `${url}?${termos}` : url, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResposta({ url, termos, revisao, data });
    }).catch((error) => {
      if (!controller.signal.aborted) setResposta({ url, termos, revisao, erro: apiError(error, 'Falha ao consultar os caixas.') });
    });
    return () => controller.abort();
  }, [url, termos, revisao]);
  if (!url) return {};
  return resposta.url === url && resposta.termos === termos && resposta.revisao === revisao ? resposta : { carregando: true };
}
