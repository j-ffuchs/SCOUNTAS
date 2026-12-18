import React from 'react';
import { Alert, Stack } from '@mui/material';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { hasMenu, isDirigente } from '../../auth/accessPolicy';
import PageShell from '../ui/PageShell';
import Agenda from '.';
import ResumoInicio from './ResumoInicio';

export default function InicioPage() {
  const { user } = useAuth();
  const location = useLocation();
  const dirigente = isDirigente(user);
  const atividades = hasMenu(user, 'atividades');
  const solicitacoes = hasMenu(user, 'solicitacoes', 'solicitacoes-ramo');

  return (
    <PageShell>
      <Stack spacing={4}>
        {location.state?.acessoNegado && <Alert severity="warning">Você não tem acesso a essa tela.</Alert>}
        {(!dirigente || atividades || solicitacoes) && (
          <ResumoInicio key={JSON.stringify([user?.id, user?.perfil, user?.categoria, user?.sessaoId, atividades, solicitacoes])} user={user} />
        )}
        {(!dirigente || atividades) && <Agenda />}
        {dirigente && !atividades && !solicitacoes && (
          <Alert severity="info">
            {user.menus?.some((id) => !['inicio', 'conta-senha', 'conta-acessos'].includes(id))
              ? 'Use o menu para abrir os módulos disponíveis.'
              : 'Os módulos do sistema serão exibidos quando o administrador liberar seu acesso.'}
          </Alert>
        )}
      </Stack>
    </PageShell>
  );
}
