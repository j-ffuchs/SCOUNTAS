import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import React, { useId, useRef, useState } from 'react';
import { useUnsavedChanges } from '../ui/unsavedChanges';
import {
  Alert, Box, Dialog, DialogContent, DialogTitle, LinearProgress, Stack, TextField, Typography, useMediaQuery,
} from '@mui/material';
import { apiError } from '../../api/http';
import usePostIdempotente from '../../api/usePostIdempotente';
import { Seletor } from '../prestacao/PrestacaoCampos';
import DateField from '../ui/DateField';
import { todayLocalISO } from '../ui/format';
import AnexosSolicitacao, { useEnvioAnexos } from './AnexosSolicitacao';
import ParcelasSolicitacao from './ParcelasSolicitacao';

export const modalidades = { ADIANTAMENTO: 'Adiantamento financeiro', CUSTEIO: 'Custeio definitivo' };
export const formas = { AO_RESPONSAVEL: 'Transferência ao responsável', AO_FORNECEDOR: 'Pagamento direto ao fornecedor', OUTRA: 'Outra forma' };
const opcoesModalidade = Object.entries(modalidades).map(([id, nome]) => ({ id, nome }));
const opcoesLiberacao = Object.entries(formas).map(([id, nome]) => ({ id, nome }));
const pares = { display: 'grid', columnGap: 2, rowGap: 1.5, alignItems: 'start',
  gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } };

