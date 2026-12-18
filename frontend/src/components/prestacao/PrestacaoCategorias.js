import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import React, { useState } from 'react';
import axios from 'axios';
import { Alert, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, Stack } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { apiError } from '../../api/http';
import { CampoTexto } from './PrestacaoCampos';
import { API } from './prestacaoUi';

const colunas = [
  { id: 'nome', header: 'Categoria', accessor: 'nome' },
  { id: 'ativa', header: 'Ativa', accessor: 'ativa', valueType: 'boolean' },
];

export default function PrestacaoCategorias({ categorias, atualizar, fechar }) {
  const [editor, setEditor] = useState(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [inicial, setInicial] = useState(null);
  const pedirSaida = useUnsavedChanges({ dirty: Boolean(editor) && (editor.nome !== inicial?.nome || editor.ativa !== inicial?.ativa),
    busy: ocupado, onLeave: () => setEditor(null) });
  function iniciarEdicao(item) { setErro(''); setEditor(item); setInicial(item); }
  async function gravar(event) {
    event.preventDefault();
    setOcupado(true);
    setErro('');
    try {
      if (editor.id) await axios.put(`${API}/categorias/${editor.id}`, editor);
      else await axios.post(`${API}/categorias`, editor);
      await atualizar();
      setEditor(null);
    } catch (error) {
      setErro(apiError(error, 'Não foi possível gravar a categoria.'));
    } finally {
      setOcupado(false);
    }
  }
  const enviarFormulario = useExclusiveSubmit(gravar);
  return <Dialog open fullWidth maxWidth="sm" onClose={ocupado ? undefined : fechar}>
    <DialogTitle>Categorias de despesas de atividades</DialogTitle>
    <DialogContent dividers>
      <ThreeTonDataGridWithSearch gridId="prestacao-categorias" ariaLabel="Categorias de despesas" rows={categorias}
        columns={colunas} getRowId={(item) => item.id} height={310}
        permissions={{ canAdd: true, canEdit: true, canDelete: false }}
        onAdd={() => iniciarEdicao({ nome: '', ativa: true })}
        onEdit={iniciarEdicao} />
    </DialogContent>
    <ThreeTonActionBar><ThreeTonButton action="close" onClick={fechar}>Fechar</ThreeTonButton></ThreeTonActionBar>
    {editor && <Dialog open fullWidth maxWidth="xs" onClose={pedirSaida}>
      <form onSubmit={enviarFormulario}>
        <DialogTitle>{editor.id ? 'Alterar categoria' : 'Incluir categoria'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.5}>
            {erro && <Alert severity="error">{erro}</Alert>}
            <CampoTexto required label="Nome da categoria" value={editor.nome}
              onChange={(nome) => setEditor((anterior) => ({ ...anterior, nome }))} />
            {editor.id && <FormControlLabel label="Categoria ativa" control={<Checkbox checked={editor.ativa}
              onChange={(_, ativa) => setEditor((anterior) => ({ ...anterior, ativa }))} />} />}
          </Stack>
        </DialogContent>
        <ThreeTonActionBar><ThreeTonButton action="cancel" disabled={ocupado} onClick={pedirSaida} />
          <ThreeTonButton action="save" type="submit" loading={ocupado} saveShortcut>Gravar</ThreeTonButton></ThreeTonActionBar>
      </form>
    </Dialog>}
  </Dialog>;
}
