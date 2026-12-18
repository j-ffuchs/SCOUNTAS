import { useExclusiveSubmit } from '../ui/unsavedChanges';
import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { FilterContainer, FilterSelect } from 'shared/components/filters';
import ResourcePage from './ResourcePage';
import Dialog, { useDialogForm } from '../Dialog';
import DateField from '../ui/DateField';
import InfoBadge, { getInfoBadge } from '../ui/InfoBadge';
import { apiError } from '../../api/http';
import { useAuth } from '../../auth/AuthContext';
import { isAdmin, isDirigente, hasMenu } from '../../auth/accessPolicy';
import { formatCurrency, formatDate } from '../ui/format';
import { statusAtividade, useHojeAtividade } from './statusAtividade';
import FiltrosMesAno, { correspondeMesAno } from './FiltrosMesAno';
import { Seletor } from '../prestacao/PrestacaoCampos';
import MunicipioSelect from '../ui/MunicipioSelect';
import { CAMINHO as CAMINHO_AUTORIZACOES, selecionarHorarioRegular } from '../autorizacoes/autorizacaoUi';
import { AlertaObrigatoriedade } from '../autorizacoes/AutorizacaoCampos';
import LocalAtividadeSelect from '../autorizacoes/LocalAtividadeSelect';
import useAvaliacaoAtividade from '../autorizacoes/useAvaliacaoAtividade';

function useSaveForm(record, submitNew, submitEdit, somenteConsulta = false) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const dialog = useDialogForm({
    submitLabel: somenteConsulta ? null : record ? 'Salvar' : 'Incluir',
    submitAction: record ? 'save' : 'add',
    saving,
  });
  const track = (setter) => (event) => {
    dialog.markDirty();
    setter(event.target.value);
  };
  const setFlag = (setter) => (event) => {
    dialog.markDirty();
    setter(event.target.checked);
  };
  const submit = useExclusiveSubmit(async (event, payload) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      if (record) await submitEdit(payload);
      else await submitNew(payload);
      dialog.markSaved();
    } catch (err) {
      setError(apiError(err, 'Não foi possível salvar.'));
      setSaving(false);
      return;
    }
    setSaving(false);
  });
  return { error, saving, ...dialog, track, setFlag, submit };
}

function RamoForm({ record, onSaved }) {
  const [nome, setNome] = useState(record?.nome || '');
  const [ativo, setAtivo] = useState(record ? record.ativo !== false : true);
  const form = useSaveForm(
    record,
    (payload) => axios.post('/api/ramos', payload).then(() => onSaved('Ramo incluído.')),
    (payload) => axios.put(`/api/ramos/${record.id}`, payload).then(() => onSaved('Ramo alterado.'))
  );
  return (
    <Stack component="form" id={form.formId} spacing={3} useFlexGap onSubmit={(e) => form.submit(e, { nome, ativo })}>
      {form.error && <Alert severity="error">{form.error}</Alert>}
      <TextField label="Nome" value={nome} onChange={form.track(setNome)} required autoFocus />
      <FormControlLabel control={<Switch checked={ativo} onChange={form.setFlag(setAtivo)} />} label="Ativo" />
    </Stack>
  );
}

function SessaoForm({ record, onSaved }) {
  const [nome, setNome] = useState(record?.nome || '');
  const [cor, setCor] = useState(record?.cor || '');
  const corDoSeletor = /^#[0-9a-f]{6}$/i.test(cor) ? cor : record?.corAgenda || '#2D7067';
  const [ramoId, setRamoId] = useState(record?.ramoId ? String(record.ramoId) : '');
  const [ativo, setAtivo] = useState(record ? record.ativo !== false : true);
  const [ramos, setRamos] = useState([]);
  const form = useSaveForm(
    record,
    (payload) => axios.post('/api/sessoes', payload).then(() => onSaved('Seção incluída.')),
    (payload) => axios.put(`/api/sessoes/${record.id}`, payload).then(() => onSaved('Seção alterada.'))
  );
  useEffect(() => {
    axios.get('/api/ramos', { params: { opcoes: '1' } }).then(({ data }) => setRamos(data)).catch(() => setRamos([]));
  }, []);
  return (
    <Stack component="form" id={form.formId} spacing={3} useFlexGap onSubmit={(e) => form.submit(e, { nome, ramoId, cor, ativo })}>
      {form.error && <Alert severity="error">{form.error}</Alert>}
      <TextField label="Nome" value={nome} onChange={form.track(setNome)} required autoFocus />
      <TextField select label="Ramo" value={ramoId} onChange={form.track(setRamoId)} required>
        <MenuItem value="" disabled>Selecione</MenuItem>
        {ramos.map((ramo) => (
          <MenuItem key={ramo.id} value={String(ramo.id)}>{ramo.nome}{ramo.ativo ? '' : ' (inativo)'}</MenuItem>
        ))}
      </TextField>
      <TextField
        label="Cor na Agenda"
        value={cor}
        onChange={form.track(setCor)}
        placeholder="#RRGGBB"
        helperText="Deixe em branco para usar a cor padrão."
        slotProps={{
          inputLabel: { shrink: true },
          htmlInput: { maxLength: 7, pattern: '#[0-9A-Fa-f]{6}' },
          input: {
            endAdornment: (
              <Box
                component="input"
                type="color"
                aria-label="Escolher cor da seção"
                value={corDoSeletor}
                onChange={form.track(setCor)}
                sx={{ width: 36, height: 32, flexShrink: 0, cursor: 'pointer', bgcolor: 'background.paper', border: 0 }}
              />
            ),
          },
        }}
      />
      <FormControlLabel control={<Switch checked={ativo} onChange={form.setFlag(setAtivo)} />} label="Ativo" />
    </Stack>
  );
}