export default function SolicitacaoRecursosForm({ titulo, url, opcoes, concluir, fechar, creditoOrigemId }) {
  const titleId = useId();
  const telaPequena = useMediaQuery('(max-width: 599px)');
  const atividade = opcoes.atividade;
  const [inicial] = useState(() => ({
    secaoId: opcoes.secoes.length === 1 ? opcoes.secoes[0].id : null,
    competencia: todayLocalISO('America/Sao_Paulo'), modalidade: atividade ? 'ADIANTAMENTO' : 'CUSTEIO',
    finalidade: '', descricao: '', categoriaId: null, formaLiberacao: null, beneficiario: '',
    utilizacaoPrevista: '', prazo: '', documento: '', observacoes: '',
  }));
  const [campos, setCampos] = useState(inicial);
  const [parcelas, setParcelas] = useState([]);
  const [editorPendente, setEditorPendente] = useState(false);
  const [anexos, setAnexos] = useState([]);
  const [gravado, setGravado] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const [rascunhoEmEnvio, setRascunhoEmEnvio] = useState(false);
  const [erro, setErro] = useState('');
  const gravando = useRef(false);
  const finalizado = useRef(false);
  const post = usePostIdempotente();
  const envio = useEnvioAnexos();
  const sujo = envio.fila.length > 0 || (!gravado && (editorPendente || parcelas.length > 0
    || Object.keys(inicial).some((campo) => campos[campo] !== inicial[campo])));
  const encerrar = useUnsavedChanges({ dirty: () => !finalizado.current && sujo,
    busy: () => !finalizado.current && gravando.current, onNavigate: fechar, onLeave: () => {
      finalizado.current = true;
      if (gravado) concluir(gravado);
      else fechar();
    } });

  const alterar = (campo, valor) => setCampos((atual) => ({ ...atual, [campo]: valor }));
  const bloqueado = ocupado || !!gravado;
  const prazoMinimo = [campos.competencia, campos.utilizacaoPrevista].sort().at(-1);
  const prazoInvalido = Boolean(campos.prazo && campos.prazo < prazoMinimo);
  const caixas = atividade ? opcoes.caixas.filter((caixa) => caixa.secaoId === campos.secaoId) : opcoes.caixas;
  const texto = (campo, label, props) => <TextField size="small" fullWidth label={label} value={campos[campo]}
    onChange={(e) => alterar(campo, e.target.value)} disabled={bloqueado} {...props} />;
  const selecionar = (campo, label, opcoes, required = false) => <Seletor label={label} options={opcoes}
    required={required} value={campos[campo]} disabled={bloqueado} onChange={(id) => alterar(campo, id)} />;

  async function salvar(event, rascunho = false) {
    event.preventDefault();
    event.stopPropagation();
    if (gravando.current || prazoInvalido) return;
    if (!parcelas.length) {
      setErro('Adicione pelo menos uma parcela por caixa.');
      return;
    }
    gravando.current = true;
    setRascunhoEmEnvio(rascunho);
    setOcupado(true);
    setErro('');
    try {
      const body = { ...campos, itens: parcelas.map(({ linha, ...parcela }) => parcela),
        ...(atividade && { atividadeId: atividade.id, creditoOrigemId }),
        ...(rascunho && { rascunho: true }) };
      const id = gravado ?? (await post(url, body)).data.id;
      setGravado(id);
      const concluidos = await envio.enviar(`${url}/${id}/anexos`, (anexo) => {
        setAnexos((atual) => [...atual.filter(({ id }) => id !== anexo.id), anexo]);
      });
      if (concluidos) {
        finalizado.current = true;
        concluir(id);
      }
    } catch (error) {
      setErro(apiError(error, 'Não foi possível salvar a solicitação.'));
    } finally {
      gravando.current = false;
      setOcupado(false);
    }
  }

  return <Dialog open fullWidth fullScreen={telaPequena} maxWidth={false} aria-labelledby={titleId}
    onClose={encerrar} slotProps={{ paper: { sx: { width: '100%' } } }}>
    <Box component="form" onSubmit={salvar} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden' }}>
      <DialogTitle id={titleId} sx={{ py: 1.5 }}>{titulo}</DialogTitle>
      <DialogContent dividers sx={{ px: { xs: 1.5, sm: 2 }, py: 1.5 }}>
        <Stack spacing={3} useFlexGap>
          {erro && <Alert severity="error" onClose={() => setErro('')}>{erro}</Alert>}
          {gravado && !ocupado && <Alert severity="warning">
            A solicitação foi gravada. Confira os anexos pendentes antes de abrir o documento.
          </Alert>}
          <Box sx={{ display: 'grid', gap: { xs: 3, md: 4 }, alignItems: 'start',
            gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 55fr) minmax(0, 45fr)' } }}>
            <Box component="section" aria-label="Dados da solicitação" sx={{ minWidth: 0, pt: 0.5 }}>
              <Stack spacing={3} useFlexGap>
                <Typography component="h2" variant="subtitle1" fontWeight={650}>Dados da solicitação</Typography>
                {atividade && <Typography variant="body2" color="text.secondary">Atividade · {atividade.nome}</Typography>}
                <Box sx={pares}>
                  {selecionar('modalidade', 'Modalidade', opcoesModalidade, true)}
                  {texto('finalidade', 'Finalidade', { required: true, slotProps: { htmlInput: { maxLength: 240 } } })}
                  {selecionar('categoriaId', 'Categoria', opcoes.categorias ?? [])}
                  {selecionar('formaLiberacao', 'Forma de liberação', opcoesLiberacao)}
                  <DateField size="small" label="Data prevista de utilização" value={campos.utilizacaoPrevista}
                    onChange={(e) => alterar('utilizacaoPrevista', e.target.value)} disabled={bloqueado} />
                  <DateField size="small" label="Prazo de comprovação" value={campos.prazo} min={prazoMinimo}
                    onChange={(e) => alterar('prazo', e.target.value)} disabled={bloqueado} error={prazoInvalido}
                    helperText={prazoInvalido ? 'Informe um prazo igual ou posterior à data da solicitação e à data prevista de utilização.' : undefined} />
                  <Seletor label="Seção solicitante" options={opcoes.secoes} value={campos.secaoId} required
                    disabled={bloqueado || opcoes.secoes.length === 1} onChange={(id) => {
                      alterar('secaoId', id);
                      if (atividade) setParcelas([]);
                    }} />
                  <DateField size="small" label="Data" value={campos.competencia} onChange={(e) => alterar('competencia', e.target.value)}
                    max={todayLocalISO('America/Sao_Paulo')} required disabled={bloqueado} />
                  {texto('beneficiario', 'Fornecedor ou favorecido previsto')}
                  {texto('documento', 'Referência do comprovante')}
                </Box>
                {texto('descricao', 'Descrição detalhada', { multiline: true, minRows: 2 })}
                {texto('observacoes', 'Observações', { multiline: true, minRows: 2 })}
              </Stack>
            </Box>
            <Stack spacing={3} useFlexGap sx={{ minWidth: 0 }}>
              <ParcelasSolicitacao itens={parcelas} caixas={caixas} restricoes={opcoes.restricoes} ocupado={bloqueado}
                secaoId={campos.secaoId} editarPendente={setEditorPendente} substituir={(itens, parcela) => {
                  setParcelas(itens);
                  setErro('');
                  const restricao = opcoes.restricoes.find((item) => item.id === parcela?.restricaoId);
                  if (restricao && !campos.finalidade) alterar('finalidade', restricao.nome);
                }} />
              <AnexosSolicitacao anexos={anexos} envio={envio} podeAnexar={!gravado} ocupado={ocupado}
                endpoint={gravado ? `${url}/${gravado}/anexos` : undefined} />
            </Stack>
          </Box>
        </Stack>
      </DialogContent>
      {ocupado && <LinearProgress aria-label="Gravando solicitação" />}
      <ThreeTonActionBar>
        <ThreeTonButton action={gravado ? 'view' : 'back'} type="button" disabled={ocupado} onClick={encerrar}>{gravado ? 'Abrir documento' : 'Voltar'}</ThreeTonButton>
        {!gravado && <ThreeTonButton action="save" disabled={ocupado || prazoInvalido} type="button" onClick={(event) => {
          if (event.currentTarget.form.reportValidity()) return salvar(event, true);
        }}>Salvar rascunho</ThreeTonButton>}
        <ThreeTonButton action="send" loading={ocupado && !rascunhoEmEnvio} disabled={ocupado || prazoInvalido || (gravado && !envio.fila.length)} type="submit">
          {gravado ? 'Reenviar anexos' : 'Enviar solicitação'}
        </ThreeTonButton>
      </ThreeTonActionBar>
    </Box>
  </Dialog>;
}
