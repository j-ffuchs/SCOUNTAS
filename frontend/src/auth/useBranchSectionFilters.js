import { useState } from 'react';
import { useAuth } from './AuthContext';
import { isAdmin, isDirigente } from './accessPolicy';

export const SEM_VINCULO = 'Seu usuário não possui vínculo válido com um ramo ou seção. Entre em contato com a administração do sistema.';

export function useUserAccessScope() {
  const { user } = useAuth();
  const global = isAdmin(user) || isDirigente(user);
  const escopo = user?.escopoAcesso ?? { valido: global, podeSelecionar: global };
  return { user, escopo, chave: [user?.id, user?.perfil, escopo.valido, escopo.podeSelecionar, escopo.ramoId, escopo.secaoId].join(':') };
}

export function useBranchSectionFilters(escopo, catalogo) {
  const [selecao, setSelecao] = useState({});
  const fixo = !escopo.podeSelecionar;
  const ramos = fixo
    ? (escopo.valido ? [{ id: escopo.ramoId, nome: escopo.ramoNome }] : [])
    : catalogo?.ramos ?? [];
  const secoes = fixo
    ? (escopo.valido ? [{ id: escopo.secaoId, nome: escopo.secaoNome, ramoId: escopo.ramoId }] : [])
    : catalogo?.secoes ?? [];
  const ramoId = fixo ? escopo.ramoId : ramos.find((ramo) => ramo.id === selecao.ramoId)?.id;
  const secoesDoRamo = ramoId ? secoes.filter((secao) => secao.ramoId === ramoId) : secoes;
  const secaoId = fixo ? escopo.secaoId : secoesDoRamo.find((secao) => secao.id === selecao.secaoId)?.id;
  return {
    fixo, ramoId, secaoId, ramos, secoes: secoesDoRamo,
    alterarRamo(novoRamo) {
      if (fixo) return;
      const manterSecao = secoes.some((secao) => secao.id === secaoId && (!novoRamo || secao.ramoId === novoRamo));
      setSelecao({ ramoId: novoRamo, secaoId: manterSecao ? secaoId : undefined });
    },
    alterarSecao(novaSecao) {
      if (!fixo) setSelecao({ ramoId, secaoId: novaSecao });
    },
    limpar() {
      setSelecao({});
    },
  };
}
