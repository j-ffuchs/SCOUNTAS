import React from 'react';
import { MenuItem } from '@mui/material';
import { FilterSelect } from 'shared/components/filters';

const MESES = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

export function correspondeMesAno(data, mes, ano) {
  return (!mes || String(Number(data?.slice(5, 7))) === mes) && (!ano || data?.slice(0, 4) === ano);
}

export default function FiltrosMesAno({ datas, mes, ano, onMesChange, onAnoChange }) {
  const anos = [...new Set([ano, ...datas.map((data) => data?.slice(0, 4))]
    .filter((valor) => /^\d{4}$/.test(valor)))].sort((a, b) => b.localeCompare(a));

  return (
    <>
      <FilterSelect label="Mês" value={mes} onChange={(event) => onMesChange(event.target.value)}
        sx={{ flex: { xs: '1 1 106px', sm: '0 1 180px' } }}>
        <MenuItem value="">Todos</MenuItem>
        {MESES.map((nome, indice) => (
          <MenuItem key={nome} value={String(indice + 1)}>{nome}</MenuItem>
        ))}
      </FilterSelect>
      <FilterSelect label="Ano" value={ano} onChange={(event) => onAnoChange(event.target.value)}
        sx={{ flex: { xs: '1 1 88px', sm: '0 1 120px' } }}>
        <MenuItem value="">Todos</MenuItem>
        {anos.map((valor) => <MenuItem key={valor} value={valor}>{valor}</MenuItem>)}
      </FilterSelect>
    </>
  );
}
