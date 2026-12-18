import { useDraftChanges, useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import {
  Alert, Button, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, LinearProgress, Stack, Typography,
} from '@mui/material';
import axios from 'axios';
import { apiError } from '../../api/http';
import usePostIdempotente from '../../api/usePostIdempotente';
import { CampoDecimal, CampoTexto, Divergencias, ResumoFinanceiro, Seletor } from './PrestacaoCampos';
import { API, chaveLinhaNova, decimal, moeda } from './prestacaoUi';
import { CamposAcaoAtividade } from './PrestacaoRateio';

export const operacoes = {
  aprovar: 'Aprovar', rejeitar: 'Rejeitar', retornarParaCorrecao: 'Retornar para correção',
  retirarDaAnalise: 'Retirar da análise', cancelar: 'Cancelar prestação',
  regularizar: 'Registrar regularização', autorizarCancelamentoAtividade: 'Autorizar cancelamento da atividade',
  estornarFinanceiro: 'Estornar prestação',
};
export const especiais = { ciencia: 'Registrar manifestação', pagarReembolso: 'Pagar reembolso' };
export const semanticaPrestacao = {
  aprovar: 'approve', rejeitar: 'reject', retornarParaCorrecao: 'returnForAdjustment', retirarDaAnalise: 'returnForAdjustment',
  cancelar: 'cancelRecord', regularizar: 'confirm', autorizarCancelamentoAtividade: 'authorize', estornarFinanceiro: 'reverse',
};

export default function PrestacaoOperacao({ doc, operacao, destinos, fechar, atualizado, recarregar }) {
  const [entradas, setEntradas] = useState({});
  const [destinacoes, setDestinacoes] = useState([]);
  const [erro, setErro] = useState('');
  const [conflito, setConflito] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const rascunho = useDraftChanges([entradas, destinacoes]);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, busy: ocupado, onLeave: fechar });
  const enviarFormulario = useExclusiveSubmit(confirmar);
  const post = usePostIdempotente();
  const operacaoFinanceira = ['pagarReembolso', 'estornarFinanceiro'].includes(operacao);
  const aprovando = operacao === 'aprovar';
  const regularizando = operacao === 'regularizar';
  const saldo = doc.resumo.saldo;
  const tipos = (destinos?.[saldo > 0 ? 'positivo' : 'negativo'] || []).map((nome) => ({ id: nome, nome }));
  const exigeMotivo = !['aprovar', 'retornarParaCorrecao', 'pagarReembolso', 'ciencia'].includes(operacao)
    || entradas.decisao === 'CONTESTO';
  const criticas = doc.divergencias.some((item) => item.critica);
  const mostraDestino = !doc.financeiroAtividade?.ativo && saldo !== 0
    && (aprovando || (regularizando && entradas.regularizarSaldo && !doc.aprovacao.destino.destinacoes.length));
  const alterar = (campo) => (valor) => setEntradas((atual) => ({ ...atual, [campo]: valor }));
  const alterarDestino = (indice, campo, valor) => setDestinacoes((linhas) =>
    linhas.map((item, posicao) => posicao === indice ? { ...item, [campo]: valor } : item));

  async function confirmar(event) {
    event.preventDefault();
    if (ocupado || (operacaoFinanceira && !entradas.confirmado)) return;
    setOcupado(true);
    setErro('');
    setConflito(false);
    try {
      const enviar = operacaoFinanceira ? post : axios.post;
      const { data } = await enviar(`${API}/${doc.id}/acoes/${operacao}`, {
        ...entradas, destinacoes, versao: doc.versao, revisaoFinanceira: doc.revisaoFinanceira,
      });
      atualizado(data);
    } catch (error) {
      setConflito(error.response?.status === 409);
      setErro(apiError(error, 'Não foi possível concluir a operação.'));
    } finally {
      setOcupado(false);
    }
  }

  return <Dialog open onClose={pedirSaida} fullWidth maxWidth="md">
    <form onSubmit={enviarFormulario}>
      <DialogTitle>{operacoes[operacao] || especiais[operacao]}</DialogTitle>
      {ocupado && <LinearProgress />}
      <DialogContent dividers>
        <Stack spacing={2}>
          {erro && <Alert severity="error" action={conflito && <Button color="inherit" onClick={recarregar}>Recarregar</Button>}>{erro}</Alert>}
          <Typography variant="subtitle1">{doc.numero} · {doc.atividade}</Typography>
          {doc.financeiroAtividade && ['ciencia', 'pagarReembolso', 'estornarFinanceiro'].includes(operacao) &&
            <CamposAcaoAtividade acao={operacao} financeiro={doc.financeiroAtividade} entradas={entradas} alterar={alterar} />}
          {operacao === 'retirarDaAnalise' && <Typography>Confirme a retirada da análise e informe a justificativa. A prestação voltará a rascunho para edição.</Typography>}
          {operacao === 'retornarParaCorrecao' && <Typography>Confirme o retorno a rascunho para corrigir a prestação.</Typography>}
          {aprovando && <>
            <ResumoFinanceiro resumo={doc.resumo} />
            <Divergencias itens={doc.divergencias} resumo={doc.resumo} />
            {doc.divergencias.length > 0 && !criticas && <FormControlLabel label="Conferi as divergências justificadas"
              control={<Checkbox checked={Boolean(entradas.divergenciasConferidas)}
                onChange={(_, valor) => alterar('divergenciasConferidas')(valor)} />} />}
          </>}
          {regularizando && <>
            {doc.regularizacao.situacao === 'PENDENTE' && <FormControlLabel label={`Saldo liquidado de ${moeda(Math.abs(saldo))}`}
              control={<Checkbox checked={Boolean(entradas.regularizarSaldo)} onChange={(_, valor) => alterar('regularizarSaldo')(valor)} />} />}
            {doc.regularizacao.divergencia === 'PENDENTE' && <FormControlLabel label="Divergência financeira tratada"
              control={<Checkbox checked={Boolean(entradas.regularizarDivergencia)} onChange={(_, valor) => alterar('regularizarDivergencia')(valor)} />} />}
            {doc.regularizacao.ultimaDivergencia && <Alert severity="warning">{doc.regularizacao.ultimaDivergencia}</Alert>}
          </>}
          {mostraDestino && <Stack spacing={1.5}>
            <Typography variant="subtitle2">Destinação do saldo · {moeda(Math.abs(saldo))}</Typography>
            {destinacoes.map((item, indice) => <Stack key={item.chave} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Stack sx={{ flex: 2 }}><Seletor required label="Destinação" options={tipos} value={item.tipo}
                onChange={(valor) => alterarDestino(indice, 'tipo', valor)} /></Stack>
              <Stack sx={{ flex: 1 }}><CampoDecimal required label="Valor da destinação" value={item.valor}
                onChange={(valor) => alterarDestino(indice, 'valor', valor)} /></Stack>
              <Button onClick={() => setDestinacoes((linhas) => linhas.filter((linha) => linha.chave !== item.chave))}>Remover</Button>
            </Stack>)}
            <Button sx={{ alignSelf: 'flex-start' }} onClick={() => {
              const chave = chaveLinhaNova();
              setDestinacoes((linhas) => [...linhas, { chave, tipo: null, valor: linhas.length ? '' : decimal(Math.abs(saldo)) }]);
            }}>Adicionar destinação</Button>
            {destinacoes.length > 0 && <>
              <CampoTexto required label="Responsável pela regularização" value={entradas.responsavelSaldo} onChange={alterar('responsavelSaldo')} />
              <CampoTexto label="Observação do saldo" value={entradas.observacaoSaldo} onChange={alterar('observacaoSaldo')} multiline minRows={2} />
            </>}
          </Stack>}
          {exigeMotivo && <CampoTexto required label={regularizando ? 'Procedimento e referência da regularização' : 'Justificativa'}
            value={entradas.motivo} onChange={alterar('motivo')} multiline minRows={3} />}
          {operacao === 'ciencia' && !exigeMotivo && <CampoTexto label="Observações"
            value={entradas.motivo} onChange={alterar('motivo')} multiline minRows={2} />}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" disabled={ocupado} onClick={pedirSaida} />
        <ThreeTonButton action={semanticaPrestacao[operacao] || 'confirm'} type="submit" loading={ocupado}
          disabled={ocupado || (aprovando && criticas) || (operacaoFinanceira && !entradas.confirmado)}>
          {operacoes[operacao] || especiais[operacao]}
        </ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}
