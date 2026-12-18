import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Alert, Box, Button, Typography } from '@mui/material';
import AddCircleOutlinedIcon from '@mui/icons-material/AddCircleOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import NoteAddOutlinedIcon from '@mui/icons-material/NoteAddOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import RemoveCircleOutlinedIcon from '@mui/icons-material/RemoveCircleOutlined';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import { ThreeTonTimeline } from 'shared/components/ThreeTonTimeline';
import { apiError } from '../../api/http';
import { getInfoBadge, situacoesAutorizacao } from '../ui/InfoBadge';
import { API, etapasAutorizacao } from './autorizacaoUi';

const tipos = {
  CRIACAO: ['Criação da autorização', NoteAddOutlinedIcon, 'info'],
  ALTERACAO: ['Alteração do rascunho', EditOutlinedIcon],
  EXCLUSAO: ['Exclusão do rascunho', RemoveCircleOutlinedIcon, 'error'],
  PARTICIPANTE_INCLUIDO: ['Inclusão de participantes', AddCircleOutlinedIcon, 'info'],
  PARTICIPANTE_REMOVIDO: ['Remoção de participantes', RemoveCircleOutlinedIcon],
  ASSISTENTE_INCLUIDO: ['Inclusão de chefes assistentes', AddCircleOutlinedIcon, 'info'],
  ASSISTENTE_REMOVIDO: ['Remoção de chefes assistentes', RemoveCircleOutlinedIcon],
  SECAO_INCLUIDA: ['Inclusão de seção', AddCircleOutlinedIcon, 'info'],
  SECAO_REMOVIDA: ['Remoção de seção', RemoveCircleOutlinedIcon],
  CONCORDANCIA: ['Concordância da seção', CheckCircleOutlinedIcon, 'success'],
  CONCORDANCIAS_REABERTAS: ['Concordâncias reabertas', UndoOutlinedIcon, 'warning'],
  GERADA_DA_ORIGEM: ['Rascunho gerado da origem', NoteAddOutlinedIcon, 'info'],
  DERIVADA_GERADA: ['Autorização derivada gerada', NoteAddOutlinedIcon, 'info'],
  DADOS_COMPARTILHADOS_ATUALIZADOS: ['Atualização dos dados compartilhados', EditOutlinedIcon],
  ATIVIDADE_ALTERADA: ['Alteração da atividade vinculada', EditOutlinedIcon],
  PDF_GERADO: ['Emissão de PDF', PictureAsPdfOutlinedIcon, 'info'],
  PDF_DISPONIBILIZADO_ASSINATURA: ['PDF disponibilizado para assinatura', PictureAsPdfOutlinedIcon, 'info'],
  PDF_ANEXADO: ['Inclusão de PDF assinado', EditOutlinedIcon, 'info'],
  PDF_SUBSTITUIDO: ['Substituição de PDF assinado', ArticleOutlinedIcon, 'info'],
  PDF_REMOVIDO: ['Remoção de PDF assinado', RemoveCircleOutlinedIcon, 'warning'],
  PDF_DESATUALIZADO: ['PDF desatualizado', ArticleOutlinedIcon, 'warning'],
  PDF_RECUSADO: ['PDF recusado', CancelOutlinedIcon, 'error'],
  ASSINATURA_CONFERIDA: ['Conferência de assinatura', VerifiedUserOutlinedIcon, 'success'],
  ASSINATURA_REJEITADA: ['Assinatura rejeitada', CancelOutlinedIcon, 'error'],
  CONFERENCIA_REVOGADA: ['Conferência revogada', UndoOutlinedIcon, 'warning'],
  CONFERENCIAS_INVALIDADAS: ['Conferências arquivadas', UndoOutlinedIcon, 'warning'],
  FINALIZACAO: ['Envio para a diretoria', SendOutlinedIcon, 'info'],
  REENVIO_AJUSTES: ['Reenvio para a diretoria', SendOutlinedIcon, 'info'],
  ENCAMINHAMENTO: ['Encaminhamento para a Presidência', SendOutlinedIcon, 'info'],
  PARECER: ['Parecer administrativo', ArticleOutlinedIcon],
  PARECER_REABERTO: ['Parecer reaberto', UndoOutlinedIcon, 'warning'],
  DEVOLUCAO: ['Devolução para correção', UndoOutlinedIcon, 'warning'],
  DEVOLUCAO_AJUSTES: ['Devolução para ajustes', UndoOutlinedIcon, 'warning'],
  REGULARIZACAO_ADMINISTRATIVA: ['Regularização administrativa', UndoOutlinedIcon, 'warning'],
  ELABORACAO_RECUPERADA: ['Elaboração recuperada', UndoOutlinedIcon, 'warning'],
  REVISAO_DOCUMENTAL: ['Revisão documental', ArticleOutlinedIcon, 'warning'],
  REVISAO_DOCUMENTAL_NECESSARIA: ['Revisão documental necessária', ArticleOutlinedIcon, 'warning'],
  REVISAO: ['Criação de rascunho de revisão', NoteAddOutlinedIcon, 'info'],
  REVISAO_CRIADA: ['Revisão criada', NoteAddOutlinedIcon, 'info'],
  REVISAO_INICIADA: ['Revisão iniciada', NoteAddOutlinedIcon, 'info'],
  REVISAO_PRESERVADA: ['Revisão anterior preservada', ArticleOutlinedIcon],
  SITUACAO_ALTERADA: ['Mudança de situação'],
  AUTORIZACAO: ['Autorização concluída', CheckCircleOutlinedIcon, 'success'],
  CANCELAMENTO: ['Cancelamento da autorização', CancelOutlinedIcon, 'error'],
  ATIVIDADE_CANCELADA: ['Cancelamento da atividade', CancelOutlinedIcon, 'error'],
  ORIGEM_CANCELADA: ['Cancelamento da autorização de origem', CancelOutlinedIcon, 'error'],
};

