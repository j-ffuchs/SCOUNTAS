import { useExclusiveSubmit } from '../ui/unsavedChanges';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, MenuItem, Snackbar, Stack, TextField, Typography } from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import PasswordIcon from '@mui/icons-material/Password';
import Dialog, { useDialogForm } from '../Dialog';
import PageShell from '../ui/PageShell';
import { apiError } from '../../api/http';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { gridBadge } from '../ui/InfoBadge';

const columns = [
  { id: 'nome', header: 'Nome', accessor: 'nome', valueType: 'text' },
  { id: 'login', header: 'Inscrição / login', accessor: 'login', valueType: 'text' },
  {
    id: 'perfil',
    header: 'Perfil',
    accessor: perfilExibido,
    valueType: 'text',
    ...gridBadge('categoria'),
  },
  {
    id: 'senha',
    header: 'Senha',
    accessor: (row) => (row.senhaDefinida ? 'Definida' : 'Não criada'),
    valueType: 'text',
    ...gridBadge('senha'),
  },
  {
    id: 'ultimoLogin',
    header: 'Último acesso',
    accessor: 'ultimoLogin',
    valueType: 'datetime',
    format: (value) => {
      if (!value) return 'Nunca';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? 'Nunca' : date.toLocaleString('pt-BR');
    },
  },
  {
    id: 'ativo',
    header: 'Ativo',
    accessor: 'ativo',
    valueType: 'text',
    ...gridBadge('booleano'),
  },
];

function perfilExibido(row) {
  return row.categoria || row.perfilLabel;
}

function SenhaForm({ usuario, onSaved }) {
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { formId, markDirty } = useDialogForm({ submitLabel: 'Salvar senha', saving });

  const onSubmit = async (event) => {
    event.preventDefault();
    setError('');
    if (senha !== confirmacao) {
      setError('As senhas não conferem.');
      return;
    }
    setSaving(true);
    try {
      await axios.put(`/api/usuarios/${usuario.id}/senha`, { senha });
      onSaved(`Senha de ${usuario.nome} alterada.`);
    } catch (err) {
      setError(apiError(err, 'Não foi possível alterar a senha.'));
      setSaving(false);
    }
  };

  const enviarFormulario = useExclusiveSubmit(onSubmit);
  return (
    <Stack component="form" id={formId} spacing={2.5} onSubmit={enviarFormulario}>
      {error && <Alert severity="error">{error}</Alert>}
      <Typography color="text.secondary">
        {usuario.nome} passa a entrar com esta senha. Os acessos abertos dessa pessoa são encerrados.
      </Typography>
      <TextField
        label="Nova senha"
        type="password"
        value={senha}
        onChange={(event) => { markDirty(); setSenha(event.target.value); }}
        required
        autoFocus
        autoComplete="new-password"
        helperText="Mínimo de 10 caracteres."
      />
      <TextField
        label="Confirmar senha"
        type="password"
        value={confirmacao}
        onChange={(event) => { markDirty(); setConfirmacao(event.target.value); }}
        required
        autoComplete="new-password"
      />
    </Stack>
  );
}

export default function UsuariosPage() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selecionadoId, setSelecionadoId] = useState(null);
  const [perfil, setPerfil] = useState('');
  const [ativo, setAtivo] = useState('');
  const [usuario, setUsuario] = useState(null);
  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });
  const perfis = useMemo(() => [...new Set([perfil, ...rows.map(perfilExibido)].filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'pt-BR')), [rows, perfil]);
  const linhas = useMemo(() => rows.filter((row) => (!perfil || perfilExibido(row) === perfil)
    && (!ativo || row.ativo === (ativo === 'sim'))), [rows, perfil, ativo]);
  const selecionado = linhas.find((row) => row.id === selecionadoId);

  const load = useCallback(() => {
    setLoading(true);
    return axios.get('/api/usuarios')
      .then(({ data }) => setRows(data))
      .catch((err) => setSnackbar({ open: true, message: apiError(err, 'Erro ao carregar os usuários.'), severity: 'error' }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const abrirSenha = (row) => setUsuario(row);

  return (
    <PageShell fillHeight spacing={3}>
      <Box>
        <Typography variant="h1" gutterBottom>Usuários</Typography>
        <Typography color="text.secondary">
          Quem esqueceu a senha recebe uma nova aqui. Selecione a pessoa e use Alterar minha senha.
        </Typography>
      </Box>


      <Dialog isOpen={!!usuario} onClose={() => setUsuario(null)} title="Alterar minha senha" maxWidth="sm">
        {usuario && (
          <SenhaForm
            usuario={usuario}
            onSaved={(message) => {
              setUsuario(null);
              setSnackbar({ open: true, message, severity: 'success' });
              load();
            }}
          />
        )}
      </Dialog>

      <ThreeTonDataGridWithSearch
        gridId="usuarios"
        additionalFilters={{
          activeCount: [perfil, ativo].filter(Boolean).length,
          onClear: () => { setPerfil(''); setAtivo(''); },
          dialog: {
            title: 'Filtros de usuários',
            content: (
              <FilterContainer>
                <FilterSelect label="Perfil" value={perfil} onChange={(event) => setPerfil(event.target.value)}
                  sx={{ flex: '0 1 220px', minWidth: 0 }}>
                  <MenuItem value="">Todos</MenuItem>
                  {perfis.map((valor) => <MenuItem key={valor} value={valor}>{valor}</MenuItem>)}
                </FilterSelect>
                <FilterSelect label="Ativo" value={ativo} onChange={(event) => setAtivo(event.target.value)} sx={{ width: 150 }}>
                  <MenuItem value="">Todos</MenuItem>
                  <MenuItem value="sim">Sim</MenuItem>
                  <MenuItem value="nao">Não</MenuItem>
                </FilterSelect>
              </FilterContainer>
            ),
          },
        }}
        rows={linhas}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        ariaLabel="Usuários"
        fillHeight
        selectionMode="single"
        onSelectionChange={(_ids, selectedRows) => setSelecionadoId(selectedRows[0]?.id ?? null)}
        onRefresh={load}
        showActionsMenu
        permissions={{ canAdd: false, canEdit: false, canDelete: false }}
        rowActions={[{
          id: 'senha',
          label: 'Alterar minha senha',
          icon: <PasswordIcon fontSize="small" />,
          primary: true,
          visible: (row) => row.podeAlterarSenha,
          onExecute: abrirSenha,
        }]}
        toolbar={(
          <Button
            size="small"
            variant="contained"
            startIcon={<PasswordIcon />}
            disabled={!selecionado?.podeAlterarSenha}
            onClick={() => selecionado && abrirSenha(selecionado)}
          >
            Alterar minha senha
          </Button>
        )}
        search={{ 'aria-label': 'Pesquisar usuários' }}
        emptyMessage="Nenhum usuário encontrado."
      />

      <Snackbar open={snackbar.open} autoHideDuration={3500} onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        <Alert severity={snackbar.severity} variant="filled" onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} sx={{ width: '100%' }}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </PageShell>
  );
}
