import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useId, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogContent, DialogTitle, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { FilterContainer } from 'shared/components/filters';
import { FilterDateField } from '../ui/DateField';
import { formatDate } from '../ui/format';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { colunaMoeda, moeda, semEdicao } from '../prestacao/prestacaoUi';
import { fatos, useConsulta } from './caixaUi';

const saldos = [
  ['saldoGeral', 'Caixa Geral'], ['saldoSecoes', 'Caixas das seções'], ['saldoTotal', 'Saldo coletivo'],
  ['saldoReservado', 'Saldo reservado'], ['saldoDisponivel', 'Saldo disponível'], ['saldoLivre', 'Saldo livre'],
];
const pendencias = [
  ['solicitacoes', 'Solicitações pendentes'], ['atividades', 'Prestações de atividades em análise'],
  ['eventos', 'Prestações de eventos pendentes'], ['reembolsos', 'Reembolsos a pagar'],
];
const linha = (row) => row.id;
const texto = (id, header) => ({ id, header, accessor: id });
const valor = (id, header) => colunaMoeda(id, header, (row) => row[id]);
const rotuloMes = (mes) => mes.slice(5) + '/' + mes.slice(0, 4);

function Totais({ dados, campos, financeiro = false }) {
  return <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 175px), 1fr))' }}>
    {campos.filter(([id]) => dados[id] != null && !(id === 'saldoSecoes' && !Object.hasOwn(dados, 'saldoGeral'))).map(([id, label]) =>
      <Paper key={id} variant="outlined" sx={{ p: { xs: 3, sm: 4 } }}>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
        <Typography component="p" variant="h6" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {financeiro || id === 'reembolsos' ? moeda(dados[id]) : dados[id].toLocaleString('pt-BR')}
        </Typography>
      </Paper>)}
  </Box>;
}

export default function CaixaIndicadores({ revisao, navegar }) {
  const [filtros, setFiltros] = useState({});
  const [aplicados, aplicar] = useState({});
  const [catalogo, setCatalogo] = useState([]);
  const [gradeComFiltros, setGradeComFiltros] = useState(null);
  const filtroId = useId();
  const formularioId = useId();
  const { data, carregando, erro } = useConsulta('/api/caixas/indicadores', aplicados, revisao);
  React.useEffect(() => { if (data) setCatalogo(data.secoes); }, [data]);
  const atualizar = (campo, valor) => setFiltros((atual) => ({ ...atual, [campo]: valor }));
  const maximo = Math.max(1, ...(data?.evolucao ?? []).map((r) => Math.abs(r.saldo)));
  const fluxos = data?.fluxo.map((r, i) => ({ ...r, id: i, origem: fatos[r.fato] ?? r.fato })) ?? [];
  const fechar = () => setGradeComFiltros(null);
  function grade(id, titulo, rows, columns) {
    return <Stack spacing={3} useFlexGap sx={{ minWidth: 0 }}>
      <Typography component="h3" variant="subtitle1">{titulo}</Typography>
      <ThreeTonDataGridWithSearch gridId={'indicadores-caixas-' + id} ariaLabel={titulo} rows={rows}
        columns={columns} getRowId={linha} height={255} permissions={semEdicao} loading={carregando}
        additionalFilters={{ activeCount: [aplicados.secaoId, aplicados.de || aplicados.ate].filter(Boolean).length,
          clientPageResetKey: JSON.stringify(aplicados),
          open: gradeComFiltros === id, dialogId: filtroId,
          onOpen: () => { setFiltros(aplicados); setGradeComFiltros(id); },
          onClear: () => { setFiltros({}); aplicar({}); } }} />
    </Stack>;
  }
  return <Stack spacing={2}>
    <Stack direction="row" sx={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
      <Typography component="h2" variant="h6">Caixas coletivos</Typography>
      <Button onClick={() => navegar('/caixas/posicao')}>Ver posição dos caixas</Button>
    </Stack>
    {gradeComFiltros && <Dialog open fullWidth maxWidth="sm" onClose={fechar} aria-labelledby={`${filtroId}-title`}
      slotProps={{ paper: { id: filtroId } }}>
      <DialogTitle id={`${filtroId}-title`}>Filtros dos indicadores dos caixas</DialogTitle>
      <DialogContent dividers>
        <FilterContainer component="form" id={formularioId} onSubmit={(e) => { e.preventDefault(); aplicar(filtros); fechar(); }}>
          {catalogo.length > 1 && <Seletor filtro value={filtros.secaoId} options={catalogo} label="Seção"
            onChange={(v) => atualizar('secaoId', v)} />}
          <FilterDateField label="Movimentações a partir de" value={filtros.de || ''} sx={{ flex: '1 1 185px' }}
            onChange={(e) => atualizar('de', e.target.value)} />
          <FilterDateField label="Movimentações até" value={filtros.ate || ''} sx={{ flex: '1 1 185px' }}
            onChange={(e) => atualizar('ate', e.target.value)} />
        </FilterContainer>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="back" onClick={fechar}>Voltar</ThreeTonButton>
        <ThreeTonButton action="apply" type="submit" form={formularioId}
          disabled={!!(filtros.de && filtros.ate && filtros.de > filtros.ate)}>Aplicar</ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>}
    {carregando && <LinearProgress aria-label="Carregando indicadores dos caixas" />}
    {erro && <Alert severity="error">{erro}</Alert>}
    {data && <>
      <Typography component="h3" variant="subtitle1">Saldos e pendências atuais</Typography>
      <Totais dados={data.saldo} campos={saldos} financeiro />
      <Totais dados={data.pendencias} campos={pendencias} />
      <Typography variant="body2" color="text.secondary">{formatDate(data.periodo.de)} a {formatDate(data.periodo.ate)}</Typography>
    </>}
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 4 }}>
        {grade('evolucao', 'Evolução dos saldos', (data?.evolucao ?? []).map((r) => ({ ...r, id: r.mes, mes: rotuloMes(r.mes) })),
          [texto('mes', 'Mês'), { ...valor('saldo', 'Saldo acumulado'), format: (_, row) => <Box>
            {moeda(row.saldo)}
            <Box aria-hidden="true" sx={{ width: Math.max(0, Math.abs(row.saldo) / maximo * 100) + '%',
              height: 4, borderRadius: 1, bgcolor: row.saldo < 0 ? 'error.main' : 'primary.main' }} />
          </Box> }])}
        {grade('eventos', 'Resultados dos eventos', (data?.eventos ?? []).map((r) => ({ ...r, data: formatDate(r.data) })),
          [texto('evento', 'Evento'), texto('data', 'Data'), valor('resultado', 'Resultado')])}
        {grade('receitas', 'Entradas por origem', fluxos.filter((r) => r.natureza === 'ENTRADA'),
          [texto('origem', 'Origem'), valor('valor', 'Valor')])}
        {grade('despesas', 'Saídas por finalidade', fluxos.filter((r) => r.natureza === 'SAIDA'),
          [texto('finalidade', 'Finalidade'), texto('origem', 'Fato gerador'), valor('valor', 'Valor')])}
    </Box>
  </Stack>;
}
