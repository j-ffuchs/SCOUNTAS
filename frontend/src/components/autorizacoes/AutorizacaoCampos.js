import React, { useMemo } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button, Stack, TextField,
} from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import CollapsibleAlert from 'shared/components/CollapsibleAlert';
import { Seletor } from '../prestacao/PrestacaoCampos';
import DateField from '../ui/DateField';
import MunicipioSelect from '../ui/MunicipioSelect';
import { devolvidaParaAjustes, sugerirHorario } from './autorizacaoUi';
import LocalAtividadeSelect from './LocalAtividadeSelect';

const ladoALado = {
  display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, columnGap: 1.5, rowGap: 3,
};
const dataEHora = { ...ladoALado, gridTemplateColumns: 'minmax(0, 1fr) minmax(95px, 0.6fr)' };
const rotuloOrganizacao = (secao, ramo, chefe) => [secao, ramo, chefe].filter(Boolean).join(' · ');

export function AlertaObrigatoriedade({ avaliacao }) {
  if (!avaliacao) return null;
  const { motivos, obrigatoria, configuracaoIncompleta, erroGravacao, antecedenciaMinimaDias, dataLimite } = avaliacao;
  if (erroGravacao) return <Alert severity="error">{erroGravacao}</Alert>;
  const prazo = dataLimite?.split('-').reverse().join('/');
  const resumo = obrigatoria === true ? (prazo
    ? `Solicite a autorização até ${prazo}, com ${antecedenciaMinimaDias} dias de antecedência.`
    : motivos[0]?.mensagem)
    : obrigatoria === false ? 'Autorização dispensada. A emissão é opcional.'
      : configuracaoIncompleta ? 'Não foi possível avaliar. Confira a configuração de atividades.' : 'Preencha município, datas e horários para avaliar.';
  return <CollapsibleAlert severity={obrigatoria === true ? 'warning' : 'info'} summary={resumo}>
    {motivos.length > (prazo ? 0 : 1) ? <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
      {motivos.map((item) => <li key={item.codigo}>{item.mensagem}</li>)}
    </Box> : null}
  </CollapsibleAlert>;
}

function Organizacao({ form, doc, opcoes, editavel, alterar, secaoFixa }) {
  const { secaoId, chefeId, assistentes } = form;
  const label = 'Seção, ramo e chefe responsável';
  const secao = opcoes.secoes.find((s) => s.id === secaoId);
  const chefe = opcoes.chefes.find((p) => p.id === chefeId && p.secaoId === secaoId);
  const secaoSalva = doc?.secaoId === secaoId ? doc : null;
  const chefeSalvo = secaoSalva?.chefeId === chefeId ? secaoSalva?.chefe : null;
  const resumo = editavel
    ? rotuloOrganizacao(secao?.nome || secaoSalva?.secao, secao?.ramo || secaoSalva?.ramo, chefe?.nome || chefeSalvo)
    : rotuloOrganizacao(doc?.secao || secao?.nome, doc?.ramo || secao?.ramo, doc?.chefe || chefe?.nome);
  const atual = useMemo(() => resumo ? { id: chefeId, secaoId, rotulo: resumo } : null, [chefeId, secaoId, resumo]);

  if (!editavel || !opcoes.gestao) {
    return <TextField fullWidth size="small" label={label} value={resumo} slotProps={{ input: { readOnly: true } }} />;
  }

  const vinculos = opcoes.chefes.filter((p) => !secaoFixa || p.secaoId === secaoId)
    .map((p) => ({ id: p.id, secaoId: p.secaoId, rotulo: rotuloOrganizacao(p.secao, p.ramo, p.nome) }));
  return <Autocomplete fullWidth size="small" options={vinculos} value={atual}
    getOptionLabel={(item) => item.rotulo} getOptionKey={(item) => item.id}
    isOptionEqualToValue={(a, b) => a.id === b.id && a.secaoId === b.secaoId}
    onChange={(_, item) => {
      const novaSecaoId = item?.secaoId ?? null;
      const novoChefeId = item?.id ?? null;
      if (novaSecaoId !== secaoId) {
        alterar({ secaoId: novaSecaoId, chefeId: novoChefeId, secoes: [], participantes: [], assistentes: [], atividadeId: null });
      } else {
        alterar({ chefeId: novoChefeId, assistentes: assistentes.filter((id) => id !== novoChefeId) });
      }
    }}
    renderInput={(props) => <TextField {...props} label={label} />} />;
}

