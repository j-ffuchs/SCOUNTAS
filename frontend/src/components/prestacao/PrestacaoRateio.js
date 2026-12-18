import { useDraftChanges, useUnsavedChanges } from '../ui/unsavedChanges';
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useState } from 'react';
import { Alert, Button, Checkbox, Chip, Dialog, DialogContent, DialogTitle, FormControlLabel, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { RegraRateio, DecimalEvento } from '../caixas/EventoContasCampos';
import { ListaRecursosDaAtividade } from '../caixas/RecursosDaAtividade';
import DateField from '../ui/DateField';
import { todayLocalISO } from '../ui/format';
import { Seletor } from './PrestacaoCampos';
import { colunaMoeda, horario, moeda, semEdicao } from './prestacaoUi';

export const criteriosAtividade = {
  IGUALITARIO: 'Igualitário', PARTICIPANTES: 'Participantes', CONVIDADOS: 'Convidados',
  PARTICIPANTES_E_CONVIDADOS: 'Participantes e convidados', ASSOCIADOS_ATIVOS: 'Associados ativos',
  RECEITAS: 'Receitas atribuídas', PERCENTUAL: 'Percentual manual', VALOR: 'Valor manual', EXCLUSIVO: 'Destino exclusivo',
};
const criteriosCredito = { IGUALITARIO: 'Igualitário', CONTRIBUICAO: 'Contribuição efetiva', VALOR: 'Valor manual' };
const chave = (row) => row.id ?? row.caixaId;
const col = (id, header) => ({ id, accessor: id, header });
const monetarias = (campos) => campos.map(([id, nome]) => colunaMoeda(id, nome, (row) => row[id], {
  accessor: (row) => row[id] == null ? null : row[id] / 100, format: (valor) => valor == null ? '—' : moeda(valor * 100),
}));
const opcoesDecisao = [{ id: 'CIENTE', nome: 'Ciência' }, { id: 'CONCORDO', nome: 'Concordância' }, { id: 'CONTESTO', nome: 'Contestação' }];

function Configurar({ financeiro, doc, fechar, aplicar, destinacao }) {
  const [plano, setPlano] = useState(financeiro.plano);
  const rascunho = useDraftChanges(plano);
  const pedirSaida = useUnsavedChanges({ dirty: rascunho.dirty, onLeave: fechar });
  const editar = (campo, valor) => setPlano((p) => ({ ...p, [campo]: valor }));
  const caixas = financeiro.caixas.filter((c) => c.financeira || (plano.diretoria && c.tipo === 'GERAL'));
  const atualizar = (campo, i, patch) => editar(campo, plano[campo].map((c, j) => i === j ? { ...c, ...patch } : c));
  const remover = (campo, i) => <Button size="small" onClick={() => editar(campo, plano[campo].filter((_, j) => i !== j))}>Remover</Button>;
  const adicionar = (campo, label) => <Button size="small" sx={{ alignSelf: 'start' }}
    onClick={() => editar(campo, [...plano[campo], campo === 'coberturas' ? { origemId: 'externa' } : {}])}>{label}</Button>;
  const flag = (campo, label) => <FormControlLabel label={label} control={<Checkbox checked={!!plano[campo]}
    onChange={(_, valor) => editar(campo, valor)} />} />;
  return <Dialog open fullWidth maxWidth="md" onClose={pedirSaida}>
    <form onSubmit={(e) => {
      e.preventDefault();
      aplicar({ ...plano, coberturas: plano.coberturas.map((c) => ({ ...c, origemId: c.origemId === 'externa' ? null : c.origemId })) });
    }} style={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <DialogTitle>{destinacao ? 'Destinação do resultado' : 'Critérios de rateio'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          {!destinacao ? <>
            {flag('diretoria', 'Incluir o Caixa Geral na responsabilidade financeira')}
            {flag('exigeConcordancia', 'Exigir concordância das chefias')}
            {flag('reaproveitarReservas', 'Substituir as reservas autorizadas pelas despesas e pelos reembolsos da prestação')}
            <RegraRateio label="Rateio das receitas complementares" valor={plano.receita} destinos={caixas}
              onChange={(r) => editar('receita', r)} receita criteriosDisponiveis={criteriosAtividade} />
            <RegraRateio label="Rateio das despesas" valor={plano.despesa} destinos={caixas}
              onChange={(r) => editar('despesa', r)} criteriosDisponiveis={criteriosAtividade} />
            <Typography variant="subtitle2">Categorias consideradas na contagem</Typography>
            <Stack direction="row" sx={{ flexWrap: 'wrap' }}>{financeiro.categorias.map((nome) => <FormControlLabel key={nome} label={nome}
              control={<Checkbox checked={plano.categorias.includes(nome)} onChange={(_, marcado) => editar('categorias', marcado
                ? [...plano.categorias, nome] : plano.categorias.filter((item) => item !== nome))} />} />)}</Stack>
            {plano.bases.map((item, i) => <Stack key={i} spacing={1}>
              <Seletor label="Caixa com base manual" options={caixas} value={item.caixaId} required
                onChange={(caixaId) => atualizar('bases', i, { caixaId })} />
              {['participantes', 'convidados'].map((campo) => <TextField key={campo} type="number" label={campo === 'participantes' ? 'Participantes' : 'Convidados'}
                value={item[campo] ?? 0} slotProps={{ htmlInput: { min: 0, step: 1 } }}
                onChange={(e) => atualizar('bases', i, { [campo]: Number(e.target.value) })} />)}
              <TextField label="Justificativa da base" value={item.motivo ?? ''} required onChange={(e) => atualizar('bases', i, { motivo: e.target.value })} />
              {remover('bases', i)}
            </Stack>)}
            {adicionar('bases', 'Ajustar base de um caixa')}
          </> : <>
            {financeiro.apuracao?.caixas.map((c) => <Typography key={c.caixaId} variant="body2">
              {c.nome} · Resultado {moeda(c.resultado)} · A liquidar {moeda(c.liquidar)}
            </Typography>)}
            {['caixasPositivos', 'creditos', 'coberturas'].map((campo) => <React.Fragment key={campo}>
              {plano[campo].map((item, i) => {
                const ed = (patch) => atualizar(campo, i, patch);
                const destinos = doc.participantes.filter((p) => p.participou && ((p.pagamentoConfirmado && p.valorPago) || p.creditoUtilizado)
                  && (item.acordo || p.secaoId === caixas.find((c) => c.id === item.caixaId)?.secaoId))
                  .map((p) => ({ id: p.associadoId, nome: p.nome }));
                return <Stack key={i} spacing={1} sx={{ p: 1.25, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                  <Seletor label={campo === 'creditos' ? 'Caixa do resultado' : campo === 'coberturas' ? 'Caixa com déficit' : 'Caixa beneficiado'}
                    options={campo === 'creditos' ? caixas.filter((c) => c.secaoId) : caixas} value={item.caixaId} required onChange={(caixaId) => ed({ caixaId })} />
                  <DecimalEvento label="Valor em reais" required value={item.valor} onChange={(valor) => ed({ valor })} />
                  {campo === 'creditos' && <>
                    <TextField label="Acordo para repartir entre seções" value={item.acordo ?? ''} onChange={(e) => ed({ acordo: e.target.value })} />
                    <RegraRateio label="Critério dos créditos individuais" valor={item.rateio} destinos={destinos}
                      onChange={(rateio) => ed({ rateio })} criteriosDisponiveis={criteriosCredito} />
                    {(item.exclusoes ?? []).map((ex, j) => {
                      const excluir = (patch) => ed({ exclusoes: item.exclusoes.map((r, k) => k === j ? { ...r, ...patch } : r) });
                      return <Stack spacing={1} key={j}>
                        <Seletor label="Participante excluído" value={ex.associadoId} required options={destinos}
                          onChange={(associadoId) => excluir({ associadoId })} />
                        <TextField label="Justificativa da exclusão" required value={ex.motivo ?? ''} onChange={(e) => excluir({ motivo: e.target.value })} />
                        <Button size="small" onClick={() => ed({ exclusoes: item.exclusoes.filter((_, k) => k !== j) })}>Remover exclusão</Button>
                      </Stack>;
                    })}
                    <Button size="small" onClick={() => ed({ exclusoes: [...(item.exclusoes ?? []), {}] })}>Excluir participante do rateio</Button>
                  </>}
                  {campo === 'coberturas' && <>
                    <Seletor label="Fonte da cobertura" options={[...financeiro.caixas, { id: 'externa', nome: 'Fonte externa' }]}
                      value={item.origemId ?? 'externa'} required onChange={(origemId) => ed({ origemId })} />
                    <TextField label="Justificativa e referência" required value={item.motivo ?? ''} onChange={(e) => ed({ motivo: e.target.value })} />
                    {(item.origemId == null || item.origemId === 'externa') && <FormControlLabel label="Recebimento externo confirmado"
                      control={<Checkbox checked={!!item.confirmada} onChange={(_, confirmada) => ed({ confirmada })} />} />}
                  </>}
                  {remover(campo, i)}
                </Stack>;
              })}
              {adicionar(campo, { caixasPositivos: 'Destinar ao caixa', creditos: 'Destinar a participantes', coberturas: 'Definir cobertura' }[campo])}
            </React.Fragment>)}
          </>}
        </Stack>
      </DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="cancel" onClick={pedirSaida} /><ThreeTonButton action="apply" type="submit">Aplicar</ThreeTonButton></ThreeTonActionBar>
    </form>
  </Dialog>;
}

export function CamposAcaoAtividade({ acao, financeiro, entradas, alterar }) {
  if (acao === 'ciencia') return <Seletor label="Manifestação" options={opcoesDecisao} value={entradas.decisao}
    onChange={alterar('decisao')} required />;
  const reembolsos = [...new Map(financeiro.reembolsos.filter((r) => r.pendente > 0)
    .map((r) => [r.despesaId, { id: r.despesaId, nome: `${r.despesa} · ${r.favorecido}` }])).values()];
  return <>
    <DateField label={acao === 'pagarReembolso' ? 'Data do pagamento' : 'Data do estorno'}
      value={entradas.competencia ?? todayLocalISO('America/Sao_Paulo')} max={todayLocalISO('America/Sao_Paulo')} required
      onChange={(e) => alterar('competencia')(e.target.value)} />
    {acao === 'pagarReembolso' && <>
      <Seletor label="Despesa" options={reembolsos} value={entradas.despesaId} onChange={alterar('despesaId')} required />
      <DecimalEvento label="Valor pago em reais" value={entradas.valor} onChange={alterar('valor')} required />
      <Seletor label="Meio de pagamento" options={['PIX', 'DINHEIRO', 'TRANSFERENCIA', 'OUTRO'].map((id) => ({ id, nome: id }))}
        value={entradas.meio} onChange={alterar('meio')} required />
    </>}
    <TextField label="Comprovante ou referência" value={entradas.documento ?? ''} required onChange={(e) => alterar('documento')(e.target.value)} />
    <FormControlLabel label="Confirmo a operação financeira comprovada" control={<Checkbox checked={!!entradas.confirmado}
      onChange={(_, valor) => alterar('confirmado')(valor)} />} />
    {acao === 'estornarFinanceiro' && financeiro.reembolsos.some((r) => r.pago) && <FormControlLabel label="Todos os reembolsos pagos foram devolvidos"
      control={<Checkbox checked={!!entradas.reembolsosDevolvidos} onChange={(_, valor) => alterar('reembolsosDevolvidos')(valor)} />} />}
  </>;
}

export default function PrestacaoRateio({ doc, editavel, destinacao, onChange, operar, erroPrevia, user }) {
  const financeiro = doc.financeiroAtividade;
  const [configurar, setConfigurar] = useState(false);
  const [detalhe, setDetalhe] = useState(null);
  const apuracao = financeiro.apuracao;
  const rows = (apuracao?.caixas || []).map((item) => ({
    ...item, ...financeiro.projecoes.find((r) => r.caixaId === item.caixaId),
    ...apuracao.bases.find((b) => b.id === item.caixaId),
    id: item.caixaId, ciencia: financeiro.ciencias.find((c) => c.secaoId === item.secaoId),
  }));
  const colunas = [
    col('nome', 'Caixa'), col('ramo', 'Ramo'), col('participantes', 'Participantes'), col('convidados', 'Convidados'),
    ...monetarias(destinacao ? [['liquidar', 'A liquidar'], ['paraCaixa', 'Para o caixa'], ['paraCreditos', 'Créditos'],
      ['adiantado', 'Adiantado'], ['utilizado', 'Utilizado'], ['devolvido', 'Devolvido'], ['reembolsos', 'A reembolsar']]
      : [['receitas', 'Receitas'], ['despesas', 'Despesas'], ['resultado', 'Resultado'], ['saldoTotal', 'Saldo total'],
        ['saldoReservado', 'Reservado'], ['saldoLivre', 'Disponível livre'],
        ['saldoProjetado', 'Saldo projetado']]),
    { ...col('ciencia', 'Manifestação'), accessor: (item) => item.ciencia?.decisao ?? 'Pendente',
      format: (valor, row) => <Tooltip title={row?.ciencia ? [row.ciencia.usuario, horario(row.ciencia.dataHora), row.ciencia.motivo]
        .filter(Boolean).join(' · ') : ''}>
        <Chip label={opcoesDecisao.find((d) => d.id === valor)?.nome || valor} size="small" />
      </Tooltip> },
  ];
  const composicao = detalhe && [...apuracao.receitas, ...apuracao.despesas].flatMap((item, i) => item.rateio
    .filter((r) => r.id === detalhe.caixaId).map((r) => ({ ...r, id: i, descricao: item.descricao,
      criterio: criteriosAtividade[item.criterio], percentual: r.percentual / 100 })));
  return <Stack spacing={1.25} sx={{ flex: 1, minHeight: 0 }}>
    {erroPrevia && <Alert severity="warning">{erroPrevia}</Alert>}
    {!!apuracao?.problemas.length && <Alert severity="warning">{apuracao.problemas.join(' ')}</Alert>}
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
      {editavel && <Button onClick={() => setConfigurar(true)}>{destinacao ? 'Editar destinação' : 'Alterar critérios'}</Button>}
      {financeiro.podeCiencia && <Button onClick={() => operar('ciencia', doc)}>Registrar ciência ou concordância</Button>}
      {financeiro.podePagar && <Button onClick={() => operar('pagarReembolso', doc)}>Pagar reembolso</Button>}
    </Stack>
    <ThreeTonDataGridWithSearch gridId={destinacao ? 'prestacao-atividade-destinacao' : 'prestacao-atividade-rateio'}
      rows={rows} columns={colunas} getRowId={chave} permissions={semEdicao} fillHeight
      rowActions={[{ id: 'composicao', label: 'Ver composição', primary: true, onExecute: setDetalhe }]}
      ariaLabel={destinacao ? 'Destinação do Resultado' : 'Rateio entre Seções'} />
    {destinacao && !!financeiro.recursos?.length && <BoxResultados cabecalho="Recursos do Caixa da Seção">
      <ListaRecursosDaAtividade rows={financeiro.recursos} user={user} gridId="prestacao-atividade-recursos" />
    </BoxResultados>}
    {destinacao && !!financeiro.reembolsos.length && <BoxResultados cabecalho="Reembolsos">
      <ThreeTonDataGridWithSearch gridId="prestacao-atividade-reembolsos" rows={financeiro.reembolsos.map((r) => ({
        ...r, id: `${r.caixaId}-${r.despesaId}`, caixa: financeiro.caixas.find((c) => c.id === r.caixaId)?.nome,
      }))} columns={[col('despesa', 'Despesa'), col('favorecido', 'Favorecido'), col('caixa', 'Caixa'),
        ...monetarias([['devido', 'Valor devido'], ['pago', 'Pago'], ['pendente', 'Pendente']])]}
      getRowId={chave} permissions={semEdicao} ariaLabel="Baixas de reembolso" height={200} />
    </BoxResultados>}
    {destinacao && !!apuracao?.creditos.length && <ThreeTonDataGridWithSearch gridId="prestacao-atividade-creditos-previa"
      rows={apuracao.creditos.map((c) => ({ ...c, id: `${c.caixaId}-${c.associadoId}` }))}
      columns={[col('nome', 'Associado'), ...monetarias([['valorPago', 'Pago'], ['creditoUtilizado', 'Créditos usados'],
        ['valor', 'Crédito atribuído'], ['saldoAtual', 'Saldo atual'], ['saldoProjetado', 'Saldo projetado']])]}
      getRowId={chave} permissions={semEdicao} ariaLabel="Simulação dos créditos individuais" height={210} />}
    {configurar && <Configurar financeiro={financeiro} doc={doc} destinacao={destinacao}
      fechar={() => setConfigurar(false)} aplicar={(plano) => { onChange(plano); setConfigurar(false); }} />}
    {detalhe && <Dialog open fullWidth maxWidth="md" onClose={() => setDetalhe(null)}>
      <DialogTitle>Composição · {detalhe.nome}</DialogTitle>
      <DialogContent dividers><ThreeTonDataGridWithSearch gridId="prestacao-atividade-composicao" rows={composicao}
        columns={[col('descricao', 'Lançamento'), col('criterio', 'Critério'), col('base', 'Base'),
          { ...col('percentual', 'Participação'), format: (valor) => `${valor.toLocaleString('pt-BR')}%` },
          ...monetarias([['valor', 'Valor atribuído']])]}
        getRowId={chave} permissions={semEdicao} ariaLabel="Composição do rateio" height={250} /></DialogContent>
      <ThreeTonActionBar><ThreeTonButton action="close" onClick={() => setDetalhe(null)}>Fechar</ThreeTonButton></ThreeTonActionBar>
    </Dialog>}
  </Stack>;
}

function BoxResultados({ cabecalho, children }) {
  return <Stack spacing={0.5}><Typography variant="subtitle2">{cabecalho}</Typography>{children}</Stack>;
}
