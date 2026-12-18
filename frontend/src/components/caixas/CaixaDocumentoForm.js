import { useDraftChanges, useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useRef, useState } from 'react';
import axios from 'axios';
import { Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { apiError } from '../../api/http';
import usePostIdempotente from '../../api/usePostIdempotente';
import DateField from '../ui/DateField';
import { todayLocalISO } from '../ui/format';
import { Seletor } from '../prestacao/PrestacaoCampos';
import { colunaMoeda, moeda, semEdicao } from '../prestacao/prestacaoUi';
import { inteiroDecimal } from '../../shared/utils/prestacaoCalculos';
import SolicitacaoRecursosForm, { formas } from './SolicitacaoRecursosForm';

export { formas, modalidades } from './SolicitacaoRecursosForm';

export const nomesAcoes = {
  confirmar: 'Confirmar recebimento', autorizar: 'Autorizar e reservar', baixar: 'Registrar baixa', cancelar: 'Cancelar solicitação',
  rejeitar: 'Rejeitar', estornar: 'Estornar', devolver: 'Registrar devolução', utilizar: 'Registrar utilização',
  abrir: 'Enviar para autorização', comprovar: 'Comprovar utilização', encerrarLiberacao: 'Encerrar liberação',
  aprovarComprovacao: 'Aprovar comprovação', rejeitarComprovacao: 'Rejeitar comprovação',
  solicitarConversao: 'Solicitar conversão em custeio', converter: 'Autorizar conversão em custeio',
};
export const semanticaCaixa = {
  confirmar: 'confirm', autorizar: 'authorize', baixar: 'confirm', cancelar: 'cancelRecord', rejeitar: 'reject',
  estornar: 'reverse', devolver: 'confirm', utilizar: 'confirm', abrir: 'send', comprovar: 'attach',
  encerrarLiberacao: 'cancelRecord', aprovarComprovacao: 'approve', rejeitarComprovacao: 'reject',
  solicitarConversao: 'send', converter: 'authorize',
};
export const meios = {
  PIX: 'PIX', TRANSFERENCIA: 'Transferência bancária', DINHEIRO: 'Dinheiro', CARTAO_CREDITO: 'Cartão de crédito',
  CARTAO_DEBITO: 'Cartão de débito', OUTRO: 'Outro',
};
const criterios = {
  EXCLUSIVO: 'Um único destino', IGUALITARIO: 'Igualitário', ASSOCIADOS_ATIVOS: 'Proporcional a associados ativos',
  RECEITAS: 'Proporcional ao resultado de evento', PERCENTUAL: 'Percentual manual', VALOR: 'Valor manual',
};
const entradas = (valores) => Object.entries(valores).map(([id, nome]) => ({ id, nome }));
const parcela = (id) => ({ linha: id, caixaId: null, valor: '', percentual: '', restricaoId: null });
const base = () => ({
  competencia: todayLocalISO('America/Sao_Paulo'), itens: [parcela(1)], criterio: 'EXCLUSIVO', finalidade: '',
});
const confirmacoes = ['confirmar', 'baixar', 'devolver', 'estornar'];
const justificativas = ['rejeitar', 'cancelar', 'devolver', 'estornar', 'encerrarLiberacao', 'solicitarConversao', 'converter', 'rejeitarComprovacao'];
const inputDecimal = { htmlInput: { inputMode: 'decimal', maxLength: 17 } };

function Destinos({ itens, caixas, criterio, alterar, remover, incluir, ocupado }) {
  return <Stack spacing={1.5}>
    <Typography variant="subtitle2">Destinos</Typography>
    {itens.map((item, i) => <Stack key={item.linha} spacing={3} useFlexGap sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
      <Seletor label="Caixa de destino" options={caixas} value={item.caixaId}
        onChange={(id) => alterar(i, { caixaId: id, restricaoId: null })} required disabled={ocupado} />
      {criterio === 'VALOR' && <TextField label="Valor da parcela em reais" value={item.valor}
        slotProps={inputDecimal} onChange={(e) => alterar(i, { valor: e.target.value })} required disabled={ocupado} />}
      {criterio === 'PERCENTUAL' && <TextField label="Percentual da parcela" value={item.percentual}
        slotProps={inputDecimal} onChange={(e) => alterar(i, { percentual: e.target.value })} required disabled={ocupado} />}
      {itens.length > 1 && <Button size="small" onClick={() => remover(i)} disabled={ocupado}>Remover parcela</Button>}
    </Stack>)}
    {criterio !== 'EXCLUSIVO' && <Button onClick={incluir} disabled={ocupado} sx={{ alignSelf: 'start' }}>
      Adicionar destino
    </Button>}
  </Stack>;
}

function Simulacao({ previa, caixas }) {
  const colunas = [
    { id: 'caixa', accessor: 'caixa', header: 'Caixa de destino', minWidth: 155 },
    { id: 'base', accessor: 'base', header: 'Base do rateio', valueType: 'number' },
    colunaMoeda('valor', 'Valor destinado', (row) => row.valor),
  ];
  return <Stack spacing={1.5}>
    <Typography variant="subtitle2">Simulação da transferência</Typography>
    <Typography variant="body2">Saldo anterior {moeda(previa.saldoAnterior)} · Livre {moeda(previa.saldoLivre)} ·
      Valor a transferir {moeda(previa.valor)} · Saldo resultante {moeda(previa.saldoResultante)}</Typography>
    {!previa.podeConfirmar && <Alert severity="warning">O caixa de origem não tem saldo livre suficiente.</Alert>}
    <ThreeTonDataGridWithSearch gridId="caixas-transferencia-previa" columns={colunas}
      rows={previa.destinos.map((item) => ({ ...item, caixa: caixas.find((c) => c.id === item.caixaId)?.nome }))}
      getRowId={(row) => row.caixaId} ariaLabel="Destinos simulados" height={265} permissions={semEdicao} />
  </Stack>;
}

export function CaixaDocumentoForm({ tipo, ...props }) {
  return tipo === 'SOLICITACAO' ? <SolicitacaoRecursosForm {...props} /> : <MovimentacaoForm tipo={tipo} {...props} />;
}

function MovimentacaoForm({ tipo, titulo, url, opcoes, concluir, fechar }) {
  const [campos, setCampos] = useState(base);
  const [previa, setPrevia] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const rascunho = useDraftChanges(campos);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, busy: ocupado, onLeave: fechar });
  const enviarFormulario = useExclusiveSubmit(salvar);
  const post = usePostIdempotente();
  const transferindo = tipo === 'TRANSFERENCIA';
  const doacao = tipo === 'DOACAO';
  const texto = (name, label, props) => <TextField label={label} value={campos[name] ?? ''} disabled={ocupado}
    onChange={(e) => editar(name, e.target.value)} {...props} />;
  const selecionar = (name, label, options, required) => <Seletor label={label} required={required} options={options}
    value={campos[name]} onChange={(id) => editar(name, id)} disabled={ocupado} />;
  function editar(name, valor) {
    setPrevia(null);
    setCampos((c) => ({
      ...c, [name]: valor,
      ...(name === 'criterio' && valor === 'EXCLUSIVO' && { itens: c.itens.slice(0, 1) }),
    }));
  }
  function alterarParcela(i, patch) {
    editar('itens', campos.itens.map((item, index) => index === i ? { ...item, ...patch } : item));
  }
  async function salvar(e) {
    e.preventDefault();
    e.stopPropagation();
    if (ocupado) return;
    setOcupado(true);
    setErro('');
    const { itens, ...form } = campos;
    const parcelas = itens.map(({ linha, ...item }) => item);
    const body = { ...form, ...(transferindo && { destinos: parcelas }) };
    try {
      if (transferindo && !previa) {
        const { data } = await axios.post(url + '/simular', body);
        setPrevia(data);
      } else {
        const { data: { id } } = await post(url, previa ? { ...body, revisao: previa.revisao } : body);
        concluir(id);
      }
    } catch (error) {
      if (transferindo && error.response?.status === 409) setPrevia(null);
      setErro(apiError(error, 'Não foi possível salvar o documento.'));
    } finally {
      setOcupado(false);
    }
  }
  const origem = opcoes.caixas.find((c) => c.id === campos.origemId);
  const destinos = opcoes.caixas.filter((c) => c.id !== campos.origemId && (campos.criterio === 'EXCLUSIVO' || c.tipo === 'SECAO'));
  return <Dialog open fullWidth maxWidth="md" onClose={pedirSaida}>
    <form onSubmit={enviarFormulario} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <DialogTitle>{titulo}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3} useFlexGap>
          {erro && <Alert severity="error">{erro}</Alert>}
          <DateField label="Data" value={campos.competencia} onChange={(e) => editar('competencia', e.target.value)}
            max={todayLocalISO('America/Sao_Paulo')} required disabled={ocupado} />
          {doacao && <>
            {selecionar('caixaId', 'Caixa beneficiado', opcoes.caixas, true)}
            <FormControlLabel label="Doação anônima" control={<Checkbox checked={!!campos.anonima} disabled={ocupado}
              onChange={(e) => editar('anonima', e.target.checked)} />} />
            {!campos.anonima && texto('doador', 'Doador')}
            {selecionar('meio', 'Meio de recebimento', entradas(meios), true)}
            {texto('valor', 'Valor em reais', { required: true, slotProps: inputDecimal })}
            <FormControlLabel label="Vincular a doação à finalidade informada" control={<Checkbox checked={!!campos.restrita}
              disabled={ocupado} onChange={(e) => editar('restrita', e.target.checked)} />} />
          </>}
          {transferindo && <>
            <Seletor label="Caixa de origem" options={opcoes.caixas} value={campos.origemId} required disabled={ocupado}
              onChange={(origemId) => {
                setPrevia(null);
                setCampos((c) => ({ ...c, origemId, criterio: 'EXCLUSIVO', itens: [parcela(1)] }));
              }} />
            {selecionar('eventoId', 'Evento', opcoes.eventos, campos.criterio === 'RECEITAS')}
            {selecionar('atividadeId', 'Atividade', opcoes.atividades)}
            {origem?.tipo === 'GERAL' && selecionar('criterio', 'Critério de distribuição',
              entradas(criterios).filter(({ id }) => id !== 'RECEITAS' || campos.eventoId || campos.criterio === id), true)}
            {texto('valor', 'Valor total em reais', { required: true, slotProps: inputDecimal })}
          </>}
          {texto('finalidade', transferindo ? 'Motivo' : 'Finalidade', { required: !doacao || !!campos.restrita })}
          {transferindo && <Destinos itens={campos.itens} caixas={destinos} criterio={campos.criterio} ocupado={ocupado}
            alterar={alterarParcela} remover={(i) => editar('itens', campos.itens.filter((_, index) => i !== index))}
            incluir={() => editar('itens', [...campos.itens, parcela(Math.max(...campos.itens.map((item) => item.linha)) + 1)])} />}
          {texto('documento', 'Referência do comprovante')}
          {texto('observacoes', 'Observações', { multiline: true, minRows: 2 })}
          {previa && <Simulacao previa={previa} caixas={opcoes.caixas} />}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" disabled={ocupado} onClick={pedirSaida} />
        <ThreeTonButton action={transferindo ? previa ? 'confirm' : 'apply' : 'save'} loading={ocupado} disabled={previa?.podeConfirmar === false} type="submit">
          {transferindo ? previa ? 'Confirmar transferência' : 'Simular' : 'Registrar'}
        </ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}

