import { useDraftChanges, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import {
  Alert, Autocomplete, Box, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem,
  Stack, TextField, ToggleButton, Tooltip, Typography,
} from '@mui/material';
import EditOutlined from '@mui/icons-material/EditOutlined';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import PersonAddOutlined from '@mui/icons-material/PersonAddOutlined';
import WarningAmberOutlined from '@mui/icons-material/WarningAmberOutlined';
import VisibilityOutlined from '@mui/icons-material/VisibilityOutlined';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { FilterContainer, FilterSelect, FilterToggleGroup } from 'shared/components/filters';
import { apiError } from '../../api/http';
import {
  inteiroDecimal, calcularComplemento, calcularParticipante, divergenciasDe, faltaJustificativaPagamento, valoresDaDivergencia,
} from '../../shared/utils/prestacaoCalculos';
import { CampoDecimal, CampoTexto, formularioModal, modalCompacta } from './PrestacaoCampos';
import { API, colunaMoeda, decimal, moeda, semEdicao } from './prestacaoUi';

const opcoesDivergencia = { todos: 'Todos', com: 'Com divergência', sem: 'Sem divergência' };

function marcarParticipante(pessoa, participou, confirmaPagamento) {
  if (pessoa.participou === participou) return pessoa;
  const registro = { ...pessoa, participou, pagamentoConfirmado: participou && !confirmaPagamento };
  return { ...registro, ...calcularParticipante(registro) };
}

function editarMoeda(entrada) {
  const texto = entrada.trim().replace(/^R\$\s*/, '');
  const agrupado = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(texto);
  const centavos = inteiroDecimal(agrupado ? texto.replace(/\./g, '') : texto, 2);
  if (centavos === null) throw new Error('Informe um valor positivo ou zero, com até duas casas decimais.');
  return centavos / 100;
}

function EditarPessoa({ pessoa, fechar, confirmar, podeConvidar, leitura, confirmaPagamento }) {
  const titulo = useId();
  const [entrada, setEntrada] = useState({
    ...pessoa, valorPago: decimal(pessoa.valorPago), desconto: decimal(pessoa.desconto),
  });
  const [erro, setErro] = useState('');
  const rascunho = useDraftChanges(entrada);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, enabled: !leitura, onLeave: fechar });
  const campo = (chave) => (valor) => setEntrada((atual) => ({ ...atual, [chave]: valor }));
  const valorPago = inteiroDecimal(entrada.valorPago || '0', 2);
  const desconto = inteiroDecimal(entrada.desconto || '0', 2);
  const exigeJustificativa = pessoa.participou && ((valorPago !== null && valorPago !== pessoa.aPagar) || desconto > 0);
  function salvar(event) {
    event.preventDefault();
    if (valorPago === null || desconto === null) {
      setErro('Informe valores positivos ou zero, com até duas casas decimais.');
      return;
    }
    const registro = { ...entrada, valorPago, desconto,
      pagamentoConfirmado: entrada.participou && (!confirmaPagamento || entrada.pagamentoConfirmado) };
    confirmar({ ...registro, ...calcularParticipante(registro) });
  }
  return <Dialog open onClose={pedirSaida} aria-labelledby={titulo} {...(leitura ? { fullWidth: true, maxWidth: 'sm' } : modalCompacta)}>
    <Box component="form" onSubmit={salvar} sx={formularioModal}>
      <DialogTitle id={titulo}>{leitura ? pessoa.nome : 'Editar pagamentos e observações'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {erro && <Alert severity="error">{erro}</Alert>}
          {!leitura && <Typography variant="subtitle2">{pessoa.nome}</Typography>}
          <Typography variant="body2">
            Valor individual {moeda(pessoa.valorAtividade)} · Crédito utilizado {moeda(pessoa.creditoUtilizado)} · Complemento {moeda(pessoa.aPagar)}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Solicitado {moeda(pessoa.creditoSolicitado)} · Autorizado {moeda(pessoa.creditoAutorizado)} · Cancelado {moeda(pessoa.creditoCancelado)} · Estornado {moeda(pessoa.creditoEstornado)}
          </Typography>
          {pessoa.origens?.length > 0 && <Typography variant="body2" color="text.secondary">
            {pessoa.origens.map((item) => `Solicitação ${item.solicitacaoId}, baixa ${item.baixaId}, ${moeda(item.valor)}`).join(' · ')}
          </Typography>}
          {pessoa.complementoAnterior != null && <Alert severity="info">
            O complemento mudou de {moeda(pessoa.complementoAnterior)} para {moeda(pessoa.aPagar)}.
          </Alert>}
          <CampoDecimal disabled={leitura} label="Valor pago" value={entrada.valorPago} onChange={(valor) => {
            campo('valorPago')(valor);
            if (confirmaPagamento) campo('pagamentoConfirmado')(false);
          }} />
          {confirmaPagamento && !leitura && entrada.participou && <FormControlLabel label="Recebimento confirmado"
            control={<Checkbox checked={!!entrada.pagamentoConfirmado} onChange={(_, valor) => campo('pagamentoConfirmado')(valor)} />} />}
          {leitura && pessoa.valorPago > 0 && !pessoa.pagamentoConfirmado && <Typography variant="body2" color="text.secondary">
            O recebimento ficou sem confirmação no documento original.
          </Typography>}
          {!leitura && valorPago !== pessoa.aPagar && <Button size="small" sx={{ alignSelf: 'flex-start' }}
            onClick={() => {
              campo('valorPago')(decimal(pessoa.aPagar));
              if (confirmaPagamento) campo('pagamentoConfirmado')(false);
            }}>Recalcular pelo complemento</Button>}
          <CampoDecimal disabled={leitura || !pessoa.participou} label="Desconto ou isenção" value={entrada.desconto} onChange={campo('desconto')} />
          <CampoTexto disabled={leitura} label="Justificativa financeira" value={entrada.justificativa} onChange={campo('justificativa')}
            helperText={!leitura && exigeJustificativa ? 'Obrigatória para finalizar a prestação.' : undefined} multiline minRows={2} />
          {pessoa.outraSecao && <CampoTexto disabled={leitura || !podeConvidar} label="Justificativa do convidado"
            value={entrada.motivoConvidado} onChange={campo('motivoConvidado')} multiline minRows={2} />}
          <CampoTexto disabled={leitura} label="Observação" value={entrada.observacao} onChange={campo('observacao')} multiline minRows={2} />
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action={leitura ? 'close' : 'cancel'} onClick={pedirSaida} />
        {!leitura && <ThreeTonButton action="apply" type="submit">Aplicar</ThreeTonButton>}
      </ThreeTonActionBar>
    </Box>
  </Dialog>;
}

