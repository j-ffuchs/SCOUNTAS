import { useDraftChanges, useExclusiveSubmit, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import { Alert, Checkbox, Dialog, DialogContent, DialogTitle, FormControlLabel, Stack, TextField } from '@mui/material';
import usePostIdempotente from '../../api/usePostIdempotente';
import { apiError } from '../../api/http';
import { Seletor } from '../prestacao/PrestacaoCampos';
import DateField from '../ui/DateField';
import { moeda } from '../prestacao/prestacaoUi';
import { meios } from './CaixaDocumentoForm';
import { API_EVENTOS, DecimalEvento, extrairOpcoes, hoje } from './EventoContasCampos';

export const acoesEvento = {
  finalizar: 'Finalizar', aprovar: 'Aprovar', rejeitar: 'Rejeitar', retornar: 'Retornar a rascunho',
  cancelar: 'Cancelar prestação', conciliar: 'Registrar recebimento', reembolsar: 'Pagar reembolso', estornar: 'Estornar',
};
export const semanticaEvento = {
  finalizar: 'send', aprovar: 'approve', rejeitar: 'reject', retornar: 'returnForAdjustment',
  cancelar: 'cancelRecord', conciliar: 'confirm', reembolsar: 'confirm', estornar: 'reverse',
};

export function EventoContasAcao({ doc, acao, fechar, concluir }) {
  const [fields, setFields] = useState({ competencia: hoje() });
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const rascunho = useDraftChanges(fields);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, busy: ocupado, onLeave: fechar });
  const enviarFormulario = useExclusiveSubmit(confirmar);
  const post = usePostIdempotente();
  const editar = (campo, valor) => setFields((p) => ({ ...p, [campo]: valor }));
  const comprovacao = ['conciliar', 'reembolsar', 'estornar'].includes(acao);
  const houveReembolsos = doc.reservas.some((r) => r.pago > 0);
  const receitas = doc.conteudo.receitas.filter((r) => (r.conferido ?? r.bruto) - r.taxas > r.recebido);
  const despesas = doc.conteudo.despesas.filter((d) => doc.reservas.some((r) => r.despesa === d.chave && r.pendente));
  const receber = receitas.find((r) => r.chave === fields.receita);
  const devido = doc.reservas.filter((r) => r.despesa === fields.despesa).reduce((sum, r) => sum + r.pendente, 0);

  async function confirmar(e) {
    e.preventDefault();
    if (ocupado || (comprovacao && !fields.confirmado)) return;
    setOcupado(true);
    setErro('');
    try {
      const { data } = await post(`${API_EVENTOS}/${doc.id}/acoes/${acao}`, { ...fields, versao: doc.versao });
      concluir(data);
    } catch (error) {
      setErro(apiError(error, 'Não foi possível concluir a ação.'));
      setOcupado(false);
    }
  }
  return <Dialog open fullWidth maxWidth="sm" onClose={pedirSaida}>
    <form onSubmit={enviarFormulario}>
      <DialogTitle>{acoesEvento[acao]} · nº {doc.id}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          {erro && <Alert severity="error">{erro}</Alert>}
          {acao === 'aprovar' && doc.apuracao?.resumo.pendente > 0 && <Alert severity="info">
            A prestação ficará aprovada e aguardará a liquidação das receitas coletivas para movimentar os caixas.
          </Alert>}
          {acao === 'estornar' && houveReembolsos && <FormControlLabel label="Todos os reembolsos pagos foram devolvidos e constam do comprovante"
            control={<Checkbox checked={!!fields.reembolsosDevolvidos} onChange={(e) => editar('reembolsosDevolvidos', e.target.checked)} />} />}
          <DateField label="Data de competência" value={fields.competencia} required max={hoje()}
            onChange={(e) => editar('competencia', e.target.value)} disabled={ocupado} />
          {acao === 'conciliar' && <>
            <Seletor label="Receita" options={receitas.map((r) => ({ id: r.chave,
              nome: `${r.chave.slice(0, 6)} · ${meios[r.meio]} · líquido ${moeda((r.conferido ?? r.bruto) - r.taxas)}`,
            }))} value={fields.receita} onChange={(id) => editar('receita', id)} required />
            {receber && <Alert severity="info">Total já recebido {moeda(receber.recebido)}.</Alert>}
            <DecimalEvento label="Novo total efetivamente recebido" value={fields.recebido} required onChange={(v) => editar('recebido', v)} />
          </>}
          {acao === 'reembolsar' && <>
            <Seletor label="Despesa a reembolsar" options={despesas.map((d) => ({ id: d.chave, nome: `${d.descricao} · ${d.pagador}` }))}
              value={fields.despesa} onChange={(id) => editar('despesa', id)} required />
            {devido > 0 && <Alert severity="info">Saldo pendente {moeda(devido)}.</Alert>}
            <DecimalEvento label="Valor pago" value={fields.valor} required onChange={(v) => editar('valor', v)} />
            <Seletor label="Meio de pagamento" options={extrairOpcoes(meios)} value={fields.meio} onChange={(v) => editar('meio', v)} required />
          </>}
          <TextField label="Justificativa" required={['rejeitar', 'cancelar', 'estornar'].includes(acao)}
            value={fields.motivo ?? ''} onChange={(e) => editar('motivo', e.target.value)} multiline minRows={2} />
          {comprovacao && <>
            <TextField label="Comprovante ou referência" value={fields.documento ?? ''} required onChange={(e) => editar('documento', e.target.value)} />
            <FormControlLabel label="Confirmo a operação financeira e a evidência informada"
              control={<Checkbox checked={!!fields.confirmado} onChange={(e) => editar('confirmado', e.target.checked)} />} />
          </>}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="cancel" onClick={pedirSaida} disabled={ocupado} />
        <ThreeTonButton action={semanticaEvento[acao]} type="submit" loading={ocupado} disabled={comprovacao && !fields.confirmado}>Confirmar</ThreeTonButton>
      </ThreeTonActionBar>
    </form>
  </Dialog>;
}
