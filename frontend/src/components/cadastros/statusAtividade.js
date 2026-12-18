import { useEffect, useState } from 'react';
import { todayLocalISO } from '../ui/format';

const hojeEmSaoPaulo = () => todayLocalISO('America/Sao_Paulo');

export function statusAtividade({ situacao, dataIni, dataFin }, hoje = hojeEmSaoPaulo()) {
  if (situacao === 'CANCELADA') return 'CANCELADA';
  if (!dataIni || !dataFin || dataFin < dataIni) return 'NAO_DEFINIDA';
  if (dataFin < hoje) return 'ENCERRADA';
  if (hoje < dataIni) return 'PROGRAMADA';
  return 'EM_ANDAMENTO';
}

export function useHojeAtividade() {
  const [hoje, setHoje] = useState(hojeEmSaoPaulo);

  useEffect(() => {
    const minuto = 60_000;
    let timer;
    const atualizar = () => {
      clearTimeout(timer);
      setHoje(hojeEmSaoPaulo());
      timer = setTimeout(atualizar, minuto - Date.now() % minuto);
    };
    atualizar();
    document.addEventListener('visibilitychange', atualizar);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', atualizar);
    };
  }, []);

  return hoje;
}
