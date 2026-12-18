import { useDraftChanges, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import {
  Autocomplete, Box, Button, Checkbox, Dialog, DialogContent, DialogTitle,
  FormControl, FormControlLabel, FormLabel, Radio, RadioGroup, Stack, TextField, Typography,
} from '@mui/material';
import DateField from '../ui/DateField';
import { todayLocalISO } from '../ui/format';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { inteiroDecimal, totalDespesa } from '../../shared/utils/prestacaoCalculos';
import { moeda } from '../prestacao/prestacaoUi';
import { meios } from './CaixaDocumentoForm';

export const API_EVENTOS = '/api/prestacoes-eventos';
export const hoje = () => todayLocalISO('America/Sao_Paulo');
const criterios = {
  IGUALITARIO: 'Igualitário', PERCENTUAL: 'Percentual manual', VALOR: 'Valor manual',
  RECEITAS: 'Proporcional à arrecadação', PESOS: 'Proporcional por pesos personalizados',
};
const criteriosHistoricos = {
  EXCLUSIVO: 'Destino exclusivo', PARTICIPANTES: 'Por participantes', CONVIDADOS: 'Por convidados',
  PARTICIPANTES_E_CONVIDADOS: 'Por participantes e convidados', ASSOCIADOS_ATIVOS: 'Por associados ativos',
};
export const rotuloCriterio = (criterio) => criterios[criterio] || criteriosHistoricos[criterio] || 'Critério anterior';
const bases = {
  VALOR: { nome: 'Valor em reais', casas: 2 },
  PERCENTUAL: { nome: 'Percentual', casas: 2 },
  PESOS: { nome: 'Peso', casas: 3 },
};
export const origens = { COLETIVA: 'Arrecadação coletiva', TICKETS_INDIVIDUAIS: 'Tickets para créditos individuais', MISTA: 'Coletiva com créditos financiados' };
export const extrairOpcoes = (mapa) => Object.entries(mapa).map(([id, nome]) => ({ id, nome }));
const mudanca = (setter, campo) => (value) => setter((anterior) => ({ ...anterior, [campo]: value }));

export function DecimalEvento({ label, value, onChange, casas = 2, required, rotuloFixo, size }) {
  const [entrada, setEntrada] = useState(null);
  const exibido = entrada && entrada.valor === value ? entrada.texto
    : value == null ? '' : (value / 10 ** casas).toFixed(casas).replace('.', ',');
  return <TextField label={label} value={exibido} required={required} size={size}
    slotProps={{ inputLabel: rotuloFixo ? { shrink: true } : undefined, htmlInput: { inputMode: 'decimal', maxLength: 18 } }}
    onChange={(e) => {
      const texto = e.target.value;
      const valor = inteiroDecimal(texto, casas, 99_999_999_999_999);
      setEntrada({ texto, valor });
      onChange(valor);
    }} />;
}

function SelecaoMultipla({ label, options, ids, onChange }) {
  return <Autocomplete multiple size="small" filterSelectedOptions options={options}
    value={ids.map((id) => options.find((item) => item.id === id)).filter(Boolean)}
    getOptionLabel={(item) => item.nome} getOptionKey={(item) => item.id} isOptionEqualToValue={(a, b) => a.id === b.id}
    onChange={(_, selecionados) => onChange(selecionados.map(({ id }) => id))}
    renderInput={(props) => <TextField {...props} label={label} />} />;
}

function erroRateio(regra, destinos, exigeDestinos = false) {
  if (!regra) return exigeDestinos ? 'Selecione o critério e os destinos.' : '';
  const { criterio, destinos: itens } = regra;
  if (itens.some((item) => !destinos.some(({ id }) => id === item.id))) return 'Revise os destinos deste rateio.';
  if ((exigeDestinos || bases[criterio]) && !itens.length) return 'Selecione os destinos deste rateio.';
  if (bases[criterio] && itens.some(({ base }) => base == null)) return 'Preencha a base de cada destino.';
  if (criterio === 'PERCENTUAL' && itens.reduce((total, { base }) => total + base, 0) !== 10_000) return 'Os percentuais devem somar 100%.';
  if (criterio === 'PESOS' && !itens.some(({ base }) => base > 0)) return 'Informe ao menos um peso maior que zero.';
  return '';
}

export function RegraRateio({ label, valor, onChange, destinos, receita = false, padrao = false, distribuicao = false, size, criteriosDisponiveis }) {
  const [escolherDestinos, setEscolherDestinos] = useState(false);
  const criterioAtual = valor?.criterio ?? (padrao ? 'IGUALITARIO' : null);
  const campo = bases[criterioAtual];
  const lista = valor?.destinos ?? [];
  const opcoes = extrairOpcoes(criteriosDisponiveis ?? criterios).filter(({ id }) => !receita || id !== 'RECEITAS');
  if (distribuicao) opcoes.push({ id: 'EXCLUSIVO', nome: rotuloCriterio('EXCLUSIVO') });
  const legado = criterioAtual && !opcoes.some(({ id }) => id === criterioAtual);
  const mudarRegra = (criterio) => {
    setEscolherDestinos(false);
    const ids = distribuicao ? lista.map(({ id }) => id) : destinos.map(({ id }) => id);
    const itens = criterio === 'EXCLUSIVO' ? ids.slice(0, 1).map((id) => ({ id }))
      : distribuicao || bases[criterio] ? ids.map((id) => ({ id })) : [];
    onChange(criterio ? { criterio, destinos: itens } : null);
  };
  const mudarDestinos = (ids) => onChange({
    criterio: criterioAtual, destinos: ids.map((id) => lista.find((item) => item.id === id) ?? { id }),
  });
  const erro = erroRateio(valor, destinos, distribuicao);
  const mostrarDestinos = !legado && criterioAtual && (distribuicao || escolherDestinos || lista.length > 0);
  const todos = lista.length === destinos.length && !lista.some((item) => !destinos.some(({ id }) => id === item.id));
  return <Stack spacing={size === 'small' ? 1 : 1.25}>
    <Seletor label={label} options={opcoes} value={criterioAtual} onChange={mudarRegra} />
    {legado && <Typography variant="body2" color="text.secondary">
      O rateio anterior será mantido até que você selecione outro critério.
    </Typography>}
    {mostrarDestinos && criterioAtual === 'EXCLUSIVO' && <Seletor label="Destino do rateio" options={destinos}
      value={lista[0]?.id} required onChange={(id) => mudarDestinos(id == null ? [] : [id])} />}
    {mostrarDestinos && criterioAtual !== 'EXCLUSIVO' && (distribuicao || escolherDestinos || !todos) &&
      <SelecaoMultipla label={`Destinos · ${label}`} options={destinos} ids={lista.map(({ id }) => id)} onChange={mudarDestinos} />}
    {!distribuicao && !legado && criterioAtual && destinos.length > 1 && !escolherDestinos && (!lista.length || todos) &&
      <Button size="small" sx={{ alignSelf: 'start' }} onClick={() => {
        if (!lista.length) mudarDestinos(destinos.map(({ id }) => id));
        setEscolherDestinos(true);
      }}>Selecionar destinos específicos</Button>}
    {campo && lista.map((item) => {
      const destino = destinos.find(({ id }) => id === item.id);
      return destino && <DecimalEvento key={`${criterioAtual}-${item.id}`} value={item.base} required casas={campo.casas} size={size}
        label={`${campo.nome} · ${destino.nome}`} onChange={(base) => onChange({
          ...valor, destinos: lista.map((d) => d.id === item.id ? { ...d, base } : d),
        })} />;
    })}
    {padrao && criterioAtual === 'VALOR' && <Typography variant="body2" color="text.secondary">
      Estes valores devem somar o valor a ratear em cada lançamento que usar este critério.
    </Typography>}
    {valor && erro && <Typography variant="body2" color="error">{erro}</Typography>}
  </Stack>;
}

const novaChave = () => [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');
const itemNovo = {
  operacoes: () => ({ chave: novaChave(), descricao: '', caixas: [] }),
  receitas: () => ({ chave: novaChave(), origem: 'COLETIVA', data: hoje(), taxas: 0, recebido: 0, creditos: [] }),
  despesas: () => ({ chave: novaChave(), data: hoje(), quantidadeMil: 1000 }),
  comuns: () => ({ chave: novaChave(), data: hoje(), quantidadeMil: 1000, operacao: null }),
};
const nomesLinha = { operacoes: 'Operação de arrecadação', receitas: 'Receita', despesas: 'Despesa', comuns: 'Despesa compartilhada' };
const linhaCampos = {
  display: 'grid', columnGap: 4, rowGap: 3, alignItems: 'start',
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
};
const layoutOperacaoCompartilhada = {
  ...linhaCampos,
  columnGap: 4,
  gridTemplateAreas: { xs: '"dados" "rateios" "observacoes"', sm: '"dados rateios" "observacoes rateios"' },
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 2fr) minmax(0, 3fr)', md: 'minmax(0, 1fr) minmax(0, 2fr)' },
  gridTemplateRows: { sm: 'min-content auto' },
};
const layoutRateios = {
  ...linhaCampos, gridArea: 'rateios', minWidth: 0, gap: { xs: 2, md: 3 },
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
};

export function LinhaEvento({ tipo, inicial, conteudo, opcoes, creditos, financeiro, fechar, aplicar }) {
  const unicaOperacao = conteudo.operacoes.length === 1 ? conteudo.operacoes[0] : null;
  const [item, setItem] = useState(() => {
    if (inicial) return tipo === 'operacoes' && inicial.caixas.length === 1
      ? { ...inicial, rateioReceitas: null, rateioDespesas: null } : inicial;
    const novo = itemNovo[tipo]();
    if (tipo === 'operacoes' && opcoes.caixas.length === 1) novo.caixas = [{ id: opcoes.caixas[0].id }];
    if (unicaOperacao && ['receitas', 'despesas'].includes(tipo)) novo.operacao = unicaOperacao.chave;
    return novo;
  });
  const [compartilhada, setCompartilhada] = useState(() => inicial?.caixas?.length > 1);
  const [recebidoEditado, setRecebidoEditado] = useState(false);
  const rascunho = useDraftChanges([item, compartilhada]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, onLeave: fechar });
  const receita = tipo === 'receitas';
  const set = (campo) => mudanca(setItem, campo);
  const mudarValorReceita = (campo) => (valor) => {
    if (campo === 'recebido') setRecebidoEditado(true);
    setItem((anterior) => {
      const atualizado = { ...anterior, [campo]: valor };
      if (!financeiro || inicial) return atualizado;
      if (campo === 'bruto') atualizado.conferido = valor;
      if (campo !== 'recebido' && !recebidoEditado) {
        const bruto = atualizado.conferido ?? atualizado.bruto;
        const taxas = atualizado.taxas ?? 0;
        atualizado.recebido = bruto != null && bruto >= taxas ? bruto - taxas : null;
      }
      return atualizado;
    });
  };
  const texto = (campo, label, props) => <TextField label={label} value={item[campo] ?? ''} onChange={(e) => set(campo)(e.target.value)} {...props} />;
  const seletor = (campo, label, options, required = false) => <Seletor label={label} value={item[campo]} options={options}
    onChange={set(campo)} required={required} />;
  const decimal = (campo, label, required = false, casas = 2) => <DecimalEvento key={campo} label={label}
    value={item[campo]} onChange={receita ? mudarValorReceita(campo) : set(campo)} required={required} casas={casas} rotuloFixo={receita} />;
  const checkbox = (campo, label) => <FormControlLabel label={label}
    control={<Checkbox checked={!!item[campo]} onChange={(e) => set(campo)(e.target.checked)} />} />;
  const ops = conteudo.operacoes.map(({ chave, descricao }) => ({ id: chave, nome: descricao }));
  const op = conteudo.operacoes.find((itemOp) => itemOp.chave === item.operacao);
  const caixasOp = (op || item).caixas?.map(({ id }) => opcoes.caixas.find((c) => c.id === id)).filter(Boolean) || [];
  const comuns = tipo === 'comuns';
  const despesa = ['comuns', 'despesas'].includes(tipo);
  const operacao = tipo === 'operacoes';
  const exibirRateiosOperacao = operacao && compartilhada && caixasOp.length >= 2;
  const podeRatearReceita = receita && op?.caixas.length > 1 && item.origem !== 'TICKETS_INDIVIDUAIS';
  const podeRatearDespesa = tipo === 'despesas' && op?.caixas.length > 1 && !item.taxaReceita;
  const podeRatearComuns = comuns && ops.length > 1 && !item.caixaExclusivo;
  const taxasVinculaveis = despesa && !comuns ? conteudo.receitas
    .filter((r) => r.operacao === item.operacao && r.taxas > 0 && r.origem !== 'TICKETS_INDIVIDUAIS'
      && !conteudo.despesas.some((d) => d.chave !== item.chave && d.taxaReceita === r.chave))
    .map((r) => ({ id: r.chave, nome: `${meios[r.meio]} · ${r.data} · ${moeda(r.taxas)}` })) : [];
  const total = item.quantidadeMil && item.unitario ? totalDespesa(item.quantidadeMil, item.unitario) : 0;
  const comprovante = texto('documento', 'Referência do comprovante', { size: 'small' });
  const rateioDaLinha = podeRatearReceita || (podeRatearDespesa && !item.caixaExclusivo);
  const podeAplicar = operacao ? (
    compartilhada ? caixasOp.length >= 2 && !erroRateio(item.rateioReceitas, caixasOp) && !erroRateio(item.rateioDespesas, caixasOp)
      : caixasOp.length === 1
  ) : (!rateioDaLinha || !erroRateio(item.rateio, caixasOp))
    && (!podeRatearComuns || !erroRateio(item.rateioOperacoes, ops));
  function mudarModalidade(modoCompartilhado) {
    setCompartilhada(modoCompartilhado);
    if (!modoCompartilhado) setItem((atual) => ({
      ...atual, caixas: atual.caixas.slice(0, 1), rateioReceitas: null, rateioDespesas: null,
    }));
  }
  function mudarCaixas(ids) {
    set('caixas')(ids.map((id) => ({ id })));
  }
  function mudarOperacao(operacao) {
    setItem((atual) => ({ ...atual, operacao, rateio: null, caixaExclusivo: null, taxaReceita: null }));
  }
  function enviar(e) {
    e.preventDefault();
    if (!podeAplicar) return;
    if (operacao && !compartilhada) aplicar({ ...item, rateioReceitas: null, rateioDespesas: null });
    else if (despesa) aplicar({ ...item, total });
    else aplicar(item);
  }
  return <Dialog open fullWidth maxWidth={exibirRateiosOperacao ? 'lg' : 'md'} onClose={pedirSaida}>
    <form style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }} onSubmit={enviar}>
      <DialogTitle>{nomesLinha[tipo]}</DialogTitle>
      <DialogContent dividers sx={exibirRateiosOperacao ? { py: 3 } : undefined}>
        {operacao ? <Box sx={exibirRateiosOperacao ? layoutOperacaoCompartilhada : { display: 'grid', gap: 2 }}>
          <Stack spacing={3} useFlexGap sx={{ minWidth: 0, gridArea: exibirRateiosOperacao ? 'dados' : undefined }}>
            {texto('descricao', 'Descrição da operação', { required: true })}
            {texto('responsavel', 'Responsável')}
            <FormControl>
              <FormLabel id="modalidade-operacao">Modalidade</FormLabel>
              <RadioGroup row aria-labelledby="modalidade-operacao" value={compartilhada ? 'compartilhada' : 'individual'}
                onChange={(_, modo) => mudarModalidade(modo === 'compartilhada')}>
                <FormControlLabel value="individual" control={<Radio />} label="Individual" />
                <FormControlLabel value="compartilhada" control={<Radio />} label="Compartilhada" disabled={opcoes.caixas.length < 2} />
              </RadioGroup>
            </FormControl>
            {compartilhada ? <>
              <SelecaoMultipla label="Caixas da operação" options={opcoes.caixas} ids={item.caixas.map(({ id }) => id)} onChange={mudarCaixas} />
              {!exibirRateiosOperacao && <Typography variant="body2" color="text.secondary">Selecione ao menos dois caixas.</Typography>}
            </> : <>
              <Seletor label="Caixa responsável" value={item.caixas[0]?.id} options={opcoes.caixas}
                onChange={(id) => mudarCaixas(id == null ? [] : [id])} required />
              {caixasOp.length === 1 && <Typography variant="body2" color="text.secondary">
                O caixa receberá 100% das receitas e despesas da operação.
              </Typography>}
            </>}
          </Stack>
          {exibirRateiosOperacao && <Box sx={layoutRateios}>
            <RegraRateio label="Rateio padrão das receitas" valor={item.rateioReceitas} onChange={set('rateioReceitas')}
              destinos={caixasOp} receita padrao size="small" />
            <RegraRateio label="Rateio padrão das despesas" valor={item.rateioDespesas} onChange={set('rateioDespesas')}
              destinos={caixasOp} padrao size="small" />
          </Box>}
          {texto('observacoes', 'Observações', { multiline: true, minRows: 2, sx: { gridArea: exibirRateiosOperacao ? 'observacoes' : undefined } })}
        </Box> : <Stack spacing={3} useFlexGap>
            {!comuns && (unicaOperacao && unicaOperacao.chave === item.operacao
              ? <Typography variant="body2">Operação de arrecadação · {unicaOperacao.descricao}</Typography>
              : <Seletor label="Operação de arrecadação" value={item.operacao} options={ops} onChange={mudarOperacao} required />)}
            <DateField label="Data" value={item.data} required onChange={(e) => set('data')(e.target.value)} />
            {receita && <>
              <Seletor label="Origem dos recursos" options={extrairOpcoes(origens)} value={item.origem} required
                onChange={(origem) => setItem((anterior) => ({
                  ...anterior, origem, creditos: origem === 'MISTA' ? anterior.creditos : [],
                  rateio: origem === 'TICKETS_INDIVIDUAIS' ? null : anterior.rateio,
                }))} />
              {seletor('meio', 'Meio de recebimento', extrairOpcoes(meios), true)}
              <Box sx={[linhaCampos, financeiro && {
                gridTemplateColumns: { md: 'minmax(0, 1.1fr) minmax(0, 0.9fr) minmax(0, 1.1fr) minmax(0, 1.9fr)' },
              }]}>
                {decimal('bruto', 'Valor bruto informado', true)}
                {decimal('taxas', 'Taxas financeiras')}
                {financeiro && <>
                  {decimal('conferido', 'Valor bruto conferido')}
                  {decimal('recebido', 'Valor líquido efetivamente recebido')}
                </>}
              </Box>
              {financeiro && <>
                {(!!item.divergencia || (item.conferido != null && item.conferido !== item.bruto)) &&
                  texto('divergencia', 'Justificativa da divergência', { required: item.conferido != null && item.conferido !== item.bruto })}
                {item.origem === 'MISTA' && <Autocomplete multiple size="small" options={creditos}
                  getOptionLabel={(c) => `${c.nome} · ${moeda(c.valor)}`}
                  value={creditos.filter((c) => (item.creditos || []).includes(c.id))}
                  isOptionEqualToValue={(a, b) => a.id === b.id}
                  onChange={(_, lista) => set('creditos')(lista.map((c) => c.id))}
                  renderInput={(props) => <TextField {...props} label="Créditos financiados pela receita" />} />}
              </>}
              <Typography variant="body2">Líquido após taxas {moeda((item.conferido ?? item.bruto ?? 0) - (item.taxas ?? 0))}</Typography>
              <Box sx={podeRatearReceita ? linhaCampos : undefined}>
                {podeRatearReceita && <RegraRateio label="Rateio específico da receita" valor={item.rateio} onChange={set('rateio')} destinos={caixasOp} receita />}
                {comprovante}
              </Box>
            </>}
            {despesa && <>
              {texto('descricao', 'Descrição da despesa', { required: true })}
              <Autocomplete freeSolo size="small" options={opcoes.categorias.map(({ nome }) => nome)}
                value={item.categoriaNome || ''} onInputChange={(_, nome) => {
                  setItem((anterior) => ({ ...anterior, categoriaNome: nome, categoriaId: opcoes.categorias.find((c) => c.nome === nome)?.id || null }));
                }} renderInput={(props) => <TextField {...props} label="Categoria" />} />
              {texto('fornecedor', 'Fornecedor')}
              <Box sx={[linhaCampos, { gridTemplateColumns: { sm: 'repeat(3, minmax(0, 1fr))' } }]}>
                {decimal('quantidadeMil', 'Quantidade', true, 3)}
                {decimal('unitario', 'Valor unitário', true)}
                <TextField label="Valor total" value={moeda(total)} slotProps={{ input: { readOnly: true } }} />
              </Box>
              <Box sx={linhaCampos}>
                {texto('responsavel', 'Responsável pela aquisição')}
                {texto('pagador', 'Responsável pelo pagamento', { required: !!item.reembolsar })}
              </Box>
              {checkbox('reembolsar', 'Necessita reembolso')}
              {(taxasVinculaveis.length > 0 || item.taxaReceita) && seletor('taxaReceita', 'Taxa já registrada nesta receita', taxasVinculaveis)}
              {(comuns || podeRatearDespesa) && seletor('caixaExclusivo', 'Atribuir integralmente a um caixa', comuns
                ? opcoes.caixas.filter((c) => c.tipo === 'GERAL' || conteudo.operacoes.some((o) => o.caixas.some(({ id }) => id === c.id))) : caixasOp)}
              <Box sx={podeRatearComuns || (podeRatearDespesa && !item.caixaExclusivo) ? linhaCampos : undefined}>
                {podeRatearComuns && <RegraRateio label="Rateio entre operações" valor={item.rateioOperacoes} onChange={set('rateioOperacoes')} destinos={ops} />}
                {podeRatearDespesa && !item.caixaExclusivo &&
                  <RegraRateio label="Rateio específico da despesa" valor={item.rateio} onChange={set('rateio')} destinos={caixasOp} />}
                {comprovante}
              </Box>
            </>}
            {texto('observacoes', 'Observações', { multiline: true, minRows: 2 })}
        </Stack>}
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={pedirSaida} />
        <ThreeTonButton action="apply" type="submit" disabled={!podeAplicar}>Aplicar</ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}

