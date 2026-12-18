import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  Alert, Box, ButtonBase, Checkbox, FormControlLabel, LinearProgress, MenuItem, Paper, Stack, TextField, Typography,
} from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { apiError } from '../../api/http';
import PageShell from '../ui/PageShell';
import ImportacaoPaxtuRelatorio from './ImportacaoPaxtuRelatorio';

const ENDPOINT = '/api/associados/importar-paxtu';
const LIMITE_ARQUIVO = 1024 * 1024;
const DATA_HORA_GRUPO = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});

async function lerArquivo(file) {
  if (!/\.json$/i.test(file.name) || file.name.length > 255) throw new Error('Selecione um arquivo com extensão .json e nome válido.');
  if (file.size > LIMITE_ARQUIVO) throw new Error('O arquivo deve ter no máximo 1 MB.');
  const conteudo = await file.text();
  if (!conteudo.trim()) throw new Error('O arquivo está vazio.');
  let dados;
  try {
    dados = JSON.parse(conteudo);
  } catch {
    throw new Error('O arquivo deve conter apenas JSON válido. Remova marcações Markdown e texto fora do JSON.');
  }
  if (!dados || typeof dados !== 'object') throw new Error('O JSON deve conter um objeto ou um array de objetos.');
  if (Array.isArray(dados) && !dados.length) throw new Error('O arquivo JSON não tem registros.');
  return { arquivo: file.name, conteudo };
}

