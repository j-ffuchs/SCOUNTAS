import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Autocomplete, Box, MenuItem, Typography } from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import { FilterContainer, FilterSelect, FilterTextField } from 'shared/components/filters';
import PageShell from '../ui/PageShell';
import { gridBadge } from '../ui/InfoBadge';
import { apiError } from '../../api/http';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';

const columns = [
  { id: 'grupo', header: 'Grupo', accessor: 'grupo', valueType: 'text' },
  { id: 'label', header: 'Menu', accessor: 'label', valueType: 'text' },
  {
    id: 'permitido', header: 'Acesso', accessor: 'permitido', valueType: 'boolean', editable: true,
    ...gridBadge('booleano'),
  },
];

function rotuloAssociado(item) {
  return [item.nome, item.inscricao, item.categoria, item.usuarioId === null && 'Sem conta de acesso']
    .filter(Boolean).join(' · ');
}

function textoOrigem(acesso) {
  if (acesso.escopo === 'usuario') {
    return acesso.menus.some((menu) => !menu.fixo && menu.permitido)
      ? acesso.nome + ' tem permissões individuais.'
      : acesso.nome + ' ainda não tem concessões para os módulos protegidos.';
  }
  if (acesso.escopo === 'categoria') {
    return acesso.personalizado
      ? 'A categoria ' + acesso.nome + ' tem permissões próprias.'
      : 'A categoria ' + acesso.nome + ' usa as permissões padrão.';
  }
  if (acesso.origem === 'associado') return acesso.nome + ' tem permissões individuais.';
  if (acesso.origem === 'categoria') return acesso.nome + ' usa as permissões da categoria ' + acesso.categoria + '.';
  return acesso.nome + ' usa as permissões padrão.';
}

const campoSx = { flex: '0 1 230px' };
const selectProps = { select: { MenuProps: { slotProps: { paper: { sx: { maxWidth: 'min(640px, calc(100vw - 32px))' } } } } } };