function AssociadoForm({ record, onSaved }) {
  const { user } = useAuth();
  const admin = isAdmin(user);
  const dirigente = isDirigente(user);
  const identidadeProtegida = !admin && record && (
    record.categoriaNome === 'Dirigente' || (dirigente && record.categoriaNome !== 'Beneficiário')
  );
  const [inscricao, setInscricao] = useState(record?.inscricao || '');
  const [nome, setNome] = useState(record?.nome || '');
  const [nomeUsual, setNomeUsual] = useState(record?.nomeUsual || '');
  const [sessaoId, setSessaoId] = useState(record?.sessaoId ? String(record.sessaoId) : '');
  const [categoriaId, setCategoriaId] = useState(record?.categoriaId ? String(record.categoriaId) : '');
  const [responsavelId, setResponsavelId] = useState(record?.responsavelId ? String(record.responsavelId) : '');
  const [ativo, setAtivo] = useState(record ? record.ativo !== false : true);
  const [recebeCredito, setRecebeCredito] = useState(record ? !!record.recebeCredito : false);
  const [sessoes, setSessoes] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [responsaveis, setResponsaveis] = useState([]);
  const form = useSaveForm(
    record,
    (payload) => axios.post('/api/associados', payload).then(() => onSaved('Associado incluído.')),
    (payload) => axios.put(`/api/associados/${record.id}`, payload).then(() => onSaved('Associado alterado.'))
  );
  useEffect(() => {
    axios.get('/api/sessoes', { params: { opcoes: '1' } }).then(({ data }) => setSessoes(data));
    axios.get('/api/categorias').then(({ data }) => setCategorias(data));
    axios.get('/api/responsaveis', { params: { opcoes: '1' } }).then(({ data }) => setResponsaveis(data));
  }, []);
  const beneficiario = categorias.find((item) => String(item.id) === String(categoriaId))?.nome === 'Beneficiário';
  const escolherCategoria = (event) => {
    form.markDirty();
    const value = event.target.value;
    setCategoriaId(value);
    const nomeCategoria = categorias.find((item) => String(item.id) === String(value))?.nome;
    if (nomeCategoria === 'Beneficiário') {
      setRecebeCredito(true);
    } else {
      setResponsavelId('');
      setRecebeCredito(false);
    }
  };
  return (
    <Stack
      component="form"
      id={form.formId}
      spacing={3} useFlexGap
      onSubmit={(e) => form.submit(e, {
        inscricao, nome, nomeUsual, sessaoId, categoriaId, responsavelId, ativo, recebeCredito,
      })}
    >
      {form.error && <Alert severity="error">{form.error}</Alert>}
      <TextField label="Nº inscrição UEB" value={inscricao} onChange={form.track(setInscricao)} required
        disabled={identidadeProtegida} autoFocus={!identidadeProtegida} />
      <TextField label="Nome" value={nome} onChange={form.track(setNome)} required autoFocus={!!identidadeProtegida} />
      <TextField label="Nome usual" value={nomeUsual} onChange={form.track(setNomeUsual)}
        slotProps={{ htmlInput: { maxLength: 120 } }} />
      <TextField select label="Seção" value={sessaoId} onChange={form.track(setSessaoId)} required>
        <MenuItem value="" disabled>Selecione</MenuItem>
        {sessoes.map((sessao) => (
          <MenuItem key={sessao.id} value={String(sessao.id)}>
            {sessao.ramoNome} · {sessao.nome}{sessao.ativo ? '' : ' (inativo)'}
          </MenuItem>
        ))}
      </TextField>
      <TextField select label="Categoria" value={categoriaId} onChange={escolherCategoria} required disabled={identidadeProtegida}>
        <MenuItem value="" disabled>Selecione</MenuItem>
        {categorias.filter(({ nome }) => admin || identidadeProtegida || (
          nome !== 'Dirigente' && (!dirigente || nome === 'Beneficiário')
        )).map((categoria) => <MenuItem key={categoria.id} value={String(categoria.id)}>{categoria.nome}</MenuItem>)}
      </TextField>
      <TextField
        select
        label="Responsável"
        value={beneficiario ? responsavelId : ''}
        onChange={form.track(setResponsavelId)}
        disabled={!beneficiario}
        helperText={beneficiario ? 'Opcional para beneficiário.' : 'Disponível apenas para beneficiário.'}
      >
        <MenuItem value="">Nenhum</MenuItem>
        {responsaveis.map((pessoa) => (
          <MenuItem key={pessoa.id} value={String(pessoa.id)}>{pessoa.nome} · {pessoa.inscricao}</MenuItem>
        ))}
      </TextField>
      <FormControlLabel
        control={<Checkbox checked={beneficiario && recebeCredito} onChange={form.setFlag(setRecebeCredito)} disabled={!beneficiario} />}
        label="Recebe créditos de eventos"
      />
      <FormControlLabel control={<Switch checked={ativo} onChange={form.setFlag(setAtivo)} />} label="Ativo" />
    </Stack>
  );
}

function ResponsavelForm({ record, onSaved }) {
  const [inscricao, setInscricao] = useState(record?.inscricao || '');
  const [nome, setNome] = useState(record?.nome || '');
  const form = useSaveForm(
    record,
    (payload) => axios.post('/api/responsaveis', payload).then(() => onSaved('Responsável incluído.')),
    (payload) => axios.put(`/api/responsaveis/${record.id}`, payload).then(() => onSaved('Responsável alterado.'))
  );
  return (
    <Stack component="form" id={form.formId} spacing={3} useFlexGap onSubmit={(e) => form.submit(e, { inscricao, nome })}>
      {form.error && <Alert severity="error">{form.error}</Alert>}
      <TextField label="Nº inscrição UEB" value={inscricao} onChange={form.track(setInscricao)} required autoFocus />
      <TextField label="Nome" value={nome} onChange={form.track(setNome)} required />
    </Stack>
  );
}

