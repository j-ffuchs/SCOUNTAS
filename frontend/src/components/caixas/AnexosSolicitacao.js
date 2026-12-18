import React, { useRef, useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, Button, LinearProgress, Stack, Typography, useMediaQuery,
} from '@mui/material';
import AttachFileOutlined from '@mui/icons-material/AttachFileOutlined';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import DownloadOutlined from '@mui/icons-material/DownloadOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGrid } from 'shared/components/3TonDataGrid';
import CollapsibleAlert from 'shared/components/CollapsibleAlert';
import { apiError } from '../../api/http';
import AnexoPreviewModal from '../ui/AnexoPreviewModal';
import { baixar, horario, semEdicao } from '../prestacao/prestacaoUi';
import { painelSolicitacao } from './ParcelasSolicitacao';

const tipos = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const formatos = { 'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPEG', 'image/webp': 'WebP' };
const limite = 8 * 1024 * 1024;
const tamanho = (valor) => valor == null ? '—' : `${Math.ceil(valor / 1024)} KB`;
const rowId = (row) => row.id;

export function useEnvioAnexos() {
  const [fila, setFila] = useState([]);
  const [falhas, setFalhas] = useState([]);
  const [sucessos, setSucessos] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const bloqueado = useRef(false);
  const sequencia = useRef(0);

  function adicionar(arquivos, bytesPersistidos) {
    if (bloqueado.current) return [];
    let total = fila.reduce((soma, row) => soma + row.tamanho, bytesPersistidos);
    const novos = [];
    const invalidos = [];
    for (const arquivo of arquivos) {
      const extensao = arquivo.name.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase();
      const tipo = Object.hasOwn(tipos, extensao) ? tipos[extensao] : null;
      const erro = !tipo || (arquivo.type && arquivo.type !== tipo) ? 'Use PDF, PNG, JPEG ou WebP.'
        : !arquivo.size ? 'O arquivo está vazio.'
          : arquivo.size > limite ? 'Cada arquivo pode ter até 8 MB.'
            : total + arquivo.size > 4 * limite ? 'O total pode ter até 32 MB por documento.' : '';
      if (erro) invalidos.push(`${arquivo.name} · ${erro}`);
      else {
        total += arquivo.size;
        novos.push({ id: `local-${++sequencia.current}`, arquivo, nome: arquivo.name, tipo, tamanho: arquivo.size });
      }
    }
    setFalhas(invalidos);
    setSucessos(0);
    setFila((atual) => [...atual, ...novos]);
    return novos;
  }

  async function enviar(endpoint, onUploaded, selecionados = fila) {
    if (bloqueado.current) return false;
    if (!selecionados.length) return true;
    bloqueado.current = true;
    setEnviando(true);
    setSucessos(0);
    let concluidos = 0;
    for (const row of selecionados) {
      const atualizar = (patch) => setFila((atual) => atual.map((item) => item.id === row.id ? { ...item, ...patch } : item));
      atualizar({ progresso: 0, erro: '' });
      try {
        const { data } = await axios.post(endpoint, row.arquivo, {
          headers: { 'Content-Type': row.tipo, 'X-Nome-Arquivo': encodeURIComponent(row.nome) },
          onUploadProgress: ({ loaded }) => atualizar({ progresso: Math.min(100, Math.round(100 * loaded / row.tamanho)) }),
        });
        onUploaded(data);
        concluidos++;
        setFila((atual) => atual.filter((item) => item.id !== row.id));
      } catch (error) {
        atualizar({ progresso: null, erro: apiError(error, 'Falha ao enviar o arquivo.') });
      }
    }
    setSucessos(concluidos);
    setEnviando(false);
    bloqueado.current = false;
    return concluidos === selecionados.length;
  }

  return { fila, enviando, falhas, sucessos, adicionar, enviar,
    remover: (id) => setFila((atual) => atual.filter((item) => item.id !== id)) };
}

