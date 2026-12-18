import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, FormControlLabel, Stack, Switch, Tab, Tabs, TextField, Typography } from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import PageShell from '../ui/PageShell';
import { apiError } from '../../api/http';
import ConfiguracaoAutorizacoes from '../autorizacoes/ConfiguracaoAutorizacoes';

const API = '/api/configuracoes';
const TIPOS_LOGO = ['image/png', 'image/jpeg', 'image/webp'];
const LIMITE_LOGO = 1.5 * 1024 * 1024;
const ABAS = [
  ['grupo', 'Identidade Institucional'],
  ['atividades', 'Atividades e Autorizações'],
  ['responsaveis', 'Responsáveis institucionais'],
  ['financeiro', 'Financeiro'],
];
const LOGOS = [
  { campo: 'logo', flag: 'temLogo', rota: '/api/grupo/logo', nome: 'Grupo Escoteiro' },
  { campo: 'logoUeb', flag: 'temLogoUeb', rota: '/api/grupo/logo-ueb', nome: 'União dos Escoteiros do Brasil' },
];
const GRUPO_VAZIO = { nome: '', numeral: '', cnpj: '', endereco: '' };
const IDENTIDADE = [
  ['cep', 'CEP', 9], ['telefone', 'Telefone', 50], ['email', 'E-mail', 160],
];
const CARTAO = { border: 1, borderColor: 'divider', borderRadius: 2, p: { xs: 2, sm: 2.5 } };

function mascaraCnpj(value) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  if (digits.length <= 12) return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}

function lerImagem(arquivo) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(arquivo);
  });
}

