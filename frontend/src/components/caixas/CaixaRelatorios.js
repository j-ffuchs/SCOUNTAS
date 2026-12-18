import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import { Alert, Button, Dialog, DialogContent, DialogTitle, Stack } from '@mui/material';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { baixar, horario } from '../prestacao/prestacaoUi';
import { apiError } from '../../api/http';

export const titulosRecibos = {
  DOACAO_CONFIRMAR: 'Recebimento de doação', SOLICITACAO_BAIXAR: 'Liberação de recursos',
  TRANSFERENCIA_EFETIVAR: 'Transferência entre caixas', EVENTO_EFETIVAR: 'Resultado do evento',
  ATIVIDADE_EFETIVAR: 'Rateio da atividade', EVENTO_REEMBOLSAR: 'Pagamento de reembolso',
  ATIVIDADE_REEMBOLSAR: 'Pagamento de reembolso',
};

export default function CaixaRelatorios({ url, recibos = [], secoes = [], demonstrativo = false }) {
  const [aberto, setAberto] = useState(false);
  const [secaoId, setSecaoId] = useState(null);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  async function emitir(caminho, nome) {
    setCarregando(true);
    setErro('');
    try { await baixar(caminho, nome); }
    catch (error) { setErro(apiError(error, 'Não foi possível emitir o PDF.')); }
    finally { setCarregando(false); }
  }
  if (!demonstrativo && !recibos.length) return null;
  return <>
    <Button startIcon={<DownloadOutlined />} onClick={() => { setErro(''); setAberto(true); }}>
      {demonstrativo ? 'Documentos em PDF' : recibos.length > 1 ? 'Recibos em PDF' : 'Recibo em PDF'}
    </Button>
    {aberto && <Dialog open fullWidth maxWidth="sm" onClose={carregando ? undefined : () => setAberto(false)}>
      <DialogTitle>Documentos em PDF</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1} sx={{ alignItems: 'flex-start' }}>
          {erro && <Alert severity="error">{erro}</Alert>}
          {demonstrativo && <>
            {secoes.length > 0 && <Seletor label="Seção do demonstrativo" value={secaoId} options={secoes} onChange={setSecaoId} />}
            <Button disabled={carregando} onClick={() => emitir(url + '/demonstrativo' + (secaoId ? '?secaoId=' + secaoId : ''),
              'Demonstrativo.pdf')}>Baixar demonstrativo</Button>
          </>}
          {recibos.map((item) => <Button key={item.id} disabled={carregando} onClick={() =>
            emitir(item.url ?? `${url}/recibos/${item.id}`, `Recibo_${item.id}.pdf`)}>
            {titulosRecibos[item.tipo] || 'Recibo'}{item.dataHora && ' · ' + horario(item.dataHora)}
          </Button>)}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="close" disabled={carregando} onClick={() => setAberto(false)}>Fechar</ThreeTonButton></ThreeTonActionBar>
    </Dialog>}
  </>;
}
