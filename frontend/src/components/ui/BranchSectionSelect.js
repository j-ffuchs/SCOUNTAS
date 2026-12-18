import React from 'react';
import { Box, MenuItem, Tooltip } from '@mui/material';
import { FilterSelect } from 'shared/components/filters';

const explicacao = 'Este filtro é definido automaticamente conforme o vínculo do usuário com seu ramo e seção.';

export default function BranchSectionSelect({ label, todos, value, options, onChange, fixo, disabled, sx }) {
  const campo = <FilterSelect label={label} disabled={fixo || disabled} value={value ?? ''}
    onChange={(event) => onChange(event.target.value === '' ? undefined : Number(event.target.value))}>
    <MenuItem value="">{fixo ? 'Sem vínculo' : todos}</MenuItem>
    {options.map(({ id, nome }) => <MenuItem key={id} value={id}>{nome}</MenuItem>)}
  </FilterSelect>;
  if (!fixo) return <Box sx={sx}>{campo}</Box>;
  return <Tooltip title={explicacao} describeChild>
    <Box sx={sx} tabIndex={0} aria-label={label + ' definido pelo vínculo'}>{campo}</Box>
  </Tooltip>;
}