export default function AutorizacaoCampos({ form, doc, opcoes, editavel, alterar, importar, avaliacao, ocupado }) {
  const editaAtividade = editavel && !doc?.origemId;
  const ajustando = devolvidaParaAjustes(doc);
  const secaoFixa = Boolean(doc?.origemId || doc?.grupo?.vinculadas.some((a) => a.tipo === 'DERIVADA'));
  const atividade = opcoes.atividades.find((a) => a.id === form.atividadeId);
  const sugestao = sugerirHorario(form);
  const texto = (campo, label, { especifico = false, ...props } = {}) => <TextField fullWidth size="small" label={label}
    value={form[campo] ?? ''} onChange={(e) => alterar({ [campo]: e.target.value })}
    slotProps={{ input: { readOnly: !(especifico ? editavel : editaAtividade) } }} {...props} />;
  const dataHora = (campoData, campoHora, sufixo) => <Box sx={dataEHora}>
    <DateField label={`Data ${sufixo}`} size="small" value={form[campoData]} disabled={!editaAtividade}
      onChange={(e) => alterar({ [campoData]: e.target.value })} />
    <TextField size="small" label={`Hora ${sufixo}`} type="time" value={form[campoHora] ?? ''} disabled={!editaAtividade}
      slotProps={{ inputLabel: { shrink: true } }} onChange={(e) => alterar({ [campoHora]: e.target.value })} />
  </Box>;

  return <Stack spacing={3}>
    <AlertaObrigatoriedade avaliacao={avaliacao} />
    {doc?.divergenciaAtividade && <Alert severity="warning">O cadastro da atividade mudou após a emissão. Confira as diferenças antes de emitir uma revisão.</Alert>}
    {texto('descricao', 'Descrição da atividade')}
    <Organizacao form={form} doc={doc} opcoes={opcoes} editavel={editavel && !ajustando} alterar={alterar} secaoFixa={secaoFixa} />
    {editaAtividade && !secaoFixa && !ajustando ? <Seletor label="Atividade vinculada" options={opcoes.atividades
      .filter((a) => !form.secaoId || a.secaoId === form.secaoId || a.id === form.atividadeId)
      .map((a) => ({ id: a.id, nome: a.descricao, rotulo: `${a.descricao} · ${a.data.split('-').reverse().join('/')}` }))}
      value={form.atividadeId} disabled={ocupado} onChange={importar} />
      : <TextField size="small" label="Atividade vinculada" value={atividade?.descricao || (form.atividadeId ? `Atividade nº ${form.atividadeId}` : '')}
        slotProps={{ input: { readOnly: true } }} />}
    {editaAtividade && secaoFixa && atividade && <Button size="small" disabled={ocupado} onClick={() => importar(form.atividadeId)}>
      Atualizar dados do cadastro da atividade
    </Button>}
    <Box sx={ladoALado}>
      <LocalAtividadeSelect value={form.emSede} disabled={!editaAtividade}
        onChange={(emSede) => alterar(emSede ? { emSede, municipioId: opcoes.sedeId ?? null } : { emSede })} />
      {editaAtividade ? <MunicipioSelect value={form.municipioId} disabled={form.emSede !== false} required={form.emSede === false}
        onChange={(municipioId) => alterar({ municipioId })} />
        : <TextField size="small" label="Município / UF" value={doc?.municipio ? `${doc.municipio.nome}/${doc.municipio.uf}` : ''}
          slotProps={{ input: { readOnly: true } }} />}
    </Box>
    {editavel && form.emSede === true && !form.municipioId && <Alert severity="warning">
      Defina o município sede em Configurações gerais, na aba Atividades e Autorizações.
    </Alert>}
    {texto('local', 'Nome do local')}
    {texto('endereco', 'Endereço completo')}
    {texto('referencia', 'Complemento ou ponto de referência')}
    <Box sx={ladoALado}>
      {dataHora('dataInicio', 'horaInicio', 'inicial')}
      {dataHora('dataFim', 'horaFim', 'final')}
    </Box>
    <TextField size="small" label="Horário descritivo" value={form.horarioDescritivo || ''}
      slotProps={{ input: { readOnly: !editaAtividade } }} onChange={(e) => alterar({ horarioDescritivo: e.target.value, horarioRevisar: false })}
      helperText={form.horarioRevisar ? 'Revise o horário descritivo após a mudança de datas ou horários.' : undefined}
      color={form.horarioRevisar ? 'warning' : undefined} />
    {editaAtividade && form.horarioRevisar && sugestao && <Button size="small" sx={{ alignSelf: 'start' }}
      onClick={() => alterar({ horarioDescritivo: sugestao, horarioRevisar: false })}>Usar horário sugerido</Button>}
    {texto('transporte', 'Transporte', { value: (form.transporte ?? '').replace(/[\r\n]+/g, ' '),
      required: editaAtividade, helperText: editaAtividade && !form.transporte ? 'Obrigatório para emitir o PDF oficial.' : undefined })}
    {(editavel || form.objetivo || form.observacoes || form.emergenciaNome || form.emergenciaTelefone) && <Accordion variant="outlined" disableGutters>
      <AccordionSummary expandIcon={<ExpandMore />}>Informações complementares</AccordionSummary>
      <AccordionDetails>
        <Stack spacing={3}>
          {texto('objetivo', 'Objetivo', { multiline: true })}
          {texto('observacoes', 'Observações', { multiline: true, minRows: 2 })}
          {doc?.origemId && texto('observacoesSecao', 'Observações da seção', { especifico: true, multiline: true, minRows: 2 })}
          <Box sx={ladoALado}>
            {texto('emergenciaNome', 'Contato de emergência', { especifico: true })}
            {texto('emergenciaTelefone', 'Telefone de emergência', { especifico: true })}
          </Box>
        </Stack>
      </AccordionDetails>
    </Accordion>}
  </Stack>;
}