const funcoes = { CHEFE: 'Chefe de seção', METODOS: 'Métodos Educativos', PRESIDENTE: 'Presidência', ADMIN: 'Administrador' };
const texto = (valor) => typeof valor === 'string' && valor.trim() ? valor : undefined;
const rotuloFuncao = (valor) => Object.hasOwn(funcoes, valor) ? funcoes[valor] : texto(valor);
const rotuloEtapa = (valor) => Object.hasOwn(etapasAutorizacao, valor) ? etapasAutorizacao[valor] : texto(valor);
const situacaoLegada = (valor) => typeof valor === 'string' && Object.hasOwn(situacoesAutorizacao, valor) ? valor : undefined;

function tipoDoEvento(evento) {
  if (evento.tipo === 'PARECER') {
    if (evento.parecer?.decisao === 'DEFERIDA') return ['Deferimento', CheckCircleOutlinedIcon, 'success'];
    if (evento.parecer?.decisao === 'INDEFERIDA') return ['Indeferimento', CancelOutlinedIcon, 'error'];
  }
  if (evento.tipo === 'FINALIZACAO' && (evento.atual === 'AGUARDANDO_ASSINATURAS' || evento.etapaAtual === 'ASSINATURA_METODOS')) {
    return ['Encaminhamento para assinaturas', SendOutlinedIcon, 'info'];
  }
  if (evento.tipo === 'PDF_ANEXADO' && evento.atual?.declaracao?.assinaturaPropria === true) {
    return ['Inclusão de assinatura', EditOutlinedIcon, 'info'];
  }
  return Object.hasOwn(tipos, evento.tipo) ? tipos[evento.tipo] : [texto(evento.tipo) || 'Movimentação registrada'];
}

function HashesDoEvento({ anterior, atual, arquivo }) {
  const hashAnterior = texto(anterior?.sha256);
  const hash = texto(atual?.sha256) ?? texto(arquivo?.sha256);
  if (!hash && !hashAnterior) return null;
  return <Box component="details" sx={{ mt: 0.5 }}>
    <Typography component="summary" variant="caption" color="text.secondary" sx={{ cursor: 'pointer' }}>
      Dados do documento
    </Typography>
    {hashAnterior && <Typography variant="body2">Hash anterior · {hashAnterior}</Typography>}
    {hash && <Typography variant="body2">Hash do documento · {hash}</Typography>}
  </Box>;
}

