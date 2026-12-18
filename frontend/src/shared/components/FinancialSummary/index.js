import React from 'react';
import { Box, Paper, Typography } from '@mui/material';

export default function FinancialSummary({ rows }) {
  return <Paper component="dl" aria-label="Resumo financeiro" variant="outlined" sx={{ m: 0, p: 2, minWidth: 0 }}>
    {rows.map(({ id, label, value, emphasis, color = 'text.primary', separated }) => {
      const fontWeight = emphasis === 'balance' ? 800 : emphasis === 'total' ? 700 : 600;
      return <Box key={id} sx={{
        display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', alignItems: 'baseline', gap: 2, py: 0.75,
        ...(separated && { mt: 1, pt: 1.75, borderTop: 1, borderColor: 'divider' }),
      }}>
        <Typography component="dt" variant="body2" color={emphasis ? 'text.primary' : 'text.secondary'}
          sx={emphasis ? { fontWeight } : undefined}>
          {label}
        </Typography>
        <Typography component="dd" variant="body2" sx={{ m: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums', color, fontWeight }}>
          {value}
        </Typography>
      </Box>;
    })}
  </Paper>;
}
