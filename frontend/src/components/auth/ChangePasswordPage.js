import React, { useState } from 'react';
import axios from 'axios';
import { Alert, Stack, TextField, Typography } from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import PageShell from '../ui/PageShell';
import { apiError } from '../../api/http';

export default function ChangePasswordPage() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useUnsavedChanges({ dirty: Boolean(currentPassword || newPassword), busy: submitting });

  const onSubmit = async (event) => {
    event.preventDefault();
    setMessage('');
    setError('');
    setSubmitting(true);
    try {
      const { data } = await axios.post('/api/auth/change-password', { currentPassword, newPassword });
      setMessage(data.message);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err) {
      setError(apiError(err, 'Não foi possível alterar a senha.'));
    } finally {
      setSubmitting(false);
    }
  };

  const submit = useExclusiveSubmit(onSubmit);
  return (
    <PageShell>
      <Stack spacing={1} useFlexGap>
        <Typography variant="h1">Alterar minha senha</Typography>
        <Typography color="text.secondary">A seção atual permanece ativa. As outras são encerradas.</Typography>
      </Stack>
      <Stack component="form" spacing={4} useFlexGap onSubmit={submit} sx={{ maxWidth: 480 }}>
        {message && <Alert severity="success">{message}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        <TextField size="small" label="Senha atual" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
        <TextField size="small" label="Nova senha" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required helperText="Mínimo de 10 caracteres" />
        <ThreeTonActionBar><ThreeTonButton action="save" type="submit" loading={submitting} saveShortcut>Salvar senha</ThreeTonButton></ThreeTonActionBar>
      </Stack>
    </PageShell>
  );
}
