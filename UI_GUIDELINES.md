# Padrões de interface do SCOUNTAS

Seguir estas diretrizes em toda nova tela, formulário, diálogo e aba. O [LAYOUT.md](LAYOUT.md) descreve a área útil das rotas e o [GRIDS.md](GRIDS.md) documenta os demais recursos da grade.

## Espaçamento e controles

- Usar a escala de 4 px do tema MUI. Reservar `columnGap: 4` para campos lado a lado, `rowGap: 3` a `4` entre linhas e `gap: 2` para botões da mesma barra. Em formulários, usar `Stack` com `useFlexGap` ou `FilterContainer` para campos de consulta.
- Separar títulos e seus conteúdos por 12 a 16 px e blocos independentes por 16 a 24 px. Usar 16 px como referência para o padding interno de formulários, diálogos e cartões. Nas listagens compactas, manter a barra da grade, a pesquisa e os controles próximos.
- Usar `PageShell` como raiz das rotas. Usar `fillHeight` quando a grade preencher a altura disponível. Permitir que os controles quebrem linha e usar `minWidth: 0` em itens flexíveis. Dentro de grades e diálogos, reservar a rolagem para a área de conteúdo.
- Usar `FilterSelect`, `FilterTextField` e `FilterDateField` para consultas. A área contornada mede 40 px e o rótulo permanece visível, inclusive na opção vazia. Agrupar datas do mesmo período e manter o texto de ajuda abaixo do campo. Usar 40 px como altura mínima dos campos contornados compactos e dos botões compactos. Os botões de tamanho padrão têm altura mínima de 44 px.
- Reutilizar os estados do MUI e as cores dos temas claro e escuro. Usar ícones de 20 px e tooltip para ações apenas com ícone. Durante uma operação, manter a ação visível e indicar o processamento.

## Rodapés de formulários e diálogos

Usar `ThreeTonActionBar` e `ThreeTonButton` conforme o [Design System](DESIGN_SYSTEM.md). A barra alinha as ações à direita e coloca a saída por último na ordem visual e de foco. Escolher **Fechar** para consultas, **Voltar** para a origem e **Cancelar** para abandonar uma edição. Aprovar, autorizar e confirmar usam a cor de sucesso. Excluir, rejeitar, estornar e cancelar registros usam a cor de perigo.

Em diálogos extensos, reservar a rolagem para `DialogContent`. Em páginas com rolagem, usar `sticky` quando a barra puder permanecer visível sem reduzir a área útil em telas pequenas.

## Barra do 3TonDataGrid

A ordem preferencial é **Filtros → Limpar filtros → Incluir → Alterar → Excluir → Consultar → ações específicas → relatórios → exportação → configurações**. Usar `onAdd`, `onEdit`, `onDelete` e `rowActions` conforme as permissões da tela. Para ações de registro personalizadas, informar `kind` como `edit`, `delete`, `view` ou `report` quando aplicável. O grid ordena as ações classificadas na barra e mantém o catálogo do menu contextual. Usar `toolbarStart` para uma inclusão contextual e `toolbar` para outras ações da funcionalidade.

Fornecer `additionalFilters` quando a lista tiver critérios próprios da funcionalidade. A grade mostra primeiro **Filtros**, com o ícone `Tune` da tela de Autorizações de Atividades Externas. Quando há critérios ativos, o botão fica contornado e mostra a contagem. O ícone **Limpar filtros** aparece logo ao lado, com tooltip e nome acessível.

Calcular `activeCount` pelos critérios efetivamente aplicados. Uma faixa com início ou fim conta como um período. Valores como “Todos”, o recorte inicial e os vínculos fixos ficam fora da contagem. Em formulários com **Aplicar**, considerar os valores aplicados, enquanto o usuário edita um rascunho no diálogo.

No callback `onClear`, restaurar os critérios opcionais ao estado inicial. A grid volta à primeira página e a tela atualiza os registros pelo mesmo estado que alimenta sua consulta local ou remota. Em uma paginação externa à grade, reiniciar também o estado externo em `onClear`. Quando um recorte é compartilhado entre várias grades locais, usar `clientPageResetKey` com uma chave estável derivada dos critérios aplicados.

O escopo obrigatório sempre vem do perfil, do vínculo ou do contexto da operação. Manter a seção vinculada, preservar seletores de contexto como o evento do lançamento e reaproveitar os controles de escopo existentes. O backend continua autorizando os registros retornados.

O **TagSearchPanel** mantém suas tags e seu controle de limpeza. Os filtros de coluna também mantêm controles próprios. A ação da barra limpa exclusivamente os critérios adicionais.

### Exemplo com aplicação imediata

```jsx
import { MenuItem } from '@mui/material';
import { ThreeTonDataGridWithSearch } from 'shared/components/3TonDataGrid';
import { FilterContainer, FilterSelect } from 'shared/components/filters';

<ThreeTonDataGridWithSearch
  gridId="cadastro-lista"
  rows={linhasVisiveis}
  columns={colunas}
  getRowId={(row) => row.id}
  additionalFilters={{
    activeCount: Number(Boolean(situacao)),
    onClear: () => setSituacao(''),
    dialog: {
      title: 'Filtros do cadastro',
      content: (
        <FilterContainer>
          <FilterSelect label="Situação" value={situacao}
            onChange={(event) => setSituacao(event.target.value)}>
            <MenuItem value="">Todas</MenuItem>
            <MenuItem value="ATIVA">Ativa</MenuItem>
          </FilterSelect>
        </FilterContainer>
      ),
    },
  }}
/>
```

### Exemplo com diálogo controlado pela tela

```jsx
const filtrosId = useId();

<ThreeTonDataGrid
  {...grade}
  additionalFilters={{
    activeCount,
    open: filtrosAbertos,
    dialogId: filtrosId,
    onOpen: () => setFiltrosAbertos(true),
    onClear: restaurarCriteriosOpcionais,
  }}
/>;
```

No diálogo controlado, usar `filtrosId` no elemento com papel de diálogo, por exemplo em `slotProps.paper.id`. Associar o título por `aria-labelledby` e aplicar a consulta somente quando o usuário confirmar.
