import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import { apiError } from '../../api/http';
import MunicipioSelect from '../ui/MunicipioSelect';
import { Seletor } from '../prestacao/PrestacaoCampos';

const API = '/api/configuracoes/atividades-autorizacoes';
const dias = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
const camposLadoALado = {
  display: 'grid',
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
  gap: 4,
};

function orientarVinculo(vinculo, pessoa) {
  if (!vinculo.associadoId) return 'Selecione um dirigente para assumir este cargo na tramitação da AAE.';
  if (!pessoa) return 'O vínculo atual está fora da lista de dirigentes ativos.';
  if (!pessoa.ueb) return 'Preencha o registro UEB no cadastro do associado.';
  if (!pessoa.usuarioId) return 'Conta ativa pendente. O dirigente deve entrar com a inscrição UEB e definir a senha se for o primeiro acesso.';
  return 'Conta ativa vinculada. O acesso à AAE é gerenciado em Segurança → Controle de acesso de usuários.';
}

function hora(label, valor, editar) {
  return <TextField type="time" label={label} size="small" value={valor} onChange={(e) => editar(e.target.value)}
    slotProps={{ inputLabel: { shrink: true } }} />;
}

export default function ConfiguracaoAutorizacoes({ secao }) {
  const [config, setConfig] = useState(null);
  const [salvo, setSalvo] = useState(null);
  const [pessoas, setPessoas] = useState([]);
  const [limite, setLimite] = useState(32);
  const [retorno, setRetorno] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const responsaveis = secao === 'responsaveis';
  const identidade = secao === 'grupo';
  useUnsavedChanges({ dirty: Boolean(salvo) && JSON.stringify(config) !== JSON.stringify(salvo), busy: salvando });
  const tituloSalvar = identidade ? 'Salvar município sede e distrito'
    : responsaveis ? 'Salvar responsáveis institucionais' : 'Salvar atividades e autorizações';
  useEffect(() => {
    const controller = new AbortController();
    axios.get(API, { signal: controller.signal }).then(({ data }) => {
      setConfig(data.valores);
      setSalvo(data.valores);
      setPessoas(data.pessoas);
      setLimite(data.limiteMaximoMb);
    }).catch((error) => {
      if (!controller.signal.aborted) setRetorno({ erro: apiError(error, 'Não foi possível carregar a configuração de autorizações.') });
    });
    return () => controller.abort();
  }, []);
  const alterar = (campo, valor) => { setRetorno(null); setConfig((atual) => ({ ...atual, [campo]: valor })); };
  const editarHorario = (indice, valor) => alterar('horarios', config.horarios.map((item, i) => i === indice ? { ...item, ...valor } : item));
  async function salvar() {
    setSalvando(true);
    setRetorno(null);
    try {
      const camposNumericos = ['antecedenciaDias', 'limitePdfMb', 'digitos'];
      const { sedeId, distrito, ...atividades } = config;
      const valores = identidade ? { sedeId, distrito } : atividades;
      camposNumericos.forEach((campo) => {
        if (Object.hasOwn(valores, campo) && valores[campo] !== '') valores[campo] = Number(valores[campo]);
      });
      const { data } = await axios.put(API, valores, { params: { secao } });
      const atualizarSecao = (atual) => {
        if (identidade) return { ...atual, sedeId: data.sedeId, distrito: data.distrito };
        if (responsaveis) return { ...atual, presidente: data.presidente, metodos: data.metodos };
        return { ...data, sedeId: atual.sedeId, distrito: atual.distrito, presidente: atual.presidente, metodos: atual.metodos };
      };
      setConfig(atualizarSecao);
      setSalvo(atualizarSecao);
      setRetorno({ secao, mensagem: 'Configurações salvas.' });
    } catch (error) {
      setRetorno({ secao, erro: apiError(error, 'Não foi possível salvar a configuração.') });
    } finally {
      setSalvando(false);
    }
  }
  if (secao !== 'atividades' && !responsaveis && !identidade) return null;
  const feedback = retorno && (!retorno.secao || retorno.secao === secao) ? retorno : null;
  return <Box sx={{ mt: identidade ? 2 : 0, border: 1, borderColor: 'divider', borderRadius: 2, p: { xs: 2, sm: 2.5 } }}>
    {feedback?.erro && <Alert severity="error" sx={{ mb: 2 }}>{feedback.erro}</Alert>}
    {feedback?.mensagem && <Alert severity="success" sx={{ mb: 2 }}>{feedback.mensagem}</Alert>}
    {config && <Stack spacing={responsaveis ? 6 : 4} useFlexGap component="fieldset" disabled={salvando}
      sx={{ border: 0, m: 0, p: 0, minWidth: 0 }}>
      {identidade && <Box sx={camposLadoALado}>
        <MunicipioSelect label="Município sede / UF" value={config.sedeId} onChange={(v) => alterar('sedeId', v)} />
        <TextField label="Identificação do distrito escoteiro" size="small" value={config.distrito} onChange={(e) => alterar('distrito', e.target.value)} />
      </Box>}
      {secao === 'atividades' && <>
      <MunicipioSelect label="Municípios do distrito" multiple value={config.municipiosDistrito} onChange={(v) => alterar('municipiosDistrito', v)} />
      <Typography variant="subtitle2">Horários regulares</Typography>
      {config.horarios.map((item, index) => <Box key={index} sx={{
        display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: '1.3fr 1fr 1fr auto auto' },
        gap: 3, alignItems: 'center',
      }}>
        <TextField size="small" select label="Dia da semana" value={item.dia}
          sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }} onChange={(e) => editarHorario(index, { dia: e.target.value })}>
          {dias.map((dia, i) => <MenuItem value={i} key={dia}>{dia}</MenuItem>)}
        </TextField>
        {hora('Início', item.inicio, (inicio) => editarHorario(index, { inicio }))}
        {hora('Término', item.fim, (fim) => editarHorario(index, { fim }))}
        <FormControlLabel label="Ativo" sx={{ m: 0 }} control={<Switch size="small" checked={item.ativo}
          onChange={(_, ativo) => editarHorario(index, { ativo })} />} />
        <Button onClick={() => alterar('horarios', config.horarios.filter((_, i) => i !== index))}>Remover</Button>
      </Box>)}
      <Button variant="outlined" sx={{ alignSelf: 'start' }} onClick={() => alterar('horarios',
        [...config.horarios, { dia: 6, inicio: '', fim: '', ativo: true }])}>Adicionar horário</Button>
      </>}
      {responsaveis && [['presidente', 'Diretor Presidente'], ['metodos', 'Diretor de Métodos Educativos']].map(([campo, nome]) => {
        const vinculo = config[campo] || {};
        const pessoa = pessoas.find((item) => item.id === vinculo.associadoId);
        const vinculoForaDaLista = Boolean(vinculo.associadoId && !pessoa);
        return <Box key={campo} role="group" aria-label={nome} sx={{ ...camposLadoALado, alignItems: 'start' }}>
          <Seletor label={nome} options={pessoas.map((p) => ({ ...p, rotulo: `${p.nome} · ${p.funcao}` }))}
            value={vinculo.associadoId} onChange={(associadoId) => alterar(campo, { ...vinculo, associadoId })} />
          <Stack spacing={4} useFlexGap sx={{ minWidth: 0 }}>
            <TextField size="small" label={`Nome completo — ${nome}`} disabled={Boolean(vinculo.associadoId)}
              helperText={orientarVinculo(vinculo, pessoa)}
              value={pessoa?.nome ?? vinculo.nome ?? ''} onChange={(e) => alterar(campo, { ...vinculo, nome: e.target.value })} />
            <TextField size="small" label={`Registro UEB — ${nome}`} disabled={Boolean(vinculo.associadoId)}
              value={pessoa?.ueb ?? vinculo.ueb ?? ''} onChange={(e) => alterar(campo, { ...vinculo, ueb: e.target.value })}
              slotProps={{ htmlInput: { maxLength: 40 } }} />
            <TextField size="small" label={`Cargo — ${nome}`} value={vinculo.funcao ?? nome}
              onChange={(e) => alterar(campo, { ...vinculo, funcao: e.target.value })} slotProps={{ htmlInput: { maxLength: 120 } }} />
            {vinculoForaDaLista && <Button size="small" sx={{ alignSelf: 'start' }} disabled={salvando}
              onClick={() => alterar(campo, { ...vinculo, associadoId: null })}>Desvincular associado</Button>}
          </Stack>
        </Box>;
      })}
      {secao === 'atividades' && <Box sx={camposLadoALado}>
        <TextField size="small" label="URL do assinador GOV.BR" value={config.assinadorUrl} onChange={(e) => alterar('assinadorUrl', e.target.value)} />
        <TextField size="small" label="URL do validador ITI" value={config.validadorUrl} onChange={(e) => alterar('validadorUrl', e.target.value)} />
        <TextField size="small" label="Antecedência dos alertas em dias" type="number" value={config.antecedenciaDias}
          slotProps={{ htmlInput: { min: 0, max: 365 } }} onChange={(e) => alterar('antecedenciaDias', e.target.value)} />
        <TextField size="small" label="Tamanho máximo do PDF em MB" type="number" value={config.limitePdfMb}
          slotProps={{ htmlInput: { min: 1, max: limite } }} onChange={(e) => alterar('limitePdfMb', e.target.value)} />
        <TextField size="small" label="Prefixo da numeração anual" value={config.prefixo}
          slotProps={{ htmlInput: { maxLength: 8 } }} onChange={(e) => alterar('prefixo', e.target.value.toUpperCase())} />
        <TextField size="small" label="Dígitos da sequência" type="number" value={config.digitos}
          slotProps={{ htmlInput: { min: 3, max: 9 } }} onChange={(e) => alterar('digitos', e.target.value)} />
      </Box>}
      <ThreeTonActionBar sticky={!identidade}>
        <ThreeTonButton action="save" onClick={salvar} saveShortcut={!identidade}>{tituloSalvar}</ThreeTonButton>
      </ThreeTonActionBar>
    </Stack>}
  </Box>;
}
