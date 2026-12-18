import React, { useId, useState } from 'react';
import { Alert, Box, ButtonBase, Collapse, Typography, useMediaQuery } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';

export default function CollapsibleAlert({
  severity = 'info', icon, summary, children, defaultExpanded = false, collapsible = true,
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const detailsId = useId();
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  if (!collapsible || !children) {
    return <Alert severity={severity} icon={icon} sx={{ overflowWrap: 'anywhere' }}>
      <Typography variant="body2">{summary}</Typography>
      {children}
    </Alert>;
  }

  const textInset = icon === false ? 3 : 10;
  return <Alert severity={severity} icon={icon} role="presentation" sx={{
    position: 'relative', p: 0,
    '& .MuiAlert-icon': { position: 'absolute', top: 0, left: 3, m: 0, py: 0, height: 36,
      alignItems: 'center', fontSize: 20, pointerEvents: 'none', zIndex: 1 },
    '& .MuiAlert-message': { flex: 1, p: 0, overflow: 'visible' },
  }}>
    <ButtonBase aria-expanded={expanded} aria-controls={detailsId} onClick={() => setExpanded((value) => !value)}
      sx={{ width: '100%', minHeight: 36, pl: textInset, pr: 2, py: 1, gap: 2, borderRadius: 'inherit',
        justifyContent: 'space-between', textAlign: 'left',
        '&.Mui-focusVisible': { outline: '2px solid currentColor', outlineOffset: -2 } }}>
      <Typography component="span" variant="body2" fontWeight={650} noWrap={!expanded} sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        {summary}
      </Typography>
      <ExpandMore fontSize="small" sx={{ flexShrink: 0, transform: expanded ? 'rotate(180deg)' : undefined,
        transition: reduceMotion ? 'none' : 'transform 160ms ease' }} />
    </ButtonBase>
    <Box id={detailsId} inert={!expanded}>
      <Collapse in={expanded} timeout={reduceMotion ? 0 : 160} unmountOnExit>
        <Box onClick={(event) => {
          const interactive = event.target.closest('a, button, input, label, select, summary, textarea, [tabindex], [contenteditable]');
          const selection = event.currentTarget.ownerDocument.getSelection();
          if (event.defaultPrevented || event.currentTarget.contains(interactive) || (selection && !selection.isCollapsed)) return;
          setExpanded(false);
        }} sx={{ pl: textInset, pr: 3, pb: 2, overflowWrap: 'anywhere', cursor: 'pointer' }}>
          {children}
        </Box>
      </Collapse>
    </Box>
  </Alert>;
}
