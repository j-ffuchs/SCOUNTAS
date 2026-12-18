import React from 'react';
import { MenuItem } from '@mui/material';
import { FilterSelect } from 'shared/components/filters';

export default function LancamentoSessaoFilter({ sessoes, sessaoId, onChange }) {
  return (
    <FilterSelect
      label="Seção"
      value={sessaoId}
      onChange={(event) => onChange(event.target.value)}
      sx={{ flex: '0 1 270px' }}
    >
      <MenuItem value="">Todas</MenuItem>
      {sessoes.map((sessao) => (
        <MenuItem key={sessao.id} value={String(sessao.id)}>{sessao.ramoNome} · {sessao.nome}</MenuItem>
      ))}
    </FilterSelect>
  );
}
