import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useState } from 'react';
import { Box, Dialog, DialogContent, DialogTitle } from '@mui/material';

export default function AnexoPreviewModal({ anexo, fechar }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    const local = URL.createObjectURL(anexo.blob);
    setUrl(local);
    return () => URL.revokeObjectURL(local);
  }, [anexo.blob]);
  return <Dialog open fullWidth maxWidth="md" onClose={fechar} aria-labelledby="anexo-preview-titulo">
    <DialogTitle id="anexo-preview-titulo">{anexo.nome}</DialogTitle>
    <DialogContent dividers>
      {url && (anexo.tipo === 'application/pdf'
        ? <Box component="iframe" title={anexo.nome} src={url} sx={{ border: 0, width: '100%', height: '65dvh' }} />
        : <Box component="img" alt={anexo.nome} src={url} sx={{ display: 'block', maxWidth: '100%', maxHeight: '65dvh', mx: 'auto' }} />)}
    </DialogContent>
    <ThreeTonActionBar><ThreeTonButton action="close" onClick={fechar}>Fechar</ThreeTonButton></ThreeTonActionBar>
  </Dialog>;
}
