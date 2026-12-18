import { List, ListItemButton, ListItemText, Paper } from '@mui/material';

export function SuggestionDropdown({ open, suggestions, onSelect, listId = 'tag-search-suggestions' }) {
  if (!open || suggestions.length === 0) return null;
  return (
    <Paper elevation={4} sx={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 10, maxHeight: 280, overflow: 'auto', mt: 0.5 }}>
      <List id={listId} dense disablePadding role="listbox">
        {suggestions.slice(0, 20).map((item) => (
          <ListItemButton key={item} role="option" onMouseDown={(event) => event.preventDefault()} onClick={() => onSelect(item)}>
            <ListItemText primary={item} />
          </ListItemButton>
        ))}
      </List>
    </Paper>
  );
}
