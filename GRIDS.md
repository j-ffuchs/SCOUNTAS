# Grades e tabelas

Os padrões de filtros adicionais e de ordem da barra estão em [UI_GUIDELINES.md](UI_GUIDELINES.md#barra-do-3tondatagrid).

Toda grade ou tabela interativa do ScountaS usa o componente `3TonDataGrid`.

O código fica em `frontend/src/shared/components/3TonDataGrid`. A entrada é `ThreeTonDataGrid` e, quando a tela precisa de pesquisa, `ThreeTonDataGridWithSearch`.

Ao criar uma nova listagem:

- use `ThreeTonDataGridWithSearch` com `gridId`, `rows`, `columns`, `getRowId` e `ariaLabel`;
- colunas editáveis usam `accessor` com o nome do campo, `editable: true` e `editMode="cell"`;
- a alteração da célula chega em `onEditCommit` e a tela atualiza as linhas.

Apresente advertências de registros individuais na própria linha da grade, com um ícone e detalhes acessíveis por foco e mouse. Reserve os alertas globais para mensagens que afetam o documento ou a operação inteira.

## Barra de ferramentas

Coloque as ações da listagem na barra de ferramentas da própria `3TonDataGrid`, inclusive nas grades de abas. Use `onAdd`, `onEdit` e `onDelete` para as ações padrão de cadastro. Use `toolbarStart` para ações específicas da listagem, como **Nova solicitação**, e `rowActions` com `placement: 'toolbar'` para ações que dependem da linha ativa ou das permissões de cada registro. Confirmações e ações sobre o documento inteiro ficam no rodapé do formulário ou diálogo.

Quando a área de filtros ocupar espaço demais na listagem, agrupe os campos em um diálogo e use `GridFilterActions` no slot `toolbar`. Abra o diálogo com os filtros aplicados e confirme as mudanças com **Aplicar**. **Limpar filtros da lista** retorna os campos desse diálogo aos valores iniciais.

Em painéis compactos de formulário, use `compactLayout` para reduzir o espaço da barra de ferramentas e do estado vazio. As ações com ícone usam tooltips e rótulos acessíveis. Mantenha os dados secundários acessíveis nos detalhes da linha quando as colunas forem reduzidas.

## Largura nas telas de consulta

Use o contêiner fluido descrito em [LAYOUT.md](LAYOUT.md). A grade observa a largura interna disponível e redistribui as colunas automáticas entre o mínimo do cabeçalho e a largura medida pelo conteúdo. Larguras fixas e personalizadas têm prioridade. O ajuste responsivo é visual e não grava preferências. Quando a soma das larguras necessárias excede o espaço, a rolagem horizontal fica na região das colunas, com pesquisa, ferramentas e paginação alinhadas ao contêiner. Em larguras menores, o rodapé pode mover a paginação para uma nova linha.

## Altura nas telas de consulta

Nas listagens de tela inteira, use `PageShell` com `fillHeight` e passe `fillHeight` também à grade. Títulos, filtros, avisos e botões ocupam sua altura natural. A grade preenche o restante, com rolagem nas linhas e a paginação fora dessa área rolável.

Em diálogos de tela inteira, use `fillHeight` em cada grade de aba e propague a altura disponível pelos painéis com Flexbox em coluna. Quando os controles excederem o espaço disponível, permita a rolagem da área de conteúdo para alcançar a grade e as ações. Diálogos compactos podem reservar uma altura própria para a grade.

Use [alertas expansíveis](LAYOUT.md#alertas-e-informações-complementares) para detalhes informativos extensos acima das grades. Quando houver um painel lateral, deixe as abas e as grades preencherem a largura restante e empilhe o painel em larguras menores.

## Preferências por usuário

Use um `gridId` único na aplicação, com até 80 caracteres ASCII, começando por letra ou número. Use letras, números, hífens e sublinhados no restante do ID. Para grades de detalhes, use o tipo da tela e da seção. O identificador permanece o mesmo ao trocar o registro, a página ou os filtros de negócio. Use IDs estáveis também nas colunas. O `stateVersion` começa em 1 e só precisa subir quando a estrutura fica incompatível. Inclusões, remoções e mudanças de título de colunas preservam a versão.

Densidade, quebra de linha, sumários e configuração de colunas são preferências de layout. Ordenação, agrupamento, filtros da grade e tamanho de página são preferências de consulta. Grids sem ID ou com `persistPreferences={false}` funcionam sem persistência. Filtros obrigatórios, filtros de colunas marcadas como sensíveis e termos que a tela encaminha como pesquisa de negócio ficam fora das preferências.

O PostgreSQL guarda uma linha por usuário e grade na tabela `USUARIO_PREFERENCIA_GRID`, criada na inicialização do Sequelize. `GET /api/grid-preferences/:gridId` devolve a revisão, versão, layout e consulta. `PUT /api/grid-preferences/:gridId` recebe a revisão lida e os dois documentos. Uma seção nula restaura o padrão da declaração. Uma gravação desatualizada recebe HTTP 409. A grade mantém a edição local e oferece carregar a versão salva mediante confirmação.

O cache do navegador identifica o usuário, a grade e a versão. Ele mantém a apresentação e opções estruturais de consulta. Valores de filtros e termos de pesquisa da grade são recuperados da API. As mudanças atualizam o cache ao serem aplicadas e são sincronizadas após 1 segundo de inatividade. A saída da tela antecipa uma gravação pendente. Uma leitura conferida nos últimos 5 segundos pode ser reaproveitada durante a navegação.

Um futuro padrão administrativo pode fornecer o estado inicial entre a declaração da tela e as preferências individuais. As duas seções JSON permitem validar importação e duplicação de layouts. Vários layouts nomeados exigiriam identificar o perfil escolhido, e uma densidade global poderia servir como valor inicial quando a grade ainda usa o padrão.

O relatório impresso permanece uma tabela simples, porque ele é um documento e não uma grade de trabalho. O cabeçalho desse documento segue `RELATORIOS.md`.
