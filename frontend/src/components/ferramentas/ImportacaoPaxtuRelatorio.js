import React, { useId, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Box, Divider, List, ListItem, Pagination, Paper, Stack, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';

const PAGE_SIZE = 25;
const totals = [
  ['lidos', 'Lidos'], ['criados', 'Criados'], ['atualizados', 'Atualizados'],
  ['inativados', 'Inativados por ausência'], ['ignorados', 'Ignorados'], ['erros', 'Erros'],
];

function Details({ label, rows, description }) {
  const [page, setPage] = useState(1);
  const id = useId();
  if (!rows.length) return null;

  return (
    <Accordion disableGutters variant="outlined" slotProps={{ transition: { unmountOnExit: true } }}>
      <AccordionSummary id={`${id}-titulo`} aria-controls={`${id}-registros`} expandIcon={<ExpandMoreIcon />}>
        <Typography sx={{ fontWeight: 700 }}>{label} ({rows.length})</Typography>
      </AccordionSummary>
      <AccordionDetails>
        <List disablePadding aria-label={label}>
          {rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((row, index) => (
            <ListItem key={row.indice ?? index} sx={{ display: 'block', overflowWrap: 'anywhere', py: 2 }} divider>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {row.indice && `Registro ${row.indice} · `}{row.nome || 'Associado'}{row.inscricao && ` · UEB ${row.inscricao}`}
              </Typography>
              {description?.(row)}
            </ListItem>
          ))}
        </List>
        {rows.length > PAGE_SIZE && (
          <Pagination
            count={Math.ceil(rows.length / PAGE_SIZE)}
            page={page}
            onChange={(_, value) => setPage(value)}
            aria-label={`Paginação de ${label.toLowerCase()}`}
            getItemAriaLabel={(type, number) => ({ previous: 'Página anterior', next: 'Próxima página' }[type] || `Página ${number}`)}
            sx={{ mt: 2 }}
          />
        )}
      </AccordionDetails>
    </Accordion>
  );
}

function DetailText({ children }) {
  return <Typography variant="body2" color="text.secondary">{children}</Typography>;
}

export default function ImportacaoPaxtuRelatorio({ relatorio, previsao = false }) {
  return (
    <Stack spacing={3}>
      {relatorio.ramo && (
        <Typography variant="body2" color="text.secondary">
          {relatorio.ramo} · {relatorio.situacao === 'ATIVOS' ? 'Ativos' : 'Inativos'}
        </Typography>
      )}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(3, minmax(0, 1fr))', lg: 'repeat(6, minmax(0, 1fr))' }, gap: 2 }}>
        {totals.map(([key, label]) => (
          <Paper variant="outlined" key={key} sx={{ px: 3, py: 2, minWidth: 0 }}>
            <Typography variant="h3" component="p">{relatorio.totais[key]}</Typography>
            <Typography variant="body2" color="text.secondary">{previsao && key === 'inativados' ? 'Ausentes ativos' : label}</Typography>
          </Paper>
        ))}
      </Box>
      <Divider />
      <Box>
        <Details label="Criados" rows={relatorio.criados} description={(row) => <DetailText>{row.ramo} · {row.sessao} · {row.categoria}</DetailText>} />
        <Details label="Atualizados" rows={relatorio.atualizados} description={(row) => (
          <Box component="ul" sx={{ pl: 5, my: 1 }}>
            {row.mudancas.map(({ campo, anterior, novo }) => (
              <Typography key={campo} component="li" variant="body2" color="text.secondary">
                <strong>{campo}</strong> {anterior || '—'} → {novo}
              </Typography>
            ))}
          </Box>
        )} />
        <Details label={previsao ? 'Ausentes ativos' : 'Inativados por ausência'} rows={relatorio.inativados} />
        <Details label="Ignorados" rows={relatorio.ignorados} description={(row) => <DetailText>{row.motivo}</DetailText>} />
        <Details label="Erros" rows={relatorio.erros} description={(row) => <DetailText>{row.motivo}</DetailText>} />
      </Box>
    </Stack>
  );
}