function EventoForm({ record, onSaved }) {
  const [descricao, setDescricao] = useState(record?.descricao || '');
  const [data, setData] = useState(record?.data || '');
  const [valor, setValor] = useState(record?.valor ?? '');
  const [percentual, setPercentual] = useState(record?.percentual ?? 0);
  const [geraCreditos, setGeraCreditos] = useState(record?.geraCreditos ?? true);
  const [arrecadacaoColetiva, setArrecadacaoColetiva] = useState(record?.arrecadacaoColetiva ?? false);
  const form = useSaveForm(
    record,
    (payload) => axios.post('/api/eventos', payload).then(() => onSaved('Evento incluído.')),
    (payload) => axios.put(`/api/eventos/${record.id}`, payload).then(() => onSaved('Evento alterado.'))
  );
  return (
    <Stack component="form" id={form.formId} spacing={3} useFlexGap
      onSubmit={(e) => form.submit(e, { descricao, data, valor: valor === '' && !geraCreditos ? 0 : valor, percentual, geraCreditos, arrecadacaoColetiva })}>
      {form.error && <Alert severity="error">{form.error}</Alert>}
      <TextField label="Descrição" value={descricao} onChange={form.track(setDescricao)} required autoFocus />
      <DateField label="Data da realização" value={data} onChange={form.track(setData)} required />
      <FormControlLabel label="Gera créditos para associados" control={<Switch checked={geraCreditos} onChange={form.setFlag(setGeraCreditos)} />} />
      <FormControlLabel label="Permite arrecadação para caixas coletivos"
        control={<Switch checked={arrecadacaoColetiva} onChange={form.setFlag(setArrecadacaoColetiva)} />} />
      {geraCreditos && <TextField label="Valor do ticket" type="number" value={valor} onChange={form.track(setValor)}
        required slotProps={{ htmlInput: { min: 0.01, step: 0.01 } }} />}
      <TextField
        label="Percentual de crédito"
        type="number"
        value={percentual}
        disabled={!geraCreditos}
        onChange={form.track(setPercentual)}
        helperText="De 0 a 100. Com 0, o lançamento usa o percentual geral."
        slotProps={{ htmlInput: { min: 0, max: 100, step: 0.01 } }}
      />
    </Stack>
  );
}

