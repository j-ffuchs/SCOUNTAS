import { useDraftChanges, useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useId, useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, Button, Checkbox, Chip, Dialog, DialogContent, DialogTitle,
  FormControlLabel, IconButton, MenuItem, Paper, Stack, Tab, Tabs, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import CheckOutlined from '@mui/icons-material/CheckOutlined';
import CloseOutlined from '@mui/icons-material/CloseOutlined';
import ExpandMoreOutlined from '@mui/icons-material/ExpandMoreOutlined';
import PictureAsPdfOutlined from '@mui/icons-material/PictureAsPdfOutlined';
import UndoOutlined from '@mui/icons-material/UndoOutlined';
import { ThreeTonDataGrid } from 'shared/components/3TonDataGrid';
import { apiError } from '../../api/http';
import { API, etapasAutorizacao, formatarDataHora, formatarEspera, ROTULO_REENVIO_DIRETORIA, semEdicao } from './autorizacaoUi';
import { ParecerAutorizacao, pendenciaDocumental } from './AutorizacaoIndicadores';
import InfoBadge from '../ui/InfoBadge';

const semTags = [];
const estiloBloco = { p: 2.5, flexShrink: 0 };
const colunasVersoes = [
  { id: 'nome', accessor: (pdf) => pdf.versaoPadrao == null ? pdf.nome : `${pdf.versaoPadrao} - ${pdf.nome}`,
    header: 'Arquivo', minWidth: 160 },
  { id: 'criadoEm', accessor: 'criadoEm', header: 'Data', format: formatarDataHora },
  { id: 'autor', accessor: 'autor', header: 'Responsável' },
  { id: 'revisao', accessor: 'revisaoAutorizacao', header: 'Revisão da autorização' },
  { id: 'etapa', accessor: (pdf) => etapasAutorizacao[pdf.etapa], header: 'Etapa' },
  { id: 'motivo', accessor: 'motivo', header: 'Motivo', visible: false },
  { id: 'estado', accessor: 'situacao', header: 'Situação' },
];
const colunasVersoesLegado = colunasVersoes.filter(({ id }) => !['etapa', 'motivo'].includes(id));

const modalidades = { MANUAL: 'Declaração de assinatura', CONFERENCIA_EXTERNA: 'Resultado do ITI declarado',
  CMS_E_CONFERENCIA_EXTERNA: 'Integridade CMS verificada e resultado do ITI declarado' };

function TabelaSignatarios({ signatarios, guiado, sequencial, podeAgir, conferir, rejeitar }) {
  const exibeAcoes = podeAgir && signatarios.some((s) => !guiado || s.podeConferir);
  return <TableContainer component={Paper} variant="outlined" role="region" tabIndex={0}
    aria-label="Rolagem da tabela de signatários"
    sx={{ flexShrink: 0, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
    <Table size="small" aria-label="Signatários da autorização" sx={{
      minWidth: 360,
      '& .MuiTableCell-root': { px: 1.25, py: 0.75, fontSize: '0.8125rem', lineHeight: 1.3, overflowWrap: 'anywhere' },
      '& .MuiTableBody-root tr:last-child > *': { borderBottom: 0 },
      '@media (pointer: fine)': { '& .MuiIconButton-root': { minWidth: 32, minHeight: 32 } },
    }}>
      <TableHead>
        <TableRow>
          <TableCell scope="col">Signatários da autorização</TableCell>
          <TableCell scope="col">Nome completo</TableCell>
          <TableCell scope="col" sx={{ minWidth: 68 }}>{sequencial ? 'Assinatura' : 'Etapa'}</TableCell>
          <TableCell scope="col" sx={{ minWidth: 110 }}>{sequencial ? 'Conferência' : 'Situação'}</TableCell>
          {exibeAcoes && <TableCell scope="col" align="right">Ações</TableCell>}
        </TableRow>
      </TableHead>
      <TableBody>
        {signatarios.length === 0 && <TableRow>
          <TableCell colSpan={4} sx={{ color: 'text.secondary' }}>Nenhum signatário registrado.</TableCell>
        </TableRow>}
        {signatarios.map((s) => {
          const situacao = s.situacao || (s.conferidoEm ? 'Assinatura conferida' : 'Pendente');
          const cor = situacao === 'Assinatura conferida' ? 'success' : s.rejeicao ? 'error' : 'default';
          const registro = s.rejeicao?.registradaEm || ((!sequencial || s.conferida) && s.conferidoEm);
          const funcao = s.funcao === 'Chefe responsável pela atividade' ? 'Chefe da seção' : s.funcao;
          const detalhes = [
            ['Seção', s.secao],
            [s.rejeicao ? 'Rejeitada em' : 'Conferida em', registro && formatarDataHora(registro)],
            ['Conferente', s.rejeicao?.usuario || (registro && s.conferente)],
            ['Versão conferida', sequencial ? s.versaoConferida : s.versaoPadrao],
            ['Modalidade', sequencial && (modalidades[s.modalidade] || s.modalidade)],
            ['Observação', s.rejeicao?.motivo || (registro && s.observacao)],
          ].filter(([, valor]) => valor != null && valor !== '');
          const indicador = <Chip size="small" variant="outlined" color={cor} label={situacao} sx={{
            height: 'auto', minWidth: 0, fontSize: 'inherit', lineHeight: 1.2,
            '& .MuiChip-label': { whiteSpace: 'normal', px: 1.25, py: 0.25 },
          }} />;
          return <TableRow key={s.papel}>
            <TableCell>{funcao}</TableCell>
            <TableCell component="th" scope="row">{s.nome}</TableCell>
            <TableCell>{sequencial ? (s.assinatura ? <Stack>
              <span>{s.papel === 'PRESIDENTE' ? 'Autoconfirmada' : 'Declarada'} · Versão {s.versaoAssinatura}</span>
              <Typography variant="caption" color="text.secondary">{formatarDataHora(s.assinatura.registradaEm)}</Typography>
            </Stack> : s.situacao) : s.etapa || '—'}</TableCell>
            <TableCell>
              {detalhes.length ? <Box component="details" sx={{ '&[open] > summary > svg': { transform: 'rotate(180deg)' } }}>
                <Box component="summary" sx={{ display: 'flex', alignItems: 'center', cursor: 'pointer',
                  '&::-webkit-details-marker': { display: 'none' } }}>
                  {indicador}
                  <ExpandMoreOutlined sx={{ fontSize: 16, flexShrink: 0 }} />
                </Box>
                {detalhes.map(([rotulo, valor]) => <Typography key={rotulo} component="div" variant="caption"
                  color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>
                  {rotulo} · {valor}
                </Typography>)}
              </Box> : indicador}
            </TableCell>
            {exibeAcoes && <TableCell align="right" sx={{ width: '1%', whiteSpace: 'nowrap' }}>
              {(guiado ? s.podeConferir && !s.conferida : !s.conferidoEm) && <Tooltip title="Conferir assinatura">
                <IconButton size="small" color="primary" aria-label="Conferir assinatura" onClick={() => conferir(s)}>
                  <CheckOutlined fontSize="small" />
                </IconButton>
              </Tooltip>}
              {guiado && s.podeConferir && <Tooltip title="Rejeitar assinatura">
                <IconButton size="small" color="error" aria-label="Rejeitar assinatura" onClick={() => rejeitar(s)}>
                  <CloseOutlined fontSize="small" />
                </IconButton>
              </Tooltip>}
              {!guiado && s.conferidoEm && <Tooltip title="Revogar conferência">
                <IconButton size="small" aria-label="Revogar conferência" onClick={() => conferir(s)}>
                  <UndoOutlined fontSize="small" />
                </IconButton>
              </Tooltip>}
            </TableCell>}
          </TableRow>;
        })}
      </TableBody>
    </Table>
  </TableContainer>;
}

const situacoesDocumento = {
  NAO_EMITIDO: ['PDF padrão não emitido', 'default'],
  ATUALIZADO: ['PDF padrão atualizado', 'success'],
  DESATUALIZADO: ['PDF padrão desatualizado', 'warning'],
  ASSINADO: ['PDF assinado pela chefia', 'success'],
};

function DocumentosSequenciais({ doc, abrirPdf, iniciar, conferir, rejeitar, ocupado, sujo }) {
  const fluxo = doc.workflow;
  const vigente = doc.versoesDocumentais.find((p) => p.id === fluxo.documento.vigenteId);
  const assinado = doc.pdfs.find((p) => p.tipo === 'ASSINADO');
  const aberto = !['AUTORIZADA', 'CANCELADA', 'INDEFERIDA'].includes(doc.situacao);
  const [rotuloDocumento, corDocumento] = situacoesDocumento[fluxo.documento.situacao] || [];
  return <Stack spacing={2} sx={{ minWidth: 0 }}>
    <Paper component="section" aria-label="Situação da autorização" variant="outlined" sx={{ p: 4 }}>
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 2, mb: 1, alignItems: 'center' }}>
        <InfoBadge context="autorizacaoAtividade" value={fluxo.situacao} />
        <ParecerAutorizacao decisao={doc.parecer?.decisao} situacao={doc.situacao} />
        <Typography variant="subtitle2">{etapasAutorizacao[fluxo.etapaAtual]}</Typography>
      </Stack>
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 2 }}>
        {fluxo.responsavel && <Typography variant="body2">Responsável · {fluxo.responsavel}</Typography>}
        <Typography variant="body2">Início da etapa · {formatarDataHora(fluxo.inicioEtapa)}</Typography>
        {aberto && <Typography variant="body2">Em espera · {formatarEspera(fluxo.inicioEtapa)}</Typography>}
        <Typography variant="body2">Última movimentação · {formatarDataHora(doc.ultimaAtualizacao)}</Typography>
      </Stack>
      {doc.parecer && <Typography variant="body2" color="text.secondary" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>
        {doc.parecer.usuario} · {formatarDataHora(doc.parecer.registradoEm)}
        {' '}{doc.parecer.justificativa || doc.parecer.observacao}
      </Typography>}
      {doc.acoes.devolver && <Button size="small" disabled={ocupado || sujo} onClick={() => iniciar('devolver')}>
        Solicitar correção documental
      </Button>}
      {doc.acoes['devolver-para-ajustes'] && !doc.acoes.parecer && <Button size="small" disabled={ocupado || sujo}
        onClick={() => iniciar('devolver-para-ajustes')}>Devolver para ajustes</Button>}
    </Paper>
    <Paper component="section" aria-label="Documento vigente" variant="outlined" sx={{ p: 4 }}>
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 1 }}>
        <Typography variant="subtitle2">PDF padrão</Typography>
        {rotuloDocumento && <Chip size="small" variant="outlined" label={rotuloDocumento} color={corDocumento} />}
      </Stack>
      {fluxo.documento.orientacao && <Typography variant="body2" sx={{ mb: 1 }}>{fluxo.documento.orientacao}</Typography>}
      {vigente ? <>
        <Typography variant="body2">Versão {vigente.versaoDocumento} · {vigente.situacao} · {vigente.nome}</Typography>
        <Typography variant="body2" color="text.secondary">
          {formatarDataHora(vigente.criadoEm)} · {vigente.autor || '—'} · {etapasAutorizacao[vigente.etapa] || '—'}
        </Typography>
      </> : null}
      <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1, mt: 1 }}>
        {vigente && <>
          <Button size="small" disabled={ocupado} onClick={() => abrirPdf(`versao/${vigente.id}`, true)}>Visualizar PDF</Button>
          {fluxo.proximaAcao.codigo !== 'preparar-assinatura' &&
            <Button size="small" disabled={ocupado} onClick={() => abrirPdf(`versao/${vigente.id}`, false)}>
              {vigente.tipo === 'ORIGINAL' ? 'Baixar PDF padrão' : 'Baixar PDF assinado'}
            </Button>}
        </>}
        {doc.acoes.anexar && doc.assinadorUrl && <Button size="small" href={doc.assinadorUrl} target="_blank"
          rel="noopener noreferrer">Assinar no GOV.BR</Button>}
        {doc.acoes.conferir && doc.validadorUrl && <Button size="small" href={doc.validadorUrl} target="_blank"
          rel="noopener noreferrer">Validar no ITI</Button>}
        {doc.acoes.anexar && ['finalizar', 'encaminhar', 'autorizar'].includes(fluxo.proximaAcao.codigo) &&
          <Button size="small" disabled={ocupado || sujo} onClick={() => iniciar('anexar')}>Substituir PDF assinado</Button>}
        {doc.acoes.emitir && vigente && <Button size="small" disabled={ocupado || sujo}
          onClick={() => iniciar('emitir')}>Reemitir PDF padrão</Button>}
        {doc.descricao && <Button size="small" disabled={ocupado || sujo}
          onClick={() => abrirPdf('detalhado', true)}>Visualizar autorização detalhada</Button>}
      </Stack>
    </Paper>
    <TabelaSignatarios signatarios={doc.signatarios} guiado sequencial podeAgir={assinado && doc.acoes.conferir && !sujo && !ocupado}
      conferir={(s) => conferir(s, assinado)} rejeitar={rejeitar} />
    {doc.revisoesAnteriores?.map(({ revisao, parecer, signatarios }) => <Box component="details" key={revisao}>
      <Typography component="summary" variant="subtitle2" sx={{ cursor: 'pointer', mb: 1 }}>
        Parecer, assinaturas e conferências da revisão {revisao}
      </Typography>
      {parecer && <Stack spacing={1} sx={{ mb: 1, alignItems: 'flex-start', overflowWrap: 'anywhere' }}>
        <ParecerAutorizacao decisao={parecer.decisao} />
        <Typography variant="body2">{parecer.usuario} · {formatarDataHora(parecer.registradoEm)}</Typography>
        {parecer.observacao && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{parecer.observacao}</Typography>}
      </Stack>}
      <TabelaSignatarios signatarios={signatarios} guiado sequencial={signatarios.some((s) => s.assinatura)} />
    </Box>)}
    <Box component="details" sx={{ minWidth: 0 }}>
      <Typography component="summary" variant="subtitle2" sx={{ cursor: 'pointer', mb: 1 }}>Histórico de versões</Typography>
      <ThreeTonDataGrid gridId="aae-versoes-documentais" ariaLabel="Versões do documento"
        rows={doc.versoesDocumentais} columns={colunasVersoes} getRowId={(p) => p.id} permissions={semEdicao}
        searchTags={semTags} showFooter={false} compactLayout rowActions={[
          { id: 'visualizar', kind: 'view', label: 'Visualizar PDF', onExecute: (p) => abrirPdf(`versao/${p.id}`, true) },
          { id: 'baixar', label: 'Baixar PDF', onExecute: (p) => abrirPdf(`versao/${p.id}`, false) },
        ]} />
    </Box>
  </Stack>;
}

