import { useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useRef, useState } from 'react';
import { Box, Button, Dialog, DialogContent, DialogTitle, Stack, TextField, Tooltip, Typography, useMediaQuery } from '@mui/material';
import AddOutlined from '@mui/icons-material/AddOutlined';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import { ThreeTonDataGrid } from 'shared/components/3TonDataGrid';
import { inteiroDecimal } from '../../shared/utils/prestacaoCalculos';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { moeda, semEdicao } from '../prestacao/prestacaoUi';

const limiteCentavos = 99_999_999_999_999;
const valorParcela = (valor) => inteiroDecimal(valor, 2, limiteCentavos);
export const moedaDisponivel = (valor) => valor == null ? '—' : moeda(valor);
export const painelSolicitacao = { minWidth: 0, p: 2, border: 1, borderColor: 'divider', borderRadius: 2 };
const rowId = (row) => row.linha;

export default function ParcelasSolicitacao({ itens, caixas, restricoes, secaoId, ocupado, substituir, editarPendente }) {
  const largo = useMediaQuery('(min-width: 1440px)');
  const mostraDisponivel = useMediaQuery('(min-width: 1280px)');
  const [editor, setEditor] = useState(null);
  const [erro, setErro] = useState('');
  const editorInicial = useRef(null);
  const pedirSaida = useUnsavedChanges({ dirty: !!editor && Object.keys(editor).some((campo) => editor[campo] !== editorInicial.current[campo]), enabled: Boolean(editor), onLeave: fechar });
  const rows = itens.map((item) => {
    const caixa = caixas.find(({ id }) => id === item.caixaId);
    const restricao = restricoes.find(({ id }) => id === item.restricaoId);
    const disponivel = item.restricaoId ? restricao?.disponivel : caixa?.saldoLivre;
    const valor = valorParcela(item.valor);
    return { ...item, caixa: caixa?.nome, fonte: restricao?.nome, valorCentavos: valor,
      disponivel, projetado: disponivel == null || valor == null ? null : disponivel - valor };
  });
  const total = rows.reduce((soma, { valorCentavos }) => Math.min(limiteCentavos + 1, soma + (valorCentavos ?? 0)), 0);
  const colunas = [{
    id: 'caixa', header: 'Caixa', accessor: 'caixa', minWidth: 90, textPreview: true,
    format: (nome, row) => <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', minWidth: 0 }}>
      <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{nome}</Box>
      {row.projetado < 0 && <Tooltip title="Saldo insuficiente para autorizar esta parcela">
        <WarningAmberOutlined color="warning" fontSize="small" tabIndex={0} aria-label="Saldo insuficiente para autorizar esta parcela" />
      </Tooltip>}
    </Stack>,
  },
    ...(mostraDisponivel ? [{ id: 'disponivel', header: 'Disponível', accessor: 'disponivel', format: moedaDisponivel, align: 'right', minWidth: 90 }] : []),
    { id: 'valor', header: 'Solicitado', accessor: 'valorCentavos', format: moedaDisponivel, align: 'right', minWidth: 90 },
    ...(largo ? [{ id: 'projetado', header: 'Projetado', accessor: 'projetado', align: 'right', minWidth: 94,
      format: (valor) => <Typography component="span" variant="inherit" color={valor < 0 ? 'warning.main' : 'inherit'}>
        {moedaDisponivel(valor)}
      </Typography> }] : []),
  ];
  function abrir(item) {
    setErro('');
    editorInicial.current = item ?? { caixaId: caixas.find((caixa) => secaoId && caixa.secaoId === secaoId)?.id
      ?? (caixas.length === 1 ? caixas[0].id : null), valor: '', restricaoId: null };
    setEditor(editorInicial.current);
  }
  function alterar(patch) {
    const atualizado = { ...editor, ...patch };
    editarPendente(Object.keys(atualizado).some((campo) => atualizado[campo] !== editorInicial.current[campo]));
    setErro('');
    setEditor(atualizado);
  }
  function fechar() {
    editarPendente(false);
    setEditor(null);
  }
  function aplicar(event) {
    event.preventDefault();
    event.stopPropagation();
    if (!editor.caixaId || !valorParcela(editor.valor)) {
      setErro('Selecione um caixa e informe um valor positivo com até duas casas decimais.');
      return;
    }
    if (itens.some((item) => item.linha !== editor.linha && item.caixaId === editor.caixaId && item.restricaoId === editor.restricaoId)) {
      setErro('Já existe uma parcela para esta fonte. Altere o valor da parcela existente.');
      return;
    }
    const parcela = { ...editor, linha: editor.linha ?? Math.max(0, ...itens.map(rowId)) + 1 };
    substituir(editor.linha ? itens.map((item) => item.linha === editor.linha ? parcela : item) : [...itens, parcela], parcela);
    fechar();
  }
  return <Box component="section" aria-label="Parcelas por caixa" sx={painelSolicitacao}>
    <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap', mb: 1 }}>
      <Typography component="h2" variant="subtitle1" fontWeight={650}>Parcelas por caixa</Typography>
      <Typography variant="body2" role="status" color={total > limiteCentavos ? 'error' : 'text.primary'}>
        Total solicitado <strong>{total > limiteCentavos ? 'acima do limite' : moeda(total)}</strong>
      </Typography>
    </Stack>
    <ThreeTonDataGrid gridId="caixas-solicitacao-form-parcelas" ariaLabel="Parcelas por caixa" rows={rows}
      columns={colunas} getRowId={rowId} autoHeight density="compact" compactLayout pagination={rows.length > 4}
      defaultPageSize={4} pageSizeOptions={[4, 8]} showFooter={false} persistPreferences={false}
      permissions={{ ...semEdicao, canEdit: !ocupado, canDelete: !ocupado }} onEdit={(row) => abrir(itens.find((item) => item.linha === row.linha))}
      onDelete={(row) => substituir(itens.filter((item) => item.linha !== row.linha))} confirmDelete={false}
      emptyMessage="Nenhuma parcela adicionada."
      toolbarStart={<Button size="small" type="button" startIcon={<AddOutlined />} onClick={() => abrir()}
        disabled={ocupado || itens.length >= 100 || !caixas.length}>Adicionar parcela</Button>}
      renderDetail={(row) => <Stack spacing={0.5} sx={{ p: 1 }}>
        <Typography variant="body2">{row.caixa}{row.fonte && ` · Doação vinculada: ${row.fonte}`}</Typography>
        <Typography variant="body2">Saldo disponível {moedaDisponivel(row.disponivel)} · Saldo projetado {moedaDisponivel(row.projetado)}</Typography>
      </Stack>} />
    {editor && <Dialog open fullWidth maxWidth="xs" onClose={pedirSaida} aria-labelledby="caixa-parcela-titulo">
      <Box component="form" onSubmit={aplicar} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <DialogTitle id="caixa-parcela-titulo">{editor.linha ? 'Alterar parcela' : 'Adicionar parcela'}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Seletor label="Caixa de origem" options={caixas} value={editor.caixaId} required
              onChange={(caixaId) => alterar({ caixaId, restricaoId: null })} />
            {restricoes.some(({ caixaId }) => caixaId === editor.caixaId) && <Seletor label="Doação vinculada"
              options={restricoes.filter(({ caixaId }) => caixaId === editor.caixaId)} value={editor.restricaoId}
              onChange={(restricaoId) => alterar({ restricaoId })} />}
            <TextField size="small" label="Valor da parcela em reais" value={editor.valor} required error={!!erro}
              helperText={erro} onChange={(e) => alterar({ valor: e.target.value })}
              slotProps={{ htmlInput: { inputMode: 'decimal', maxLength: 17 } }} />
          </Stack>
        </DialogContent>
        <ThreeTonActionBar>
          <ThreeTonButton action="cancel" type="button" onClick={pedirSaida} />
          <ThreeTonButton action="apply" type="submit">Aplicar parcela</ThreeTonButton>
        </ThreeTonActionBar>
      </Box>
    </Dialog>}
  </Box>;
}