function IndicadorPagamento({ pessoa }) {
  if (!pessoa.participou) return null;
  const detalhes = [
    pessoa.complementoAnterior != null && `Complemento anterior ${moeda(pessoa.complementoAnterior)}`,
    pessoa.valorPago !== pessoa.aPagar && `Pagamento esperado ${moeda(pessoa.aPagar)}`,
    pessoa.pendente > 0 && `Pendente ${moeda(pessoa.pendente)}`,
    pessoa.desconto > 0 && `${pessoa.desconto === pessoa.aPagar ? 'Isenção' : 'Desconto'} de ${moeda(pessoa.desconto)}`,
    faltaJustificativaPagamento(pessoa) && 'Informe a justificativa financeira',
    pessoa.justificativa && 'Com justificativa',
    pessoa.observacao && 'Com observação',
  ].filter(Boolean);
  if (!detalhes.length) return null;
  return <Tooltip title={detalhes.join(' · ')}>
    <InfoOutlined aria-label={detalhes.join(' · ')} role="img" tabIndex={0} fontSize="inherit" color={pessoa.pendente ? 'warning' : 'action'}
      sx={{ ml: 0.5, verticalAlign: 'middle' }} />
  </Tooltip>;
}

function IndicadorDivergencia({ pessoa, editar }) {
  const titulo = `Divergência · ${pessoa.nome}`;
  const detalhes = <Stack component="ul" spacing={1} useFlexGap
    sx={{ listStyle: 'none', m: 0, p: 0, overflowWrap: 'anywhere', maxHeight: '50dvh', overflowY: 'auto' }}>
    {pessoa.divergencias.map((item) => {
      const valores = item.valores ?? valoresDaDivergencia(item.tipo, pessoa);
      const justificativa = item.justificativa || (!item.critica && pessoa.justificativa);
      return <Box component="li" key={item.tipo}>
        <Box component="strong" sx={{ display: 'block' }}>{item.critica ? 'A resolver' : 'Justificada'}</Box>
        {item.mensagem}
        {Object.entries(valores ?? {}).map(([rotulo, valor]) => Number.isFinite(valor) &&
          <Box key={rotulo}>{rotulo}: {moeda(valor)}</Box>)}
        {justificativa && <Box>Justificativa: {justificativa}</Box>}
      </Box>;
    })}
  </Stack>;
  const icone = <WarningAmberOutlined sx={{ fontSize: 18 }} />;
  return <Tooltip title={detalhes} describeChild arrow>
    {editar ? <IconButton color="error" size="small" aria-label={`${titulo}. Editar pagamentos e observações`}
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); editar(pessoa.associadoId); }} sx={{ minWidth: 24, minHeight: 24, p: 0.5 }}>
      {icone}
    </IconButton> : <Box component="span" role="img" tabIndex={0} aria-label={titulo}
      sx={{ display: 'inline-flex', verticalAlign: 'middle', color: 'error.main' }}>{icone}</Box>}
  </Tooltip>;
}

