import { useEffect, useState } from 'react';
import axios from 'axios';

export default function useAvaliacaoAtividade(url, ativo, { dataInicio, dataFim, horaInicio, horaFim, municipioId, emSede }) {
  const [resultado, setResultado] = useState(null);
  const entrada = ativo && dataInicio && dataFim && horaInicio && horaFim && municipioId
    ? JSON.stringify({ dataInicio, dataFim, horaInicio, horaFim, municipioId, emSede }) : null;

  useEffect(() => {
    if (!entrada) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      axios.post(url, JSON.parse(entrada), { signal: controller.signal })
        .then(({ data }) => { if (!controller.signal.aborted) setResultado({ entrada, data }); })
        .catch(() => { if (!controller.signal.aborted) setResultado(null); });
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [url, entrada]);

  return resultado?.entrada === entrada ? resultado.data : null;
}
