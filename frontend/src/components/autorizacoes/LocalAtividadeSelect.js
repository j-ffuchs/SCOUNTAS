import React from 'react';
import { MenuItem, TextField } from '@mui/material';

export default function LocalAtividadeSelect({ value, onChange, disabled }) {
  return <TextField select size="small" label="Local da atividade" value={value == null ? '' : String(value)}
    disabled={disabled} onChange={(event) => onChange(event.target.value === 'true')}>
    <MenuItem value="" disabled>Selecione</MenuItem>
    <MenuItem value="true">Na sede do Grupo Escoteiro</MenuItem>
    <MenuItem value="false">Fora da sede do Grupo Escoteiro</MenuItem>
  </TextField>;
}
