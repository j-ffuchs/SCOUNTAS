import React from 'react';
import { MenuItem } from '@mui/material';
import { FilterSelect } from 'shared/components/filters';
import { opcoesUsoCredito, SEM_LANCAMENTO } from './formatUsoCredito';

export default function LancamentoUsoFilter({ value, onChange, incluirSemLancamento = false }) {
  return (
    <FilterSelect
      label="Uso dos créditos"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      sx={{ flex: '0 1 210px', minWidth: 0 }}
    >
      <MenuItem value="">Todos</MenuItem>
      {opcoesUsoCredito.map((opcao) => (
        <MenuItem key={opcao} value={opcao}>{opcao}</MenuItem>
      ))}
      {incluirSemLancamento && <MenuItem value={SEM_LANCAMENTO}>{SEM_LANCAMENTO}</MenuItem>}
    </FilterSelect>
  );
}
