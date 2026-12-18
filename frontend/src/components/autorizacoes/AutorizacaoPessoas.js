import { useDraftChanges, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import { Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel } from '@mui/material';
import PersonAddAltOutlined from '@mui/icons-material/PersonAddAltOutlined';
import PersonRemoveOutlined from '@mui/icons-material/PersonRemoveOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { semEdicao } from './autorizacaoUi';

const colunas = [
  { id: 'ueb', accessor: 'ueb', header: 'Registro UEB', width: 120 },
  { id: 'nome', accessor: 'nome', header: 'Nome completo', minWidth: 170 },
  { id: 'ramo', accessor: 'ramo', header: 'Ramo' },
  { id: 'secao', accessor: 'secao', header: 'Seção' },
];
const funcao = { id: 'funcao', accessor: 'funcao', header: 'Função' };

export function SelecaoPessoas({ tipo, colunas, candidatos, atuais, fechar, confirmar, gridId, filtroSelecionados }) {
  const [selecionados, selecionar] = useState(() => new Set(atuais.map((item) => item.id)));
  const [filtrados, filtrar] = useState(candidatos);
  const [somenteSelecionados, setSomenteSelecionados] = useState(false);
  const rascunho = useDraftChanges([...selecionados].sort((a, b) => a - b));
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, onLeave: fechar });
  const visiveis = React.useMemo(() => somenteSelecionados ? candidatos.filter((p) => selecionados.has(p.id)) : candidatos,
    [candidatos, selecionados, somenteSelecionados]);
  const selecionarFiltrados = () => selecionar((prev) => new Set([...prev, ...filtrados.map((item) => item.id)]));
  return <Dialog open fullWidth maxWidth="md" onClose={pedirSaida}>
    <DialogTitle>Selecionar {tipo}</DialogTitle>
    <DialogContent dividers sx={{ height: 'min(56dvh, 520px)', display: 'flex', flexDirection: 'column' }}>
      <ThreeTonDataGridWithSearch gridId={gridId || `aae-selecao-${tipo}`} rows={visiveis} columns={colunas}
        getRowId={(item) => item.id} fillHeight selectionMode="multiple" selectedRowIds={selecionados}
        onSelectionChange={selecionar} onFilteredRowsChange={filtrar} permissions={semEdicao}
        additionalFilters={filtroSelecionados ? { activeCount: Number(somenteSelecionados),
          onClear: () => setSomenteSelecionados(false),
          dialog: { title: 'Filtros de seleção', content: <FormControlLabel label="Somente selecionados" control={<Checkbox size="small"
            checked={somenteSelecionados} onChange={(_, checked) => setSomenteSelecionados(checked)} />} /> } } : undefined}
        toolbar={<>
          <Button size="small" disabled={!filtrados.length} onClick={selecionarFiltrados}>Selecionar todos os filtrados</Button>
          <Button size="small" disabled={!selecionados.size} onClick={() => selecionar(new Set())}>Desmarcar todos</Button>
        </>} ariaLabel={`Seleção de ${tipo}`} />
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="cancel" onClick={pedirSaida} />
      <ThreeTonButton action="confirm" onClick={() => confirmar([...selecionados])}>Confirmar seleção ({selecionados.size})</ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>;
}

export default function AutorizacaoPessoas({ assistentes, rows, podeEditar, editar, candidatos, carregando, podeSelecionar, importar }) {
  const [modal, setModal] = useState(false);
  const tipo = assistentes ? 'chefes assistentes' : 'participantes';
  const columns = assistentes ? [...colunas, funcao] : colunas;
  return <>
    <ThreeTonDataGridWithSearch gridId={`aae-${assistentes ? 'assistentes' : 'participantes'}`} rows={rows} columns={columns}
      getRowId={(item) => item.id} ariaLabel={assistentes ? 'Chefes assistentes' : 'Participantes'} fillHeight
      permissions={semEdicao} emptyMessage={`Nenhum registro de ${tipo}.`}
      toolbarStart={podeEditar && <Button size="small" startIcon={<PersonAddAltOutlined />}
        disabled={!podeSelecionar || carregando} onClick={() => setModal(true)}>Selecionar {tipo}</Button>}
      toolbar={podeEditar && importar && <Button size="small" onClick={importar}>Importar da atividade</Button>}
      rowActions={podeEditar ? [{
        id: 'remover', kind: 'delete', label: 'Remover', icon: <PersonRemoveOutlined />, placement: 'toolbar',
        onExecute: (row) => editar(rows.filter((item) => item.id !== row.id).map((item) => item.id)),
      }] : []} />
    {modal && <SelecaoPessoas tipo={tipo} colunas={columns} candidatos={candidatos} atuais={rows}
      fechar={() => setModal(false)} confirmar={(ids) => { editar(ids); setModal(false); }} />}
  </>;
}
