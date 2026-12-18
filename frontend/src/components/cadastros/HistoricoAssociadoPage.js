import React, { useMemo, useState } from 'react';
import { Alert, Button, MenuItem, Typography } from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import HistoryIcon from '@mui/icons-material/History';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { SEM_VINCULO, useBranchSectionFilters, useUserAccessScope } from '../../auth/useBranchSectionFilters';
import BranchSectionSelect from '../ui/BranchSectionSelect';
import PageShell from '../ui/PageShell';
import { gridBadge } from '../ui/InfoBadge';
import { formatCurrency } from '../ui/format';
import HistoricoAssociadoModal from './HistoricoAssociadoModal';
import { API_HISTORICO, API_SESSOES_HISTORICO, linhasVazias, permissoesConsulta, useConsultaHistorico } from './historicoAssociadoApi';

const gradeInicial = { page: 1, pageSize: 25, sorting: [{ columnId: 'nome', direction: 'asc' }], filters: [] };
const colunasAssociados = [
  { id: 'nome', header: 'Nome', accessor: 'nome', width: 270 },
  { id: 'inscricao', header: 'Nº Inscrição UEB', accessor: 'inscricao', width: 150, searchable: false, sortable: false },
  { id: 'categoria', header: 'Categoria', accessor: 'categoria', width: 125, searchable: false, sortable: false,
    ...gridBadge('categoria') },
  { id: 'ativo', header: 'Ativo', accessor: 'ativo', width: 100, searchable: false,
    ...gridBadge('booleano') },
  { id: 'saldoDisponivel', header: 'Saldo disponível', accessor: 'saldoDisponivel', valueType: 'currency',
    width: 155, align: 'right', format: formatCurrency, searchable: false, sortable: false },
  { id: 'ramo', header: 'Ramo', accessor: 'ramo', width: 125, searchable: false },
  { id: 'sessao', header: 'Seção', accessor: 'sessao', width: 145, searchable: false },
];

export default function HistoricoAssociadoPage() {
  const { escopo, chave } = useUserAccessScope();
  return <ConsultaHistoricoAssociado key={chave} escopo={escopo} />;
}

function ConsultaHistoricoAssociado({ escopo }) {
  const [grade, setGrade] = useState(gradeInicial);
  const [busca, setBusca] = useState('');
  const [ativo, setAtivo] = useState('');
  const [associadoId, setAssociadoId] = useState(null);
  const sessoes = useConsultaHistorico(escopo.podeSelecionar ? API_SESSOES_HISTORICO : null);
  const vinculos = useBranchSectionFilters(escopo, { secoes: sessoes.data });
  const { secaoId } = vinculos;
  const ordem = grade.sorting[0];
  const associados = useConsultaHistorico(escopo.valido ? API_HISTORICO : null, {
    busca, ativo, ...(secaoId && { sessaoId: secaoId }), pagina: grade.page, tamanho: grade.pageSize,
    ...(ordem && { ordenar: ordem.columnId, direcao: ordem.direction }),
  });
  const opcoesSecao = vinculos.secoes.map(({ id, nome, ramoNome }) => {
    const ramo = vinculos.fixo ? escopo.ramoNome : ramoNome;
    return { id, nome: ramo ? `${ramo} · ${nome}` : nome };
  });
  const colunas = useMemo(() => [...colunasAssociados, {
    id: 'consultar', header: 'Histórico', accessor: 'id', width: 190,
    sortable: false, searchable: false,
    format: (id, row) => (
      <Button size="small" startIcon={<HistoryIcon />} aria-label={`Consultar Histórico de ${row.nome}`}
        onClick={(event) => { event.stopPropagation(); setAssociadoId(id); }}>
        Consultar Histórico
      </Button>
    ),
  }], []);

  function pesquisar(tags) {
    const nomes = tags.filter((tag) => tag.tipo !== '*').map((tag) => ({
      valor: tag.valor, negativa: tag.operador === '<>',
    }));
    setBusca(nomes.length ? JSON.stringify(nomes) : '');
    setGrade((atual) => ({ ...atual, page: 1 }));
  }

  return (
    <PageShell fillHeight spacing={3}>
      <Typography variant="h1">Consultar Histórico</Typography>
      {sessoes.error && <Alert severity="error" action={<Button onClick={sessoes.retry}>Tentar novamente</Button>}>
        Não foi possível carregar as seções.
      </Alert>}
      <ThreeTonDataGridWithSearch gridId="historico-associado-cadastro" columns={colunas}
        additionalFilters={{
          activeCount: [!vinculos.fixo && secaoId, ativo].filter(Boolean).length,
          onClear: () => { vinculos.limpar(); setAtivo(''); },
          disabled: !escopo.valido,
          dialog: {
            title: 'Filtros do histórico de associados',
            content: (
              <FilterContainer>
                <BranchSectionSelect label="Seção" todos="Todas" value={secaoId} options={opcoesSecao} fixo={vinculos.fixo}
                  disabled={sessoes.loading || Boolean(sessoes.error)} sx={{ flex: '0 1 260px', minWidth: 0 }}
                  onChange={(id) => {
                    vinculos.alterarSecao(id);
                    setGrade((atual) => ({ ...atual, page: 1 }));
                  }} />
                <FilterSelect label="Situação" value={ativo} sx={{ width: 180 }} onChange={(event) => {
                  setAtivo(event.target.value);
                  setGrade((atual) => ({ ...atual, page: 1 }));
                }}>
                  <MenuItem value="">Todos</MenuItem>
                  <MenuItem value="sim">Ativos</MenuItem>
                  <MenuItem value="nao">Inativos</MenuItem>
                </FilterSelect>
              </FilterContainer>
            ),
          },
        }}
        dataMode="server" filterMode="disabled" permissions={permissoesConsulta} multiSort={false}
        enableGrouping={false} getRowId={(row) => row.id}
        rows={associados.data?.linhas || linhasVazias} totalRows={associados.data?.total || 0}
        queryState={grade} onQueryStateChange={setGrade} loading={associados.loading}
        error={associados.error} errorMessage={associados.error} onRefresh={associados.retry}
        search={{ placeholder: 'Pesquisar pelo nome do associado', defaultColumnId: 'nome', showDefaultColumnChip: false, onChange: pesquisar }}
        searchTagsMode="server" ariaLabel="Beneficiários" fillHeight
        onRowActivate={(row) => setAssociadoId(row.id)}
        emptyMessage={escopo.valido ? 'Nenhum beneficiário para os filtros selecionados.' : SEM_VINCULO} />
      {associadoId !== null &&
        <HistoricoAssociadoModal key={associadoId} associadoId={associadoId} onClose={() => setAssociadoId(null)} />}
    </PageShell>
  );
}
