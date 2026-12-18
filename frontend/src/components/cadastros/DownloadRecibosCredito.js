import React, { useRef, useState } from 'react';
import axios from 'axios';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import { Alert, Button, IconButton, Stack, Tooltip } from '@mui/material';

export const permiteDownloadRecibos = (doc) => ['BAIXADA', 'ESTORNADA'].includes(doc.situacao);

export default function DownloadRecibosCredito({ doc, rota, item, onMensagem }) {
  const [carregando, setCarregando] = useState(false);
  const [mensagem, setMensagem] = useState(null);
  const emAndamento = useRef(false);
  if (!permiteDownloadRecibos(doc)) return null;
  const individual = Boolean(item);
  const informar = onMensagem || setMensagem;
  const erroDownload = individual ? 'Não foi possível baixar o recibo PDF.' : 'Não foi possível baixar os recibos.';

  async function baixar() {
    if (emAndamento.current) return;
    emAndamento.current = true;
    setCarregando(true);
    informar(null);
    try {
      const caminho = `${rota}/${doc.id}/recibos${individual ? `/${item.associadoId}` : ''}`;
      const { data, headers, status } = await axios.get(caminho, { responseType: 'blob' });
      if (status === 204) {
        informar({ tipo: 'info', texto: individual ? 'O recibo ainda não está disponível.'
          : 'Nenhum associado teve créditos efetivamente utilizados.' });
        return;
      }
      if (individual && (data?.type !== 'application/pdf' || !data.size)) throw new Error(erroDownload);
      const disposicao = headers['content-disposition'] || '';
      const nome = /filename="([^"]+)"/i.exec(disposicao)?.[1]
        || (individual && /filename=([^;\s]+)/i.exec(disposicao)?.[1]);
      const extensao = data.type === 'application/zip' ? 'zip' : 'pdf';
      const url = URL.createObjectURL(data);
      const link = document.createElement('a');
      link.href = url;
      link.download = nome || (individual ? `Recibo_solicitacao_${doc.id}_associado_${item.associadoId}.pdf`
        : `Recibos_solicitacao_${doc.id}.${extensao}`);
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      informar({ tipo: 'success', texto: individual ? 'O download do recibo foi iniciado.'
        : 'Recibos preparados. O download foi iniciado.' });
    } catch (erro) {
      const corpo = erro.response?.data;
      const dados = corpo instanceof Blob ? await corpo.text().then(JSON.parse).catch(() => null) : corpo;
      informar({ tipo: 'error', texto: dados?.message || erroDownload });
    } finally {
      setCarregando(false);
      emAndamento.current = false;
    }
  }

  if (individual) {
    return (
      <Tooltip title="Baixar recibo PDF">
        <span>
          <IconButton size="small" color="primary" aria-label={`Baixar recibo PDF de ${item.nome}`}
            loading={carregando} onClick={baixar}>
            <PictureAsPdfOutlined fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
    );
  }

  return (
    <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
      <Button variant="outlined" startIcon={<PictureAsPdfOutlined />} loading={carregando}
        loadingPosition="start" onClick={baixar}>
        {doc.situacao === 'ESTORNADA' ? 'Consultar recibos estornados' : 'Gerar recibos de utilização'}
      </Button>
      {mensagem && <Alert severity={mensagem.tipo} onClose={() => setMensagem(null)}>{mensagem.texto}</Alert>}
    </Stack>
  );
}
