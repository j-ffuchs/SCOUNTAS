import React from 'react';
import { Box, Button, Stack, Tooltip, Typography } from '@mui/material';
import CheckCircleOutline from '@mui/icons-material/CheckCircleOutlined';
import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import RadioButtonUnchecked from '@mui/icons-material/RadioButtonUnchecked';
import RemoveCircleOutline from '@mui/icons-material/RemoveCircleOutlineOutlined';
import SendOutlined from '@mui/icons-material/SendOutlined';
import { etapasAutorizacao, ROTULO_ENVIO_DIRETORIA } from './autorizacaoUi';

const marcadores = {
  concluida: { Icon: CheckCircleOutline, cor: 'success.main', titulo: 'Concluída' },
  atual: { Icon: RadioButtonUnchecked, cor: 'primary.main', titulo: 'Etapa atual' },
  pendente: { Icon: RadioButtonUnchecked, cor: 'text.secondary', titulo: 'Pendente' },
  inconsistente: { Icon: ErrorOutline, cor: 'error.main', titulo: 'Requer atenção' },
  naoAplicavel: { Icon: RemoveCircleOutline, cor: 'text.disabled', titulo: 'Não aplicável' },
};

const etapasIniciais = Object.entries(etapasAutorizacao).slice(0, 5).map(([codigo, titulo], i) => ({
  codigo, titulo, area: i === 0 ? 'dados' : 'documentos', estado: i === 0 ? 'atual' : 'pendente',
}));

export function ProgressoAutorizacao({ workflow, navegar }) {
  return <Box component="nav" aria-label="Etapas da autorização" sx={{
    alignSelf: 'start', border: 1, borderColor: 'divider', borderRadius: 1, p: 1,
    maxHeight: { lg: '100%' }, overflowY: { lg: 'auto' },
  }}>
    <Box component="ol" sx={{
      display: 'grid', gridTemplateColumns: { sm: 'repeat(2, minmax(0, 1fr))', md: 'minmax(0, 1fr)' },
      p: 0, m: 0, gap: 0.5, listStyle: 'none',
    }}>
      {(workflow?.etapas || etapasIniciais).map(({ codigo, titulo, area, estado }) => {
        const { Icon, cor, titulo: rotulo } = marcadores[estado];
        return <li key={codigo}>
          <Tooltip title={rotulo}>
            <Button fullWidth size="small" startIcon={<Icon fontSize="small" />}
              aria-label={`${titulo} — ${rotulo}`} aria-current={estado === 'atual' ? 'step' : undefined}
              onClick={() => navegar(area)} sx={{
                color: cor, justifyContent: 'flex-start', textAlign: 'left', lineHeight: 1.25,
                height: '100%', bgcolor: estado === 'atual' ? 'action.selected' : undefined,
              }}>
              {titulo}
            </Button>
          </Tooltip>
        </li>;
      })}
    </Box>
  </Box>;
}

const rotulos = {
  salvar: 'Salvar rascunho', emitir: 'Emitir PDF padrão', anexar: 'Anexar PDF assinado',
  conferir: 'Abrir conferência', finalizar: ROTULO_ENVIO_DIRETORIA, parecer: 'Registrar parecer',
  'preparar-assinatura': 'Baixar PDF para assinar', encaminhar: 'Concluir e Encaminhar ao Diretor Presidente',
  autorizar: 'Concluir e Autorizar Atividade', regularizar: 'Revisar tramitação anterior',
  devolver: 'Devolver para correção', revisar: 'Emitir nova revisão', editar: 'Abrir formulário',
};

export function ProximoPasso({ workflow, sujo, ocupado, podeSalvar, salvo, ajustando, agir, navegar }) {
  const proxima = sujo || !salvo ? {
    codigo: podeSalvar ? 'salvar' : 'editar',
    titulo: sujo ? ajustando ? 'Salve os ajustes realizados' : 'Salve as alterações do rascunho' : 'Preencha os dados e salve o rascunho',
    descricao: podeSalvar ? undefined : 'Selecione a seção e o chefe responsável para salvar.',
    disponivel: true, area: 'dados',
  } : workflow?.proximaAcao;
  if (!proxima) return null;
  const { codigo, titulo, descricao, responsavel, disponivel, area } = proxima;
  return <Box component="section" aria-label="Próximo passo" sx={{
    border: 1, borderColor: 'divider', borderRadius: 1, px: 1.25, py: 0.75, mb: 1,
  }}>
    <Stack direction={{ xs: 'column', sm: 'row' }} sx={{
      gap: 0.5, alignItems: { sm: 'center' }, justifyContent: 'space-between', flexWrap: { sm: 'wrap' },
    }}>
      <Box aria-live="polite" sx={{ minWidth: 0, maxWidth: '100%' }}>
        <Stack direction="row" sx={{ alignItems: 'baseline', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.25 }}>
          <Typography variant="overline" sx={{ lineHeight: 1.3, color: 'text.secondary' }}>Próximo passo</Typography>
          <Typography variant="subtitle2">{titulo}</Typography>
          {responsavel && <Typography variant="caption" color="text.secondary">
            Responsável pela ação · {responsavel}
          </Typography>}
        </Stack>
        {descricao && <Typography variant="body2">{descricao}</Typography>}
      </Box>
      {disponivel && <Button variant="contained" size="small" disabled={ocupado} sx={{ flexShrink: 0, alignSelf: { xs: 'start', sm: 'center' } }}
        startIcon={codigo === 'finalizar' ? <SendOutlined /> : undefined}
        onClick={() => rotulos[codigo] && codigo !== 'editar' ? agir(codigo) : navegar(area, true)}>
        {ajustando && codigo === 'salvar' ? 'Salvar ajustes' : workflow?.sequencial && ['emitir', 'anexar', 'conferir', 'finalizar'].includes(codigo)
          ? titulo : rotulos[codigo] || 'Abrir pendência'}
      </Button>}
    </Stack>
    {workflow?.pendencias?.length > 0 && <Box component="details" sx={{ mt: 0.25 }}>
      <Typography component="summary" variant="caption" sx={{ cursor: 'pointer', color: 'primary.main' }}>
        Checklist de pendências
      </Typography>
      <Box component="ul" sx={{ m: 0, pl: 2 }}>
        {workflow.pendencias.map((item) => <li key={`${item.codigo}-${item.descricao}`}>
          <Button size="small" onClick={() => navegar(item.area, true)}>{item.descricao}</Button>
        </li>)}
      </Box>
    </Box>}
  </Box>;
}