function CancelamentoAtividadeForm({ atividadeId, onSaved }) {
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [saving, setSaving] = useState(false);
  const [impacto, setImpacto] = useState(null);
  const [consultando, setConsultando] = useState(true);
  const { formId, markDirty } = useDialogForm({ submitLabel: 'Confirmar cancelamento', submitAction: 'cancelRecord', saving });
  useEffect(() => {
    const controller = new AbortController();
    axios.get(`/api/atividades/${atividadeId}/impacto-cancelamento`, { signal: controller.signal })
      .then(({ data }) => setImpacto(data))
      .catch((error) => { if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível consultar o impacto.')); })
      .finally(() => { if (!controller.signal.aborted) setConsultando(false); });
    return () => controller.abort();
  }, [atividadeId]);

  const enviarFormulario = useExclusiveSubmit(confirmar);
  async function confirmar(event) {
    event.preventDefault();
    if (saving || !impacto || impacto.pendencias.length || !motivo.trim()) return;
    setSaving(true);
    setErro('');
    try {
      await axios.post(`/api/atividades/${atividadeId}/cancelar`, { motivo: motivo.trim() });
      window.dispatchEvent(new Event('scountas-creditos'));
      onSaved('Atividade cancelada e solicitações de crédito tratadas.');
    } catch (err) {
      setErro(apiError(err, 'Não foi possível cancelar a atividade.'));
      setSaving(false);
    }
  }

  return (
    <Stack component="form" id={formId} onSubmit={enviarFormulario} spacing={2}>
      <Alert severity="warning">
        O cancelamento também afeta as solicitações de crédito vinculadas. As reservas serão liberadas e os créditos
        já baixados serão estornados no SCOUNTAS.
      </Alert>
      {consultando && <Alert severity="info">Consultando autorizações, documentos e vínculos financeiros…</Alert>}
      {impacto && <Stack spacing={1}>
        <Typography variant="body2">
          {impacto.autorizacoes.length} autorizações afetadas · {impacto.creditos} solicitações de crédito · {impacto.solicitacoesCaixa} solicitações de caixa
          {' · '}{impacto.reservasCaixa} solicitações com reserva · {impacto.prestacoes} prestações de contas · {impacto.movimentos} operações de caixa
        </Typography>
        {impacto.autorizacoes.map((a) => <Typography key={a.id} variant="body2">
          {a.numero || `Rascunho nº ${a.id}`} · {a.secao} · {a.documentos} documentos · {a.assinaturas} assinaturas conferidas
        </Typography>)}
        {impacto.pendencias.length > 0 && <Alert severity="error">
          Regularize as solicitações de caixa {impacto.pendencias.join(', ')} antes de cancelar.
        </Alert>}
      </Stack>}
      {erro && <Alert severity="error">{erro}</Alert>}
      <TextField label="Motivo do cancelamento" required multiline minRows={3} autoFocus disabled={saving || !impacto || Boolean(impacto.pendencias.length)}
        value={motivo} slotProps={{ htmlInput: { maxLength: 2000 } }}
        onChange={(event) => { markDirty(); setMotivo(event.target.value); }} />
    </Stack>
  );
}

function AtividadeForm({ record, onSaved }) {
  const { user } = useAuth();
  const sessaoBloqueada = !(isAdmin(user) || ((user?.dirigente ?? isDirigente(user)) && hasMenu(user, 'atividades')));
  const [sessaoEscolhida, setSessaoEscolhida] = useState(record?.sessaoId ? String(record.sessaoId) : '');
  const sessaoFixa = record ? record.sessaoId : user?.sessaoId;
  const sessaoId = sessaoBloqueada ? String(sessaoFixa ?? '') : sessaoEscolhida;
  const semSessaoVinculada = !record && sessaoBloqueada && !sessaoId;
  const [descricao, setDescricao] = useState(record?.descricao || '');
  const [dataIni, setDataIni] = useState(record?.dataIni || '');
  const [dataFin, setDataFin] = useState(record?.dataFin || '');
  const dataFinInvalida = Boolean(dataIni && dataFin && dataFin < dataIni);
  const [padroes, setPadroes] = useState(null);
  const [erroPadroes, setErroPadroes] = useState('');
  const [horaInicioEditada, setHoraInicio] = useState(record ? record.horaInicio ?? '' : null);
  const [horaFimEditada, setHoraFim] = useState(record ? record.horaFim ?? '' : null);
  const [municipioSelecionado, setMunicipioSelecionado] = useState(record?.municipioId ?? null);
  const [emSede, setEmSede] = useState(record ? record.emSede ?? null : true);
  const horarioRegular = selecionarHorarioRegular(dataIni, padroes?.horarios);
  const horaInicio = horaInicioEditada ?? horarioRegular?.inicio ?? '';
  const horaFim = horaFimEditada ?? horarioRegular?.fim ?? '';
  const horasInvalidas = Boolean(dataIni && dataIni === dataFin && horaInicio && horaFim && horaInicio >= horaFim);
  const [custo, setCusto] = useState(record?.custo ?? '');
  const [sessoes, setSessoes] = useState([]);
  const [secoes, setSecoes] = useState(null);
  const [responsaveis, setResponsaveis] = useState([]);
  const anteriores = record?.secoes ?? [];
  const vinculadas = secoes ?? anteriores;
  const [confirmando, setConfirmando] = useState(false);
  const cancelada = record?.situacao === 'CANCELADA';
  const consulta = cancelada || Boolean(record && sessaoBloqueada && record.sessaoId !== user?.sessaoId);
  const chefeOrganizador = sessaoBloqueada && user?.perfil === 'ASSOCIADO' && user.categoria === 'Chefe de Seção' && !!sessaoId;
  const editaVinculos = !consulta && (!sessaoBloqueada || chefeOrganizador);
  const [erroResponsaveis, setErroResponsaveis] = useState('');
  const principal = Number(sessaoId);
  const vinculosExibidos = principal ? [vinculadas.find((s) => s.id === principal) || { id: principal },
    ...vinculadas.filter((s) => s.id !== principal)] : [];
  const municipioId = emSede === true && !consulta
    ? padroes?.sedeId ?? (record?.emSede === true ? record.municipioId : null)
    : municipioSelecionado;
  const avaliacao = useAvaliacaoAtividade('/api/atividades/avaliar', !consulta && !dataFinInvalida && !horasInvalidas,
    { dataInicio: dataIni, dataFim: dataFin, horaInicio, horaFim, municipioId, emSede });
  const podeCancelar = record && !cancelada && (!sessaoBloqueada || record.sessaoId === user?.sessaoId);
  const form = useSaveForm(
    record,
    (payload) => axios.post('/api/atividades', payload).then(() => onSaved('Atividade incluída.')),
    (payload) => axios.put(`/api/atividades/${record.id}`, payload).then(() => onSaved('Atividade alterada.')),
    consulta,
  );
  useEffect(() => {
    axios.get('/api/sessoes', { params: { opcoes: '1' } }).then(({ data }) => setSessoes(data)).catch(() => setSessoes([]));
  }, []);
  useEffect(() => {
    if (!editaVinculos) return undefined;
    const controller = new AbortController();
    axios.get('/api/atividades/responsaveis', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setResponsaveis(data); })
      .catch((error) => {
        if (!controller.signal.aborted) setErroResponsaveis(apiError(error, 'Não foi possível carregar os chefes de seção.'));
      });
    return () => controller.abort();
  }, [editaVinculos]);
  useEffect(() => {
    if (consulta) return undefined;
    const controller = new AbortController();
    axios.get('/api/atividades/padroes', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setPadroes(data); })
      .catch((error) => {
        if (!controller.signal.aborted) setErroPadroes(apiError(error, 'Não foi possível carregar o município sede e os horários regulares.'));
      });
    return () => controller.abort();
  }, [consulta]);

  const alterarDataIni = form.track((value) => {
    if (value === dataIni) return;
    setDataIni(value);
    if (value) setDataFin(value);
  });

  function submit(event) {
    if (semSessaoVinculada || consulta || dataFinInvalida || horasInvalidas || avaliacao?.erroGravacao) {
      event.preventDefault();
      return;
    }
    let alteracoes = {};
    if (secoes && !sessaoBloqueada) alteracoes = { secoes: vinculosExibidos };
    if (secoes && chefeOrganizador) {
      const responsavelId = vinculadas.find((s) => s.id === principal)?.responsavelId ?? null;
      const responsavelAnterior = anteriores.find((s) => s.id === principal)?.responsavelId ?? null;
      const secoesAdicionadas = vinculadas.filter((s) => s.id !== principal && !anteriores.some((a) => a.id === s.id)).map((s) => s.id);
      alteracoes = { ...(responsavelId !== responsavelAnterior && { responsavelId }),
        ...(secoesAdicionadas.length > 0 && { secoesAdicionadas }) };
    }
    form.submit(event, { sessaoId, descricao, dataIni, dataFin, custo, horaInicio, horaFim, municipioId, emSede,
      ...alteracoes });
  }

  const editarVinculo = (id, mudanca) => {
    form.markDirty();
    setSecoes(vinculosExibidos.map((s) => s.id === id ? { ...s, ...mudanca } : s));
  };

  return (
    <>
    <Stack component="form" id={form.formId} spacing={3} useFlexGap onSubmit={submit}>
      {form.error && <Alert severity="error">{form.error}</Alert>}
      {erroPadroes && <Alert severity="error">{erroPadroes}</Alert>}
      {erroResponsaveis && <Alert severity="error">{erroResponsaveis}</Alert>}
      <Box><InfoBadge value={record?.situacao ?? 'ABERTA'} context="situacao" /></Box>
      {record?.autorizacao && <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <InfoBadge value={record.autorizacao.situacao} context="autorizacaoVinculada" />
        {record.autorizacao.autorizacaoId && <Button size="small"
          href={`${CAMINHO_AUTORIZACOES}?documento=${record.autorizacao.autorizacaoId}`}>Consultar autorização</Button>}
        {record.autorizacao.podeCriar && !record.autorizacao.autorizacaoId && <Button size="small"
          href={`${CAMINHO_AUTORIZACOES}?atividade=${record.id}`}>Criar autorização</Button>}
      </Stack>}
      {record?.autorizacao?.divergencia && <Alert severity="warning">A autorização vinculada precisa de revisão após a alteração da atividade.</Alert>}
      {record?.autorizacao?.documentacaoCompartilhadaRegularizada != null && <Alert
        severity={record.autorizacao.documentacaoCompartilhadaRegularizada ? 'success' : 'info'}>
        {record.autorizacao.documentacaoCompartilhadaRegularizada
          ? 'Documentação da atividade compartilhada regularizada.' : 'A documentação das seções participantes está pendente.'}
      </Alert>}
      {cancelada && <Alert severity="info">{record.motivoCancelamento}</Alert>}
      <TextField
        select
        label="Seção"
        value={sessaoId}
        onChange={sessaoBloqueada ? undefined : form.track(setSessaoEscolhida)}
        disabled={sessaoBloqueada || cancelada}
        required={!sessaoBloqueada}
        error={semSessaoVinculada}
        helperText={sessaoBloqueada && (record
          ? 'A seção cadastrada está bloqueada para o seu perfil.'
          : semSessaoVinculada
            ? 'Seu cadastro precisa estar vinculado a uma seção para incluir atividades.'
            : 'Preenchida automaticamente com a sua seção. Campo bloqueado.')}
      >
        <MenuItem value="" disabled>Selecione</MenuItem>
        {sessaoId && !sessoes.some((sessao) => String(sessao.id) === sessaoId) && (
          <MenuItem value={sessaoId}>{record?.sessaoNome || `Seção ${sessaoId}`}</MenuItem>
        )}
        {sessoes.map((sessao) => (
          <MenuItem key={sessao.id} value={String(sessao.id)}>{sessao.ramoNome} · {sessao.nome}</MenuItem>
        ))}
      </TextField>
      <Stack spacing={1}>
        {(editaVinculos || vinculadas.length > 1 || anteriores.some((s) => s.responsavelId)) && vinculosExibidos.map((s) => {
          const editaResponsavel = editaVinculos && (!sessaoBloqueada || s.id === principal);
          const podeRemover = editaVinculos && s.id !== principal && (!sessaoBloqueada || !anteriores.some((a) => a.id === s.id));
          const opcoes = responsaveis.filter((u) => u.secaoId === s.id);
          if (s.responsavelId && s.responsavel && !opcoes.some((u) => u.id === s.responsavelId)) {
            opcoes.push({ id: s.responsavelId, nome: s.responsavel });
          }
          return <Stack key={s.id} spacing={1} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
              <Box>{s.nome || sessoes.find((item) => item.id === s.id)?.nome}{s.id === principal ? ' · Organizadora' : ''}</Box>
              <FormControlLabel label="Participa financeiramente" control={<Checkbox checked={s.financeira !== false} disabled={sessaoBloqueada || consulta}
                onChange={(_, financeira) => editarVinculo(s.id, { financeira })} />} />
              {podeRemover && <Button size="small" onClick={() => {
                form.markDirty(); setSecoes(vinculadas.filter((item) => item.id !== s.id));
              }}>Remover</Button>}
            </Stack>
            {editaResponsavel ? <Seletor label="Responsável pela seção" value={s.responsavelId} options={opcoes}
              onChange={(responsavelId) => editarVinculo(s.id, { responsavelId })} />
              : s.responsavel && <Typography variant="body2">Responsável pela seção · {s.responsavel}</Typography>}
            {!sessaoBloqueada && !consulta && <TextField label="Observações da seção" value={s.observacoes ?? ''}
              onChange={(e) => editarVinculo(s.id, { observacoes: e.target.value })} />}
          </Stack>;
        })}
        {editaVinculos && principal > 0 && <Seletor label="Adicionar seção participante" value={null}
          options={sessoes.filter((item) => item.ativo !== false && item.id !== principal && !vinculadas.some((s) => s.id === item.id))}
          onChange={(id) => { if (id) { form.markDirty(); setSecoes([...vinculadas, { id, financeira: !sessaoBloqueada }]); } }} />}
      </Stack>
      <TextField label="Descrição" value={descricao} onChange={form.track(setDescricao)} required autoFocus={!consulta} disabled={consulta} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={4} useFlexGap sx={{ '& > *': { flex: 1, minWidth: 0 } }}>
        <LocalAtividadeSelect value={emSede} disabled={consulta} onChange={(valor) => { form.markDirty(); setEmSede(valor); }} />
        <MunicipioSelect value={municipioId} disabled={consulta || emSede !== false} required={!consulta && emSede === false}
          onChange={(id) => { form.markDirty(); setMunicipioSelecionado(id); }} />
      </Stack>
      {emSede === true && padroes && !padroes.sedeId && <Alert severity="warning">
        Defina o município sede em Configurações gerais, na aba Atividades e Autorizações.
      </Alert>}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} useFlexGap>
        <DateField label="Data inicial" value={dataIni} onChange={alterarDataIni} required disabled={consulta} />
        <TextField type="time" label="Hora inicial" fullWidth required value={horaInicio} slotProps={{ inputLabel: { shrink: true } }}
          onChange={form.track(setHoraInicio)} disabled={consulta} />
        <DateField label="Data final" value={dataFin} onChange={form.track(setDataFin)} required disabled={consulta}
          min={dataIni || undefined} error={dataFinInvalida}
          helperText={dataFinInvalida ? 'A data final não pode ser anterior à data inicial.' : undefined} />
        <TextField type="time" label="Hora final" fullWidth required value={horaFim} slotProps={{ inputLabel: { shrink: true } }}
          onChange={form.track(setHoraFim)} disabled={consulta} error={horasInvalidas}
          helperText={horasInvalidas ? 'O término deve ser posterior ao início.' : undefined} />
      </Stack>
      <AlertaObrigatoriedade avaliacao={avaliacao} />
      <TextField label="Custo individual" type="number" value={custo} onChange={form.track(setCusto)} required disabled={consulta}
        slotProps={{ htmlInput: { min: 0, step: 0.01 } }} />
      {podeCancelar && (
        <Box><Button type="button" variant="outlined" color="error" disabled={form.saving}
          onClick={() => setConfirmando(true)}>Cancelar Atividade</Button></Box>
      )}
    </Stack>
    {confirmando && (
      <Dialog isOpen onClose={() => setConfirmando(false)} title="Cancelar Atividade">
        <CancelamentoAtividadeForm atividadeId={record.id} onSaved={onSaved} />
      </Dialog>
    )}
    </>
  );
}

