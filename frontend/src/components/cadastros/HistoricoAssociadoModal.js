import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, Button, CircularProgress, LinearProgress, MenuItem, Paper, Stack, TablePagination,
  ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import { ThreeTonTimeline } from 'shared/components/ThreeTonTimeline';
import AddCardIcon from '@mui/icons-material/AddCard';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import EventBusyIcon from '@mui/icons-material/EventBusy';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import UndoIcon from '@mui/icons-material/Undo';
import { ThreeTonDataGrid, toXlsx, XLSX_MIME_TYPE } from 'shared/components/3TonDataGrid';
import { downloadFile } from 'shared/components/3TonDataGrid/utils/export';
import { apiError } from '../../api/http';
import Dialog from '../Dialog';
import { FilterDateField } from '../ui/DateField';
import { getInfoBadge, gridBadge } from '../ui/InfoBadge';
import { formatCurrency, formatDate } from '../ui/format';
import HistoricoAssociadoOrigem from './HistoricoAssociadoOrigem';
import { API_HISTORICO, linhasVazias, permissoesConsulta, useConsultaHistorico } from './historicoAssociadoApi';

const fuso = 'America/Sao_Paulo';
const formatarDataHora = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'medium', timeZone: fuso });
const filtrosIniciais = { de: '', ate: '', fato: '', contaId: '' };
const iconesFato = {
  LANCAMENTO_CREDITO: AddCardIcon,
  SOLICITACAO_CREDITO: ReceiptLongIcon,
  CREDITO_AUTORIZADO: CheckCircleOutlinedIcon,
  CREDITO_REJEITADO: CancelOutlinedIcon,
  ATIVIDADE_CANCELADA: EventBusyIcon,
  BAIXA_CREDITO: PaymentsOutlinedIcon,
  CREDITO_ESTORNADO: UndoIcon,
};
const rotuloFato = (fato) => getInfoBadge(fato, 'fato')[0];
const indicadores = [
  ['creditos', 'Créditos recebidos'],
  ['solicitado', 'Total solicitado', 'Soma dos valores registrados nas solicitações, em todas as situações.'],
  ['utilizado', 'Total utilizado líquido', 'Consumo após estornos.'],
  ['estornado', 'Total estornado'],
  ['reservado', 'Saldo reservado'],
  ['disponivel', 'Saldo disponível'],
];

function Descricao({ row }) {
  if (!row.dados?.partes?.length) return row.texto;
  return row.dados.partes.map((parte, index) => typeof parte === 'string'
    ? parte
    : <strong key={index}>{parte.texto}</strong>);
}

function OrigemButton({ row, onClick }) {
  if (!row.origem?.id) return null;
  return <Button size="small" onClick={(event) => { event.stopPropagation(); onClick(row); }}>Ver origem</Button>;
}

function LinhaDoTempo({ rows, abrirOrigem }) {
  const eventos = rows.map((row) => {
    const [titulo, cor] = getInfoBadge(row.fato, 'fato');
    return {
      id: row.id, dataHora: row.dataHora, titulo, cor: cor === 'default' ? 'action' : cor,
      icone: Object.hasOwn(iconesFato, row.fato) ? iconesFato[row.fato] : undefined,
      descricao: row.dados?.partes?.length ? <Descricao row={row} /> : row.texto,
      responsavel: row.usuario, acao: row.origem?.id ? <OrigemButton row={row} onClick={abrirOrigem} /> : undefined,
    };
  });
  return <ThreeTonTimeline eventos={eventos} rotulo="Linha do tempo de ocorrências" />;
}

function Resumo({ associado, financeiro }) {
  return (
    <>
      <Typography color="text.secondary">
        {[associado.ativo ? 'Ativo' : 'Inativo', associado.ramo, associado.sessao].filter(Boolean).join(' · ')}
      </Typography>
      <Box component="section" aria-label="Resumo financeiro" sx={{
        display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fit, minmax(min(145px, 100%), 1fr))',
      }}>
        {indicadores.map(([campo, rotulo, titulo]) => (
          <Paper key={campo} variant="outlined" title={titulo} sx={{ p: 1.5 }}>
            <Typography variant="body2" color="text.secondary">{rotulo}</Typography>
            <Typography variant="subtitle1" fontWeight={700} color={campo === 'disponivel' ? 'primary.main' : undefined}>
              {formatCurrency(financeiro[campo])}
            </Typography>
          </Paper>
        ))}
      </Box>
    </>
  );
}

