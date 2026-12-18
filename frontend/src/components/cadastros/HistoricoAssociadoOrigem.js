import React, { useState } from 'react';
import { Alert, Button, LinearProgress, Stack, Typography } from '@mui/material';
import { useAuth } from '../../auth/AuthContext';
import { hasMenu } from '../../auth/accessPolicy';
import Dialog from '../Dialog';
import { formatCurrency, formatDate } from '../ui/format';
import { DocumentoDetalhe } from './SolicitacaoPage';
import { useConsultaHistorico } from './historicoAssociadoApi';

const rotulos = {
  LANCREDITO: 'Lançamento', LOTE_LANCREDITO: 'Lote (primeiro lançamento)', SOLCREDITO_DOC: 'Solicitação',
  ATIVIDADE: 'Atividade', BAIXACREDITO: 'Baixa', ESTORNO: 'Estorno',
};

function documentosDaOrigem(row, user) {
  const { origem, dados = {} } = row;
  const acesso = (menu) => hasMenu(user, menu);
  const documentos = [];
  if (['LANCREDITO', 'LOTE_LANCREDITO'].includes(origem.tipo)) {
    const id = dados.lancamentoId || origem.id;
    if (acesso('lancamentos')) documentos.push({ titulo: `Lançamento #${id}`, url: '/api/lancamentos/' + id, tipo: 'lancamento' });
  }
  const solicitacaoId = origem.tipo === 'SOLCREDITO_DOC' ? origem.id : dados.solicitacaoId;
  if (solicitacaoId && (acesso('solicitacoes') || acesso('solicitacoes-ramo') || acesso('baixas'))) {
    const rota = acesso('baixas') ? '/api/baixas/solicitacoes/' : '/api/solicitacoes/';
    documentos.push({ titulo: `Solicitação #${solicitacaoId}`, url: rota + solicitacaoId, tipo: 'solicitacao' });
  }
  if (origem.tipo === 'ATIVIDADE' && acesso('atividades')) {
    documentos.push({ titulo: `Atividade #${origem.id}`, url: '/api/atividades/' + origem.id, tipo: 'atividade' });
  }
  if (acesso('baixas') && ['BAIXACREDITO', 'ESTORNO'].includes(origem.tipo)) {
    documentos.push({ titulo: `${rotulos[origem.tipo]} #${origem.id}`, url: '/api/baixas/' + origem.id, tipo: 'baixa' });
    if (origem.tipo === 'ESTORNO' && dados.baixaId && dados.baixaId !== origem.id) {
      documentos.push({ titulo: `Baixa original #${dados.baixaId}`, url: '/api/baixas/' + dados.baixaId, tipo: 'baixa' });
    }
  }
  return documentos;
}

function DocumentoOrigem({ tipo, documento }) {
  if (tipo === 'solicitacao') return <DocumentoDetalhe doc={documento} exibirUsos />;
  if (tipo === 'lancamento') return (
    <Stack spacing={0.5}>
      <Typography>Beneficiário · <strong>{documento.associadoNome}</strong></Typography>
      <Typography>Evento · <strong>{documento.evento}</strong></Typography>
      <Typography>Data · {formatDate(documento.data)}</Typography>
      {documento.tickets != null && <Typography>Tickets · {documento.tickets}</Typography>}
      <Typography>Valor bruto · {formatCurrency(documento.valorTotal)}</Typography>
      <Typography>Crédito · <strong>{formatCurrency(documento.credito)}</strong></Typography>
    </Stack>
  );
  if (tipo === 'atividade') return (
    <Stack spacing={0.5}>
      <Typography><strong>{documento.descricao}</strong> · {documento.situacao}</Typography>
      <Typography>{documento.ramoNome} · {documento.sessaoNome}</Typography>
      <Typography>Período · {formatDate(documento.dataIni)} a {formatDate(documento.dataFin)}</Typography>
      <Typography>Custo individual · {formatCurrency(documento.custo)}</Typography>
      {documento.motivoCancelamento && <Typography>Motivo do cancelamento · {documento.motivoCancelamento}</Typography>}
    </Stack>
  );
  return (
    <Stack spacing={0.5}>
      <Typography>Data · {formatDate(documento.data)} · {documento.situacao}</Typography>
      <Typography>Chefe de seção · <strong>{documento.chefeNome}</strong></Typography>
      <Typography>Responsável · {documento.usuarioNome}</Typography>
      <Typography>Valor total · <strong>{formatCurrency(documento.valorTotal)}</strong></Typography>
      {documento.observacao && <Typography>Observação · {documento.observacao}</Typography>}
      {documento.solicitacoes.map((item) => (
        <Typography key={item.id}>
          <strong>{item.associadoNome}</strong> · {item.atividadeDescricao} · {formatCurrency(item.valor)}
        </Typography>
      ))}
    </Stack>
  );
}

export default function HistoricoAssociadoOrigem({ row, onClose }) {
  const { user } = useAuth();
  const [selecionado, selecionar] = useState(null);
  const documentos = documentosDaOrigem(row, user);
  const consulta = useConsultaHistorico(selecionado?.url);
  const dados = row.dados || {};
  return (
    <Dialog isOpen maxWidth="md" onClose={onClose} title={selecionado?.titulo || 'Origem da ocorrência'}>
      <Stack spacing={1.5}>
        <Typography>{row.texto}</Typography>
        <Typography>Origem · {rotulos[row.origem.tipo] || row.origem.tipo} #{row.origem.id}</Typography>
        {row.origem.tipo === 'LOTE_LANCREDITO' && dados.lancamentoId &&
          <Typography>Lançamento individual #{dados.lancamentoId}</Typography>}
        {row.origem.tipo === 'ESTORNO' && dados.baixaId && <Typography>Baixa original #{dados.baixaId}</Typography>}
        {dados.solicitacaoIds?.length > 0 && <Typography>Solicitações #{dados.solicitacaoIds.join(', #')}</Typography>}
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {documentos.map((documento) => (
            <Button key={documento.url} size="small" variant={selecionado?.url === documento.url ? 'contained' : 'outlined'}
              onClick={() => selecionar(documento)}>{documento.titulo}</Button>
          ))}
        </Stack>
        {consulta.loading && <LinearProgress aria-label="Carregando documento" />}
        {consulta.error && <Alert severity="error" action={<Button color="inherit" onClick={consulta.retry}>Tentar novamente</Button>}>
          {consulta.error}
        </Alert>}
        {consulta.data && <DocumentoOrigem tipo={selecionado.tipo} documento={consulta.data} />}
      </Stack>
    </Dialog>
  );
}
