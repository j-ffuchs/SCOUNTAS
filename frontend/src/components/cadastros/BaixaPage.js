import { useExclusiveSubmit } from '../ui/unsavedChanges';
import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Alert, Button, MenuItem, Stack, TextField, ToggleButton, Typography } from '@mui/material';
import { FilterContainer, FilterSelect, FilterToggleGroup } from 'shared/components/filters';
import Block from '@mui/icons-material/Block';
import CheckCircleOutlined from '@mui/icons-material/CheckCircleOutlined';
import DoNotDisturbOnOutlined from '@mui/icons-material/DoNotDisturbOnOutlined';
import PriceCheckOutlined from '@mui/icons-material/PriceCheckOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { useAuth } from '../../auth/AuthContext';
import { hasMenu } from '../../auth/accessPolicy';
import { apiError } from '../../api/http';
import Dialog, { useDialogForm } from '../Dialog';
import PageShell from '../ui/PageShell';
import DateField, { FilterDateField } from '../ui/DateField';
import { formatCurrency, formatDate, todayLocalISO } from '../ui/format';
import { useConfirm } from '../ui/ConfirmProvider';
import { colunasDocumentos, DocumentoDetalhe } from './SolicitacaoPage';
import DownloadRecibosCredito from './DownloadRecibosCredito';

const API = '/api/baixas';
const tipos = {
  autorizar: { texto: 'Autorizar solicitação', sucesso: 'Solicitação autorizada.' },
  rejeitar: { texto: 'Rejeitar solicitação', sucesso: 'Solicitação rejeitada e reservas liberadas.' },
  baixar: { texto: 'Realizar baixa', sucesso: 'Baixa integral registrada.' },
  cancelar: { texto: 'Cancelar solicitação', sucesso: 'Solicitação cancelada e reservas liberadas.' },
};

const operacoesPorSituacao = {
  ABERTA: [
    { id: 'autorizar', placement: 'toolbar', icon: <CheckCircleOutlined fontSize="small" /> },
    { id: 'rejeitar', placement: 'more', icon: <DoNotDisturbOnOutlined fontSize="small" /> },
  ],
  AUTORIZADA: [
    { id: 'baixar', placement: 'toolbar', icon: <PriceCheckOutlined fontSize="small" /> },
    { id: 'cancelar', placement: 'more', icon: <Block fontSize="small" /> },
  ],
};

const colunasHistorico = [
  ...colunasDocumentos,
  { id: 'dataBaixa', header: 'Data da baixa', accessor: 'dataBaixa', valueType: 'date', format: formatDate, width: 125 },
  { id: 'responsavelBaixa', header: 'Responsável pela baixa', accessor: 'responsavelBaixa' },
];
const colunasEstornadas = [
  ...colunasHistorico,
  { id: 'dataEstorno', header: 'Data do estorno', accessor: 'dataEstorno', valueType: 'date', format: formatDate, width: 130 },
  { id: 'motivoCancelamento', header: 'Motivo do cancelamento', accessor: (row) => row.cancelamentoAtividade?.motivo || '' },
];

function ConfirmarOperacao({ modo, doc, onSaved }) {
  const [data, setData] = useState(todayLocalISO('America/Sao_Paulo'));
  const [texto, setTexto] = useState('');
  const [erro, setErro] = useState('');
  const [saving, setSaving] = useState(false);
  const submitAction = { autorizar: 'authorize', rejeitar: 'reject', baixar: 'confirm', cancelar: 'cancelRecord' }[modo];
  const { formId, markDirty } = useDialogForm({ submitLabel: tipos[modo].texto, submitAction, saving });
  const enviarFormulario = useExclusiveSubmit(gravar);

  async function gravar(event) {
    event.preventDefault();
    setSaving(true);
    setErro('');
    try {
      if (modo === 'baixar') {
        await axios.post(API, { formato: 'documento', solicitacaoIds: [doc.id], data, observacao: texto });
      } else {
        await axios.post(`${API}/${modo}`, { formato: 'documento', ids: [doc.id], motivo: texto });
      }
      onSaved(tipos[modo].sucesso);
    } catch (err) {
      setErro(apiError(err, 'Não foi possível concluir a operação.'));
      setSaving(false);
    }
  }

  return (
    <Stack component="form" id={formId} onSubmit={enviarFormulario} spacing={3}>
      {erro && <Alert severity="error">{erro}</Alert>}
      <DocumentoDetalhe doc={doc} />
      {modo === 'baixar' && (
        <>
          <Alert severity="info">Após fazer o PIX de {formatCurrency(doc.valor)} para {doc.chefeNome}, registre a baixa para avisar o chefe de seção.</Alert>
          <DateField label="Data da baixa" value={data} required disabled={saving}
            onChange={(event) => { markDirty(); setData(event.target.value); }} />
        </>
      )}
      {(modo === 'rejeitar' || modo === 'baixar') && (
        <TextField label={modo === 'rejeitar' ? 'Motivo da rejeição' : 'Observação'} value={texto}
          onChange={(event) => { markDirty(); setTexto(event.target.value); }} disabled={saving}
          multiline minRows={2} slotProps={{ htmlInput: { maxLength: 2000 } }}
        />
      )}
    </Stack>
  );
}