function Convidar({ doc, pessoaInicial, fechar, confirmar }) {
  const [busca, setBusca] = useState('');
  const [pessoa, setPessoa] = useState(pessoaInicial);
  const [motivo, setMotivo] = useState('');
  const rascunho = useDraftChanges([pessoa?.associadoId, motivo]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, onLeave: fechar });
  const [opcoes, setOpcoes] = useState([]);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(false);
  useEffect(() => {
    if (pessoaInicial || busca.trim().length < 2) return undefined;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCarregando(true);
      setErro('');
      try {
        const { data } = await axios.get(`${API}/atividades/${doc.atividadeId}/convidados`, {
          params: { busca }, signal: controller.signal,
        });
        if (!controller.signal.aborted) setOpcoes(data);
      } catch (error) {
        if (!controller.signal.aborted) setErro(apiError(error, 'Não foi possível pesquisar associados.'));
      } finally {
        if (!controller.signal.aborted) setCarregando(false);
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [busca, doc.atividadeId, pessoaInicial]);

  function adicionar(event) {
    event.preventDefault();
    if (!pessoa || !motivo.trim()) return;
    const anterior = doc.participantes.find((item) => item.associadoId === pessoa.associadoId);
    const registro = anterior || {
      ...pessoa, outraSecao: true, ativo: true, valorAtividade: doc.valorIndividual,
      creditoUtilizado: 0, creditoSolicitado: 0, creditoAutorizado: 0, creditoEstornado: 0,
      creditoCancelado: 0, desconto: 0, valorPago: calcularComplemento(doc.valorIndividual, 0),
    };
    const convidado = { ...registro, motivoConvidado: motivo.trim(), convidado: true, participou: true,
      pagamentoConfirmado: !doc.financeiroAtividade || Boolean(anterior?.pagamentoConfirmado) };
    confirmar({ ...convidado, ...calcularParticipante(convidado) });
  }
  return <Dialog open onClose={pedirSaida} fullWidth maxWidth="sm">
    <form onSubmit={adicionar}>
      <DialogTitle>Incluir convidado de outra seção</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {erro && <Alert severity="error">{erro}</Alert>}
          {pessoaInicial ? <Typography>{pessoaInicial.nome}</Typography> : <Autocomplete
            size="small" value={pessoa} options={busca.trim().length < 2 ? [] : opcoes}
            onChange={(_, item) => setPessoa(item)} loading={carregando && busca.trim().length >= 2}
            onInputChange={(_, valor) => setBusca(valor)} filterOptions={(items) => items}
            getOptionLabel={(item) => item.nome} isOptionEqualToValue={(a, b) => a.associadoId === b.associadoId}
            renderInput={(props) => <TextField {...props} label="Beneficiário" helperText="Digite pelo menos duas letras." />}
          />}
          <CampoTexto required label="Justificativa do convidado" value={motivo} onChange={setMotivo} multiline minRows={3} />
        </Stack>
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="cancel" onClick={pedirSaida} /><ThreeTonButton action="add" type="submit" disabled={!pessoa}>Incluir</ThreeTonButton></ThreeTonActionBar>
    </form>
  </Dialog>;
}

export default function PrestacaoParticipantes({ doc, editavel, podeConvidar, alterar, onEditingStateChange }) {
  const [filtros, setFiltros] = useState([]);
  const [filtroDivergencia, setFiltroDivergencia] = useState('todos');
  const [edicao, setEdicao] = useState(null);
  const [convite, setConvite] = useState(null);
  const gridEdicao = useRef(null);
  const { participantes, divergencias } = doc;
  const confirmaPagamento = Boolean(doc.financeiroAtividade);
  const divergenciasPorPessoa = useMemo(() => {
    const porPessoa = new Map();
    for (const item of (editavel ? divergenciasDe(participantes) : divergencias ?? [])) {
      if (!porPessoa.has(item.associadoId)) porPessoa.set(item.associadoId, []);
      porPessoa.get(item.associadoId).push(item);
    }
    return porPessoa;
  }, [editavel, participantes, divergencias]);

  function atualizar(registro) {
    alterar((itens) => itens.some((item) => item.associadoId === registro.associadoId)
      ? itens.map((item) => item.associadoId === registro.associadoId ? registro : item)
      : [...itens, registro].sort((a, b) => Number(b.ativo) - Number(a.ativo) || a.nome.localeCompare(b.nome, 'pt-BR')));
    setEdicao(null);
    setConvite(null);
  }
  function marcar(pessoa, valor) {
    if (valor && pessoa.outraSecao && !pessoa.motivoConvidado) setConvite({ pessoa });
    else alterarPessoa(pessoa.associadoId, (atual) => marcarParticipante(atual, valor, confirmaPagamento));
  }
  function alterarPessoa(id, atualizarPessoa) {
    alterar((itens) => itens.map((item) => item.associadoId === id ? atualizarPessoa(item) : item));
  }
  function editarPagamento({ rowId, changes }) {
    const valorPago = Math.round(changes.valorPago * 100);
    alterarPessoa(rowId, (pessoa) => {
      if (pessoa.valorPago === valorPago) return pessoa;
      const registro = { ...pessoa, valorPago, pagamentoConfirmado: pessoa.participou && !confirmaPagamento };
      return { ...registro, ...calcularParticipante(registro) };
    });
  }
  async function editarDivergencia(id) {
    if (await gridEdicao.current.commit()) setEdicao(id);
  }
  const disponivel = (pessoa) => pessoa.participou || !pessoa.outraSecao || podeConvidar;
  const pessoas = participantes.filter((pessoa) => editavel || pessoa.participou || divergenciasPorPessoa.has(pessoa.associadoId));
  if (!editavel) {
    // A consulta devolve os participantes gravados. Divergências de associados desmarcados também precisam de uma linha.
    const ids = new Set(pessoas.map((pessoa) => pessoa.associadoId));
    for (const [associadoId, itens] of divergenciasPorPessoa) {
      if (ids.has(associadoId)) continue;
      const { nome, mensagem } = itens[0];
      const credito = itens.find((item) => item.tipo === 'NAO_PARTICIPANTE');
      pessoas.push({ associadoId, nome: nome ?? mensagem.split(' — ')[0], participou: false,
        creditoUtilizado: credito?.creditoUtilizado, valorAtividade: doc.valorIndividual,
        justificativa: credito?.justificativa, somenteDivergencia: true });
    }
  }
  const rows = pessoas.filter((pessoa) =>
    (!filtros.includes('participou') || pessoa.participou)
    && (!filtros.includes('credito') || pessoa.creditoSolicitado || pessoa.creditoUtilizado)
    && (!filtros.includes('pendente') || (pessoa.participou && pessoa.pendente))
    && (filtroDivergencia === 'todos' || divergenciasPorPessoa.has(pessoa.associadoId) === (filtroDivergencia === 'com')))
    .map((pessoa) => ({ ...pessoa, valorPagoReais: pessoa.valorPago == null ? null : pessoa.valorPago / 100,
      divergencias: divergenciasPorPessoa.get(pessoa.associadoId) ?? [] }));
  const pessoaEmEdicao = edicao == null ? null : participantes.find((pessoa) => pessoa.associadoId === edicao);
  const columns = [
    {
      id: 'participou', header: 'Participou', accessor: 'participou', valueType: 'boolean', align: 'center',
      format: (valor, pessoa) => <Checkbox size="small" checked={valor} disabled={!editavel || !disponivel(pessoa)}
        slotProps={{ input: { 'aria-label': `Participou · ${pessoa.nome}` } }} onClick={(event) => event.stopPropagation()}
        onChange={(_, selecionado) => marcar(pessoa, selecionado)} />,
    },
    { id: 'nome', header: 'Nome do associado', accessor: 'nome', minWidth: 180, format: (nome, pessoa) => (
      <>{nome}{pessoa.ativo === false && ' · Inativo'}{pessoa.outraSecao && ' · Outra seção'} <IndicadorPagamento pessoa={pessoa} /></>
    ) },
    { id: 'creditoUtilizado', header: 'Crédito utilizado', valueType: 'currency', align: 'right',
      accessor: (pessoa) => pessoa.creditoUtilizado == null ? null : pessoa.creditoUtilizado / 100 },
    {
      id: 'valorPago', header: 'Valor pago', accessor: 'valorPagoReais', valueType: 'currency', align: 'right',
      editable: editavel, getEditValue: (pessoa) => decimal(pessoa.valorPago), parseEditValue: editarMoeda,
    },
    {
      id: 'divergencia', header: 'Divergência', accessor: (pessoa) => pessoa.divergencias.length > 0, valueType: 'boolean',
      width: 136, align: 'center', compare: (a, b) => Number(b) - Number(a),
      textValue: (valor) => valor ? 'Com divergência' : '',
      format: (valor, pessoa) => valor ? <IndicadorDivergencia pessoa={pessoa} editar={editavel ? editarDivergencia : undefined} /> : null,
    },
    colunaMoeda('valorAtividade', 'Valor individual', (pessoa) => pessoa.valorAtividade, { visible: false }),
    colunaMoeda('creditoSolicitado', 'Crédito solicitado', (pessoa) => pessoa.creditoSolicitado, { visible: false }),
    colunaMoeda('creditoAutorizado', 'Crédito autorizado', (pessoa) => pessoa.creditoAutorizado, { visible: false }),
    colunaMoeda('creditoCancelado', 'Crédito cancelado', (pessoa) => pessoa.creditoCancelado, { visible: false }),
    colunaMoeda('creditoEstornado', 'Crédito estornado', (pessoa) => pessoa.creditoEstornado, { visible: false }),
    colunaMoeda('aPagar', 'Valor a pagar', (pessoa) => pessoa.aPagar, { visible: false }),
    colunaMoeda('pendente', 'Valor pendente', (pessoa) => pessoa.participou ? pessoa.pendente : 0, { visible: false }),
    colunaMoeda('desconto', 'Desconto', (pessoa) => pessoa.desconto, { visible: false }),
    { id: 'observacao', header: 'Observação', accessor: 'observacao', visible: false, textPreview: true },
  ];
  return <Stack spacing={1} useFlexGap sx={{ flex: '1 1 0px', minWidth: 0, minHeight: 'min-content' }}>
    <ThreeTonDataGridWithSearch gridId="prestacao-participantes" rows={rows} columns={columns}
      ariaLabel="Participantes da prestação de contas" getRowId={(item) => item.associadoId}
      permissions={{ ...semEdicao, canEditCells: editavel }} editMode={editavel ? 'cell' : 'readonly'}
      canEditCell={disponivel} onEditCommit={editarPagamento} commitOnBlur onEditingStateChange={onEditingStateChange} editingRef={gridEdicao}
      getRowAppearance={(pessoa) => pessoa.participou ? { fontWeight: 600 } : undefined}
      fillHeight defaultPageSize={25}
      additionalFilters={{ activeCount: filtros.length + Number(filtroDivergencia !== 'todos'),
        onClear: () => { setFiltros([]); setFiltroDivergencia('todos'); },
        dialog: {
          title: 'Filtros de participantes',
          content: (
            <FilterContainer>
              <FilterToggleGroup size="small" value={filtros} onChange={(_, valores) => setFiltros(valores)} aria-label="Filtrar participantes">
                <ToggleButton value="participou">Participantes</ToggleButton>
                <ToggleButton value="credito">Com créditos</ToggleButton>
                <ToggleButton value="pendente">Com pendências</ToggleButton>
              </FilterToggleGroup>
              <FilterSelect label="Divergência" value={filtroDivergencia} onChange={(event) => setFiltroDivergencia(event.target.value)}>
                {Object.entries(opcoesDivergencia).map(([valor, rotulo]) => <MenuItem key={valor} value={valor}>{rotulo}</MenuItem>)}
              </FilterSelect>
            </FilterContainer>
          ),
        } }}
      toolbarStart={editavel && podeConvidar && <Button size="small" startIcon={<PersonAddOutlined />}
        onClick={() => setConvite({})}>Incluir convidado</Button>}
      toolbar={editavel && <>
        <Button size="small" onClick={() => alterar((itens) => itens.map((pessoa) => pessoa.outraSecao ? pessoa : marcarParticipante(pessoa, true, confirmaPagamento)))}>Marcar todos</Button>
        <Button size="small" onClick={() => alterar((itens) => itens.map((pessoa) => marcarParticipante(pessoa, false)))}>Desmarcar todos</Button>
      </>}
      fixedTotals={{ label: `Totais de participação · ${doc.resumo.participantes} participante(s)`, values: {
        creditoUtilizado: moeda(doc.resumo.creditos), valorPago: moeda(doc.resumo.pagos), pendente: moeda(doc.resumo.pendentes),
      } }}
      rowActions={[{
        id: 'pagamento', label: editavel ? 'Editar pagamentos e observações' : 'Consultar participante',
        kind: editavel ? 'edit' : 'view', placement: 'toolbar', primary: true,
        icon: editavel ? <EditOutlined fontSize="small" /> : <VisibilityOutlined fontSize="small" />,
        visible: (pessoa) => !pessoa.somenteDivergencia, onExecute: (pessoa) => setEdicao(pessoa.associadoId),
      }]} />
    {pessoaEmEdicao && <EditarPessoa key={edicao} pessoa={pessoaEmEdicao} fechar={() => setEdicao(null)}
      confirmar={atualizar} podeConvidar={podeConvidar} leitura={!editavel} confirmaPagamento={confirmaPagamento} />}
    {convite && <Convidar doc={doc} pessoaInicial={convite.pessoa} fechar={() => setConvite(null)} confirmar={atualizar} />}
  </Stack>;
}
