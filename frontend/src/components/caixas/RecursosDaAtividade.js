import React, { useState } from 'react';
import { Alert, Box, Button, Collapse, LinearProgress, Stack, Typography } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { hasMenu } from '../../auth/accessPolicy';
import { colunaMoeda, moeda, semEdicao } from '../prestacao/prestacaoUi';
import { CaixaDocumentoForm, modalidades } from './CaixaDocumentoForm';
import { Situacao, situacaoRecursos, useConsulta } from './caixaUi';

const url = '/api/caixas/solicitacoes';
const campos = [
  ['valor', 'Solicitado'], ['autorizado', 'Autorizado'], ['liberado', 'Liberado'],
  ['comprovado', 'Comprovado'], ['devolvido', 'Devolvido'], ['pendente', 'Pendente'],
];
const colunas = [
  { id: 'numero', accessor: 'numero', header: 'Nº', valueType: 'number', width: 75 },
  { id: 'secao', accessor: 'secao', header: 'Seção' },
  { id: 'finalidade', accessor: 'finalidade', header: 'Finalidade', minWidth: 160 },
  { id: 'modalidade', accessor: (row) => modalidades[row.modalidade ?? row.dados?.modalidade] ?? 'Histórica', header: 'Modalidade' },
  { id: 'situacao', accessor: situacaoRecursos, header: 'Situação', format: (status) => <Situacao status={status} /> },
  ...campos.map(([id, titulo]) => colunaMoeda(id, titulo, (row) => row[id] ?? (id === 'comprovado' ? row.utilizado : 0))),
];

export function ListaRecursosDaAtividade({ rows, user, gridId }) {
  const destino = hasMenu(user, 'caixas-solicitacoes') ? '/caixas/solicitacoes'
    : hasMenu(user, 'caixas-autorizacao') ? '/caixas/autorizacao' : null;
  return <ThreeTonDataGridWithSearch gridId={gridId} rows={rows} columns={colunas} getRowId={(row) => row.id}
    permissions={semEdicao} ariaLabel="Recursos do Caixa da Seção" height={215}
    rowActions={destino ? [{ id: 'consultar', kind: 'view', label: 'Consultar solicitação', placement: 'toolbar', primary: true,
      onExecute: (row) => window.open(`${destino}?documento=${row.id}`, '_blank', 'noopener,noreferrer') }] : []} />;
}

export default function RecursosDaAtividade({ atividadeId, secaoId, creditoOrigemId, user }) {
  const criar = hasMenu(user, 'caixas-solicitacoes');
  const consultar = criar || hasMenu(user, 'caixas-autorizacao');
  const [expandido, setExpandido] = useState(false);
  const [criando, setCriando] = useState(false);
  const [registrado, setRegistrado] = useState(null);
  const [revisao, setRevisao] = useState(0);
  const { data, erro, carregando } = useConsulta(atividadeId && consultar ? `${url}/opcoes` : null,
    { atividadeId, secaoId, creditoOrigemId, ...(!criar && { modo: 'financeiro' }) }, revisao);
  if (!atividadeId || !consultar) return null;
  const caixas = data?.caixas ?? [];
  const solicitacoes = data?.solicitacoes ?? [];
  const total = (id) => solicitacoes.filter((r) => !['RASCUNHO', 'CANCELADA', 'REJEITADA', 'ESTORNADA'].includes(r.situacao))
    .reduce((soma, r) => soma + r[id], 0);
  return <Box component="section" aria-label="Caixa da Seção" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1, minWidth: 0 }}>
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
      <Typography variant="subtitle2">Caixa da Seção</Typography>
      {caixas.length === 1 && <Typography variant="body2">Saldo {moeda(caixas[0].saldoTotal)} · Reservado {moeda(caixas[0].saldoReservado)} ·
        Disponível {moeda(caixas[0].saldoDisponivel)}</Typography>}
      {criar && <Button type="button" size="small" variant="outlined" disabled={!caixas.length || !data?.atividade.aberta}
        onClick={() => setCriando(true)}>Solicitar recursos do caixa</Button>}
      <Button type="button" size="small" aria-expanded={expandido} onClick={() => setExpandido((valor) => !valor)}>
        {expandido ? 'Recolher detalhes' : `Ver detalhes${solicitacoes.length ? ` (${solicitacoes.length})` : ''}`}
      </Button>
      {registrado && <Button href={`/caixas/solicitacoes?documento=${registrado}`} size="small" target="_blank" rel="noopener">
        Abrir solicitação gravada
      </Button>}
    </Stack>
    {carregando && <LinearProgress aria-label="Carregando posição do caixa" />}
    {erro && <Alert severity="error">{erro}</Alert>}
    <Collapse in={expandido} unmountOnExit>
      <Stack spacing={1} sx={{ pt: 1 }}>
        {caixas.map((c) => <Typography key={c.id} variant="body2">
          {c.nome} · Saldo {moeda(c.saldoTotal)} · Reservado {moeda(c.saldoReservado)} · Disponível {moeda(c.saldoDisponivel)} ·
          Livre {moeda(c.saldoLivre)} · Restrito disponível {moeda(c.saldoVinculado)} · Adiantamentos pendentes {moeda(c.adiantamentosPendentes)} ·
          Custeios a comprovar {moeda(c.custeiosPendentes)}
        </Typography>)}
        <Typography variant="body2">Solicitado {moeda(total('valor'))} · Autorizado {moeda(total('autorizado'))} · Liberado {moeda(total('liberado'))}</Typography>
        {solicitacoes.length > 0 && <ListaRecursosDaAtividade rows={solicitacoes} user={user} gridId="credito-recursos-atividade" />}
      </Stack>
    </Collapse>
    {criando && data && <CaixaDocumentoForm tipo="SOLICITACAO" titulo="Solicitar recursos do caixa" url={url} opcoes={data}
      creditoOrigemId={creditoOrigemId} fechar={() => setCriando(false)} concluir={(id) => {
        setCriando(false);
        setRegistrado(id);
        setRevisao((valor) => valor + 1);
      }} />}
  </Box>;
}