const ramoColumns = [
  { key: 'nome', label: 'Nome', emphasize: true },
  { key: 'ativo', label: 'Ativo', badge: 'booleano' },
];
const sessaoColumns = [
  { key: 'nome', label: 'Seção', emphasize: true },
  { key: 'ramoNome', label: 'Ramo' },
  { key: 'ativo', label: 'Ativo', badge: 'booleano' },
];
const associadoColumns = [
  { key: 'nome', label: 'Nome', emphasize: true },
  { key: 'inscricao', label: 'Inscrição UEB' },
  { key: 'sessaoNome', label: 'Seção', render: (row) => `${row.ramoNome} · ${row.sessaoNome}` },
  { key: 'categoriaNome', label: 'Categoria', badge: 'categoria' },
  { key: 'responsavelNome', label: 'Responsável', render: (row) => row.responsavelNome || '—' },
  { key: 'recebeCredito', label: 'Recebe crédito', badge: 'booleano' },
  { key: 'ativo', label: 'Ativo', badge: 'booleano' },
  { key: 'saldo', label: 'Saldo', align: 'right', sortType: 'number', render: (row) => formatCurrency(row.saldo) },
];
const responsavelColumns = [
  { key: 'nome', label: 'Responsável', emphasize: true },
  { key: 'inscricao', label: 'Inscrição UEB' },
];
const eventoColumns = [
  { key: 'descricao', label: 'Descrição', emphasize: true },
  { key: 'data', label: 'Realização', sortType: 'date', render: (row) => formatDate(row.data) },
  { key: 'valor', label: 'Valor', align: 'right', sortType: 'number', render: (row) => formatCurrency(row.valor) },
  { key: 'percentual', label: 'Percentual', align: 'right', sortType: 'number', render: (row) => `${Number(row.percentual)}%` },
];
const CATEGORIAS_SESSAO_FIXA = ['Chefe de Seção', 'Assistente', 'Chefe Assistente'];

