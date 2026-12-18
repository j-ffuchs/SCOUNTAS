import { useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, Button, Dialog, DialogContent, DialogTitle, LinearProgress, Stack, Typography,
} from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { apiError } from '../../api/http';
import AnexoPreviewModal from '../ui/AnexoPreviewModal';
import { useConfirm } from '../ui/ConfirmProvider';
import { Seletor } from './PrestacaoCampos';
import { API, baixar, horario, semEdicao } from './prestacaoUi';

export default function PrestacaoAnexos({ doc, alteravel, sujo, despesaId, fecharFiltro, atualizado }) {
  const confirm = useConfirm();
  const [modal, setModal] = useState(false);
  const [arquivo, setArquivo] = useState(null);
  const [despesa, setDespesa] = useState(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const pedirSaida = useUnsavedChanges({ dirty: Boolean(arquivo || despesa), enabled: modal, busy: ocupado, onLeave: () => setModal(false) });
  const enviarFormulario = useExclusiveSubmit(incluir);
  const [preview, setPreview] = useState(null);
  const endpoint = `${API}/${doc.id}/anexos`;
  const podeAlterar = alteravel && !sujo && doc.id && !ocupado;
  const itens = doc.despesas.filter((item) => item.id).map((item) => ({ id: item.id, nome: item.descricao }));
  const tipoArquivo = (row) => row.tipo === 'application/pdf' ? 'PDF' : row.tipo.replace('image/', '').toUpperCase();
  const colunas = [
    { id: 'nome', header: 'Arquivo', accessor: 'nome', minWidth: 170 },
    { id: 'despesa', header: 'Despesa', accessor: (row) => itens.find((item) => item.id === row.despesaId)?.nome || 'Documento geral' },
    { id: 'tipo', header: 'Tipo', accessor: tipoArquivo },
    { id: 'tamanho', header: 'Tamanho', accessor: 'tamanho', valueType: 'number', format: (valor) => `${Math.ceil(valor / 1024)} KB` },
    { id: 'data', header: 'Incluído em', accessor: 'data', format: horario },
  ];

  function abrir() {
    setDespesa(despesaId ?? null);
    setArquivo(null);
    setModal(true);
  }

  async function alterar(fn) {
    setOcupado(true);
    setErro('');
    try {
      const { data } = await fn();
      atualizado(data);
      setModal(false);
    } catch (error) {
      setErro(apiError(error, 'Não foi possível gravar o comprovante.'));
    } finally {
      setOcupado(false);
    }
  }

  function incluir(event) {
    event.preventDefault();
    if (!arquivo) return;
    if (arquivo.size > 8 * 1024 * 1024) {
      setErro('Cada comprovante pode ter até 8 MB.');
      return;
    }
    alterar(() => axios.post(endpoint, arquivo, {
      params: { despesaId: despesa, versao: doc.versao },
      headers: { 'Content-Type': arquivo.type || 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) },
    }));
  }

  async function excluir(row) {
    if (await confirm({ title: 'Excluir comprovante', message: row.nome, confirmLabel: 'Excluir' })) {
      await alterar(() => axios.delete(`${endpoint}/${row.id}`, { params: { versao: doc.versao } }));
    }
  }

  async function visualizar(row) {
    setErro('');
    try {
      const { data } = await axios.get(`${endpoint}/${row.id}?visualizar=1`, { responseType: 'blob' });
      setPreview({ blob: data, nome: row.nome, tipo: row.tipo });
    } catch {
      setErro('Não foi possível visualizar o comprovante.');
    }
  }

  return <Stack spacing={1.5} useFlexGap sx={{ flex: '1 1 0px', minWidth: 0, minHeight: 'min-content' }}>
    {ocupado && <LinearProgress />}
    {erro && !modal && <Alert severity="error">{erro}</Alert>}
    {alteravel && (!doc.id || sujo) && <Alert severity="info">Grave a prestação e as despesas para anexar comprovantes.</Alert>}
    {despesaId && <Box><Button size="small" onClick={fecharFiltro}>Mostrar todos os comprovantes</Button></Box>}
    <ThreeTonDataGridWithSearch gridId="prestacao-comprovantes" ariaLabel="Comprovantes" columns={colunas}
      rows={despesaId ? doc.anexos.filter((item) => item.despesaId === despesaId) : doc.anexos}
      getRowId={(row) => row.id} fillHeight
      permissions={{ ...semEdicao, canAdd: Boolean(podeAlterar) }} onAdd={abrir}
      rowActions={[
        { id: 'visualizar', label: 'Visualizar', placement: 'toolbar', primary: true, onExecute: visualizar },
        { id: 'download', label: 'Download', placement: 'toolbar', onExecute: (row) =>
          baixar(`${endpoint}/${row.id}`, row.nome).catch((error) => setErro(apiError(error, 'Não foi possível baixar o comprovante.'))) },
        { id: 'excluir', kind: 'delete', label: 'Excluir', placement: 'more', visible: () => Boolean(podeAlterar), onExecute: excluir },
      ]} emptyMessage="Nenhum comprovante anexado." />
    {modal && <Dialog open onClose={pedirSaida} fullWidth maxWidth="sm">
      <form onSubmit={enviarFormulario}>
        <DialogTitle>Incluir comprovante</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            {erro && <Alert severity="error">{erro}</Alert>}
            <Seletor label="Vincular à despesa" options={itens} value={despesa} onChange={setDespesa} />
            <Button component="label" variant="outlined" sx={{ alignSelf: 'flex-start' }}>
              Selecionar arquivo
              <input hidden type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={(event) => setArquivo(event.target.files[0])} />
            </Button>
            <Typography variant="body2">{arquivo?.name || 'PDF, PNG, JPEG ou WebP de até 8 MB.'}</Typography>
          </Stack>
        </DialogContent>
        <ThreeTonActionBar><ThreeTonButton action="cancel" disabled={ocupado} onClick={pedirSaida} />
          <ThreeTonButton action="attach" disabled={!arquivo} loading={ocupado} type="submit">Anexar</ThreeTonButton></ThreeTonActionBar>
      </form>
    </Dialog>}
    {preview && <AnexoPreviewModal anexo={preview} fechar={() => setPreview(null)} />}
  </Stack>;
}
