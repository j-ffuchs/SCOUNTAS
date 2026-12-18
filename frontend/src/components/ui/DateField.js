import React from 'react';
import { TextField } from '@mui/material';
import { FilterTextField } from 'shared/components/filters';

/**
 * Campo de data com label sempre encolhido no topo,
 * evitando sobreposição com o placeholder nativo dd/mm/aaaa.
 */
function DateField({ label, value, min, max, sx, fieldComponent: Field = TextField, ...props }) {
  return (
    <Field
      type="date"
      label={label}
      value={value || ''}
      fullWidth
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: { placeholder: ' ', min, max },
      }}
      sx={{
        '& input[value=""]:not(:focus)::-webkit-datetime-edit': {
          color: 'transparent',
        },
        '& input[value=""]:not(:focus)::-webkit-calendar-picker-indicator': {
          opacity: 0.55,
        },
        ...sx,
      }}
      {...props}
    />
  );
}

export default DateField;

export function FilterDateField(props) {
  return <DateField {...props} fieldComponent={FilterTextField} />;
}