export default function ImportacaoPaxtuPage() {
  const input = useRef(null);
  const [arquivo, setArquivo] = useState(null);
  const [ramos, setRamos] = useState(null);
  const [erroRamos, setErroRamos] = useState('');
  const [ramoId, setRamoId] = useState('');
  const [situacao, setSituacao] = useState('');
  const [arrastando, setArrastando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useUnsavedChanges({ dirty: Boolean(arquivo), busy: ocupado });
  const [erro, setErro] = useState('');
  const [previa, setPrevia] = useState(null);
  const [resultado, setResultado] = useState(null);
  const [sessoesPorRamo, setSessoesPorRamo] = useState({});
  const [previsaoDesatualizada, setPrevisaoDesatualizada] = useState(false);
  const [inativarAusentes, setInativarAusentes] = useState(false);
  const [confirmarEmMassa, setConfirmarEmMassa] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    axios.get('/api/ramos', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setRamos(data); })
      .catch((error) => {
        if (!controller.signal.aborted) setErroRamos(apiError(error, 'Não foi possível carregar os ramos.'));
      });
    return () => controller.abort();
  }, []);

  function limparConfirmacao() {
    setInativarAusentes(false);
    setConfirmarEmMassa(false);
  }

  function limparPrevia() {
    setPrevia(null);
    setResultado(null);
    setSessoesPorRamo({});
    setPrevisaoDesatualizada(false);
    limparConfirmacao();
    setErro('');
  }

  async function selecionar(file) {
    if (!file || ocupado) return;
    setOcupado(true);
    setArquivo(null);
    limparPrevia();
    try {
      setArquivo(await lerArquivo(file));
    } catch (error) {
      setErro(error.message || 'Não foi possível ler o arquivo.');
    } finally {
      setOcupado(false);
    }
  }

  async function processar(confirmar) {
    setErro('');
    setOcupado(true);
    try {
      const { data } = await axios.post(confirmar ? ENDPOINT : `${ENDPOINT}/previa`, {
        ...arquivo,
        ramoId: Number(ramoId),
        situacao,
        sessoesPorRamo,
        ...(confirmar && {
          token: previa.token,
          inativarAusentes,
          confirmarInativacaoEmMassa: confirmarEmMassa,
        }),
      });
      if (confirmar) {
        setResultado(data);
        setPrevia(null);
        setArquivo(null);
        setSituacao('');
        setSessoesPorRamo({});
      } else {
        setPrevia(data);
      }
      setPrevisaoDesatualizada(false);
      limparConfirmacao();
    } catch (error) {
      const novaPrevia = error.response?.data?.previa;
      if (novaPrevia) {
        setPrevia(novaPrevia);
        setPrevisaoDesatualizada(false);
        limparConfirmacao();
      }
      setErro(apiError(error, 'Não foi possível processar o arquivo.'));
    } finally {
      setOcupado(false);
    }
  }

  function escolherSessao(ramoId, value) {
    setSessoesPorRamo((atual) => {
      const proximo = { ...atual };
      if (value) proximo[ramoId] = Number(value);
      else delete proximo[ramoId];
      return proximo;
    });
    setPrevisaoDesatualizada(true);
    limparConfirmacao();
  }

  const ausentes = previa?.relatorio.totais.inativados ?? 0;
  const motivos = previa?.inativacao.motivosConfirmacao ?? [];
  const faltaConfirmarEmMassa = inativarAusentes && motivos.length > 0 && !confirmarEmMassa;

  return (
    <PageShell>
      <Stack spacing={4} useFlexGap>
        <Typography component="h1" variant="h1">Importação de Associados do PAXTU</Typography>
        <Paper variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
          <Stack spacing={3} useFlexGap>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} useFlexGap>
              <TextField
                select required label="Ramo" value={ramoId} disabled={ocupado || !ramos?.length}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                onChange={(event) => { setRamoId(event.target.value); limparPrevia(); }}
              >
                <option value="" disabled>{erroRamos ? 'Ramos indisponíveis' : ramos ? 'Selecione um ramo' : 'Carregando ramos…'}</option>
                {ramos?.map((ramo) => <option key={ramo.id} value={ramo.id}>{ramo.nome}</option>)}
              </TextField>
              <TextField
                select required label="Situação" value={situacao} disabled={ocupado}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                onChange={(event) => { setSituacao(event.target.value); limparPrevia(); }}
              >
                <option value="" disabled>Selecione a situação do arquivo</option>
                <option value="ATIVOS">Ativos</option>
                <option value="INATIVOS">Inativos</option>
              </TextField>
            </Stack>
            {erroRamos && <Alert severity="error">{erroRamos}</Alert>}
            {ramos?.length === 0 && <Alert severity="info">Cadastre um ramo antes de importar.</Alert>}
            <input
              ref={input} type="file" accept=".json,application/json" hidden
              onChange={(event) => {
                selecionar(event.target.files[0]);
                event.target.value = '';
              }}
            />
            <Box
              onDragOver={(event) => { event.preventDefault(); if (!ocupado) setArrastando(true); }}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setArrastando(false); }}
              onDrop={(event) => {
                event.preventDefault();
                setArrastando(false);
                selecionar(event.dataTransfer.files[0]);
              }}
            >
              <ButtonBase
                disabled={ocupado} onClick={() => input.current.click()} aria-label="Selecionar arquivo JSON do PAXTU"
                sx={{
                  width: '100%', display: 'flex', flexDirection: 'column', gap: 2, p: 6, textAlign: 'center',
                  border: '1px dashed', borderColor: arrastando ? 'primary.main' : 'text.secondary', borderRadius: 1,
                  bgcolor: arrastando ? 'action.selected' : 'background.default',
                  '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <UploadFileIcon color="primary" />
                <Typography component="span" sx={{ fontWeight: 700 }}>Arraste um arquivo JSON ou clique para selecionar</Typography>
                <Typography component="span" variant="body2" color="text.secondary">Limite de 1 MB</Typography>
              </ButtonBase>
            </Box>
            {arquivo && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{arquivo.arquivo}</Typography>}
            {erro && <Alert severity="error">{erro}</Alert>}
            {ocupado && <LinearProgress aria-label="Processando importação" />}
            {arquivo && (!previa || previsaoDesatualizada) && (
              <ThreeTonActionBar>
                <ThreeTonButton action="apply" loadingLabel="Gerando prévia…" disabled={ocupado || !ramoId || !situacao}
                  disabledReason={!ramoId || !situacao ? 'Selecione o ramo e a situação.' : undefined} onClick={() => processar(false)}>
                  {previa ? 'Atualizar prévia' : 'Gerar prévia'}
                </ThreeTonButton>
              </ThreeTonActionBar>
            )}
          </Stack>
        </Paper>

        {previa && (
          <Paper component="section" aria-label="Prévia da importação" variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
            <Stack spacing={4} useFlexGap>
              <Typography component="h2" variant="h2">Prévia da importação</Typography>
              {previa.sessoesPorRamo.length > 0 && (
                <Stack spacing={3} useFlexGap>
                  <Typography>A seção de destino é usada para novos associados e para mudanças de ramo.</Typography>
                  {previa.sessoesPorRamo.map(({ ramoId, ramoNome, sessoes }) => (
                    <TextField
                      key={ramoId} select label={`Seção de destino · ${ramoNome}`} size="small" disabled={ocupado}
                      value={sessoes.find((sessao) => sessao.id === sessoesPorRamo[ramoId])?.id ?? ''}
                      onChange={(event) => escolherSessao(ramoId, event.target.value)}
                      sx={{ maxWidth: 420 }}
                    >
                      <MenuItem value=""><em>Escolher seção</em></MenuItem>
                      {sessoes.map((sessao) => <MenuItem key={sessao.id} value={sessao.id}>{sessao.nome}</MenuItem>)}
                    </TextField>
                  ))}
                  {previsaoDesatualizada && <Alert severity="info">Atualize a prévia para aplicar a seleção de seções.</Alert>}
                </Stack>
              )}
              <ImportacaoPaxtuRelatorio key={previa.token} relatorio={previa.relatorio} previsao />
              {previa.bloqueio && <Alert severity="error">{previa.bloqueio}</Alert>}
              {previa.relatorio.totais.erros > 0 && !previa.bloqueio && (
                <Alert severity="warning">Os registros com erro não serão gravados. Confira os motivos na lista de erros.</Alert>
              )}
              {ausentes > 0 && (
                <Stack>
                  <FormControlLabel
                    control={<Checkbox checked={inativarAusentes} disabled={ocupado || previsaoDesatualizada || Boolean(previa.bloqueio)} onChange={(event) => {
                      setInativarAusentes(event.target.checked);
                      setConfirmarEmMassa(false);
                    }} />}
                    label={`Inativar associados do ramo ausentes do arquivo (${ausentes} de ${previa.inativacao.ativos} ativos)`}
                  />
                  {inativarAusentes && motivos.length > 0 && (
                    <>
                      <Alert severity="warning">{motivos.join(' ')}</Alert>
                      <FormControlLabel
                        control={<Checkbox checked={confirmarEmMassa} disabled={ocupado} onChange={(event) => setConfirmarEmMassa(event.target.checked)} />}
                        label={`Confirmo a inativação em massa de ${ausentes} associados`}
                      />
                    </>
                  )}
                </Stack>
              )}
              <ThreeTonActionBar>
                <ThreeTonButton action="import" disabled={ocupado || previsaoDesatualizada || Boolean(previa.bloqueio) || faltaConfirmarEmMassa} onClick={() => processar(true)}>
                  Importar
                </ThreeTonButton>
              </ThreeTonActionBar>
            </Stack>
          </Paper>
        )}

        {resultado && (
          <Paper component="section" aria-label="Relatório da importação" variant="outlined" sx={{ p: { xs: 3, sm: 5 } }}>
            <Stack spacing={4} useFlexGap>
              <Typography component="h2" variant="h2">Relatório da importação</Typography>
              <Alert severity="success">
                Importação nº {resultado.importacaoId} concluída em {DATA_HORA_GRUPO.format(new Date(resultado.dataHora))}.
              </Alert>
              <ImportacaoPaxtuRelatorio relatorio={resultado.relatorio} />
              {resultado.relatorio.ausentesSemInativacao > 0 && (
                <Typography color="text.secondary">Associados ausentes mantidos ativos ({resultado.relatorio.ausentesSemInativacao}).</Typography>
              )}
            </Stack>
          </Paper>
        )}
      </Stack>
    </PageShell>
  );
}