function apresentarEvento(evento) {
  const [titulo, icone, cor] = tipoDoEvento(evento);
  const anterior = evento.anterior;
  const atual = evento.atual;
  const situacaoAnterior = texto(evento.situacaoAnterior) ?? situacaoLegada(anterior);
  const situacaoAtual = texto(evento.situacaoAtual) ?? situacaoLegada(atual);
  const etapaAnterior = rotuloEtapa(evento.etapaAnterior);
  const etapaAtual = rotuloEtapa(evento.etapaAtual);
  const transicoes = [];
  if (situacaoAnterior && situacaoAtual && situacaoAnterior !== situacaoAtual) {
    transicoes.push({ rotulo: 'Situação', anterior: getInfoBadge(situacaoAnterior, 'autorizacaoAtividade')[0],
      atual: getInfoBadge(situacaoAtual, 'autorizacaoAtividade')[0] });
  }
  const mudouEtapa = etapaAnterior && etapaAtual && etapaAnterior !== etapaAtual;
  if (mudouEtapa) transicoes.push({ rotulo: 'Etapa', anterior: etapaAnterior, atual: etapaAtual });

  const justificativa = texto(evento.justificativa) ?? texto(evento.parecer?.justificativa);
  const motivo = texto(evento.motivo) ?? texto(evento.devolucao?.motivo);
  const observacao = texto(evento.observacao) ?? texto(evento.parecer?.observacao);
  const detalhes = [
    { rotulo: 'Justificativa', texto: justificativa },
    { rotulo: 'Motivo', texto: motivo !== justificativa ? motivo : undefined },
    { rotulo: 'Observação', texto: observacao !== motivo && observacao !== justificativa ? observacao : undefined },
    { rotulo: 'Ajustes realizados', texto: texto(evento.ajustes) },
    { rotulo: 'Observações da atividade', texto: atual?.observacoes !== anterior?.observacoes ? texto(atual?.observacoes) : undefined },
    { rotulo: 'Observações da seção', texto: atual?.observacoesSecao !== anterior?.observacoesSecao ? texto(atual?.observacoesSecao) : undefined },
  ].filter((detalhe) => detalhe.texto);
  const versao = evento.arquivo?.versaoDocumento ?? atual?.versaoDocumento;
  const papel = rotuloFuncao(evento.papel);
  return {
    id: evento.id, dataHora: evento.data, titulo, icone, cor,
    descricao: texto(evento.descricao), responsavel: texto(evento.usuario), funcao: rotuloFuncao(evento.funcao), detalhes, transicoes,
    metadados: [!mudouEtapa && etapaAtual, papel && `Assinatura de ${papel}`, evento.revisao && `Revisão ${evento.revisao}`,
      versao && `PDF versão ${versao}`].filter(Boolean).join(' · '),
    complemento: <HashesDoEvento anterior={anterior} atual={atual} arquivo={evento.arquivo} />,
  };
}

export default function AutorizacaoHistorico({ doc }) {
  const [registros, setRegistros] = useState([]);
  const [carregando, setCarregando] = useState(Boolean(doc));
  const [erro, setErro] = useState('');
  const [tentativa, repetir] = useState(0);
  const eventos = useMemo(() => registros.map(apresentarEvento), [registros]);
  useEffect(() => {
    if (!doc) return undefined;
    const controller = new AbortController();
    setCarregando(true);
    setErro('');
    axios.get(`${API}/${doc.id}/historico`, { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) setRegistros(data); })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRegistros([]);
        setErro(apiError(error, 'Não foi possível consultar o histórico.'));
      })
      .finally(() => { if (!controller.signal.aborted) setCarregando(false); });
    return () => controller.abort();
  }, [doc, tentativa]);

  if (erro) return <Alert severity="error" action={<Button color="inherit" sx={{ minHeight: 40 }}
    onClick={() => repetir((atual) => atual + 1)}>Tentar novamente</Button>}>{erro}</Alert>;
  return <ThreeTonTimeline eventos={eventos} rotulo="Histórico da autorização" carregando={carregando}
    mensagemVazia={doc ? 'Nenhuma movimentação registrada.' : 'O histórico começa quando o rascunho é salvo.'}
    destacarRecente datasRelativas rolagem />;
}
