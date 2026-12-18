import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material';
import PageShell from '../ui/PageShell';
import { apiError } from '../../api/http';

function formatWhen(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('pt-BR');
}

export default function SessionsPage() {
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await axios.get('/api/auth/sessions');
      setSessions(data);
      setError('');
    } catch (err) {
      setError(apiError(err, 'Não foi possível carregar os acessos.'));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const revoke = async (id) => {
    await axios.delete(`/api/auth/sessions/${id}`);
    await load();
  };

  const revokeOthers = async () => {
    await axios.delete('/api/auth/sessions');
    await load();
  };

  return (
    <PageShell>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} useFlexGap sx={{ alignItems: { sm: 'center' } }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h1">Meus acessos</Typography>
          <Typography color="text.secondary">Dispositivos conectados a esta conta.</Typography>
        </Box>
        <Button variant="outlined" onClick={revokeOthers}>Encerrar os outros</Button>
      </Stack>
      <Stack spacing={3} useFlexGap>
        {error && <Alert severity="error">{error}</Alert>}
        {sessions.map((session) => (
          <Stack
            key={session.id}
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            useFlexGap
            sx={{ p: 4, borderRadius: 1, bgcolor: 'background.paper', alignItems: { sm: 'center' } }}
          >
            <Stack sx={{ flex: 1 }}>
              <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography sx={{ fontWeight: 700 }}>{session.device}</Typography>
                {session.current && <Chip size="small" color="primary" label="Este acesso" />}
              </Stack>
              <Typography variant="body2" color="text.secondary">
                Início {formatWhen(session.createdAt)} · atividade {formatWhen(session.lastActivityAt)}
              </Typography>
            </Stack>
            <Button color="error" onClick={() => revoke(session.id)}>Encerrar</Button>
          </Stack>
        ))}
      </Stack>
    </PageShell>
  );
}