function useFiltroSessao() {
  const { user } = useAuth();
  const sessaoTravada = CATEGORIAS_SESSAO_FIXA.includes(user?.categoria);
  const sessaoFixa = sessaoTravada ? String(user?.sessaoId || '') : '';
  const [sessaoId, setSessaoId] = useState(sessaoFixa);

  useEffect(() => {
    if (sessaoTravada) setSessaoId(sessaoFixa);
  }, [sessaoTravada, sessaoFixa]);

  return {
    sessaoTravada,
    sessaoFiltro: sessaoTravada ? sessaoFixa : sessaoId,
    setSessaoId,
  };
}

function AssociadoFiltros({ rows, children }) {
  const { sessaoTravada, sessaoFiltro, setSessaoId } = useFiltroSessao();
  const [sessoes, setSessoes] = useState([]);
  const [categorias, setCategorias] = useState([]);
  const [categoriaId, setCategoriaId] = useState('');
  const [ativo, setAtivo] = useState('todos');
  const [credito, setCredito] = useState('todos');

  useEffect(() => {
    axios.get('/api/sessoes', { params: { opcoes: '1' } }).then(({ data }) => setSessoes(data)).catch(() => setSessoes([]));
    axios.get('/api/categorias').then(({ data }) => setCategorias(data)).catch(() => setCategorias([]));
  }, []);

  const linhas = useMemo(() => rows.filter((row) => {
      if (sessaoFiltro && String(row.sessaoId) !== sessaoFiltro) return false;
      if (categoriaId && String(row.categoriaId) !== categoriaId) return false;
      if (ativo === 'sim' && !row.ativo) return false;
      if (ativo === 'nao' && row.ativo) return false;
      if (credito === 'sim' && !row.recebeCredito) return false;
      if (credito === 'nao' && row.recebeCredito) return false;
      return true;
  }), [rows, sessaoFiltro, categoriaId, ativo, credito]);

  const sessoesVisiveis = sessaoTravada
    ? sessoes.filter((sessao) => String(sessao.id) === sessaoFiltro)
    : sessoes;

  const campos = <FilterContainer>
      <FilterSelect
        label="Seção"
        value={sessaoFiltro}
        onChange={(event) => setSessaoId(event.target.value)}
        disabled={sessaoTravada}
        sx={{ flex: '1 1 180px', minWidth: 0 }}
      >
        {!sessaoTravada && <MenuItem value="">Todas</MenuItem>}
        {sessoesVisiveis.map((sessao) => (
          <MenuItem key={sessao.id} value={String(sessao.id)}>{sessao.ramoNome} · {sessao.nome}</MenuItem>
        ))}
      </FilterSelect>
      <FilterSelect label="Categoria" value={categoriaId} onChange={(event) => setCategoriaId(event.target.value)} sx={{ flex: '1 1 180px', minWidth: 0 }}>
        <MenuItem value="">Todas</MenuItem>
        {categorias.map((categoria) => (
          <MenuItem key={categoria.id} value={String(categoria.id)}>{categoria.nome}</MenuItem>
        ))}
      </FilterSelect>
      <FilterSelect label="Ativos" value={ativo} onChange={(event) => setAtivo(event.target.value)} sx={{ flex: '1 1 140px' }}>
        <MenuItem value="todos">Todos</MenuItem>
        <MenuItem value="sim">Sim</MenuItem>
        <MenuItem value="nao">Não</MenuItem>
      </FilterSelect>
      <FilterSelect label="Recebe crédito" value={credito} onChange={(event) => setCredito(event.target.value)} sx={{ flex: '1 1 180px' }}>
        <MenuItem value="todos">Todos</MenuItem>
        <MenuItem value="sim">Sim</MenuItem>
        <MenuItem value="nao">Não</MenuItem>
      </FilterSelect>
  </FilterContainer>;

  return children(linhas, {
    activeCount: [!sessaoTravada && sessaoFiltro, categoriaId, ativo !== 'todos', credito !== 'todos'].filter(Boolean).length,
    onClear: () => {
      if (!sessaoTravada) setSessaoId('');
      setCategoriaId('');
      setAtivo('todos');
      setCredito('todos');
    },
    dialog: { title: 'Filtros de associados', content: campos },
  });
}

