import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  Alert, Box, Button, LinearProgress, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableHead, TableRow, Typography,
} from '@mui/material';
import { apiError } from '../../api/http';
import { hasMenu, isAdmin, isDirigente } from '../../auth/accessPolicy';
import { formatCurrency, formatDate } from '../ui/format';

const situacoes = [
  ['ABERTA', 'Em aberto'],
  ['REJEITADA', 'Rejeitadas'],
  ['AUTORIZADA', 'Autorizadas'],
  ['BAIXADA', 'Baixadas / pagas'],
];

const cardSx = {
  display: 'flex', flexDirection: 'column', gap: 2,
  p: { xs: 2, sm: 3 }, minWidth: 0, borderRadius: 1.5,
};

function AtividadesResumo({ atividades, exibirSecao }) {
  const exibirTotal = atividades.some((atividade) => atividade.totalSolicitado != null);

  return (
    <TableContainer
      component={Paper}
      variant="outlined"
      role="region"
      aria-label="Rolagem da tabela de próximas atividades"
      tabIndex={0}
      sx={{ '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}
    >
      <Table size="small" aria-labelledby="resumo-atividades" sx={{
        '& .MuiTableCell-root': { px: 1.5 },
        '& .MuiTableCell-alignRight, & time': { whiteSpace: 'nowrap' },
        '& .MuiTableCell-root:first-child': { minWidth: 120, overflowWrap: 'anywhere' },
        '& .MuiTableBody-root tr:last-child > *': { borderBottom: 0 },
      }}>
        <TableHead>
          <TableRow>
            <TableCell scope="col">Próximas Atividades</TableCell>
            <TableCell scope="col">Início</TableCell>
            <TableCell scope="col" align="right">Custo</TableCell>
            {exibirTotal && <TableCell scope="col" align="right">Total solicitado</TableCell>}
            {exibirSecao && <TableCell scope="col">Seção</TableCell>}
          </TableRow>
        </TableHead>
        <TableBody>
          {atividades.map((atividade) => (
            <TableRow key={atividade.id}>
              <TableCell component="th" scope="row" sx={{ width: '100%', fontWeight: 700 }}>
                {atividade.descricao}
              </TableCell>
              <TableCell>
                <time dateTime={atividade.dataInicio}>{formatDate(atividade.dataInicio)}</time>
              </TableCell>
              <TableCell align="right">{formatCurrency(atividade.custoIndividual)}</TableCell>
              {exibirTotal && (
                <TableCell align="right">
                  {atividade.totalSolicitado == null ? '—' : formatCurrency(atividade.totalSolicitado)}
                </TableCell>
              )}
              {exibirSecao && (
                <TableCell sx={{ minWidth: 72, whiteSpace: 'nowrap' }}>{atividade.sessaoNome || '—'}</TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

export default function ResumoInicio({ user }) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/inicio/resumo', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult({ data });
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ error: apiError(error, 'Não foi possível carregar os resumos do Início.') });
        }
      });
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setResult(null);
    setAttempt((value) => value + 1);
  }

  const dirigente = isDirigente(user);
  const podeAcessarAtividades = hasMenu(user, 'atividades');
  const podeAcessarSolicitacoes = hasMenu(user, 'solicitacoes', 'solicitacoes-ramo');
  const data = result?.data;

  return (
    <Stack spacing={2} aria-busy={!result}>
      {!result && <LinearProgress aria-label="Carregando resumos do Início" />}
      {result?.error && (
        <Alert severity="error" action={<Button color="inherit" size="small" onClick={retry}>Tentar novamente</Button>}>
          {result.error}
        </Alert>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2 }}>
        {(!dirigente || podeAcessarAtividades) && <Paper component="section" aria-labelledby="resumo-atividades" variant="outlined" sx={{ ...cardSx, flex: '2 1 36rem' }}>
          {/*<Typography id="resumo-atividades" component="h2" variant="h5">Próximas atividades</Typography>*/}
          {data && (data.atividades.length ? (
            <AtividadesResumo atividades={data.atividades} exibirSecao={isAdmin(user) || dirigente} />
          ) : (
            <Typography color="text.secondary">Nenhuma atividade com início a partir de hoje.</Typography>
          ))}
          {podeAcessarAtividades && (
            <Button component={Link} to="/atividades" variant="outlined" sx={{ alignSelf: 'flex-start', mt: 'auto' }}>
              Cadastro de atividades
            </Button>
          )}
        </Paper>}
        {(!dirigente || podeAcessarSolicitacoes) && <Paper component="section" aria-labelledby="resumo-solicitacoes" variant="outlined" sx={{ ...cardSx, flex: '1 1 18rem' }}>
          <Typography id="resumo-solicitacoes" component="h2" variant="h5">Solicitações de crédito</Typography>
          {data && (
            <Box component="dl" sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1, m: 0 }}>
              {situacoes.map(([situacao, label]) => (
                <Box key={situacao} sx={{ bgcolor: 'action.hover', borderRadius: 1, p: 1.5 }}>
                  <Typography component="dt" variant="body2" color="text.secondary">{label}</Typography>
                  <Typography component="dd" variant="h5" sx={{ m: 0 }}>
                    {data.solicitacoes[situacao].toLocaleString('pt-BR')}
                  </Typography>
                </Box>
              ))}
            </Box>
          )}
          {podeAcessarSolicitacoes && (
            <Button component={Link} to="/solicitacoes" variant="outlined" sx={{ alignSelf: 'flex-start', mt: 'auto' }}>
              Solicitação de créditos
            </Button>
          )}
        </Paper>}
      </Box>
    </Stack>
  );
}