function CampoLogotipo({ nome, arquivo, disabled, onChange }) {
  const [preview, setPreview] = useState('');
  const input = useRef(null);
  useEffect(() => {
    if (!arquivo) {
      setPreview('');
      return undefined;
    }
    const url = URL.createObjectURL(arquivo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [arquivo]);

  return <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' } }}>
    <Box sx={{ width: 72, height: 72, flexShrink: 0, border: 1, borderColor: 'divider', borderRadius: 2,
      bgcolor: 'background.paper', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
      {preview ? <Box component="img" src={preview} alt={'Logotipo de ' + nome}
        sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
        : <Typography variant="caption" color="text.secondary">Sem logo</Typography>}
    </Box>
    <Stack spacing={0.5}>
      <Typography variant="subtitle2">{nome}</Typography>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button type="button" variant="outlined" disabled={disabled} aria-label={'Escolher logotipo de ' + nome}
          onClick={() => input.current.click()}>Escolher logotipo</Button>
        <input ref={input} hidden type="file" accept={TIPOS_LOGO.join(',')} disabled={disabled}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onChange(file);
          }} />
        {arquivo && <Button type="button" color="inherit" disabled={disabled} aria-label={'Remover logotipo de ' + nome}
          onClick={() => onChange(null)}>Remover</Button>}
      </Stack>
    </Stack>
  </Stack>;
}

export default function ParametroPage() {
  const [aba, setAba] = useState('grupo');
  const [grupo, setGrupo] = useState(GRUPO_VAZIO);
  const [logos, setLogos] = useState({});
  const [percentual, setPercentual] = useState('');
  const [impedirAutoaprovacao, setImpedirAutoaprovacao] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const [carregado, setCarregado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [retorno, setRetorno] = useState(null);
  const [salvo, setSalvo] = useState(null);
  const sujo = salvo && (JSON.stringify(grupo) !== JSON.stringify(salvo.grupo)
    || String(percentual) !== String(salvo.percentual) || impedirAutoaprovacao !== salvo.impedirAutoaprovacao
    || Object.values(logos).some((logo) => logo.alterado));
  useUnsavedChanges({ dirty: sujo, busy: salvando });

  useEffect(() => {
    const controller = new AbortController();
    async function carregar() {
      try {
        const { data } = await axios.get(API, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setPercentual(data.percentual ?? '');
        setImpedirAutoaprovacao(Boolean(data.impedirAutoaprovacao));
        setGrupo({ ...GRUPO_VAZIO, ...data.grupo });
        setSalvo({ grupo: { ...GRUPO_VAZIO, ...data.grupo }, percentual: data.percentual ?? '',
          impedirAutoaprovacao: Boolean(data.impedirAutoaprovacao) });
        setCarregado(true);
        const imagens = await Promise.allSettled(LOGOS.map(async ({ campo, flag, rota }) => {
          if (!data.grupo?.[flag]) return [campo, { arquivo: null }];
          const imagem = await axios.get(rota, { responseType: 'blob', signal: controller.signal });
          return [campo, { arquivo: imagem.data?.size ? imagem.data : null }];
        }));
        if (controller.signal.aborted) return;
        setLogos(Object.fromEntries(imagens.filter((item) => item.status === 'fulfilled').map((item) => item.value)));
        if (imagens.some((item) => item.status === 'rejected')) {
          setRetorno({ aba: 'grupo', erro: 'Não foi possível carregar todos os logotipos.' });
        }
      } catch (err) {
        if (!controller.signal.aborted) setRetorno({ erro: apiError(err, 'Não foi possível carregar as configurações.') });
      } finally {
        if (!controller.signal.aborted) setCarregando(false);
      }
    }
    carregar();
    return () => controller.abort();
  }, []);

  const alterarGrupo = (campo) => (event) => {
    const value = campo === 'cnpj' ? mascaraCnpj(event.target.value) : event.target.value;
    setGrupo((atual) => ({ ...atual, [campo]: value }));
  };

  function alterarLogo(campo, arquivo) {
    if (arquivo && !TIPOS_LOGO.includes(arquivo.type)) {
      setRetorno({ aba: 'grupo', erro: 'Use uma imagem PNG, JPG ou WebP.' });
      return;
    }
    if (arquivo && (!arquivo.size || arquivo.size > LIMITE_LOGO)) {
      setRetorno({ aba: 'grupo', erro: 'Escolha uma imagem de até 1,5 MB.' });
      return;
    }
    setRetorno(null);
    setLogos((atuais) => ({ ...atuais, [campo]: { arquivo, alterado: true } }));
  }

  async function salvar(event) {
    event.preventDefault();
    setRetorno(null);
    setSalvando(true);
    try {
      const alteracoes = aba === 'grupo' ? await Promise.all(
        Object.entries(logos).filter(([, logo]) => logo.alterado)
          .map(async ([campo, { arquivo }]) => [campo, arquivo ? await lerImagem(arquivo) : null]),
      ) : [];
      const payload = aba === 'grupo' ? { grupo, ...Object.fromEntries(alteracoes) } : { percentual, impedirAutoaprovacao };
      const { data } = await axios.put(API, payload);
      if (aba === 'grupo') {
        setGrupo({ ...GRUPO_VAZIO, ...data.grupo });
        setSalvo((atual) => ({ ...atual, grupo: { ...GRUPO_VAZIO, ...data.grupo } }));
        setLogos((atuais) => Object.fromEntries(Object.entries(atuais)
          .map(([campo, logo]) => [campo, { arquivo: logo.arquivo }])));
        window.dispatchEvent(new Event('scountas-grupo'));
      } else {
        setPercentual(data.percentual ?? percentual);
        setImpedirAutoaprovacao(Boolean(data.impedirAutoaprovacao));
        setSalvo((atual) => ({ ...atual, percentual: data.percentual ?? percentual,
          impedirAutoaprovacao: Boolean(data.impedirAutoaprovacao) }));
      }
      setRetorno({ aba, mensagem: 'Configurações salvas.' });
    } catch (err) {
      setRetorno({ aba, erro: apiError(err, 'Não foi possível salvar as configurações.') });
    } finally {
      setSalvando(false);
    }
  }

  const enviarFormulario = useExclusiveSubmit(salvar);
  const grupoAtivo = aba === 'grupo';
  const abaGeral = grupoAtivo || aba === 'financeiro';
  const bloqueado = carregando || salvando || !carregado;
  const feedback = retorno && (!retorno.aba || retorno.aba === aba) ? retorno : null;

  return <PageShell fillHeight>
    <Stack spacing={3} useFlexGap sx={{ width: '100%', maxWidth: 860, height: '100%', minHeight: 0 }}>
      <Typography variant="h1">Configurações gerais</Typography>
      <Tabs value={aba} onChange={(_, valor) => setAba(valor)} variant="scrollable" scrollButtons="auto"
        aria-label="Configurações gerais" sx={{ flexShrink: 0 }}>
        {ABAS.map(([id, rotulo]) => <Tab key={id} value={id} label={rotulo}
          id={'config-aba-' + id} aria-controls={'config-painel-' + id} />)}
      </Tabs>
      <Box role="tabpanel" id={'config-painel-' + aba} aria-labelledby={'config-aba-' + aba}
        sx={{ minHeight: 0, overflow: 'auto' }}>
        {abaGeral && <Stack component="form" onSubmit={enviarFormulario} spacing={4} useFlexGap>
          {feedback?.erro && <Alert severity="error">{feedback.erro}</Alert>}
          {feedback?.mensagem && <Alert severity="success">{feedback.mensagem}</Alert>}
          {grupoAtivo ? <Stack spacing={4} useFlexGap sx={CARTAO}>
            {LOGOS.map(({ campo, nome }) => <CampoLogotipo key={campo} nome={nome} arquivo={logos[campo]?.arquivo}
              disabled={bloqueado} onChange={(arquivo) => alterarLogo(campo, arquivo)} />)}
            <Typography variant="caption" color="text.secondary">
              PNG, JPG ou WebP, até 1,5 MB por imagem. Os logotipos aparecem no cabeçalho dos relatórios.
            </Typography>
            <TextField label="Nome do Grupo Escoteiro" value={grupo.nome} onChange={alterarGrupo('nome')}
              disabled={bloqueado} slotProps={{ htmlInput: { maxLength: 120 } }} />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={4} useFlexGap>
              <TextField label="Numeral / UF" value={grupo.numeral} onChange={alterarGrupo('numeral')} helperText="Exemplo: 123/SC."
                disabled={bloqueado} sx={{ flex: 1 }} slotProps={{ htmlInput: { maxLength: 30 } }} />
              <TextField label="CNPJ" value={grupo.cnpj} onChange={alterarGrupo('cnpj')} helperText="Opcional. Com 14 dígitos."
                disabled={bloqueado} sx={{ flex: 1 }} slotProps={{ htmlInput: { maxLength: 18, inputMode: 'numeric' } }} />
            </Stack>
            <TextField label="Endereço completo" value={grupo.endereco} onChange={alterarGrupo('endereco')} multiline minRows={3}
              disabled={bloqueado} slotProps={{ htmlInput: { maxLength: 400 } }} />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 4 }}>
              {IDENTIDADE.map(([campo, rotulo, maxLength]) => <TextField key={campo} label={rotulo}
                value={grupo[campo] ?? ''} onChange={alterarGrupo(campo)} disabled={bloqueado}
                slotProps={{ htmlInput: { maxLength } }} />)}
            </Box>
          </Stack> : <>
            <Box sx={CARTAO}>
              <Typography sx={{ fontWeight: 750, mb: 0.5 }}>Crédito</Typography>
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                O percentual padrão se aplica quando o evento tem percentual 0. Lançamentos gravados mantêm o percentual da época.
              </Typography>
              <TextField label="Percentual de crédito" type="number" value={percentual} onChange={(e) => setPercentual(e.target.value)}
                disabled={bloqueado} required helperText="De 0 a 100." sx={{ maxWidth: 280 }}
                slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }} />
            </Box>
            <Box sx={CARTAO}>
              <Typography sx={{ fontWeight: 750, mb: 0.5 }}>Prestação de contas de atividades</Typography>
              <FormControlLabel label="Exigir que outra pessoa aprove a prestação"
                control={<Switch disabled={bloqueado} checked={impedirAutoaprovacao}
                  onChange={(_, valor) => setImpedirAutoaprovacao(valor)} />} />
            </Box>
          </>}
          <ThreeTonActionBar sticky={!grupoAtivo}>
            <ThreeTonButton action="save" type="submit" loading={salvando} disabled={bloqueado} saveShortcut />
          </ThreeTonActionBar>
        </Stack>}
        <ConfiguracaoAutorizacoes secao={aba} />
      </Box>
    </Stack>
  </PageShell>;
}
