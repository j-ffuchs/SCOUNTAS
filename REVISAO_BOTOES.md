# Revisão dos botões e das barras de ações

## Inconsistências encontradas

- Formulários e diálogos exibiam saídas antes das ações principais, em grupos separados ou apenas no X do título. Algumas telas invertiam a ordem apenas no CSS para celular, gerando uma sequência de TAB diferente da ordem visual.
- Diálogos de confirmação tinham duas implementações. A cor de confirmação era sempre vermelha, inclusive ao aplicar uma operação positiva. Alguns cancelamentos de negócio apareciam com o mesmo rótulo do abandono de edição.
- AAE, prestações e solicitações de recursos mantinham verificações próprias de navegação. Outros editores protegiam só o fechamento local ou descartavam alterações silenciosamente.
- Estados de processamento, espaçamento, ícones e motivos de indisponibilidade variavam entre formulários.

## Alterações

- `ThreeTonButton` aplica a semântica e os tokens do tema. `ThreeTonActionBar` ordena as saídas no DOM, alinha as ações à direita, quebra linhas e admite informações à esquerda. A barra usa o layout flexível dos diálogos e oferece `sticky` para páginas com rolagem.
- `ConfirmDialog` é compartilhado entre grades e `ConfirmProvider`. A opção segura recebe o foco inicial. A confirmação de rascunho cobre o menu, o histórico, o recarregamento, a saída da conta e o fechamento de editores registrados.
- Os botões assíncronos bloqueiam repetições. Formulários com submissão nativa usam o mesmo bloqueio no handler. As mensagens de erro continuam nos fluxos de origem e permitem nova tentativa.
- A revisão de integridade no servidor encontrou chaves de idempotência para lançamentos, movimentações e documentos de caixa, além de transações, bloqueios e controle de versão nas operações de AAE e de prestação de contas. Os contratos de API, as permissões e as etapas de negócio foram preservados. Referências em [créditos](backend/services/idempotenciaCredito.js), [caixas](backend/services/caixaService.js), [AAE](backend/services/autorizacaoAtividadeService.js) e [prestações](backend/services/prestacaoContasService.js).

## Telas e arquivos

Os caminhos abaixo são relativos à raiz do projeto. As telas de ramos, seções, associados, responsáveis, eventos e atividades recebem o padrão pelo `Dialog` compartilhado e por `CadastroPages.js`. As consultas de histórico de associado também usam esse diálogo.

| Área | Arquivos em `frontend/src` |
| --- | --- |
| Infraestrutura | `App.js`, `theme/theme.js`, `theme/actionTokens.ts`, `components/Dialog.js`, `components/ui/ConfirmProvider.js`, `components/ui/unsavedChanges.js`, `components/ui/AnexoPreviewModal.js`, `shared/components/ThreeTonButton.tsx`, `shared/components/ThreeTonActionBar.tsx`, `shared/components/ConfirmDialog/index.tsx`. A implementação antiga `components/ui/ConfirmDialog.js` foi removida. |
| Cadastros, usuários, crédito, configurações e dashboard | `components/cadastros/AcessoMenusPage.js`, `BaixaPage.js`, `CadastroPages.js`, `DashboardPage.js`, `LancamentoLotePage.js`, `LancamentoPage.js`, `ParametroPage.js`, `SolicitacaoPage.js`, `UsuariosPage.js`. |
| Conta e ferramenta de importação | `components/auth/ChangePasswordPage.js`, `components/auth/LoginPage.js`, `components/ferramentas/ImportacaoPaxtuPage.js`. |
| Autorizações de Atividades Externas | `components/autorizacoes/AutorizacaoDocumentos.js`, `AutorizacaoEditor.js`, `AutorizacaoPessoas.js`, `AutorizacaoSecoes.js`, `AutorizacoesPage.js`, `ConfiguracaoAutorizacoes.js`. |
| Caixas, solicitações, transferências, relatórios e prestações de eventos | `components/caixas/CaixaDocumentoForm.js`, `CaixaDocumentosPage.js`, `CaixaIndicadores.js`, `CaixaRelatorios.js`, `CaixasPages.js`, `EventoContasAcao.js`, `EventoContasCampos.js`, `EventoContasPage.js`, `ParcelasSolicitacao.js`, `SolicitacaoRecursosForm.js`. |
| Prestações de atividades, participantes, anexos e rateios | `components/prestacao/PrestacaoAnexos.js`, `PrestacaoCategorias.js`, `PrestacaoContasPage.js`, `PrestacaoDocumento.js`, `PrestacaoItens.js`, `PrestacaoOperacao.js`, `PrestacaoParticipantes.js`, `PrestacaoRateio.js`. |
| Diálogos da grade e pesquisa por tags | `components/TagSearchPanel/HelpModal.jsx`, `shared/components/3TonDataGrid/3TonDataGrid.tsx` e, na subpasta `components`, `GridAdditionalFilterActions.tsx`, `GridExportDialog.tsx`, `GridGroupingDialog.tsx`, `GridHelpDialog.tsx`, `GridSummaryDialog.tsx`, `GridTextPreviewDialog.tsx`. |
| Testes | `shared/components/ThreeTonActionBar.test.js`, `shared/components/3TonDataGrid/gridActions.test.js`, `shared/components/3TonDataGrid/gridPreferences.test.js`, `components/autorizacoes/AutorizacaoEditor.test.js`, `components/cadastros/AcoesDocumentosCredito.test.js`, `components/cadastros/AtividadeForm.test.js`, `components/caixas/CaixaDocumentoForm.test.js`, `components/prestacao/PrestacaoDocumento.test.js`, `components/prestacao/PrestacaoParticipantes.test.js`. |

