import { useDraftChanges, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useId, useState } from 'react';
import { Alert, Box, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, Stack, TextField } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import DateField from '../ui/DateField';
import { formatDate } from '../ui/format';
import { chaveCategoria, inteiroDecimal, totalDespesa } from '../../shared/utils/prestacaoCalculos';
import { CampoDecimal, CampoTexto, Seletor, formularioModal, modalCompacta } from './PrestacaoCampos';
import { chaveLinhaNova, colunaMoeda, decimal, moeda, semEdicao } from './prestacaoUi';
import { RegraRateio } from '../caixas/EventoContasCampos';
import { criteriosAtividade } from './PrestacaoRateio';

const descricao = { id: 'descricao', header: 'Descrição', accessor: 'descricao', minWidth: 180 };
const dia = { id: 'data', header: 'Data', accessor: 'data', valueType: 'date', format: formatDate };
const observacao = { id: 'observacao', header: 'Observação', accessor: 'observacao', visible: false, textPreview: true };

function EditarItem({ item, despesa, categorias, financeiro, fechar, confirmar }) {
  const titulo = useId();
  const [entrada, setEntrada] = useState(() => item ? {
    ...item,
    ...(despesa
      ? { quantidade: decimal(item.quantidadeMil, 3), unitario: decimal(item.unitario) }
      : { valor: decimal(item.valor) }),
  } : { quantidade: '1' });
  const [erro, setErro] = useState('');
  const [fontes, setFontes] = useState(() => (item?.fontesCaixa ?? []).map(({ itemId, valor }) => ({ itemId, valor: decimal(valor) })));
  const rascunho = useDraftChanges([entrada, fontes]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, onLeave: fechar });
  const campo = (chave) => (valor) => setEntrada((atual) => ({ ...atual, [chave]: valor }));
  const valor = inteiroDecimal(despesa ? entrada.unitario : entrada.valor, 2);
  const quantidadeMil = despesa ? inteiroDecimal(entrada.quantidade, 3) : 1;
  const total = valor === null || !quantidadeMil ? null : despesa ? totalDespesa(quantidadeMil, valor) : valor;
  const categoria = entrada.categoriaNome ?? entrada.categoriaId;
  const opcoes = categorias.filter((cat) => cat.ativa || cat.id === item?.categoriaId);

  function salvar(event) {
    event.preventDefault();
    if (!entrada.descricao?.trim()) {
      setErro('Informe a descrição.');
      return;
    }
    if (despesa && typeof categoria === 'string'
        && categorias.some((cat) => !cat.ativa && chaveCategoria(cat.nome) === chaveCategoria(categoria))
        && !opcoes.some((cat) => cat.ativa && typeof cat.id === 'number' && chaveCategoria(cat.nome) === chaveCategoria(categoria))) {
      setErro('Essa categoria está inativa. Selecione uma categoria ativa.');
      return;
    }
    if (total === null) {
      setErro('Confira o valor monetário e use uma quantidade maior que zero.');
      return;
    }
    if (!Number.isSafeInteger(total) || total > 99999999999999) {
      setErro('O valor excede o limite monetário do documento.');
      return;
    }
    const fontesCaixa = fontes.map(({ itemId, valor }) => ({ itemId, valor: inteiroDecimal(valor, 2) }));
    if (fontesCaixa.some((f) => !f.itemId || !f.valor) || new Set(fontesCaixa.map((f) => f.itemId)).size !== fontesCaixa.length
        || fontesCaixa.reduce((s, f) => s + f.valor, 0) > total || (fontesCaixa.length > 0 && entrada.reembolsar)) {
      setErro('Confira as fontes e os valores. Uma despesa com reembolso deve seguir o fluxo de reembolsos.');
      return;
    }
    confirmar({
      ...entrada, descricao: entrada.descricao.trim(), chave: item?.chave || chaveLinhaNova(),
      ...(despesa ? {
        quantidadeMil, unitario: valor, total, fontesCaixa,
        categoria: typeof categoria === 'string' ? categoria : opcoes.find((cat) => cat.id === categoria)?.nome || '',
      } : { valor }),
    });
  }
  return <Dialog open onClose={pedirSaida} aria-labelledby={titulo} {...modalCompacta}>
    <Box component="form" onSubmit={salvar} sx={formularioModal}>
      <DialogTitle id={titulo}>{item ? 'Alterar' : 'Incluir'} {despesa ? 'despesa' : 'receita'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {erro && <Alert severity="error">{erro}</Alert>}
          <CampoTexto required label="Descrição" value={entrada.descricao} onChange={campo('descricao')} />
          {despesa ? <>
            <Seletor label="Categoria" options={opcoes} value={categoria} rotuloCriacao={(nome) => `Criar categoria “${nome}”`}
              onChange={(opcao) => setEntrada((atual) => ({
                ...atual, categoriaId: typeof opcao === 'number' ? opcao : null,
                categoriaNome: typeof opcao === 'string' ? opcao : null,
              }))} />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, '& > *': { flex: '1 1 120px' } }}>
              <CampoDecimal required label="Quantidade" value={entrada.quantidade} onChange={campo('quantidade')} />
              <CampoDecimal required label="Valor unitário" value={entrada.unitario} onChange={campo('unitario')} />
              <TextField size="small" label="Valor Total" value={total === null || total > 99999999999999 ? '' : moeda(total)}
                slotProps={{ input: { readOnly: true } }}
                sx={{ bgcolor: 'action.hover', '& input': { fontWeight: 700 } }} />
            </Box>
          </> : <>
            <CampoDecimal required label="Valor" value={entrada.valor} onChange={campo('valor')} />
            <CampoTexto label="Origem" value={entrada.origem} onChange={campo('origem')} />
          </>}
          <DateField size="small" label={despesa ? 'Data da compra' : 'Data da receita'} value={entrada.data}
            onChange={(event) => campo('data')(event.target.value)} />
          {despesa && <>
            <CampoTexto label="Fornecedor" value={entrada.fornecedor} onChange={campo('fornecedor')} />
            <CampoTexto label="Número do documento fiscal" value={entrada.documentoFiscal} onChange={campo('documentoFiscal')} />
            <CampoTexto label="Responsável pelo pagamento" value={entrada.responsavelPagamento} onChange={campo('responsavelPagamento')} />
          </>}
          {financeiro && <>
            <FormControlLabel label={despesa ? 'Exige reembolso' : 'Recebimento confirmado'} control={<Checkbox
              checked={despesa ? entrada.reembolsar === true : entrada.recebida !== false}
              onChange={(_, valor) => campo(despesa ? 'reembolsar' : 'recebida')(valor)} />} />
            <RegraRateio label="Rateio deste lançamento" valor={entrada.rateio} onChange={campo('rateio')}
              criteriosDisponiveis={criteriosAtividade} receita={!despesa}
              destinos={financeiro.caixas.filter((c) => c.financeira || (c.tipo === 'GERAL' && financeiro.plano.diretoria))} />
          </>}
          {despesa && (financeiro?.fontesCaixa?.length > 0 || fontes.length > 0) && <Stack spacing={1}>
            {fontes.map((fonte, index) => <Stack key={index} direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 1 }}>
              <Seletor label="Fonte do caixa" options={[
                ...(financeiro?.fontesCaixa ?? []),
                ...(fonte.itemId && !(financeiro?.fontesCaixa ?? []).some((f) => f.id === fonte.itemId)
                  ? [{ id: fonte.itemId, nome: `Parcela nº ${fonte.itemId}` }] : []),
              ]} value={fonte.itemId} onChange={(itemId) => setFontes((atuais) => atuais.map((f, i) => i === index ? { ...f, itemId } : f))} />
              <CampoDecimal label="Valor coberto pela fonte" value={fonte.valor}
                onChange={(valor) => setFontes((atuais) => atuais.map((f, i) => i === index ? { ...f, valor } : f))} />
              <Button size="small" onClick={() => setFontes((atuais) => atuais.filter((_, i) => i !== index))}>Remover fonte</Button>
            </Stack>)}
            <Button size="small" disabled={entrada.reembolsar || !financeiro?.fontesCaixa?.length} sx={{ alignSelf: 'start' }}
              onClick={() => setFontes((atuais) => [...atuais, { itemId: null, valor: '' }])}>Vincular fonte do caixa</Button>
          </Stack>}
          <CampoTexto label="Observação" value={entrada.observacao} onChange={campo('observacao')} multiline minRows={2} />
        </Stack>
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="cancel" onClick={pedirSaida} /><ThreeTonButton action="apply" type="submit">Aplicar</ThreeTonButton></ThreeTonActionBar>
    </Box>
  </Dialog>;
}

