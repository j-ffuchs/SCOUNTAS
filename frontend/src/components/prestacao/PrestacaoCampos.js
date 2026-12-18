import React, { useId, useState } from 'react';
import { Alert, Autocomplete, Box, ButtonBase, Collapse, Paper, Stack, TextField, Typography, createFilterOptions } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { FilterTextField } from 'shared/components/filters';
import FinancialSummary from '../../shared/components/FinancialSummary';
import InfoBadge from '../ui/InfoBadge';
import { chaveCategoria, nomeCategoria } from '../../shared/utils/prestacaoCalculos';
import { corSaldo, moeda, totais } from './prestacaoUi';

export const modalCompacta = {
  maxWidth: false,
  slotProps: {
    paper: {
      sx: { width: { xs: 'calc(100% - 32px)', sm: 320 }, maxWidth: { xs: 440, sm: 'calc(100% - 64px)' }, mx: { xs: 2, sm: 4 } },
    },
  },
};
export const formularioModal = { display: 'flex', flexDirection: 'column', minHeight: 0 };

export function Situacao({ valor }) {
  if (!valor) return '—';
  return <InfoBadge value={valor} context="prestacao" />;
}

const textoOpcao = ({ nome, rotulo }) => rotulo ?? nome;
const filtrarOpcoes = createFilterOptions({ stringify: textoOpcao });

export function Seletor({ label, options, value, onChange, disabled = false, required = false, rotuloCriacao, filtro = false }) {
  const criavel = Boolean(rotuloCriacao);
  const selecionado = options.find((item) => item.id === value) ?? (criavel && typeof value === 'string' ? value : null);
  const Campo = filtro ? FilterTextField : TextField;

  return <Autocomplete
    size="small" options={options} value={selecionado} disabled={disabled}
    sx={filtro ? { flex: '1 1 185px' } : undefined}
    freeSolo={criavel} autoSelect={criavel} forcePopupIcon={criavel ? true : 'auto'}
    onChange={(_, item) => {
      const novoNome = typeof item === 'string' ? nomeCategoria(item) : item?.novoNome;
      const existente = novoNome && options.find((opcao) => chaveCategoria(opcao.nome) === chaveCategoria(novoNome));
      onChange(existente?.id ?? item?.id ?? (novoNome || null));
    }}
    getOptionLabel={(item) => typeof item === 'string' ? item : item.nome}
    getOptionKey={(item) => item.id ?? item.nome ?? item}
    isOptionEqualToValue={(a, b) => typeof b !== 'string' && a.id === b.id}
    filterOptions={criavel ? (items, { inputValue }) => {
      const busca = chaveCategoria(inputValue);
      const filtrados = items.filter((item) => chaveCategoria(item.nome).includes(busca));
      if (busca && !filtrados.some((item) => chaveCategoria(item.nome) === busca)) {
        const novoNome = nomeCategoria(inputValue);
        filtrados.push({ nome: novoNome, novoNome });
      }
      return filtrados;
    } : filtrarOpcoes}
    renderOption={({ key, ...props }, item) => <li key={key} {...props}>
      {item.novoNome ? rotuloCriacao(item.novoNome) : textoOpcao(item)}
    </li>}
    renderInput={(props) => <Campo {...props} required={required} label={label} slotProps={{
      ...props.slotProps, ...(criavel && { htmlInput: { ...props.slotProps.htmlInput, maxLength: 100 } }),
    }} />}
  />;
}

const [participantes, ...demaisTotais] = totais;
const indicadoresCabecalho = [
  participantes, ['valorIndividual', 'Valor individual'],
  ...demaisTotais.filter(([campo]) => campo !== 'pendentes'), ['situacao', 'Situação'],
];
const destaques = { receitas: 'total', despesas: 'total', saldo: 'balance' };

export function ResumoFinanceiro({ resumo, cabecalho }) {
  if (!resumo) return null;
  if (cabecalho) {
    const valores = {
      valorIndividual: moeda(cabecalho.valorIndividual), participantes: resumo.participantes,
      situacao: <Situacao valor={cabecalho.situacao} />,
    };
    return <FinancialSummary rows={indicadoresCabecalho.map(([campo, label]) => ({
      id: campo, label, value: Object.hasOwn(valores, campo) ? valores[campo] : moeda(resumo[campo]), emphasis: destaques[campo],
      color: campo === 'saldo' ? corSaldo(resumo.saldo) : undefined,
      separated: campo === 'receitas' || campo === 'situacao',
    }))} />;
  }

  const indicadores = totais.filter(([campo]) => campo !== 'pendentes' || resumo.pendentes > 0);
  return <Paper variant="outlined" sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 145px), 1fr))', p: 3, gap: 3 }}>
    {indicadores.map(([campo, label]) => <Box key={campo}>
      <Typography component="span" variant="caption" color="text.secondary">{label}</Typography>
      <Typography variant="subtitle2" color={campo === 'saldo' ? corSaldo(resumo.saldo) : 'text.primary'}>
        {campo === 'participantes' ? resumo[campo] : moeda(resumo[campo])}
      </Typography>
    </Box>)}
  </Paper>;
}

export function Divergencias({ itens = [], resumo }) {
  const [expandido, setExpandido] = useState(false);
  const detalhesId = useId();
  const temMovimentacoes = Boolean(resumo?.creditosDivergentes || resumo?.pagamentosDivergentes);
  if (!itens.length && !temMovimentacoes) return null;
  const criticas = itens.filter((item) => item.critica).length;
  const titulo = criticas ? `${criticas} ${criticas === 1 ? 'divergência' : 'divergências'} a resolver` : 'Divergências justificadas';
  return <Alert severity={criticas ? 'warning' : 'info'} sx={{ py: 0, '& .MuiAlert-message': { width: '100%', py: 0 } }}>
    <ButtonBase aria-expanded={expandido} aria-controls={detalhesId} onClick={() => setExpandido((valor) => !valor)}
      sx={{ width: '100%', py: 0.75, gap: 1, justifyContent: 'space-between', textAlign: 'left',
        '&.Mui-focusVisible': { outline: '2px solid currentColor', outlineOffset: -2 } }}>
      <Typography component="span" variant="subtitle2">{titulo}</Typography>
      <ExpandMoreIcon fontSize="small" sx={{ transform: expandido ? 'rotate(180deg)' : undefined }} />
    </ButtonBase>
    <Box id={detalhesId}>
      <Collapse in={expandido} unmountOnExit>
        <Stack sx={{ pb: 1 }}>
          <Stack sx={{ maxHeight: 125, overflow: 'auto' }}>
            {itens.map((item) => <Typography variant="body2" key={`${item.associadoId}-${item.tipo}`}>
              {item.mensagem}{item.justificativa && ` Justificativa: ${item.justificativa}`}
            </Typography>)}
          </Stack>
          {temMovimentacoes && <Typography variant="body2">
            Movimentações de não participantes fora das receitas de participação — {moeda(resumo.creditosDivergentes)} em créditos e {moeda(resumo.pagamentosDivergentes)} em pagamentos.
          </Typography>}
        </Stack>
      </Collapse>
    </Box>
  </Alert>;
}

export function CampoTexto({ value, onChange, ...props }) {
  return <TextField {...props} fullWidth size="small" value={value ?? ''} onChange={(event) => onChange(event.target.value)} />;
}

export function CampoDecimal({ value, onChange, ...props }) {
  return <CampoTexto {...props} value={value} onChange={onChange} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />;
}
