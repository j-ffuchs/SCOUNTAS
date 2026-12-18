import { Box, TextField, ToggleButtonGroup, type TextFieldProps } from '@mui/material'
import { styled } from '@mui/material/styles'
import { mergeSlotProps } from '@mui/material/utils'
import { filterControlFontSize, filterControlHeight, filterControlRadius } from 'theme/filterTokens'

const horizontalPadding = 14

const CompactTextField = styled(TextField<'outlined'>)(({ theme }) => ({
  minWidth: 0,
  '& .MuiOutlinedInput-root': {
    height: filterControlHeight,
    borderRadius: filterControlRadius,
    fontSize: filterControlFontSize,
    lineHeight: '1.5',
    colorScheme: theme.palette.mode,
    '&.Mui-readOnly': { backgroundColor: theme.palette.action.hover },
  },
  '& .MuiInputLabel-root': { fontSize: filterControlFontSize },
  '& .MuiInputBase-input': { paddingBlock: 0 },
  '& .MuiInputBase-input.Mui-disabled': {
    color: theme.palette.text.secondary,
    WebkitTextFillColor: theme.palette.text.secondary,
  },
  '& .MuiInputBase-input::placeholder': { color: theme.palette.text.secondary, opacity: 1 },
  '& .MuiSelect-icon, & .MuiNativeSelect-icon': { fontSize: 20, right: 8 },
  '& input[type="date"]::-webkit-calendar-picker-indicator': {
    width: 20,
    height: 20,
    padding: 0,
  },
  // Autocomplete aplica padding próprio tanto no input quanto no seu contêiner.
  '&& .MuiOutlinedInput-root.MuiAutocomplete-inputRoot': {
    paddingBlock: 0,
    paddingLeft: horizontalPadding,
    '& .MuiAutocomplete-input': { padding: 0 },
    '& .MuiAutocomplete-clearIndicator, & .MuiAutocomplete-popupIndicator': {
      minWidth: 28,
      minHeight: 28,
      '& .MuiSvgIcon-root': { fontSize: 20 },
    },
  },
}))

type FilterFieldProps = Omit<TextFieldProps<'outlined'>, 'size' | 'variant' | 'multiline' | 'select'>

// Mantém o label visível inclusive quando o campo mostra uma opção vazia.
export function FilterTextField({ slotProps, ...props }: FilterFieldProps & { select?: boolean }) {
  return (
    <CompactTextField
      {...props}
      variant="outlined"
      size="small"
      fullWidth={props.fullWidth ?? true}
      slotProps={{ ...slotProps, inputLabel: mergeSlotProps(slotProps?.inputLabel, { shrink: true }) }}
    />
  )
}

export function FilterSelect({ slotProps, ...props }: FilterFieldProps) {
  return (
    <FilterTextField
      {...props}
      select
      slotProps={{ ...slotProps, select: mergeSlotProps(slotProps?.select, { displayEmpty: true }) }}
    />
  )
}

export const FilterContainer = styled(Box)(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  columnGap: theme.spacing(4),
  rowGap: theme.spacing(3),
  flexShrink: 0,
  minWidth: 0,
  '& > *': { minWidth: 0, maxWidth: '100%' },
}))

export const FilterToggleGroup = styled(ToggleButtonGroup)({
  flexWrap: 'wrap',
  '& .MuiToggleButton-root': {
    minHeight: filterControlHeight,
    fontSize: filterControlFontSize,
    paddingBlock: 0,
  },
})