export default function AnexosSolicitacao({
  anexos, envio, endpoint, podeAnexar, podeExcluir, ocupado, aoIncluir, aoExcluir,
}) {
  const largo = useMediaQuery('(min-width: 1440px)');
  const mostraMetadados = useMediaQuery('(min-width: 1280px)');
  const [preview, setPreview] = useState(null);
  const [erro, setErro] = useState('');
  const [arrastando, setArrastando] = useState(false);
  const selecionarArquivos = useRef(null);
  const bloqueado = ocupado || envio.enviando;
  const rows = [...anexos, ...envio.fila];
  const colunas = [{
    id: 'nome', header: 'Arquivo', accessor: 'nome', minWidth: 105, textPreview: true,
    format: (nome, row) => <Box sx={{ minWidth: 0 }}>
      <Typography variant="inherit" noWrap title={nome}>{nome}</Typography>
      {row.erro && <Typography variant="caption" color="error" title={row.erro} noWrap>{row.erro}</Typography>}
      {row.progresso != null && <LinearProgress variant="determinate" value={row.progresso} aria-label={`Enviando ${nome}`} />}
      {row.arquivo && !row.erro && row.progresso == null && <Typography variant="caption" color="text.secondary">Aguardando envio</Typography>}
    </Box>,
  }, ...(mostraMetadados ? [
    { id: 'tipo', header: 'Tipo', accessor: (row) => formatos[row.tipo] ?? row.tipo, minWidth: 50 },
    { id: 'tamanho', header: 'Tamanho', accessor: 'tamanho', format: tamanho, align: 'right', minWidth: 74 },
  ] : []), ...(largo ? [{
    id: 'criadoEm', header: 'Incluído em', accessor: 'criadoEm', format: (valor) => valor ? horario(valor) : '—', minWidth: 114,
  }] : [])];
  async function visualizar(row) {
    setErro('');
    try {
      const blob = row.arquivo ? new Blob([row.arquivo], { type: row.tipo })
        : (await axios.get(endpoint + '/' + row.id, { responseType: 'blob' })).data;
      setPreview({ nome: row.nome, tipo: row.tipo, blob });
    } catch {
      setErro('Não foi possível visualizar o arquivo.');
    }
  }
  function escolher(arquivos) {
    if (!podeAnexar || bloqueado || !arquivos.length) return;
    const novos = envio.adicionar(arquivos, anexos.reduce((soma, row) => soma + (row.tamanho ?? 0), 0));
    if (endpoint && novos.length) envio.enviar(endpoint, aoIncluir, novos);
  }
  function remover(row) {
    if (row.arquivo) envio.remover(row.id);
    else return aoExcluir(row).catch((error) => setErro(apiError(error, 'Não foi possível excluir o arquivo.')));
  }

  return <Box component="section" aria-label="Anexos" sx={{ ...painelSolicitacao, ...(arrastando && { borderColor: 'primary.main', bgcolor: 'action.hover' }) }}
    onDragOver={podeAnexar ? (event) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = bloqueado ? 'none' : 'copy';
      setArrastando(!bloqueado);
    } : undefined}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setArrastando(false); }}
    onDrop={podeAnexar ? (event) => {
      event.preventDefault();
      setArrastando(false);
      escolher(event.dataTransfer.files);
    } : undefined}>
    <Stack spacing={1}>
      <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', gap: 1 }}>
        <Typography component="h2" variant="subtitle1" fontWeight={650}>Anexos</Typography>
        <Typography variant="body2" color="text.secondary">{rows.length} {rows.length === 1 ? 'arquivo' : 'arquivos'}</Typography>
      </Stack>
      {erro && <Alert severity="error" onClose={() => setErro('')}>{erro}</Alert>}
      {envio.falhas.length === 1 && <CollapsibleAlert severity="warning" summary={envio.falhas[0]} />}
      {envio.falhas.length > 1 && <CollapsibleAlert severity="warning" summary={`${envio.falhas.length} arquivos recusados.`}>
        {envio.falhas.map((falha, index) => <Typography key={index} variant="body2">{falha}</Typography>)}
      </CollapsibleAlert>}
      {envio.enviando && <LinearProgress aria-label="Upload de anexos em andamento" />}
      {envio.sucessos > 0 && <Typography variant="caption" color="success.main" role="status">
        {envio.sucessos === 1 ? '1 arquivo enviado.' : `${envio.sucessos} arquivos enviados.`}
      </Typography>}
      <ThreeTonDataGrid gridId="caixas-solicitacao-anexos" ariaLabel="Arquivos anexados" columns={colunas}
        rows={rows} getRowId={rowId} autoHeight density="compact" compactLayout pagination={rows.length > 4} defaultPageSize={4}
        pageSizeOptions={[4, 8]} showFooter={false} persistPreferences={false} emptyMessage="Nenhum arquivo anexado."
        permissions={semEdicao}
        rowActions={[
          { id: 'visualizar', label: 'Visualizar', icon: <VisibilityOutlined fontSize="small" />, placement: 'toolbar', primary: true,
            visible: (row) => Boolean((endpoint || row.arquivo) && formatos[row.tipo]), onExecute: visualizar },
          { id: 'baixar', label: 'Baixar', icon: <DownloadOutlined fontSize="small" />, placement: 'toolbar',
            visible: (row) => Boolean(endpoint && !row.arquivo), onExecute: (row) => baixar(endpoint + '/' + row.id, row.nome)
              .catch((error) => setErro(apiError(error, 'Não foi possível baixar o arquivo.'))) },
          { id: 'excluir', kind: 'delete', label: 'Excluir anexo', icon: <DeleteOutlined fontSize="small" />, placement: 'toolbar',
            visible: (row) => Boolean(row.arquivo || podeExcluir), disabled: () => bloqueado, onExecute: remover },
        ]}
        renderDetail={(row) => <Stack spacing={0.5} sx={{ p: 1 }}>
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{row.nome}</Typography>
          <Typography variant="body2">{formatos[row.tipo] ?? row.tipo} · {tamanho(row.tamanho)}
            {row.criadoEm && ` · Incluído em ${horario(row.criadoEm)}`}</Typography>
          {row.erro && <Typography variant="body2" color="error">{row.erro}</Typography>}
        </Stack>}
        toolbarStart={podeAnexar && <>
          <Button type="button" size="small" startIcon={<AttachFileOutlined />} disabled={bloqueado}
            sx={{ whiteSpace: 'nowrap' }} onClick={() => selecionarArquivos.current?.click()}>Anexar arquivos</Button>
          <input ref={selecionarArquivos} type="file" hidden multiple aria-label="Anexar arquivos" disabled={bloqueado}
            accept=".pdf,.png,.jpg,.jpeg,.webp"
            onChange={(event) => { escolher(event.target.files); event.target.value = ''; }} />
        </>}
        toolbar={endpoint && podeAnexar && envio.fila.length > 0 && <Button size="small" type="button"
          disabled={bloqueado} onClick={() => envio.enviar(endpoint, aoIncluir)}>Reenviar</Button>} />
      {podeAnexar && <Typography variant="caption" color="text.secondary">Solte arquivos aqui. PDF, PNG, JPEG ou WebP, até 8 MB por arquivo.</Typography>}
    </Stack>
    {preview && <AnexoPreviewModal anexo={preview} fechar={() => setPreview(null)} />}
  </Box>;
}