const filtrosIniciais = { chefeId: '', atividadeId: '', associadoId: '', de: '', ate: '' };

export default function BaixaPage({ abaInicial = 'ABERTA' }) {
  const { user } = useAuth();
  const podeOperar = hasMenu(user, 'baixas');
  const confirm = useConfirm();
  const [aba, setAba] = useState(abaInicial);
  const [filtros, setFiltros] = useState(filtrosIniciais);
  const [opcoes, setOpcoes] = useState({ chefes: [], atividades: [], associados: [] });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [dialogo, setDialogo] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const detalheAtivo = useRef(null);

  useEffect(() => {
    if (!podeOperar) return undefined;
    const controller = new AbortController();
    Promise.all(['/api/chefes', '/api/atividades', '/api/associados'].map((url) =>
      axios.get(url, { params: { opcoes: '1' }, signal: controller.signal })))
      .then(([chefes, atividades, associados]) => {
        if (!controller.signal.aborted) setOpcoes({ chefes: chefes.data, atividades: atividades.data, associados: associados.data });
      })
      .catch((err) => { if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível carregar os filtros.')); });
    return () => controller.abort();
  }, [podeOperar]);

  useEffect(() => {
    if (!podeOperar) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setRows([]);
    axios.get(`${API}/solicitacoes`, {
      params: { ...filtros, situacao: aba, formato: 'documento' }, signal: controller.signal,
    }).then(({ data }) => { if (!controller.signal.aborted) setRows(data); })
      .catch((err) => { if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível carregar as solicitações.')); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => {
      controller.abort();
      detalheAtivo.current?.abort();
    };
  }, [aba, filtros, refresh, podeOperar]);

  function invalidarLista() {
    detalheAtivo.current?.abort();
    setRows([]);
    setLoading(true);
  }

  function mudarAba(value) {
    if (!value) return;
    invalidarLista();
    setErro('');
    setAba(value);
  }

  function filtrar(campo, value) {
    invalidarLista();
    setErro('');
    setFiltros((current) => ({ ...current, [campo]: value }));
  }

  async function abrir(row, modo) {
    if (!podeOperar || loading || (modo !== 'consulta' && row.situacao !== aba)) return;
    detalheAtivo.current?.abort();
    const controller = new AbortController();
    detalheAtivo.current = controller;
    setErro('');
    try {
      const { data } = await axios.get(`${API}/solicitacoes/${row.id}`, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (modo !== 'consulta' && data.situacao !== row.situacao) {
        setErro('A situação mudou. Consulte a solicitação novamente.');
        invalidarLista();
        setRefresh((value) => value + 1);
        return;
      }
      setDialogo({ modo, doc: data });
    } catch (err) {
      if (!controller.signal.aborted) setErro(apiError(err, 'Não foi possível abrir a solicitação.'));
    } finally {
      if (detalheAtivo.current === controller) detalheAtivo.current = null;
    }
  }

  function atualizar(texto) {
    invalidarLista();
    setDialogo(null);
    setMensagem(texto);
    window.dispatchEvent(new Event('scountas-creditos'));
    setRefresh((value) => value + 1);
  }

  async function estornar(doc) {
    if (!podeOperar) return;
    const ok = await confirm({
      title: `Estornar baixa ${doc.baixaId}`,
      message: 'O estorno devolve os créditos de todos os documentos da transferência que ainda estão baixados.',
      confirmLabel: 'Estornar', confirmAction: 'reverse',
    });
    if (ok) {
      try {
        await axios.post(`${API}/${doc.baixaId}/estornar`, {});
        atualizar('Baixa estornada e créditos devolvidos.');
      } catch (err) {
        setDialogo(null);
        setErro(apiError(err, 'Não foi possível estornar a baixa.'));
      }
    }
  }

  const acoes = podeOperar ? [
    { id: 'consultar', kind: 'view', label: 'Consultar detalhes', primary: true, placement: 'toolbar',
      icon: <VisibilityOutlined fontSize="small" />, onExecute: (row) => abrir(row, 'consulta') },
    ...(operacoesPorSituacao[aba] ?? []).map((acao) => ({
      ...acao, label: tipos[acao.id].texto, visible: (row) => row.situacao === aba,
      onExecute: (row) => abrir(row, acao.id),
    })),
  ] : [];
  const filtraDataBaixa = ['BAIXADA', 'ESTORNADA'].includes(aba);
  const colunas = aba === 'ESTORNADA' ? colunasEstornadas : filtraDataBaixa ? colunasHistorico : colunasDocumentos;

  const camposFiltro = <FilterContainer>
    {[
      ['chefeId', 'Chefe de seção', opcoes.chefes, 'nome'],
      ['atividadeId', 'Atividade', opcoes.atividades, 'descricao'],
      ['associadoId', 'Associado', opcoes.associados, 'nome'],
    ].map(([campo, label, itens, chave]) => (
      <FilterSelect key={campo} label={label} value={filtros[campo]}
        sx={{ flex: '1 1 185px' }} onChange={(event) => filtrar(campo, event.target.value)}>
        <MenuItem value="">Todos</MenuItem>
        {itens.map((item) => <MenuItem key={item.id} value={String(item.id)}>{item[chave]}</MenuItem>)}
      </FilterSelect>
    ))}
    <FilterDateField label={filtraDataBaixa ? 'Data da baixa de' : 'Data da solicitação de'} value={filtros.de} sx={{ flex: '1 1 160px' }} onChange={(event) => filtrar('de', event.target.value)} />
    <FilterDateField label={filtraDataBaixa ? 'Data da baixa até' : 'Data da solicitação até'} value={filtros.ate} sx={{ flex: '1 1 160px' }} onChange={(event) => filtrar('ate', event.target.value)} />
  </FilterContainer>;

  return (
    <PageShell fillHeight spacing={3}>
      <Typography variant="h1">Baixa de créditos</Typography>
      <FilterToggleGroup exclusive value={aba} size="small" aria-label="Situação da baixa"
        onChange={(_, value) => mudarAba(value)}>
        <ToggleButton value="ABERTA">Pendente de autorização</ToggleButton>
        <ToggleButton value="AUTORIZADA">Autorizadas</ToggleButton>
        <ToggleButton value="BAIXADA">Baixas realizadas</ToggleButton>
        <ToggleButton value="ESTORNADA">Estornadas</ToggleButton>
        <ToggleButton value="CANCELADA">Canceladas</ToggleButton>
      </FilterToggleGroup>
      {erro && <Alert severity="error">{erro}</Alert>}
      {mensagem && <Alert severity="success" onClose={() => setMensagem('')}>{mensagem}</Alert>}
      <ThreeTonDataGridWithSearch
        gridId={`baixas-documentos-${aba}`} rows={podeOperar ? rows : []} columns={colunas}
        getRowId={(row) => row.id} loading={podeOperar && loading} ariaLabel="Solicitações para baixa" fillHeight
        permissions={{ canAdd: false, canEdit: false, canDelete: false }} rowActions={acoes}
        additionalFilters={podeOperar ? {
          activeCount: [filtros.chefeId, filtros.atividadeId, filtros.associadoId, filtros.de || filtros.ate].filter(Boolean).length,
          onClear: () => { invalidarLista(); setErro(''); setFiltros(filtrosIniciais); },
          dialog: { title: 'Filtros de baixa de créditos', content: camposFiltro },
        } : undefined}
        search={{ 'aria-label': 'Pesquisar solicitações' }}
      />
      <Dialog key={dialogo?.modo || 'fechado'} isOpen={podeOperar && !!dialogo} onClose={() => setDialogo(null)} maxWidth="md"
        title={tipos[dialogo?.modo]?.texto || 'Detalhes da solicitação'}>
        {dialogo?.modo === 'consulta' ? (
          <Stack spacing={3}>
            <DocumentoDetalhe doc={dialogo.doc} exibirUsos rotaRecibos={`${API}/solicitacoes`} />
            <DownloadRecibosCredito doc={dialogo.doc} rota={`${API}/solicitacoes`} />
            {dialogo.doc.situacao === 'BAIXADA' && dialogo.doc.baixaId && (
              <Button variant="outlined" onClick={() => estornar(dialogo.doc)}>Estornar baixa</Button>
            )}
          </Stack>
        ) : dialogo && <ConfirmarOperacao modo={dialogo.modo} doc={dialogo.doc} onSaved={atualizar} />}
      </Dialog>
    </PageShell>
  );
}