function ExportarHistorico({ path, filtros, operadores, disabled }) {
  const requisicao = useRef(null);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => () => requisicao.current?.abort(), []);

  async function exportar() {
    const controller = new AbortController();
    requisicao.current = controller;
    setCarregando(true);
    setErro('');
    try {
      const { data } = await axios.get(path + '/exportacao', { params: filtros, signal: controller.signal });
      if (controller.signal.aborted) return;
      const periodo = filtros.de || filtros.ate
        ? `${formatDate(filtros.de) || 'Sem data inicial'} a ${formatDate(filtros.ate) || 'Sem data final'}`
        : 'Todo o histórico';
      const operador = operadores?.find(({ id }) => String(id) === String(filtros.contaId))?.nome;
      const colunas = ['Data e hora', 'Fato gerador', 'Usuário responsável', 'Descrição', 'Valor (R$)'];
      const linhas = [
        ['Beneficiário', data.associado],
        ['Período consultado', periodo],
        ['Fato gerador', filtros.fato ? rotuloFato(filtros.fato) : 'Todos'],
        ['Usuário responsável', operador || 'Todos'],
        [],
        colunas,
        ...data.linhas.map((row) => [
          formatarDataHora.format(new Date(row.dataHora)), rotuloFato(row.fato),
          row.usuario, row.texto, row.valor ?? '',
        ]),
      ];
      const planilha = toXlsx({
        title: 'Histórico do associado', includeHeaders: false,
        columns: colunas.map((header) => ({ id: header, header, valueType: 'text' })),
        rows: linhas.map((linha) => colunas.map((_, index) => {
          const raw = linha[index] ?? '';
          const monetario = typeof raw === 'number';
          return { raw, text: monetario ? formatCurrency(raw) : String(raw), valueType: monetario ? 'currency' : 'text' };
        })),
      });
      downloadFile(planilha, 'historico-do-associado.xlsx', XLSX_MIME_TYPE);
    } catch (error) {
      if (!controller.signal.aborted) setErro(apiError(error, error.message || 'Falha ao exportar o histórico.'));
    } finally {
      if (!controller.signal.aborted) setCarregando(false);
    }
  }

  return (
    <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
      <Button onClick={exportar} disabled={disabled || carregando}>
        {carregando ? 'Exportando…' : 'Exportar Excel'}
      </Button>
      {erro && <Alert severity="error">{erro}</Alert>}
    </Stack>
  );
}

function ErroConsulta({ consulta }) {
  return <Alert severity="error" action={<Button color="inherit" onClick={consulta.retry}>Tentar novamente</Button>}>
    {consulta.error}
  </Alert>;
}