const SITUACOES_ATIVIDADE = ['ABERTA', 'CANCELADA'];
const STATUS_ATIVIDADE = ['PROGRAMADA', 'EM_ANDAMENTO', 'ENCERRADA', 'CANCELADA', 'NAO_DEFINIDA'];

function AtividadeFiltros({ rows, children, hoje }) {
  const { sessaoTravada, sessaoFiltro, setSessaoId } = useFiltroSessao();
  const [sessoes, setSessoes] = useState([]);
  const [ramo, setRamo] = useState('');
  const [mes, setMes] = useState('');
  const [ano, setAno] = useState('');
  const [situacao, setSituacao] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    axios.get('/api/sessoes', { params: { opcoes: '1' } }).then(({ data }) => setSessoes(data)).catch(() => setSessoes([]));
  }, []);

  const linhas = useMemo(() => rows.filter((row) => {
      const vinculos = row.secoes?.length ? row.secoes : [{ id: row.sessaoId, ramoId: row.ramoId }];
      return ((!ramo && !sessaoFiltro) || vinculos.some((s) => (!ramo || String(s.ramoId) === ramo)
        && (!sessaoFiltro || String(s.id) === sessaoFiltro)))
      && correspondeMesAno(row.dataIni, mes, ano)
      && (!situacao || row.situacao === situacao)
      && (!status || statusAtividade(row, hoje) === status);
  }), [rows, ramo, sessaoFiltro, mes, ano, situacao, status, hoje]);

  const ramos = new Map(sessoes.filter((s) => s.ramoId != null).map((s) => [String(s.ramoId), s.ramoNome]));
  const sessoesVisiveis = sessaoTravada
    ? sessoes.filter((sessao) => String(sessao.id) === sessaoFiltro)
    : sessoes.filter((sessao) => !ramo || String(sessao.ramoId) === ramo);

  const campos = <FilterContainer>
      {!sessaoTravada && <FilterSelect label="Ramo" value={ramo} onChange={(event) => {
        setRamo(event.target.value);
        setSessaoId('');
      }} sx={{ flex: '1 1 145px', minWidth: 0 }}>
        <MenuItem value="">Todos</MenuItem>
        {[...ramos].map(([id, nome]) => <MenuItem key={id} value={id}>{nome}</MenuItem>)}
      </FilterSelect>}
      <FilterSelect
        label="Seção"
        value={sessaoFiltro}
        onChange={(event) => setSessaoId(event.target.value)}
        disabled={sessaoTravada}
        sx={{ flex: '1 1 180px', minWidth: 0 }}
      >
        {!sessaoTravada && <MenuItem value="">Todas</MenuItem>}
        {sessoesVisiveis.map((sessao) => (
          <MenuItem key={sessao.id} value={String(sessao.id)}>{sessao.ramoNome} · {sessao.nome}</MenuItem>
        ))}
      </FilterSelect>
      <FiltrosMesAno datas={[hoje, ...rows.map((row) => row.dataIni)]} mes={mes} ano={ano}
        onMesChange={setMes} onAnoChange={setAno} />
      <FilterSelect label="Situação" value={situacao} onChange={(event) => setSituacao(event.target.value)} sx={{ flex: '0 1 180px' }}>
        <MenuItem value="">Todas</MenuItem>
        {SITUACOES_ATIVIDADE.map((valor) => <MenuItem key={valor} value={valor}>{getInfoBadge(valor, 'situacao')[0]}</MenuItem>)}
      </FilterSelect>
      <FilterSelect label="Status" value={status} onChange={(event) => setStatus(event.target.value)} sx={{ flex: '0 1 180px' }}>
        <MenuItem value="">Todos</MenuItem>
        {STATUS_ATIVIDADE.map((valor) => <MenuItem key={valor} value={valor}>{getInfoBadge(valor, 'statusAtividade')[0]}</MenuItem>)}
      </FilterSelect>
  </FilterContainer>;

  return children(linhas, {
    activeCount: [ramo, !sessaoTravada && sessaoFiltro, mes || ano, situacao, status].filter(Boolean).length,
    onClear: () => {
      setRamo('');
      if (!sessaoTravada) setSessaoId('');
      setMes('');
      setAno('');
      setSituacao('');
      setStatus('');
    },
    dialog: { title: 'Filtros de atividades', content: campos },
  });
}

