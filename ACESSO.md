# Controle de acesso do ScountaS

## Identidade e autorização

O login usa a inscrição UEB do associado ou o login reservado `ADMIN`, valida a senha e cria uma sessão por cookie. Em cada requisição protegida, a API valida a sessão, carrega a conta ativa em `USUARIO` e, para associados, confere a inscrição, o vínculo, a situação e a categoria cadastrada. O perfil `USU_PERFIL = 'ADMIN'` dá acesso a todos os menus e passa pelos controles de autorização. As validações da operação continuam aplicáveis.

A categoria cadastrada como **Dirigente** habilita a configuração individual. A API consulta as permissões pelo ID da conta autenticada. Apenas as concessões explícitas habilitam os módulos protegidos. Início, alteração da própria senha e gerenciamento das próprias sessões ficam disponíveis desde o primeiro acesso.

Chefe de Seção, Assistente e Chefe Assistente mantêm as regras anteriores. A configuração individual do associado prevalece sobre a da categoria e, na ausência de configuração aplicável, valem os padrões do catálogo. Beneficiários continuam sem login. As consultas compartilhadas das categorias legadas continuam disponíveis conforme a política anterior.

## Configurar um Dirigente

1. Entre como ADMIN e abra **Segurança → Controle de acesso de usuários**.
2. Selecione **Dirigente** em **Categoria**. A tela passa para a configuração por associado com o filtro correspondente.
3. Busque pelo nome ou pela inscrição. A lista apresenta cada associado uma vez e sinaliza as contas ausentes ou inválidas. Para configurar um Dirigente, deve existir uma conta ativa vinculada à inscrição.
4. Edite os acessos ou use **Conceder todos**. A coluna **Grupo** identifica os módulos e a busca localiza menus. A tela indica alterações pendentes e confirma a gravação.
5. Use **Remover concessões** para voltar aos acessos de Início e da conta pessoal.

O catálogo usa os identificadores estáveis de [menuAcessoService.js](backend/services/menuAcessoService.js). A navegação de [App.js](frontend/src/App.js) mostra um grupo quando pelo menos um de seus itens está disponível. Cada submenu usa sua própria chave. A página de Solicitação de créditos é compartilhada. A concessão por ramo permite consultar a tela e criar pelo fluxo do ramo. Editar ou excluir pela rota individual exige a concessão de Solicitação de créditos.

Controle de Acesso e importação PAXTU são exclusivos do ADMIN. A importação em lote pode alterar categorias e vínculos de acesso. A concessão de Usuários permite que um Dirigente consulte a lista. Apenas o ADMIN redefine senhas de Dirigentes ou do ADMIN e altera a inscrição, categoria ou existência do cadastro de um Dirigente. Um Dirigente com acesso a Associados pode editar os demais dados de equipe e gerenciar o cadastro de Beneficiários. Os limites do dashboard exigem acesso ao Dashboard e às Configurações para Dirigentes.

Consultas auxiliares de formulários usam `opcoes=1` nas rotas de cadastro. Cada consulta exige permissão para o formulário que a usa ou para o cadastro de origem. As opções de associados omitem saldos e dados de responsabilidade. A lista de atividades para Baixas só retorna ID e descrição. O cabeçalho da aplicação consulta apenas nome e numeral do grupo. O Dashboard gerencial e o Histórico têm seus próprios dados consolidados e devem ser concedidos conforme a responsabilidade da pessoa.

## APIs e sessões