export function DestinacaoEvento({ inicial, apuracao, caixas, fechar, aplicar }) {
  const [coberturas, setCoberturas] = useState(() => inicial.coberturas.map((c) => ({ ...c, origemId: c.origemId ?? 'externa' })));
  const [distribuicao, setDistribuicao] = useState(inicial.distribuicao);
  const rascunho = useDraftChanges([coberturas, distribuicao]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, onLeave: fechar });
  const caixasDeficit = caixas.filter((c) => apuracao?.caixas?.some((a) => a.id === c.id && a.resultado < 0)
    || coberturas.some((item) => item.caixaId === c.id));
  function editar(i, patch) {
    setCoberturas((lista) => lista.map((item, j) => j === i ? { ...item, ...patch } : item));
  }
  return <Dialog open fullWidth maxWidth="md" onClose={pedirSaida}>
    <form style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 0 }}
      onSubmit={(e) => {
        e.preventDefault();
        aplicar({ coberturas: coberturas.map((c) => ({ ...c, origemId: c.origemId === 'externa' ? null : c.origemId })), distribuicao });
      }}>
      <DialogTitle>Destinação dos recursos</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3} useFlexGap>
          {coberturas.map((item, i) => <Stack key={i} spacing={1.25} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <Seletor label="Caixa com déficit" options={caixasDeficit} value={item.caixaId} onChange={(caixaId) => editar(i, { caixaId })} required />
            <Seletor label="Origem da cobertura" options={[...caixas, { id: 'externa', nome: 'Fonte externa' }]}
              value={item.origemId} onChange={(origemId) => editar(i, { origemId })} required />
            <DecimalEvento label="Valor da cobertura" value={item.valor} onChange={(valor) => editar(i, { valor })} required />
            <TextField label="Justificativa ou referência da cobertura" value={item.documento ?? ''}
              onChange={(e) => editar(i, { documento: e.target.value })} required />
            {item.origemId === 'externa' && <FormControlLabel label="Recebimento da cobertura externa comprovado"
              control={<Checkbox checked={!!item.confirmada} onChange={(e) => editar(i, { confirmada: e.target.checked })} />} />}
            <Button onClick={() => setCoberturas((itens) => itens.filter((_, j) => i !== j))}>Remover cobertura</Button>
          </Stack>)}
          <Button disabled={!caixasDeficit.length} sx={{ alignSelf: 'start' }} onClick={() => setCoberturas((itens) => [...itens, {}])}>Adicionar cobertura</Button>
          <FormControlLabel label="Distribuir parte do resultado do Caixa Geral" control={<Checkbox checked={!!distribuicao}
            onChange={(e) => setDistribuicao(e.target.checked ? { valor: null, rateio: null } : null)} />} />
          {distribuicao && <>
            <DecimalEvento label="Valor a distribuir" value={distribuicao.valor} onChange={(valor) => setDistribuicao((d) => ({ ...d, valor }))} required />
            <RegraRateio label="Critério e seções beneficiadas" valor={distribuicao.rateio}
              onChange={(rateio) => setDistribuicao((d) => ({ ...d, rateio }))} destinos={caixas.filter((c) => c.tipo === 'SECAO')} distribuicao />
          </>}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={pedirSaida} />
        <ThreeTonButton action="apply" type="submit" disabled={!!distribuicao && !!erroRateio(distribuicao.rateio, caixas.filter((c) => c.tipo === 'SECAO'), true)}>
          Aplicar
        </ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}