export default function AutorizacaoDocumentos({ doc, abrirPdf, iniciar, conferir, rejeitar, ocupado, sujo,
  aba = 'signatarios', alterarAba }) {
  const idSecoes = useId();
  if (!doc?.id) return <Alert severity="info">Salve o rascunho para visualizar a prévia do PDF.</Alert>;
  if (doc.workflow?.sequencial) return <DocumentosSequenciais {...{ doc, abrirPdf, iniciar, conferir, rejeitar, ocupado, sujo }} />;
  const original = doc.pdfs.find((pdf) => pdf.tipo === 'ORIGINAL');
  const atual = doc.pdfs.find((pdf) => pdf.tipo === 'ASSINADO');
  const guiado = Boolean(doc.workflow);
  const rascunho = ['RASCUNHO', 'DEVOLVIDA'].includes(doc.situacao);
  const podeAnexar = Boolean(original && doc.acoes.anexar);
  const mostrarAnexo = podeAnexar || (rascunho && (doc.acoes.finalizar || doc.acoes.parecer));
  const pendencia = guiado ? undefined : pendenciaDocumental(doc.situacao, doc.parecer?.decisao, Boolean(atual));
  const nomeModelo = original?.modelo === 'PADRAO' ? 'Autorização Padrão'
    : original?.modelo === 'DETALHADO' ? 'Autorização Detalhada' : 'Modelo legado';
  return <Stack spacing={1.5} sx={{ minHeight: 0, flex: 1 }}>
    <Paper component="section" variant="outlined" aria-labelledby={`${idSecoes}-relatorios`} sx={estiloBloco}>
      <Typography id={`${idSecoes}-relatorios`} variant="subtitle2">{rascunho ? 'Prévia e relatórios' : 'Relatórios'}</Typography>
      {doc.acoes.pdf && <>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, my: 0.5 }}>
          {(!guiado || !original) && <Button size="small" variant="outlined" startIcon={<PictureAsPdfOutlined />} disabled={ocupado || sujo}
            onClick={() => abrirPdf('padrao', true)}>
            {rascunho ? 'Prévia da autorização padrão' : 'Visualizar autorização padrão'}
          </Button>}
          {guiado && doc.acoes.emitir && <Button size="small" disabled={ocupado || sujo}
            onClick={() => iniciar('emitir')}>{original ? 'Reemitir autorização padrão' : 'Emitir autorização padrão'}</Button>}
          {(!guiado || doc.descricao) && <Button size="small" startIcon={<PictureAsPdfOutlined />} disabled={ocupado || sujo}
            onClick={() => abrirPdf('detalhado', true)}>{guiado ? 'Emitir autorização detalhada' : 'Visualizar relatório detalhado'}</Button>}
        </Stack>
        {!rascunho && original?.modelo === 'LEGADO' && <Typography variant="caption" color="text.secondary">
          Autorização Padrão · Visualização complementar para esta emissão
        </Typography>}
      </>}
    </Paper>
    <Paper component="section" variant="outlined" aria-labelledby={`${idSecoes}-oficial`}
      sx={{ ...estiloBloco, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Typography id={`${idSecoes}-oficial`} variant="subtitle2">Documento oficial</Typography>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="body2">Parecer administrativo</Typography>
        <ParecerAutorizacao decisao={doc.parecer?.decisao} situacao={doc.situacao} />
        {doc.acoes.parecer && <Button size="small" disabled={ocupado || sujo}
          onClick={() => iniciar('parecer')}>{doc.parecer ? 'Alterar parecer' : 'Registrar parecer'}</Button>}
        {doc.acoes.devolver && <Button size="small" disabled={ocupado || sujo}
          onClick={() => iniciar('devolver')}>Devolver para correção</Button>}
      </Stack>
      {doc.parecer && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
        {doc.parecer.usuario} · {formatarDataHora(doc.parecer.registradoEm)}
        {doc.parecer.justificativa && `\n${doc.parecer.justificativa}`}
        {doc.parecer.observacao && `\n${doc.parecer.observacao}`}
      </Typography>}
      {!original && !rascunho && <Typography variant="body2" color="text.secondary">
        PDF oficial indisponível.
      </Typography>}
      {!guiado && rascunho && doc.assinadorUrl && <Typography variant="body2" color="text.secondary">
        Use o PDF oficial emitido para assinar no GOV.BR.
      </Typography>}
      {original && <Typography variant="body2" color="text.secondary">
        {nomeModelo}{original.versaoPadrao ? ` · Versão ${original.versaoPadrao}`
          : original.modeloVersao ? ` · Versão ${original.modeloVersao}` : ''}
      </Typography>}
      {guiado && sujo && <Typography variant="caption" color="text.secondary">Salve as alterações antes de emitir ou anexar PDFs.</Typography>}
      {guiado && doc.workflow.documento.vigente && doc.acoes.anexar && <Typography variant="body2" color="text.secondary">
        Baixe {atual ? 'a última via assinada' : 'a autorização padrão'}, assine no GOV.BR, salve o PDF e volte para anexar o arquivo.
      </Typography>}
      {(original || (rascunho && doc.assinadorUrl)) && <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        {original && <>
          <Button size="small" disabled={ocupado} onClick={() => abrirPdf('original', true)}>
            {guiado ? 'Visualizar autorização padrão' : 'Visualizar PDF original'}
          </Button>
          <Button size="small" disabled={ocupado} onClick={() => abrirPdf('original', false)}>
            {guiado ? 'Baixar autorização padrão' : 'Baixar PDF original'}
          </Button>
        </>}
        {(guiado ? doc.workflow.documento.vigente && doc.acoes.anexar && !sujo : doc.assinadorUrl) &&
          <Button size="small" href={guiado ? 'https://assinador.iti.br/' : doc.assinadorUrl} target="_blank"
            rel="noopener noreferrer">{guiado ? 'Assinar no GOV.BR' : 'Abrir assinador GOV.BR'}</Button>}
      </Stack>}
      {(original || mostrarAnexo) &&
      <Box>
        <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1.5 }}>
          <Typography variant="subtitle2" sx={{ flexShrink: 0 }}>PDF assinado</Typography>
          {atual && <Typography variant="caption" color="text.secondary" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {atual.nome}
          </Typography>}
        </Stack>
        {!atual && <Typography variant="body2" color="text.secondary">
          {rascunho && !guiado ? 'O envio é liberado após a emissão do PDF oficial.'
            : podeAnexar ? 'Assine o PDF oficial no GOV.BR e anexe aqui o arquivo assinado.' : 'Nenhum PDF assinado vigente.'}
        </Typography>}
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          {atual && <>
            <Button size="small" disabled={ocupado} onClick={() => abrirPdf('assinado', true)}>Visualizar PDF assinado</Button>
            <Button size="small" disabled={ocupado} onClick={() => abrirPdf('assinado', false)}>Baixar PDF assinado</Button>
            {(guiado || doc.validadorUrl) && <Button size="small" href={guiado ? 'https://validar.iti.gov.br/' : doc.validadorUrl}
              target="_blank" rel="noopener noreferrer">{guiado ? 'Validar no ITI' : 'Abrir validador ITI'}</Button>}
          </>}
          {mostrarAnexo && (!guiado || podeAnexar) && <Button size="small" disabled={ocupado || sujo || !podeAnexar} onClick={() => iniciar('anexar')}>
            {atual ? (guiado ? 'Substituir PDF assinado' : 'Substituir PDF') : 'Anexar PDF assinado'}
          </Button>}
          {atual && podeAnexar && <Button size="small" color="error" disabled={ocupado || sujo}
            onClick={() => iniciar('removerPdf')}>Remover PDF</Button>}
        </Stack>
      </Box>}
    </Paper>
    <Box sx={{ minWidth: 0, flexShrink: 0 }}>
      <Tabs value={aba} onChange={(_, valor) => alterarAba(valor)} aria-label="Abas da documentação"
        variant="scrollable" scrollButtons="auto" sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="signatarios" label="Signatários" id={`${idSecoes}-aba-signatarios`} aria-controls={`${idSecoes}-signatarios`} />
        <Tab value="versoes" label="Histórico de versões" id={`${idSecoes}-aba-versoes`} aria-controls={`${idSecoes}-versoes`} />
      </Tabs>
      <Box role="tabpanel" id={`${idSecoes}-signatarios`} aria-labelledby={`${idSecoes}-aba-signatarios`}
        hidden={aba !== 'signatarios'} sx={{ pt: 1.5 }}>
        {aba === 'signatarios' && (original ? <Stack spacing={1.5}>
          {!guiado && <Typography variant="subtitle2">
            Conferência manual das assinaturas ({doc.signatarios.filter((s) => s.conferidoEm).length}/{doc.signatarios.length})
          </Typography>}
          {atual && pendencia && <Typography variant="body2" color="text.secondary">{pendencia}</Typography>}
          {doc.situacao === 'ASSINATURAS_CONCLUIDAS' && doc.parecer?.decisao === 'INDEFERIDA' &&
            <Typography variant="body2" color="text.secondary">Indeferimento conferido.</Typography>}
          <TabelaSignatarios signatarios={doc.signatarios} guiado={guiado} podeAgir={atual && doc.acoes.conferir && !sujo && !ocupado}
            conferir={(s) => conferir(s, atual)} rejeitar={rejeitar} />
        </Stack> : <Typography variant="body2" color="text.secondary">Nenhum signatário registrado.</Typography>)}
      </Box>
      <Box role="tabpanel" id={`${idSecoes}-versoes`} aria-labelledby={`${idSecoes}-aba-versoes`}
        hidden={aba !== 'versoes'} sx={{ pt: 1.5 }}>
        {aba === 'versoes' && (doc.versoesDocumentais?.length > 0
          ? <ThreeTonDataGrid gridId="aae-versoes-documentais" ariaLabel="Versões do documento"
            rows={doc.versoesDocumentais} columns={colunasVersoesLegado} getRowId={(p) => p.id} permissions={semEdicao}
            searchTags={semTags} showFooter={false} compactLayout rowActions={[{
              id: 'visualizar', label: 'Visualizar PDF', placement: 'toolbar',
              onExecute: (p) => abrirPdf(`versao/${p.id}`, true),
            }]} />
          : <Typography variant="body2" color="text.secondary">Nenhuma versão registrada.</Typography>)}
      </Box>
    </Box>
  </Stack>;
}