export default function PrestacaoItens({ tipo, doc, categorias, editavel, alterar, abrirAnexos }) {
  const despesa = tipo === 'despesas';
  const [editor, setEditor] = useState(null);
  const chave = (item) => item.id ?? item.chave;
  const opcoes = [...categorias];
  if (despesa && editor) {
    const ids = new Set(categorias.map((cat) => cat.id));
    const nomes = new Set(categorias.filter((cat) => cat.ativa).map((cat) => chaveCategoria(cat.nome)));
    for (const item of doc.despesas) {
      const id = item.categoriaId ?? item.categoriaNome;
      const nome = item.categoria;
      if (id == null || !nome || ids.has(id) || (item.categoriaNome && nomes.has(chaveCategoria(nome)))) continue;
      ids.add(id);
      nomes.add(chaveCategoria(nome));
      opcoes.push({ id, nome, ativa: true });
    }
  }
  const columns = despesa ? [
    descricao,
    { id: 'quantidade', header: 'Quantidade', accessor: (row) => row.quantidadeMil / 1000, valueType: 'decimal', decimals: 3 },
    colunaMoeda('unitario', 'Valor unitário', (row) => row.unitario),
    colunaMoeda('total', 'Valor total', (row) => row.total, { aggregate: 'sum' }),
    { id: 'categoria', header: 'Categoria', accessor: 'categoria' }, dia,
    { id: 'fornecedor', header: 'Fornecedor', accessor: 'fornecedor', visible: false },
    { id: 'documentoFiscal', header: 'Documento fiscal', accessor: 'documentoFiscal', visible: false },
    { id: 'responsavelPagamento', header: 'Responsável pelo pagamento', accessor: 'responsavelPagamento', visible: false },
    { id: 'comprovantes', header: 'Comprovantes', accessor: (row) => doc.anexos.filter((arq) => arq.despesaId === row.id).length, valueType: 'number' },
    observacao,
  ] : [
    descricao, dia, { id: 'origem', header: 'Origem', accessor: 'origem' },
    colunaMoeda('valor', 'Valor', (row) => row.valor, { aggregate: 'sum' }), observacao,
  ];
  return <>
    <ThreeTonDataGridWithSearch gridId={`prestacao-${tipo}`} ariaLabel={despesa ? 'Despesas' : 'Outras receitas'}
      rows={doc[tipo]} columns={columns} getRowId={chave} fillHeight
      permissions={editavel ? { canAdd: true, canEdit: true, canDelete: true } : semEdicao}
      onAdd={() => setEditor({})} onEdit={(item) => setEditor({ item })}
      onDelete={(item) => alterar((itens) => itens.filter((atual) => chave(atual) !== chave(item)))}
      rowActions={despesa ? [{
        id: 'comprovantes', label: 'Comprovantes da despesa', placement: 'more',
        visible: (row) => Boolean(row.id), onExecute: (row) => abrirAnexos(row.id),
      }] : []}
      emptyMessage={despesa ? 'Nenhuma despesa registrada.' : 'Nenhuma receita complementar registrada.'} />
    {editor && <EditarItem item={editor.item} despesa={despesa} categorias={opcoes} financeiro={doc.financeiroAtividade} fechar={() => setEditor(null)}
      confirmar={(item) => {
        alterar((itens) => editor.item ? itens.map((linha) => chave(linha) === chave(editor.item) ? item : linha) : [...itens, item]);
        setEditor(null);
      }} />}
  </>;
}
