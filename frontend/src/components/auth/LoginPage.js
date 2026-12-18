import React, { useState } from 'react';
import { Alert, Box, IconButton, Stack, TextField, Typography } from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { apiError } from '../../api/http';
import { useColorMode } from '../../theme/AppThemeProvider';

function AuthCard({ title, children }) {
  const { mode, toggleColorMode } = useColorMode();
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', px: 2, bgcolor: 'background.default' }}>
      <Box sx={{ width: '100%', maxWidth: 460, bgcolor: 'background.paper', borderRadius: 3, p: { xs: 3, sm: 4 }, boxShadow: 3, position: 'relative' }}>
        <IconButton
          aria-label={mode === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
          onClick={toggleColorMode}
          sx={{ position: 'absolute', top: 12, right: 12 }}
        >
          {mode === 'dark' ? <LightModeIcon /> : <DarkModeIcon />}
        </IconButton>
        <Typography variant="h5" sx={{ fontWeight: 800, mb: 0.5 }}>ScountaS</Typography>
        <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>{title}</Typography>
        {children}
      </Box>
    </Box>
  );
}

export default function LoginPage() {
  const { login, definirSenha, avisoVinculo } = useAuth();
  const navigate = useNavigate();
  const [inscricao, setInscricao] = useState('');
  const [senha, setSenha] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const onLogin = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const result = await login(inscricao, senha);
      if (result.needsPassword) {
        setSetup({ inscricao: result.inscricao, nome: result.nome });
        return;
      }
      navigate('/');
    } catch (err) {
      setError(apiError(err, 'Não foi possível entrar.'));
    } finally {
      setSubmitting(false);
    }
  };

  const onDefinir = async (event) => {
    event.preventDefault();
    setError('');
    if (novaSenha !== confirmar) {
      setError('A confirmação da senha não confere.');
      return;
    }
    setSubmitting(true);
    try {
      await definirSenha(setup.inscricao, novaSenha);
      navigate('/');
    } catch (err) {
      setError(apiError(err, 'Não foi possível definir a senha.'));
    } finally {
      setSubmitting(false);
    }
  };

  const entrar = useExclusiveSubmit(onLogin);
  const definir = useExclusiveSubmit(onDefinir);
  const cancelar = useUnsavedChanges({ dirty: Boolean(novaSenha || confirmar), busy: submitting, onLeave: () => {
    setSetup(null);
    setNovaSenha('');
    setConfirmar('');
    setError('');
  } });
  if (setup) {
    return (
      <AuthCard title={`Primeiro acesso de ${setup.nome}. Crie e confirme a senha.`}>
        <Box component="form" onSubmit={definir}>
          <Stack spacing={2}>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField label="Nº de inscrição UEB" value={setup.inscricao} disabled />
            <TextField label="Nova senha" type="password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} required helperText="Mínimo de 10 caracteres" />
            <TextField label="Confirmar senha" type="password" value={confirmar} onChange={(e) => setConfirmar(e.target.value)} required />
            <ThreeTonActionBar>
              <ThreeTonButton action="save" type="submit" loading={submitting}>Definir senha e entrar</ThreeTonButton>
              <ThreeTonButton action="cancel" onClick={cancelar} disabled={submitting} />
            </ThreeTonActionBar>
          </Stack>
        </Box>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Entre com o nº de inscrição da UEB">
      <Box component="form" onSubmit={entrar}>
        <Stack spacing={2}>
          {(error || avisoVinculo) && <Alert severity={error ? 'error' : 'info'}>{error || avisoVinculo}</Alert>}
          <TextField
            label="Nº de inscrição UEB"
            value={inscricao}
            onChange={(e) => setInscricao(e.target.value)}
            required
            autoFocus
            helperText="Associados entram com o nº de inscrição UEB. Beneficiários não acessam. O administrador usa ADMIN."
          />
          <TextField
            label="Senha"
            type="password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            helperText="No primeiro acesso, pode deixar em branco. A próxima tela pede para criar e confirmar a senha."
          />
          <ThreeTonActionBar><ThreeTonButton action="send" type="submit" loading={submitting} loadingLabel="Entrando…">Continuar</ThreeTonButton></ThreeTonActionBar>
        </Stack>
      </Box>
    </AuthCard>
  );
}