export default function HistoricoAssociadoModal({ associadoId, onClose }) {
  const path = API_HISTORICO + '/' + associadoId;
  const resumo = useConsultaHistorico(path + '/resumo');
  const operadores = useConsultaHistorico(path + '/operadores');
  const [filtros, setFiltros] = useState(filtrosIniciais);
  const [pagina, setPagina] = useState(0);
  const [tamanho, setTamanho] = useState(25);
  const [modo, setModo] = useState('linha');
  const [origem, setOrigem] = useState(null);
  const ocorrencias = useConsultaHistorico(path + '/ocorrencias', {
    ...filtros, pagina: pagina + 1, tamanho, ordenar: 'dataHora', direcao: 'desc',
  });

  function filtrar(novosFiltros) {
    setFiltros(novosFiltros);
    setPagina(0);
  }

  const linhas = ocorrencias.data?.linhas || linhasVazias;
  const total = ocorrencias.data?.total || 0;
  const colunas = [
    { id: 'dataHora', header: 'Data e hora', accessor: 'dataHora', width: 165, sortable: false,
      format: (value) => formatarDataHora.format(new Date(value)) },
    { id: 'fato', header: 'Fato gerador', accessor: 'fato', width: 200, sortable: false,
      ...gridBadge('fato') },
    { id: 'usuario', header: 'Usuário responsável', accessor: 'usuario', width: 185, sortable: false },
    { id: 'texto', header: 'Descrição', accessor: 'texto', width: 430, sortable: false,
      format: (_, row) => <Box component="span"><Descricao row={row} /><OrigemButton row={row} onClick={setOrigem} /></Box> },
  ];

  const camposFiltro = <FilterContainer sx={{ '& > *': { flex: '1 1 180px' } }}>
    <FilterDateField label="Data inicial" value={filtros.de}
      onChange={(event) => filtrar({ ...filtros, de: event.target.value })} />
    <FilterDateField label="Data final" value={filtros.ate}
      onChange={(event) => filtrar({ ...filtros, ate: event.target.value })} />
    <FilterSelect label="Fato gerador" value={filtros.fato}
      onChange={(event) => filtrar({ ...filtros, fato: event.target.value })}>
      <MenuItem value="">Todos</MenuItem>
      {Object.keys(iconesFato).map((id) => <MenuItem key={id} value={id}>{rotuloFato(id)}</MenuItem>)}
    </FilterSelect>
    <FilterSelect label="Usuário responsável" value={filtros.contaId}
      disabled={operadores.loading || Boolean(operadores.error)}
      onChange={(event) => filtrar({ ...filtros, contaId: event.target.value })}>
      <MenuItem value="">Todos</MenuItem>
      {(operadores.data || linhasVazias).map(({ id, nome }) => <MenuItem key={id} value={id}>{nome}</MenuItem>)}
    </FilterSelect>
  </FilterContainer>;
  const filtrosAtivos = [filtros.de || filtros.ate, filtros.fato, filtros.contaId].filter(Boolean).length;

  return (
    <Dialog isOpen onClose={onClose} maxWidth="lg"
      title={resumo.data ? 'Histórico de ' + resumo.data.associado.nome : 'Histórico do associado'}>
      <Stack spacing={2.5}>
        {resumo.loading && <LinearProgress aria-label="Carregando resumo financeiro" />}
        {resumo.error && <ErroConsulta consulta={resumo} />}
        {resumo.data && <Resumo {...resumo.data} />}
        {modo === 'linha' && camposFiltro}
        {operadores.error && <ErroConsulta consulta={operadores} />}
        <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <ToggleButtonGroup size="small" exclusive value={modo} aria-label="Visualização do histórico"
            onChange={(_, valor) => { if (valor) setModo(valor); }}>
            <ToggleButton value="linha">Linha do tempo</ToggleButton>
            <ToggleButton value="tabela">Tabela</ToggleButton>
          </ToggleButtonGroup>
          {modo === 'linha' && filtrosAtivos > 0 && <Button onClick={() => filtrar(filtrosIniciais)}>Limpar filtros</Button>}
          <ExportarHistorico path={path} filtros={filtros} operadores={operadores.data} disabled={!total} />
        </Stack>
        {ocorrencias.loading && <CircularProgress size={24} aria-label="Carregando ocorrências" />}
        {ocorrencias.error && <ErroConsulta consulta={ocorrencias} />}
        {modo === 'linha' && ocorrencias.data && !linhas.length && <Typography color="text.secondary">
              {Object.values(filtros).some(Boolean)
                ? 'Nenhuma ocorrência para os filtros selecionados.' : 'Nenhuma ocorrência registrada para este associado.'}
        </Typography>}
        {modo === 'linha' && linhas.length > 0 && <LinhaDoTempo rows={linhas} abrirOrigem={setOrigem} />}
        {modo === 'tabela' && <ThreeTonDataGrid gridId="historico-associado-ocorrencias" rows={linhas} columns={colunas}
          ariaLabel="Ocorrências do associado" wrapCells height={380} virtualization={false} loading={ocorrencias.loading}
          permissions={permissoesConsulta} enableGrouping={false} filterMode="disabled"
          showFooter={false} getRowId={(row) => row.id} pagination={false}
          additionalFilters={{ activeCount: filtrosAtivos, onClear: () => filtrar(filtrosIniciais),
            dialog: { title: 'Filtros de ocorrências', content: camposFiltro } }} />}
        {total > 0 && <TablePagination component="div" count={total} page={pagina} rowsPerPage={tamanho}
              rowsPerPageOptions={[25, 50, 100]} labelRowsPerPage="Ocorrências por página"
              labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
              getItemAriaLabel={(type) => type === 'next' ? 'Próxima página' : 'Página anterior'}
              onPageChange={(_, novaPagina) => setPagina(novaPagina)}
              onRowsPerPageChange={(event) => { setTamanho(Number(event.target.value)); setPagina(0); }}
              sx={{ '& .MuiTablePagination-toolbar': { flexWrap: 'wrap', px: 0 } }} />}
      </Stack>
      {origem && <HistoricoAssociadoOrigem row={origem} onClose={() => setOrigem(null)} />}
    </Dialog>
  );
}