Nas autorizações de atividades externas, a chefia pode convidar outras seções a partir de uma autorização de origem que possa elaborar. O seletor usa dados mínimos e filtra jovens ativos da seção escolhida. Cada derivada usa o escopo de sua seção para consulta e edição. A consulta dos indicadores vinculados fica disponível a quem acessa uma autorização do grupo. [Autorizações de atividades externas](AUTORIZACOES_ATIVIDADES_EXTERNAS.md#modelagem-segurança-e-auditoria)

- `GET /api/menus/alvos` retorna categorias e associados, com `usuarioId` para Dirigentes com conta ativa.
- `GET /api/menus/acesso` consulta o alvo. Para um Dirigente, use `escopo=usuario` e `usuarioId`.
- `PUT /api/menus/acesso` substitui as permissões do alvo. Os itens usam `id` e `permitido`.
- `POST /api/menus/acesso/restaurar` restaura a regra anterior para categorias e associados legados e remove as concessões individuais de Dirigentes.
- `GET /api/auth/me` retorna as permissões atuais sem prolongar a sessão. O React consulta ao voltar à janela e a cada 30 segundos enquanto estiver visível. Redireciona para o Início com aviso quando a tela aberta deixa de estar autorizada.
- As demais APIs usam as permissões carregadas no início de cada requisição. A próxima requisição após uma alteração usa a configuração nova.

## Banco e migração

A inicialização do backend aplica a migração aditiva e repetível de [migrate.js](backend/migrate.js). `ACESSO_MENU` recebe `ACM_FK_USUARIO`, com chave estrangeira para `USUARIO` e índice único parcial em usuário e menu para `ACM_ESCOPO = 'USUARIO'`. As linhas existentes de `CATEGORIA` e `ASSOCIADO` são preservadas.

O acesso total anterior dos Dirigentes era derivado da categoria. A migração começa sem concessões individuais e preserva as linhas legadas sem convertê-las. Após atualizar o ambiente, o ADMIN concede os módulos necessários a cada conta. Um Dirigente sem conta aparece no filtro e pode ser configurado após a criação e vinculação da conta.

`AUDITORIA.AUD_DADOS` registra o alvo, a origem da configuração e, por menu alterado, o valor anterior e o novo. O registro existente de auditoria informa o autor e a data. A permissão e a auditoria são confirmadas na mesma transação. A falha de qualquer gravação desfaz a alteração. Os eventos anteriores permanecem disponíveis com os dados que já registravam.

## Evolução

O menu **Autorizações de Atividades Externas** fica em **Atividades** e tem concessão padrão para a chefia de seção. Conceda acesso por conta aos dirigentes e configure os vínculos da Presidência e da Diretoria de Métodos Educativos em **Configurações gerais**. Consulte [permissões e auditoria](AUTORIZACOES_ATIVIDADES_EXTERNAS.md#modelagem-segurança-e-auditoria).

Os menus **Posição dos Caixas** e **Extrato de Movimentações** controlam as consultas do módulo de caixas. A chefia tem escopo da própria seção e o Dirigente precisa da concessão explícita do menu. A implantação de saldo inicial exige ADMIN. Veja [CAIXAS.md](CAIXAS.md).

A chefia pode registrar doações da seção e consultar as próprias solicitações. As concessões **Lançamento de Doações**, **Autorização e Baixa** e **Transferências entre Caixas** habilitam as decisões financeiras do respectivo fluxo para Dirigentes. A API verifica o perfil, a concessão, o documento e o escopo em cada ação. O ADMIN gerencia a segregação de funções do módulo.

Na prestação compartilhada, as seções vinculadas conferem os valores comuns e consultam os saldos e as carteiras do próprio escopo. A chefia ou o representante designado registra a manifestação da sua seção. A aprovação, as baixas de reembolso e o estorno ficam no escopo da revisão financeira. [Prestação de contas de atividades](PRESTACAO_CONTAS.md)

A concessão **Prestação de Contas de Eventos** habilita a conferência financeira para Dirigentes. Chefias com a concessão podem preparar documentos da própria seção e consultar as operações que envolvem seu caixa. O ADMIN pode exigir outro aprovador pela segregação de funções dos caixas.

A política usa IDs de menu iguais no React e na API. Uma tela nova deve registrar a chave em `MENUS`, usar a chave na navegação e em `RequireMenu` e proteger os endpoints de leitura e gravação. Consultas reutilizadas em seletores devem ter escopo e campos próprios.

Uma próxima etapa pode acrescentar permissões distintas de consulta e operação, começando por autorizar, baixar, cancelar e estornar no financeiro. Também é possível acrescentar uma consulta do histórico e da permissão efetiva e usar perfis funcionais ou cópias como ponto de partida para uma configuração individual.

## Arquivos da implementação

- Criações no backend. [services/accessPolicy.js](backend/services/accessPolicy.js) e [test/acessoMenus.test.js](backend/test/acessoMenus.test.js).
- Criações no frontend. [auth/accessPolicy.js](frontend/src/auth/accessPolicy.js), [auth/AuthContext.test.js](frontend/src/auth/AuthContext.test.js), [auth/RequireAuth.test.js](frontend/src/auth/RequireAuth.test.js) e [AcessoMenusPage.test.js](frontend/src/components/cadastros/AcessoMenusPage.test.js).
- Estrutura do backend. [index.js](backend/index.js), [middleware/requireAuth.js](backend/middleware/requireAuth.js), [migrate.js](backend/migrate.js), [models/index.js](backend/models/index.js).
- Rotas alteradas. [authRoutes.js](backend/routes/authRoutes.js), [baixaRoutes.js](backend/routes/baixaRoutes.js), [cadastroRoutes.js](backend/routes/cadastroRoutes.js), [creditoRoutes.js](backend/routes/creditoRoutes.js), [dashboardRoutes.js](backend/routes/dashboardRoutes.js), [menuAcessoRoutes.js](backend/routes/menuAcessoRoutes.js), [notificacaoCreditoRoutes.js](backend/routes/notificacaoCreditoRoutes.js), [usuarioRoutes.js](backend/routes/usuarioRoutes.js).
- Serviços alterados. [atividadeService.js](backend/services/atividadeService.js), [auditService.js](backend/services/auditService.js), [consultaHistoricoAssociado.js](backend/services/consultaHistoricoAssociado.js), [dashboardService.js](backend/services/dashboardService.js), [identityService.js](backend/services/identityService.js), [inicioService.js](backend/services/inicioService.js), [menuAcessoService.js](backend/services/menuAcessoService.js).
- Navegação e sessão. [App.js](frontend/src/App.js), [AuthContext.js](frontend/src/auth/AuthContext.js), [RequireAuth.js](frontend/src/auth/RequireAuth.js), [InicioPage.js](frontend/src/components/Agenda/InicioPage.js), [ResumoInicio.js](frontend/src/components/Agenda/ResumoInicio.js).
- Telas alteradas. [AcessoMenusPage.js](frontend/src/components/cadastros/AcessoMenusPage.js), [BaixaPage.js](frontend/src/components/cadastros/BaixaPage.js), [CadastroPages.js](frontend/src/components/cadastros/CadastroPages.js), [DashboardPage.js](frontend/src/components/cadastros/DashboardPage.js), [HistoricoAssociadoOrigem.js](frontend/src/components/cadastros/HistoricoAssociadoOrigem.js), [LancamentoLotePage.js](frontend/src/components/cadastros/LancamentoLotePage.js), [LancamentoPage.js](frontend/src/components/cadastros/LancamentoPage.js), [SolicitacaoPage.js](frontend/src/components/cadastros/SolicitacaoPage.js), [UsuariosPage.js](frontend/src/components/cadastros/UsuariosPage.js).
- Testes atualizados. [inicio.test.js](backend/test/inicio.test.js), [paxtu.test.js](backend/test/paxtu.test.js), [permissoesCadastro.test.js](backend/test/permissoesCadastro.test.js), [AtividadeForm.test.js](frontend/src/components/cadastros/AtividadeForm.test.js), [DashboardPage.test.js](frontend/src/components/cadastros/DashboardPage.test.js), [HistoricoAssociadoPage.test.js](frontend/src/components/cadastros/HistoricoAssociadoPage.test.js).
