import { useEffect, useState } from 'react';
import axios from 'axios';
import { apiError } from '../../api/http';

export const API_HISTORICO = '/api/historico-associado/associados';
export const API_SESSOES_HISTORICO = '/api/historico-associado/sessoes';
export const linhasVazias = [];
export const permissoesConsulta = {
  canAdd: false, canEdit: false, canDelete: false, canEditCells: false, canExport: false,
};

export function useConsultaHistorico(url, params = {}) {
  const [state, setState] = useState({});
  const [tentativa, repetir] = useState(0);
  const busca = new URLSearchParams(params).toString();
  const key = url && (busca ? url + '?' + busca : url);
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    axios.get(key, { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setState({ key, tentativa, data });
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setState({ key, tentativa, error: apiError(error, 'Não foi possível concluir a consulta.') });
      }
    });
    return () => controller.abort();
  }, [key, tentativa]);
  const resultado = key && state.key === key && state.tentativa === tentativa ? state : { loading: Boolean(key) };
  return { ...resultado, retry: () => repetir((atual) => atual + 1) };
}
