import { List, ListItemButton, ListItemText, Paper } from '@mui/material';

export function ColumnPickList({ columns, activeIndex, listId, onSelect }) {
  return (
    <Paper elevation={4} sx={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 10, maxHeight: 280, overflow: 'auto', mt: 0.5 }}>
      <List id={listId} dense disablePadding role="listbox" aria-label="Colunas">
        {columns.length === 0 ? (
          <ListItemText sx={{ px: 2, py: 1 }} primary="Nenhuma coluna encontrada" />
        ) : columns.map((column, index) => (
          <ListItemButton
            key={column.id}
            id={`${listId}-${column.id}`}
            role="option"
            selected={index === activeIndex}
            aria-selected={index === activeIndex}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onSelect(column)}
          >
            <ListItemText primary={column.label} />
          </ListItemButton>
        ))}
      </List>
    </Paper>
  );
}