export default function AcessoMenusPage() {
  const [escopo, setEscopo] = useState('categoria');
  const [alvos, setAlvos] = useState({ categorias: [], associados: [] });
  const [categoriaId, setCategoriaId] = useState('');
  const [associado, setAssociado] = useState(null);
  const [acesso, setAcesso] = useState(null);
  const [menus, setMenus] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [celulaPendente, setCelulaPendente] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const escopoApi = associado?.usuarioId ? 'usuario' : escopo;
  const chaveAlvo = escopoApi + 'Id';
  const idApi = escopo === 'categoria' ? Number(categoriaId) : associado?.usuarioId || associado?.id;
  const alterado = acesso && menus.some((item, index) => item.permitido !== acesso.menus[index].permitido);
  const trocarAlvo = useUnsavedChanges({ dirty: alterado || celulaPendente, busy: saving });
  const associados = alvos.associados.filter((item) => !categoriaId || String(item.categoriaId) === categoriaId);

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/menus/alvos', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setAlvos(data); })
      .catch((err) => {
        if (!controller.signal.aborted) setError(apiError(err, 'Não foi possível carregar as categorias.'));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!idApi) return undefined;
    const controller = new AbortController();
    setLoading(true);
    axios.get('/api/menus/acesso', {
      params: { escopo: escopoApi, [chaveAlvo]: idApi }, signal: controller.signal,
    }).then(({ data }) => {
      if (controller.signal.aborted) return;
      setAcesso(data);
      setMenus(data.menus);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(apiError(err, 'Não foi possível carregar o acesso.'));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [escopoApi, idApi, chaveAlvo]);

  function limparEdicao() {
    setAcesso(null);
    setMenus([]);
    setLoading(false);
    setError('');
    setMessage('');
  }

  function escolherCategoria(id) {
    const categoria = alvos.categorias.find((item) => String(item.id) === id);
    if (categoria?.somenteIndividual) setEscopo('associado');
    setCategoriaId(id);
    setAssociado(null);
    limparEdicao();
  }

  async function salvar(restaurar) {
    setSaving(true);
    setError('');
    setMessage('');
    const alvo = { escopo: escopoApi, [chaveAlvo]: idApi };
    try {
      const { data } = restaurar
        ? await axios.post('/api/menus/acesso/restaurar', alvo)
        : await axios.put('/api/menus/acesso', { ...alvo, menus: menus.map(({ id, permitido }) => ({ id, permitido })) });
      setAcesso(data);
      setMenus(data.menus);
      setMessage(restaurar ? 'Acesso restaurado.' : 'Acesso salvo.');
    } catch (err) {
      setError(apiError(err, 'Não foi possível salvar o acesso.'));
    } finally {
      setSaving(false);
    }
  }

  function alternarTodos() {
    const permitir = menus.some((menu) => !menu.fixo && !menu.permitido);
    setMenus((lista) => lista.map((menu) => menu.fixo ? menu : { ...menu, permitido: permitir }));
  }

  return (
    <PageShell fillHeight spacing={3}>
      <Box>
        <Typography variant="h1" gutterBottom>Controle de acesso de usuários</Typography>
        <Typography color="text.secondary">
          Dirigentes recebem permissões individuais. Para Chefe de Seção e Assistente, o acesso individual substitui o da categoria.
        </Typography>
      </Box>
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}
      <FilterContainer>
        <FilterSelect label="Configurar por" value={escopo} disabled={saving} sx={campoSx} slotProps={selectProps}
          onChange={(event) => {
            const valor = event.target.value;
            void trocarAlvo(() => {
              setEscopo(valor);
              setCategoriaId('');
              setAssociado(null);
              limparEdicao();
            });
          }}>
          <MenuItem value="categoria">Categoria</MenuItem>
          <MenuItem value="associado">Associado</MenuItem>
        </FilterSelect>
        <FilterSelect label="Categoria" value={categoriaId} disabled={saving} sx={campoSx} slotProps={selectProps}
          onChange={(event) => { const id = event.target.value; void trocarAlvo(() => escolherCategoria(id)); }}>
          <MenuItem value="">{escopo === 'categoria' ? 'Selecione' : 'Todas'}</MenuItem>
          {alvos.categorias.map((item) => <MenuItem key={item.id} value={String(item.id)}>{item.nome}</MenuItem>)}
        </FilterSelect>
        {escopo === 'associado' && (
          <Autocomplete
            size="small"
            options={associados}
            value={associado}
            disabled={saving}
            getOptionDisabled={(item) => item.usuarioId === null}
            getOptionLabel={rotuloAssociado}
            onChange={(_, item) => trocarAlvo(() => {
              setAssociado(item);
              limparEdicao();
            })}
            noOptionsText="Nenhum associado encontrado"
            sx={{ flex: '1 1 320px', minWidth: 0 }}
            renderInput={(params) => <FilterTextField {...params} label="Buscar associado" />}
          />
        )}
      </FilterContainer>
      {acesso && <Alert severity="info">{textoOrigem(acesso)}</Alert>}
      <ThreeTonDataGridWithSearch
        gridId="acesso-menus"
        rows={menus.filter((item) => item.observacao !== 'Somente administração.')}
        columns={columns}
        getRowId={(row) => row.id}
        loading={loading}
        ariaLabel="Acesso aos menus"
        fillHeight
        editMode="cell"
        canEditCell={(row, columnId) => !saving && (columnId !== 'permitido' || !row.fixo)}
        permissions={{ canAdd: false, canEdit: false, canDelete: false, canEditCells: true }}
        onEditingStateChange={({ dirty, pending }) => setCelulaPendente(dirty || pending)}
        onEditCommit={(patch) => {
          setMenus((lista) => lista.map((item) => (
            item.id === patch.rowId ? { ...item, ...patch.changes } : item
          )));
        }}
        search={{ 'aria-label': 'Pesquisar menus' }}
        emptyMessage="Selecione uma categoria ou um associado."
      />
      <ThreeTonActionBar info={alterado && <Typography color="text.secondary" role="status">Alterações pendentes</Typography>}>
        <ThreeTonButton action="save" saveShortcut disabled={!alterado || saving || loading || celulaPendente} onClick={() => salvar(false)}>
          Salvar acesso
        </ThreeTonButton>
        {acesso?.escopo === 'usuario' && (
          <ThreeTonButton disabled={saving} onClick={alternarTodos}>
            {menus.some((menu) => !menu.fixo && !menu.permitido) ? 'Conceder todos' : 'Desmarcar todos'}
          </ThreeTonButton>
        )}
        {acesso?.personalizado && (
          <ThreeTonButton action="returnForAdjustment" variant="outlined" disabled={saving} onClick={() => salvar(true)}>
            {{ usuario: 'Remover concessões', categoria: 'Restaurar padrão', associado: 'Usar o acesso da categoria' }[acesso.escopo]}
          </ThreeTonButton>
        )}
      </ThreeTonActionBar>
    </PageShell>
  );
}
