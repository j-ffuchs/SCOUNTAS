import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Box, Chip, IconButton, InputBase, Paper, Stack } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { filterControlFontSize, filterControlHeight, filterControlRadius } from 'theme/filterTokens';
import Clear from '@mui/icons-material/Clear';
import HelpOutlined from '@mui/icons-material/HelpOutlined';
import { ColumnPickList } from './ColumnPickList';
import { HelpModal } from './HelpModal';
import { SuggestionDropdown } from './SuggestionDropdown';
import { TagChip } from './TagChip';
import {
  corPastelParaLabel,
  criarTagId,
  getListaTags,
  processarTextoParaTags,
  tagsFromInitialLabels,
  termoParaTagParts,
} from './parser';

export const TagSearchPanel = forwardRef(function TagSearchPanel({
  autoFocus = false,
  placeholder = 'Digite termos para pesquisar. Pressione Enter para adicionar filtros...',
  suggestions = [],
  columns = [],
  defaultColumnId,
  showDefaultColumnChip = true,
  buttonStyle = 'onOff',
  initialTags,
  onChange,
  disabled = false,
  'aria-label': ariaLabel = 'Pesquisa com tags',
}, ref) {
  const inputId = useId();
  const containerRef = useRef(null);
  const inputRef = useRef(null);
  const autoFocused = useRef(false);
  const textRef = useRef('');
  const [text, setText] = useState('');
  const [tags, setTags] = useState(() => tagsFromInitialLabels(initialTags ?? []));
  const [undoStack, setUndoStack] = useState([]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [columnPick, setColumnPick] = useState(null);
  const [defaultSuppressed, setDefaultSuppressed] = useState(false);
  const [previousDefault, setPreviousDefault] = useState(defaultColumnId);
  const [activeColumn, setActiveColumn] = useState(0);

  if (previousDefault !== defaultColumnId) {
    setPreviousDefault(defaultColumnId);
    setColumnPick(null);
    setDefaultSuppressed(false);
  }

  const defaultColumn = columns.find((column) => column.id === defaultColumnId);
  const effectiveColumn = columnPick ?? (defaultSuppressed ? undefined : defaultColumn);
  const showColumn = effectiveColumn && (columnPick || showDefaultColumnChip);
  const pickingColumn = columnPick === null && columns.length > 0 && text.startsWith('=');
  const columnQuery = pickingColumn ? text.slice(1).trim() : '';

  useEffect(() => {
    if (autoFocus && !disabled && !autoFocused.current) {
      inputRef.current?.focus();
      autoFocused.current = true;
    }
  }, [autoFocus, disabled]);

  useEffect(() => { textRef.current = text; }, [text]);

  const columnMatches = useMemo(() => {
    if (!pickingColumn) return [];
    const query = columnQuery.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (query === '') return columns;
    return columns.filter((column) => column.label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(query));
  }, [pickingColumn, columnQuery, columns]);
  const highlighted = columnMatches.length === 0 ? 0 : Math.min(activeColumn, columnMatches.length - 1);

  const emitChange = useCallback((next) => { onChange?.(getListaTags(next)); }, [onChange]);
  const pushUndo = useCallback((current) => {
    setUndoStack((stack) => [...stack.slice(-49), current.map((item) => ({ ...item }))]);
  }, []);
  const applyTags = useCallback((next, recordUndo = true) => {
    if (recordUndo) pushUndo(tags);
    setTags(next);
    emitChange(next);
  }, [emitChange, pushUndo, tags]);

  const filteredSuggestions = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (q.length === 0) return [];
    return suggestions.filter((item) => item.toLowerCase().startsWith(q)).slice(0, 20);
  }, [suggestions, text]);

  useEffect(() => {
    const onDocMouseDown = (event) => {
      if (!containerRef.current?.contains(event.target)) setSuggestOpen(false);
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const chooseColumn = (column) => {
    setColumnPick(column);
    setDefaultSuppressed(false);
    textRef.current = '';
    setText('');
    setSuggestOpen(false);
    setActiveColumn(0);
    inputRef.current?.focus();
  };

  const commitColumnValue = (column) => {
    const trimmed = text.trim();
    if (trimmed === '') return getListaTags(tags);
    const parts = termoParaTagParts(trimmed);
    const label = `${column.label}: ${parts.label}`;
    const key = `${column.id}:${label}`.toUpperCase();
    if (tags.some((tag) => `${tag.columnId ?? ''}:${tag.label}`.toUpperCase() === key)) {
      setColumnPick(null);
      setDefaultSuppressed(false);
      textRef.current = '';
      setText('');
      return getListaTags(tags);
    }
    const next = [...tags, {
      id: criarTagId(),
      label,
      valor: parts.valor,
      tipo: parts.tipo,
      operador: parts.operador,
      columnId: column.id,
      ativo: true,
      color: corPastelParaLabel(label),
    }];
    applyTags(next);
    setColumnPick(null);
    setDefaultSuppressed(false);
    textRef.current = '';
    setText('');
    setSuggestOpen(false);
    return getListaTags(next);
  };

  const processEnter = () => {
    const trimmed = text.trim();
    if (trimmed === '/?') {
      setHelpOpen(true);
      setText('');
      textRef.current = '';
      setSuggestOpen(false);
      return null;
    }
    if (trimmed === '*') {
      pushUndo(tags);
      setTags([]);
      setText('');
      textRef.current = '';
      setSuggestOpen(false);
      const filters = [{ valor: '*', tipo: '*', operador: '=' }];
      onChange?.(filters);
      return filters;
    }
    if (trimmed === '') return getListaTags(tags);
    const novas = processarTextoParaTags(text, tags);
    if (novas.length === 0) {
      setText('');
      textRef.current = '';
      setSuggestOpen(false);
      return getListaTags(tags);
    }
    const next = [...tags, ...novas];
    applyTags(next);
    setText('');
    textRef.current = '';
    setSuggestOpen(false);
    return getListaTags(next);
  };

  const commit = () => {
    if (disabled || pickingColumn) return null;
    if (effectiveColumn && (columnPick !== null || !['*', '/?'].includes(text.trim()))) {
      return commitColumnValue(effectiveColumn);
    }
    const filters = processEnter();
    setDefaultSuppressed(false);
    return filters;
  };

  useImperativeHandle(ref, () => ({
    commit,
    restore(filters) {
      setTags(filters.map((filter) => {
        const term = `${filter.operador === '=' ? '' : filter.operador}${filter.valor}`;
        const column = columns.find((item) => item.id === filter.columnId);
        return { ...filter, id: criarTagId(), label: column ? `${column.label}: ${term}` : term, ativo: true };
      }));
      setUndoStack([]);
      setText('');
      textRef.current = '';
      setColumnPick(null);
      setDefaultSuppressed(false);
    },
    focus(extra, columnId) {
      const column = columnId === undefined ? undefined : columns.find((item) => item.id === columnId);
      if (columnId === null) {
        setColumnPick(null);
        setDefaultSuppressed(true);
        setSuggestOpen(false);
        setActiveColumn(0);
      } else if (column) {
        setColumnPick(column);
        setDefaultSuppressed(false);
        setSuggestOpen(false);
        setActiveColumn(0);
      }
      if (extra) {
        const next = `${textRef.current}${extra}`;
        textRef.current = next;
        setText(next);
        setSuggestOpen(!column && !next.startsWith('=') && next.trim().length > 0 && suggestions.length > 0);
      }
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        const pos = el.value.length;
        el.setSelectionRange(pos, pos);
      });
    },
  }));

  const handleKeyDown = (event) => {
    if (disabled) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (pickingColumn) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const last = columnMatches.length - 1;
        if (last < 0) return;
        setActiveColumn((current) => {
          const bounded = Math.min(current, last);
          if (event.key === 'ArrowDown') return bounded >= last ? 0 : bounded + 1;
          return bounded <= 0 ? last : bounded - 1;
        });
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (columnMatches.length === 0) return;
        chooseColumn(columnMatches[Math.min(highlighted, columnMatches.length - 1)]);
        return;
      }
    }
    if (event.key === 'z' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (undoStack.length === 0) return;
      const prev = undoStack[undoStack.length - 1];
      setUndoStack((stack) => stack.slice(0, -1));
      setTags(prev);
      emitChange(prev);
      return;
    }
    if (event.key === 'Backspace' && text === '' && columnPick) {
      event.preventDefault();
      setColumnPick(null);
      setDefaultSuppressed(defaultColumn !== undefined);
      return;
    }
    if (event.key === 'Backspace' && text === '' && tags.length > 0) {
      event.preventDefault();
      applyTags(tags.slice(0, -1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (effectiveColumn && (columnPick !== null || !['*', '/?'].includes(text.trim()))) {
        commit();
        return;
      }
      if (suggestOpen && filteredSuggestions.length === 1) {
        setText(filteredSuggestions[0]);
        setSuggestOpen(false);
        return;
      }
      commit();
    }
  };

  const handleEscape = (event) => {
    if (disabled || event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing || event.repeat) return;
    if (!pickingColumn && !columnPick && !(suggestOpen && filteredSuggestions.length > 0)) return;
    event.preventDefault();
    event.stopPropagation();
    inputRef.current?.focus();
    setSuggestOpen(false);
    if (pickingColumn || columnPick) {
      setColumnPick(null);
      setDefaultSuppressed(defaultColumn !== undefined);
      textRef.current = '';
      setText('');
    }
  };

  return (
    <Box ref={containerRef} onKeyDown={handleEscape} sx={{ position: 'relative', width: '100%', maxWidth: '100%', minWidth: 0 }}>
      <Paper variant="outlined"
        onFocus={() => setFocused(true)}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
        }}
        sx={(theme) => ({
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 0.75,
          minHeight: filterControlHeight,
          borderRadius: `${filterControlRadius}px`,
          pl: '13px',
          pr: 1,
          py: 0.75,
          backgroundColor: alpha(theme.palette.background.paper, theme.palette.mode === 'dark' ? 0.4 : 1),
          borderColor: disabled ? 'action.disabled' : alpha(theme.palette.mode === 'dark' ? '#fff' : '#000', 0.23),
          ...(!disabled && (focused
            ? { borderColor: 'primary.main', boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}` }
            : { '&:hover': { borderColor: 'text.primary' } })),
          '& .MuiIconButton-root': { minHeight: 32, minWidth: 32 },
        })}
      >
        {tags.length > 1 && (
          <IconButton size="small" aria-label="Limpar todas as tags" disabled={disabled} onClick={() => applyTags([])}>
            <Clear fontSize="small" />
          </IconButton>
        )}
        {tags.length > 0 && <Stack direction="row" spacing={0.5} useFlexGap sx={{
          flexWrap: 'wrap', maxWidth: '100%', minWidth: 0,
          maxHeight: '25vh', overflowY: 'auto',
        }}>
          {tags.map((tag) => (
            <TagChip
              key={tag.id}
              tag={tag}
              buttonStyle={buttonStyle}
              disabled={disabled}
              onRemove={(id) => applyTags(tags.filter((item) => item.id !== id))}
              onToggleAtivo={(id) => applyTags(tags.map((item) => (item.id === id ? { ...item, ativo: !item.ativo } : item)))}
            />
          ))}
        </Stack>}
        {showColumn && !pickingColumn && (
          <Chip
            size="small"
            color="primary"
            variant="outlined"
            label={columnPick ? effectiveColumn.label : `${effectiveColumn.label} · padrão`}
            disabled={disabled}
            onDelete={disabled ? undefined : () => {
              setColumnPick(null);
              setDefaultSuppressed(defaultColumn !== undefined);
              inputRef.current?.focus();
            }}
          />
        )}
        <InputBase
          id={inputId}
          autoFocus={autoFocus}
          inputRef={inputRef}
          value={text}
          disabled={disabled}
          placeholder={showColumn ? `Valor para ${effectiveColumn.label}` : placeholder}
          aria-label={ariaLabel}
          onChange={(event) => {
            const value = event.target.value;
            textRef.current = value;
            setText(value);
            setActiveColumn(0);
            setSuggestOpen(!value.startsWith('=') && value.trim().length > 0 && suggestions.length > 0);
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (!text.startsWith('=') && text.trim() && filteredSuggestions.length > 0) setSuggestOpen(true);
          }}
          sx={{
            flex: '1 1 120px',
            minWidth: 0,
            fontSize: filterControlFontSize,
            lineHeight: 1.5,
            '& input': { py: 0 },
            '& input::placeholder': { color: 'text.secondary', opacity: 1 },
          }}
        />
        <IconButton size="small" aria-label="Ajuda da pesquisa com tags" disabled={disabled} onClick={() => setHelpOpen(true)}>
          <HelpOutlined fontSize="small" />
        </IconButton>
      </Paper>
      {pickingColumn && (
        <ColumnPickList columns={columnMatches} activeIndex={highlighted} listId={`${inputId}-columns`} onSelect={chooseColumn} />
      )}
      <SuggestionDropdown
        open={suggestOpen && !disabled && !pickingColumn}
        suggestions={filteredSuggestions}
        onSelect={(value) => {
          setText(value);
          setSuggestOpen(false);
          inputRef.current?.focus();
        }}
      />
      <HelpModal open={helpOpen} columnFilter={columns.length > 0} onClose={() => setHelpOpen(false)} />
    </Box>
  );
});
