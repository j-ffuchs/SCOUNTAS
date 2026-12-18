# Layout das telas do SCOUNTAS

Consulte também os padrões de espaçamento, controles e barras de ferramentas em [UI_GUIDELINES.md](UI_GUIDELINES.md).

As telas operacionais, cadastrais e de consulta ocupam toda a largura útil. O layout das rotas autenticadas fica em `AppContent`, em `frontend/src/App.js`. O contêiner do `Outlet` aplica o espaçamento horizontal simétrico usando a escala de 4 px do tema.

- Abaixo de 600 px, cada lateral tem 8 px.
- De 600 px até antes de 900 px, cada lateral tem 12 px.
- A partir de 900 px, cada lateral tem 16 px.

As faixas seguem os breakpoints `sm` e `md` do MUI em pixels CSS. No desktop, o menu expandido reserva sua largura e o conteúdo preenche o restante com Flexbox. Recolher o menu devolve esse espaço. Abaixo de `md`, o menu abre sobre o conteúdo. Redimensionamento e zoom do navegador são tratados pelos mesmos breakpoints.

## Como montar uma tela

- Use `PageShell` como raiz da página. Ele ocupa a largura do contêiner de rotas. Use `spacing` para separar os blocos e deixe o espaçamento lateral externo a cargo do layout global.
- Em linhas flexíveis, permita quebra dos controles quando necessário e aplique `minWidth: 0` aos itens que precisam encolher. Em CSS Grid, use trilhas como `minmax(0, 1fr)` onde o conteúdo não deve definir a largura mínima.
- Para listagens que preenchem a área útil do monitor, use `fillHeight` no `PageShell` e no `3TonDataGrid`. O dashboard usa a rolagem vertical do documento. As demais rotas podem rolar na área de conteúdo abaixo do cabeçalho quando os controles ultrapassarem a altura disponível.
- Quando um formulário compacto, modal ou diálogo precisar de limite próprio, aplique-o diretamente ao componente e documente a finalidade se for uma exceção à largura de uma página inteira.
- Para novas grades, siga [GRIDS.md](GRIDS.md). A pesquisa, a barra de ferramentas e a paginação acompanham a largura da grade. A rolagem horizontal das colunas fica na própria grade.

## Alertas e informações complementares

- Reutilize `CollapsibleAlert` em `frontend/src/shared/components/CollapsibleAlert` para avisos informativos com detalhes extensos. Mostre um resumo de uma linha, a cor e o ícone da severidade e ofereça os detalhes sob demanda. Use o estado inicial retraído ao abrir ou trocar de registro.
- Use o botão de expansão para oferecer foco visível, acionamento por teclado e indicação do estado com `aria-expanded`. Respeite a preferência por movimento reduzido.
- Mantenha instruções e motivos essenciais de bloqueios imediatamente visíveis. Preserve a associação de avisos de registros individuais com suas linhas na grade.
- Agrupe dados de auditoria complementares em uma área discreta. Em telas de trabalho, reserve a largura e a altura restantes para as grades e deixe a rolagem do conteúdo como alternativa quando a janela for pequena demais para exibir os controles.

## Campos de filtro

- Use `FilterContainer`, `FilterSelect` e `FilterTextField` de `shared/components/filters` em páginas, modais e popovers. Use `FilterDateField` de `components/ui/DateField` para datas nativas e `FilterTextField` no `renderInput` de um `Autocomplete` com `size="small"`.
- A área contornada mede 40 px, com raio de 10 px, fonte de 0,875 rem e borda de 1 px. O foco usa borda de 2 px dentro da mesma altura. Os campos recebem as cores do tema ativo, inclusive quando desabilitados ou somente para leitura. Mantenha o texto de ajuda abaixo do campo.
- Informe um `label` curto. Use a opção vazia com um rótulo como “Todos” ou “Todas” quando ela representar ausência de restrição. Reserve o `placeholder` para exemplos de preenchimento. Para ramo e seção por vínculo, reutilize `BranchSectionSelect` com o escopo de acesso vigente.
- Ajuste a largura com `flex` ou com as colunas de um layout responsivo. Use `FilterContainer` para alinhar o topo dos campos, inclusive na presença de texto de ajuda, e permitir quebra de linha. Use `size="small"` nos botões de ação da mesma linha e `FilterToggleGroup` para filtros por botões alternáveis.
- Evite ajustes locais de altura, tipografia, espaçamento interno, borda e foco. Mantenha a área dos filtros compacta com `PageShell` usando `spacing={3}` nas listagens de altura integral. Preserve a rolagem da grade e deixe a barra de pesquisa por tags crescer conforme as tags precisarem de mais espaço.

```jsx
import { Autocomplete, Button, MenuItem } from '@mui/material';
import { FilterContainer, FilterSelect, FilterTextField } from 'shared/components/filters';
import { FilterDateField } from '../ui/DateField';

<FilterContainer>
  <FilterSelect label="Situação" value={situacao} onChange={(event) => setSituacao(event.target.value)}
    sx={{ flex: '1 1 160px' }}>
    <MenuItem value="">Todas</MenuItem>
    <MenuItem value="ABERTA">Aberta</MenuItem>
  </FilterSelect>
  <FilterDateField label="Data inicial" value={data} onChange={(event) => setData(event.target.value)}
    sx={{ flex: '1 1 165px' }} />
  <FilterTextField label="Nome" value={nome} onChange={(event) => setNome(event.target.value)}
    sx={{ flex: '1 1 220px' }} />
  <Button size="small" onClick={limpar}>Limpar filtros</Button>
</FilterContainer>

<Autocomplete
  size="small"
  options={nomes}
  value={associado}
  onChange={(_, valor) => setAssociado(valor)}
  renderInput={(params) => <FilterTextField {...params} label="Associado" />}
/>
```