export function CaixaAcaoForm({ acao, doc, url, atualizar, fechar, categorias = [] }) {
  const hoje = todayLocalISO('America/Sao_Paulo');
  const [campos, setCampos] = useState({
    competencia: hoje, beneficiario: doc.dados.beneficiario ?? '', formaLiberacao: doc.dados.formaLiberacao, quantidade: '1',
    itemId: doc.itens.length === 1 ? doc.itens[0].id : null, valoresPorParcela: {},
  });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const rascunho = useDraftChanges(campos);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, busy: ocupado, onLeave: fechar });
  const enviarFormulario = useExclusiveSubmit(salvar);
  const gravando = useRef(false);
  const post = usePostIdempotente();
  const exigeConfirmar = confirmacoes.includes(acao);
  function editar(campo, valor) {
    setCampos((c) => ({ ...c, [campo]: valor }));
  }
  const campo = (name, label, props) => <TextField label={label} disabled={ocupado} value={campos[name] ?? ''}
    onChange={(e) => editar(name, e.target.value)} {...props} />;

  async function salvar(e) {
    e.preventDefault();
    if (gravando.current || (exigeConfirmar && !campos.confirmado)) return;
    gravando.current = true;
    setOcupado(true);
    setErro('');
    try {
      const { valoresPorParcela, ...body } = campos;
      const informouValores = Object.values(valoresPorParcela).some((valor) => valor !== '');
      if (acao === 'autorizar' && informouValores) body.parcelas = doc.itens.map((i) => ({
        itemId: i.id, valor: valoresPorParcela[i.id] || (i.valor / 100).toFixed(2),
      })).filter((i) => inteiroDecimal(i.valor, 2) !== 0);
      await post(`${url}/${doc.id}/acoes/${acao}`, body);
      atualizar();
    } catch (error) {
      setErro(apiError(error, 'Não foi possível concluir a operação.'));
    } finally {
      gravando.current = false;
      setOcupado(false);
    }
  }
  const parcelaSelecionada = doc.itens.find((item) => item.id === campos.itemId);
  const aguardando = doc.historico.filter((row) => row.acao === (acao === 'converter' ? 'SOLICITACAO_SOLICITARCONVERSAO' : 'SOLICITACAO_COMPROVAR')
    && !doc.historico.some((decisao) => decisao.dados.eventoId === row.id));
  const registrar = ['devolver', 'utilizar', 'comprovar', 'solicitarConversao'].includes(acao);
  return <Dialog open fullWidth maxWidth="sm" onClose={pedirSaida}>
    <form onSubmit={enviarFormulario}>
      <DialogTitle>{nomesAcoes[acao]} · nº {doc.numero}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={3} useFlexGap>
          {erro && <Alert severity="error">{erro}</Alert>}
          <DateField label="Data" value={campos.competencia} max={hoje} onChange={(e) => editar('competencia', e.target.value)}
            required disabled={ocupado} />
          {acao === 'autorizar' && doc.itens.some(({ restricaoId }) => restricaoId) && <Alert severity="info">
            Confira a finalidade das doações vinculadas antes de reservar os recursos.
          </Alert>}
          {acao === 'autorizar' && doc.itens.length === 1 && campo('valor', 'Valor autorizado em reais', {
            helperText: `Solicitado ${moeda(doc.valor)}. Deixe em branco para autorizar integralmente.`, slotProps: inputDecimal,
          })}
          {acao === 'autorizar' && doc.itens.length > 1 && doc.itens.map((item) => <TextField key={item.id}
            label={`Valor autorizado · ${item.finalidadeRestrita || item.caixa}`} value={campos.valoresPorParcela[item.id] ?? ''}
            slotProps={inputDecimal} disabled={ocupado} helperText={`Solicitado ${moeda(item.valor)}. Informe zero para retirar a fonte.`}
            onChange={(e) => editar('valoresPorParcela', { ...campos.valoresPorParcela, [item.id]: e.target.value })} />)}
          {acao === 'baixar' && <>
            <Typography variant="body2">Saldo autorizado a liberar {moeda(doc.reservado)}</Typography>
            <Seletor label="Parcela para liberação parcial" options={doc.itens.filter((i) => i.reservado).map((item) => ({
              id: item.id, nome: [item.caixa, item.finalidadeRestrita, moeda(item.reservado)].filter(Boolean).join(' · '),
            }))} value={campos.itemId} onChange={(id) => editar('itemId', id)} disabled={ocupado} />
            {campo('valor', 'Valor da liberação parcial em reais', { helperText: 'Deixe em branco para liberar todo o saldo autorizado.', slotProps: inputDecimal })}
            {campo('beneficiario', 'Favorecido do pagamento', { required: true })}
            <Seletor label="Forma de liberação" options={entradas(formas)} value={campos.formaLiberacao} disabled={ocupado}
              onChange={(id) => editar('formaLiberacao', id)} />
            <Seletor label="Meio de pagamento" options={entradas(meios)} value={campos.meio} required disabled={ocupado}
              onChange={(id) => editar('meio', id)} />
          </>}
          {registrar && <>
            <Seletor label="Parcela" options={doc.itens.filter((i) => i.liberado).map((item) => ({
              id: item.id, nome: [item.caixa, item.finalidadeRestrita, moeda(item.pendente)].filter(Boolean).join(' · '),
            }))} value={campos.itemId} onChange={(id) => editar('itemId', id)} required disabled={ocupado} />
            {parcelaSelecionada && <Typography variant="body2">
              Restante para utilização ou devolução {moeda(parcelaSelecionada.pendente)}
            </Typography>}
            {acao === 'devolver' && doc.atividadeId && parcelaSelecionada?.utilizado > 0 && <FormControlLabel
              label={`Devolver valor já utilizado (${moeda(parcelaSelecionada.utilizado)})`}
              control={<Checkbox checked={!!campos.devolverValorUtilizado} disabled={ocupado}
                onChange={(_, valor) => editar('devolverValorUtilizado', valor)} />} />}
            {acao !== 'comprovar' && campo('valor', 'Valor em reais', { required: true, slotProps: inputDecimal })}
          </>}
          {acao === 'comprovar' && <>
            {campo('descricao', 'Descrição da despesa', { required: true })}
            <Seletor label="Categoria" options={categorias} value={campos.categoriaId} disabled={ocupado}
              onChange={(id) => editar('categoriaId', id)} />
            {campo('fornecedor', 'Fornecedor')}
            {campo('quantidade', 'Quantidade', { required: true, slotProps: inputDecimal })}
            {campo('valorUnitario', 'Valor unitário em reais', { required: true, slotProps: inputDecimal })}
            <Typography variant="body2">Total {moeda(Math.round((inteiroDecimal(campos.quantidade, 3) || 0)
              * (inteiroDecimal(campos.valorUnitario, 2) || 0) / 1000))}</Typography>
            {campo('observacoes', 'Observações', { multiline: true })}
            {doc.anexos.length > 0 && <Seletor label="Comprovante anexado" options={doc.anexos} value={campos.anexoId}
              onChange={(id) => editar('anexoId', id)} disabled={ocupado} />}
          </>}
          {['aprovarComprovacao', 'rejeitarComprovacao', 'converter'].includes(acao) && <Seletor label="Registro a analisar"
            options={aguardando.map((r) => ({ id: r.id, nome: [r.dados.descricao || r.descricao, moeda(r.dados.valor), r.documento].filter(Boolean).join(' · ') }))}
            value={campos.eventoId} onChange={(id) => editar('eventoId', id)} required disabled={ocupado} />}
          {campo('justificativa', 'Justificativa', { multiline: true, minRows: 2, required: justificativas.includes(acao) })}
          {campo('documento', 'Comprovante ou referência', { required: exigeConfirmar || ['utilizar', 'comprovar'].includes(acao) })}
          {exigeConfirmar && <FormControlLabel label={acao === 'estornar' ? 'Confirmo a devolução ou correção efetiva' : 'Confirmo que a movimentação financeira ocorreu'}
            control={<Checkbox checked={!!campos.confirmado} disabled={ocupado}
              onChange={(e) => editar('confirmado', e.target.checked)} />} />}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={pedirSaida} disabled={ocupado} />
        <ThreeTonButton action={semanticaCaixa[acao]} type="submit" loading={ocupado} disabled={exigeConfirmar && !campos.confirmado}>Confirmar</ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}