A documentação de implementação fica em [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md), [UI_GUIDELINES.md](UI_GUIDELINES.md) e [AGENTS.md](AGENTS.md).

## Exceções e decisões

- A toolbar do `3TonDataGrid` e os controles internos de grades, cartões, abas e filtros imediatos mantêm seu contexto e sua ordem. Os diálogos abertos pela grade adotaram o rodapé compartilhado.
- O X do título nos diálogos legados continua disponível como atalho e chama a mesma verificação da saída no rodapé. Nas páginas com rolagem, a aderência do rodapé começa em `sm`. Nos diálogos, a rolagem fica no conteúdo.
- **Ctrl+S** depende de habilitação explícita em uma gravação permitida. **Esc** é tratado pelo diálogo ativo. As telas sem edição persistente dispensam a confirmação de rascunho. O primeiro acesso protege o descarte da senha pelo botão de cancelamento, enquanto a navegação autenticada usa o provedor da rota.
- A confirmação de saída mantém **Descartar alterações** e **Continuar editando**. As gravações que exigem revisão, aprovação ou assinatura continuam por suas ações próprias.

## Verificação

| Verificação | Resultado |
| --- | --- |
| Frontend | 155 testes aprovados em 27 suítes, incluindo os fluxos de AAE, crédito, caixa, prestação de contas e preferências da grade. |
| Navegador | Edge, com API simulada. Conferidos Ramos em 1280 × 820 no tema claro e 360 × 450 no tema escuro, posição e altura das ações, Esc, Ctrl+S, erro e nova tentativa, clique duplicado, descarte pelo menu e redirecionamento por falta de permissão. Em Atividades, a rolagem em 360 × 450 manteve a barra visível e separada do conteúdo. |
| TypeScript e build de produção | Concluídos com sucesso. O build emitiu o aviso de tamanho do bundle do Create React App. |
| ESLint | Sem erros, com 46 avisos de dependências de hooks e de parênteses em expressões. |
| Backend, testes focados em AAE | 23 aprovados e um ignorado por depender de um certificado sintético configurado via `AAE_OPENSSL`. |
| Backend, suíte completa | A execução de referência, anterior às mudanças, encontrou divergência na expectativa de menus em `acessoMenus.test.js` e a coluna `CAT_DIRIGENTE` ausente nos testes de importação PAXTU. Testes de integração de AAE e dos fluxos financeiros ficaram condicionados a bancos PostgreSQL de teste isolados. |