const atividadeColumns = (hoje, exibeAutorizacao) => [
  { key: 'descricao', label: 'Descrição', emphasize: true },
  { key: 'situacao', label: 'Situação', badge: 'situacao' },
  { key: 'status', label: 'Status', badge: 'statusAtividade', searchValue: (row) => statusAtividade(row, hoje) },
  ...(exibeAutorizacao ? [{ key: 'autorizacao', label: 'Autorização externa', badge: 'autorizacaoVinculada',
    searchValue: (row) => row.autorizacao?.situacao }] : []),
  { key: 'sessaoNome', label: 'Seções', render: (row) => row.secoes?.length > 1
    ? row.secoes.map((s) => s.nome).join(', ') : `${row.ramoNome} · ${row.sessaoNome}` },
  { key: 'dataIni', label: 'Início', sortType: 'date', render: (row) => formatDate(row.dataIni) },
  { key: 'dataFin', label: 'Fim', sortType: 'date', render: (row) => formatDate(row.dataFin) },
  { key: 'custo', label: 'Custo', align: 'right', sortType: 'number', render: (row) => formatCurrency(row.custo) },
];

export function RamoPage() {
  return (
    <ResourcePage
      title="Ramos"
      description="Ramos do grupo. Filhotes, Lobinho, Escoteiro, Sênior e Pioneiro já vêm cadastrados."
      storageKey="ramos"
      columns={ramoColumns}
      defaultOrderBy="nome"
      load={() => axios.get('/api/ramos').then(({ data }) => data)}
      remove={(row) => axios.delete(`/api/ramos/${row.id}`)}
      dialogTitle={(row) => (row ? 'Alterar ramo' : 'Incluir ramo')}
      renderForm={(props) => <RamoForm {...props} />}
    />
  );
}

export function SessaoPage() {
  return (
    <ResourcePage
      title="Seções"
      description="Seções de cada ramo."
      storageKey="sessoes"
      columns={sessaoColumns}
      defaultOrderBy="nome"
      load={() => axios.get('/api/sessoes').then(({ data }) => data)}
      remove={(row) => axios.delete(`/api/sessoes/${row.id}`)}
      dialogTitle={(row) => (row ? 'Alterar seção' : 'Incluir seção')}
      renderForm={(props) => <SessaoForm {...props} />}
    />
  );
}

export function AssociadoPage() {
  return (
    <ResourcePage
      title="Associados"
      description="Jovens e adultos do grupo. Beneficiário pode informar o responsável e receber crédito dos eventos."
      storageKey="associados"
      columns={associadoColumns}
      defaultOrderBy="nome"
      load={() => axios.get('/api/associados').then(({ data }) => data)}
      remove={(row) => axios.delete(`/api/associados/${row.id}`)}
      dialogTitle={(row) => (row ? 'Alterar associado' : 'Incluir associado')}
      dialogMaxWidth="md"
      renderForm={(props) => <AssociadoForm {...props} />}
      Filters={AssociadoFiltros}
    />
  );
}

export function ResponsavelPage() {
  return (
    <ResourcePage
      title="Responsáveis"
      description="Pessoa responsável pelo beneficiário. O vínculo é feito no cadastro do associado."
      storageKey="responsaveis"
      columns={responsavelColumns}
      defaultOrderBy="nome"
      load={() => axios.get('/api/responsaveis').then(({ data }) => data)}
      remove={(row) => axios.delete(`/api/responsaveis/${row.id}`)}
      dialogTitle={(row) => (row ? 'Alterar responsável' : 'Incluir responsável')}
      renderForm={(props) => <ResponsavelForm {...props} />}
    />
  );
}

export function EventoPage() {
  return (
    <ResourcePage
      title="Eventos"
      description="Configure se o evento gera créditos individuais, permite arrecadação coletiva ou usa as duas modalidades."
      storageKey="eventos"
      columns={eventoColumns}
      defaultOrderBy="data"
      defaultOrder="desc"
      load={() => axios.get('/api/eventos').then(({ data }) => data)}
      remove={(row) => axios.delete(`/api/eventos/${row.id}`)}
      dialogTitle={(row) => (row ? 'Alterar evento' : 'Incluir evento')}
      renderForm={(props) => <EventoForm {...props} />}
    />
  );
}

export function AtividadesComAtalho() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  return <AtividadePage idInicial={Number(params.get('documento'))} limparAtalho={() => setParams({}, { replace: true })}
    abrirAutorizacao={(params) => navigate(`${CAMINHO_AUTORIZACOES}?${params}`)} />;
}

export function AtividadePage({ idInicial, limparAtalho, abrirAutorizacao }) {
  const hoje = useHojeAtividade();
  const { user } = useAuth();
  const exibeAutorizacao = hasMenu(user, 'autorizacoes-atividades');
  const columns = useMemo(() => atividadeColumns(hoje, exibeAutorizacao), [hoje, exibeAutorizacao]);
  return (
    <ResourcePage
      title="Atividades"
      description="Acampamentos, bivaques e excursões, com o custo individual de cada seção."
      storageKey="atividades"
      columns={columns}
      defaultOrderBy="dataIni"
      defaultOrder="desc"
      load={() => axios.get('/api/atividades').then(({ data }) => data)}
      remove={(row) => axios.delete(`/api/atividades/${row.id}`)}
      dialogTitle={(row) => (row ? 'Alterar atividade' : 'Incluir atividade')}
      dialogMaxWidth="md"
      idInicial={idInicial}
      limparAtalho={limparAtalho}
      rowActions={abrirAutorizacao && exibeAutorizacao ? [
        { id: 'autorizacao', label: 'Consultar autorização externa', placement: 'more', visible: (row) => Boolean(row.autorizacao?.autorizacaoId),
          onExecute: (row) => abrirAutorizacao(`documento=${row.autorizacao.autorizacaoId}`) },
        { id: 'criar-autorizacao', label: 'Criar autorização externa', placement: 'more', visible: (row) => Boolean(row.autorizacao?.podeCriar),
          onExecute: (row) => abrirAutorizacao(`atividade=${row.id}`) },
      ] : undefined}
      renderForm={(props) => <AtividadeForm {...props} />}
      Filters={AtividadeFiltros}
      filterOptions={{ hoje }}
    />
  );
}