export function AcaoAutorizacao({ tipo, doc, assinante, fechar, concluido }) {
  const parecer = tipo === 'parecer';
  const reenvio = tipo === 'finalizar';
  const conferir = tipo === 'conferir';
  const sequencial = doc.workflow?.sequencial;
  const [decisao, setDecisao] = useState(parecer ? doc.parecer?.decisao || '' : '');
  const [motivo, setMotivo] = useState(parecer ? doc.parecer?.justificativa || '' : '');
  const [observacao, setObservacao] = useState('');
  const [confirmaOriginal, setConfirmaOriginal] = useState(false);
  const [assinaturaPropria, setAssinaturaPropria] = useState(false);
  const [validacaoExterna, setValidacaoExterna] = useState(false);
  const [destino, setDestino] = useState(doc.workflow?.destinosDevolucao?.[0] || 'CHEFE');
  const [arquivo, setArquivo] = useState(null);
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState(false);
  const rascunho = useDraftChanges([decisao, motivo, observacao, confirmaOriginal, assinaturaPropria, validacaoExterna, destino]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty || Boolean(arquivo), busy: enviando, onLeave: fechar });
  const enviarFormulario = useExclusiveSubmit(enviar);
  const vigente = doc.pdfs.find((pdf) => pdf.tipo === 'ASSINADO');
  const original = doc.pdfs.find((pdf) => pdf.tipo === 'ORIGINAL');
  const devolverAjustes = tipo === 'devolver-para-ajustes' || parecer && decisao === 'DEVOLVER_PARA_AJUSTES';
  const temEvidencias = vigente || doc.signatarios?.some((s) => s.conferidoEm)
    || doc.versoesDocumentais?.some((p) => p.revisaoAutorizacao === doc.revisao && p.tipo === 'ASSINADO');
  const titulos = {
    anexar: vigente && (!sequencial || vigente.etapa === doc.workflow.etapaAtual) ? 'Substituir PDF assinado' : 'Anexar PDF assinado',
    removerPdf: 'Remover PDF assinado', cancelar: 'Cancelar autorização', revisar: 'Emitir nova revisão',
    'cancelar-atividade': 'Cancelar atividade compartilhada',
    parecer: 'Registrar parecer', devolver: sequencial ? 'Solicitar correção documental' : 'Devolver para correção',
    'devolver-para-ajustes': 'Devolver para ajustes', finalizar: ROTULO_REENVIO_DIRETORIA, rejeitar: 'Rejeitar assinatura',
    conferir: 'Registrar conferência', regularizar: 'Reabrir tramitação',
  };
  const titulo = devolverAjustes ? titulos['devolver-para-ajustes'] : titulos[tipo];
  const acoesBotao = { anexar: 'attach', removerPdf: 'delete', cancelar: 'cancelRecord', 'cancelar-atividade': 'cancelRecord',
    revisar: 'send', devolver: 'returnForAdjustment', finalizar: 'send', rejeitar: 'reject', conferir: 'confirm', regularizar: 'returnForAdjustment' };
  const acaoParecer = decisao === 'INDEFERIDA' ? 'reject' : 'confirm';
  const acaoBotao = devolverAjustes ? 'returnForAdjustment' : parecer ? acaoParecer : acoesBotao[tipo] || 'confirm';
  const precisaMotivo = parecer ? decisao === 'INDEFERIDA' || devolverAjustes
    : !conferir && (tipo !== 'anexar' || Boolean(vigente && (!sequencial || vigente.etapa === doc.workflow.etapaAtual)));
  async function enviar(event) {
    event.preventDefault();
    setEnviando(true);
    setErro('');
    const url = `${API}/${doc.id}`;
    try {
      let resposta;
      if (tipo === 'anexar') {
        if (!arquivo || arquivo.size > doc.limitePdfMb * 1024 * 1024 || !/\.pdf$/i.test(arquivo.name)) {
          throw new Error(`Selecione um PDF de até ${doc.limitePdfMb} MB.`);
        }
        resposta = await axios.post(`${url}/pdf/assinado`, arquivo, {
          headers: { 'Content-Type': 'application/pdf', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) },
          params: { versao: doc.versao, motivo, confirmado: !doc.fluxoGuiado || confirmaOriginal ? '1' : '0', originalId: original?.id,
            ...(sequencial && { baseId: doc.workflow.documento.baseAssinaturaId, assinaturaPropria: assinaturaPropria ? '1' : '0',
              integridadeConfirmada: confirmaOriginal ? '1' : '0', validacaoExterna: validacaoExterna ? '1' : '0' }) },
        });
      } else if (tipo === 'removerPdf') {
        resposta = await axios.delete(`${url}/pdf/assinado`, { data: { versao: doc.versao, motivo, confirmado: true } });
      } else {
        const campos = devolverAjustes ? { motivo, revisao: doc.revisao, ...(parecer && { decisao }) }
          : reenvio ? { ajustes: motivo, revisao: doc.revisao }
          : parecer ? { decisao, justificativa: motivo, observacao } : conferir || tipo === 'rejeitar'
          ? { papel: assinante.papel, documentoId: vigente.id, sha256: vigente.sha256, conferida: conferir,
            confirmado: conferir ? confirmaOriginal : true, observacao: conferir ? observacao : motivo }
          : { motivo, ...(sequencial && tipo === 'devolver' && { tipo: 'DOCUMENTAL', destino }) };
        resposta = await axios.post(`${url}/acoes/${tipo === 'rejeitar' ? 'conferir' : tipo}`, { versao: doc.versao, ...campos });
      }
      concluido(resposta.data);
    } catch (error) {
      setErro(apiError(error, error.response ? 'Não foi possível concluir a ação.' : error.message));
    } finally {
      setEnviando(false);
    }
  }

  return <Dialog open onClose={pedirSaida} fullWidth maxWidth="sm"
    slotProps={{ paper: { component: 'form', onSubmit: enviarFormulario } }}>
    <DialogTitle>{titulo}</DialogTitle>
    <DialogContent dividers>
      <Stack spacing={2}>
        {erro && <Alert severity="error">{erro}</Alert>}
        {!sequencial && vigente && ['anexar', 'removerPdf'].includes(tipo) && <Alert severity="warning">
          Confirme a {tipo === 'anexar' ? 'substituição' : 'remoção'} de {vigente.nome}. As conferências desse PDF serão invalidadas.
        </Alert>}
        {tipo === 'revisar' && <Alert severity="warning">
          Uma nova revisão começa como rascunho e exige todas as assinaturas. A autorização anterior será preservada como cancelada.
        </Alert>}
        {tipo === 'regularizar' && <Alert severity="warning">A chefia deverá emitir e assinar uma nova via e solicitar novo parecer. Os registros anteriores ficarão disponíveis no histórico.</Alert>}
        {sequencial && tipo === 'devolver' && <TextField select label="Responsável pela correção" value={destino}
            onChange={(e) => setDestino(e.target.value)}>
            {doc.workflow.destinosDevolucao.map((papel) => <MenuItem key={papel} value={papel}>
              {papel === 'METODOS' ? 'Diretor de Métodos Educativos' : 'Chefe de Seção'}
            </MenuItem>)}
          </TextField>}
        {devolverAjustes && <Alert severity="warning">
          A autorização será devolvida ao chefe de seção responsável para que sejam realizados os ajustes solicitados.
          O fluxo de aprovação será suspenso até que a autorização seja reenviada para a diretoria.
          {temEvidencias && <> As assinaturas e conferências já realizadas ficarão no histórico. A próxima revisão exigirá novas assinaturas e conferências.</>}
        </Alert>}
        {reenvio && <Alert severity="info">O reenvio encaminha esta revisão para um novo parecer da diretoria e encerra a edição pela chefia.</Alert>}
        {tipo === 'cancelar' && <Alert severity="warning">
          {doc.origemId ? 'O cancelamento afeta a participação desta seção.' : 'O cancelamento afeta esta autorização de origem.'}
          {' '}{doc.pdfs.length} documentos arquivados e {doc.signatarios.filter((s) => s.conferidoEm).length} conferências ficarão no histórico.
          {doc.atividadeId ? ' O cancelamento de toda a atividade é feito no cadastro de atividades.' : ''}
        </Alert>}
        {tipo === 'cancelar-atividade' && <Alert severity="warning">
          {doc.grupo.vinculadas.filter((a) => a.situacao !== 'CANCELADA').map((a) =>
            `${a.numero || `Rascunho nº ${a.id}`} · ${a.secao} · ${a.temOriginal ? 'PDF emitido' : 'PDF pendente'} · ${a.conferidas}/${a.fluxoSequencial ? 2 : 3} conferências`).join(' | ')}
        </Alert>}
        {tipo === 'anexar' && <>
          <Button component="label" variant="outlined" sx={{ alignSelf: 'start' }}>
            Escolher PDF
            <input hidden type="file" accept=".pdf,application/pdf" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
          </Button>
          <Typography variant="body2">{arquivo?.name || `PDF de até ${doc.limitePdfMb} MB`}</Typography>
          {doc.fluxoGuiado && <FormControlLabel
            label={sequencial ? 'Comparei as duas vias e confirmei que os dados e as assinaturas anteriores foram preservados.'
              : `Confirmo que o arquivo corresponde à autorização ${doc.numero}, versão ${original?.versaoPadrao}.`}
            control={<Checkbox checked={confirmaOriginal} onChange={(_, v) => setConfirmaOriginal(v)} />} />}
          {sequencial && <>
            <FormControlLabel label="Confirmo que a via contém a minha assinatura."
              control={<Checkbox checked={assinaturaPropria} onChange={(_, v) => setAssinaturaPropria(v)} />} />
            <FormControlLabel label="Consultei o VALIDAR do ITI e confirmei as assinaturas digitais deste PDF."
              control={<Checkbox checked={validacaoExterna} onChange={(_, v) => setValidacaoExterna(v)} />} />
            {doc.validadorUrl && <Button size="small" href={doc.validadorUrl} target="_blank" rel="noopener noreferrer"
              sx={{ alignSelf: 'start' }}>Abrir validador ITI</Button>}
          </>}
        </>}
        {assinante && <Typography variant="body2">{assinante.nome} · {assinante.funcao}</Typography>}
        {conferir && <>
          <Typography variant="body2">Examine a via vigente e use o VALIDAR do ITI quando houver assinatura digital.</Typography>
          <FormControlLabel label="Verifiquei o conteúdo e a assinatura desta pessoa no PDF vigente."
            control={<Checkbox checked={confirmaOriginal} onChange={(_, v) => setConfirmaOriginal(v)} />} />
        </>}
        {parecer && <TextField select label="Decisão" required value={decisao} onChange={(e) => {
          const escolhida = e.target.value;
          if (devolverAjustes || escolhida === 'DEVOLVER_PARA_AJUSTES') setMotivo('');
          setDecisao(escolhida);
        }}>
          <MenuItem value="DEFERIDA">Deferir</MenuItem>
          {doc.acoes['devolver-para-ajustes'] && <MenuItem value="DEVOLVER_PARA_AJUSTES">Devolver para ajustes</MenuItem>}
          <MenuItem value="INDEFERIDA">Indeferir</MenuItem>
        </TextField>}
        {(parecer && doc.fluxoGuiado && !devolverAjustes || conferir) && <TextField label="Observação" value={observacao} multiline
          slotProps={{ htmlInput: { maxLength: 1000 } }} onChange={(e) => setObservacao(e.target.value)} />}
        {(precisaMotivo || parecer && !doc.fluxoGuiado) && <TextField required={precisaMotivo}
          label={devolverAjustes ? 'Motivo da devolução' : reenvio ? 'Descrição dos ajustes realizados' : parecer ? 'Justificativa' : 'Motivo'}
          value={motivo} multiline minRows={2}
          slotProps={{ htmlInput: { maxLength: 1000 } }} onChange={(e) => setMotivo(e.target.value)} />}
      </Stack>
    </DialogContent>
    <ThreeTonActionBar>
      <ThreeTonButton action="cancel" disabled={enviando} onClick={pedirSaida} />
      <ThreeTonButton action={acaoBotao} loading={enviando} loadingLabel="Processando…" disabled={(tipo === 'anexar' && (!arquivo || doc.fluxoGuiado && !confirmaOriginal || sequencial && !assinaturaPropria))
        || (parecer && !decisao) || (conferir && !confirmaOriginal) || (precisaMotivo && !motivo.trim())}
        type="submit">
        {titulo}
      </ThreeTonButton>
    </ThreeTonActionBar>
  </Dialog>;
}
