# Caixas coletivos

## Etapa 1

O Caixa Geral pertence à instalação do Grupo Escoteiro e tem razão e saldo próprios. Cada seção tem seu caixa associado ao cadastro em `SESSAO`. A chefia pode mudar ao longo do tempo. O saldo e o histórico acompanham a seção. Use a inativação para encerrar a participação cadastral de uma seção.

Os créditos individuais continuam na carteira dos associados. O percentual de evento e a utilização de créditos mantêm as regras do módulo existente. Na posição gerencial, o saldo de créditos individuais aparece em um indicador próprio, incluindo os valores ainda reservados. O saldo coletivo equivale ao Caixa Geral mais os caixas das seções. Transferências internas somam zero no consolidado e não representam nova receita.

## Banco e implantação

As migrations em `backend/migrations/` são aditivas. O inicializador as executa depois de preparar as tabelas existentes. `MIGRACAO_CAIXAS` registra as versões aplicadas. Um bloqueio transacional coordena inicializações simultâneas. A primeira migration cria um Caixa Geral e um caixa por seção existente, inclusive inativas, a saldo zero. Uma trigger cria o caixa para cada nova seção na mesma transação da inclusão. A migration `003-caixas-metadados-extrato.sql` acrescenta os metadados de consulta nos bancos anteriores. O extrato usa o horário da operação original para registros sem horário próprio de efetivação ou reserva.

- `CAIXA` identifica o Geral e as seções. O banco garante unicidade do Geral e do caixa de cada seção.
- `CAIXAOPERACAO` agrupa os efeitos de uma ação e guarda usuário, competência, referência, justificativa, observações e, quando aplicável, vínculos a atividade, evento ou prestação. O mesmo documento pode movimentar vários caixas.
- `CAIXAMOVIMENTACAO` guarda entrada ou saída, fato gerador, data/hora de efetivação, valor, saldos anterior e posterior e a referência ao movimento estornado. Os saldos históricos vêm da gravação original.
- `CAIXARESERVA` guarda o valor comprometido. `CAIXARESERVAEVENTO` registra baixas e liberações totais ou parciais, com vínculo à saída financeira quando ocorre baixa.
- `ATIVIDADESECAO` admite vários vínculos por atividade e só uma organizadora. Cada vínculo indica participação financeira, responsável, participantes, convidados e observações. A migração registra a seção já cadastrada como organizadora. Uma trigger mantém o vínculo de referência de novas atividades e das alterações legadas.

## Razão e regras de negócio

Use `backend/services/caixaService.js` para toda escrita financeira. O banco usa `NUMERIC(14,2)`. A API de consulta e os comandos internos trabalham em centavos inteiros. O lançamento administrativo recebe o valor decimal em reais e o converte antes de gravar. Movimentações, operações, reservas e seus eventos são protegidos contra alteração e exclusão física, inclusive pelas funcionalidades de ADMIN. Correções usam operações auditáveis.

O saldo total soma entradas menos saídas efetivadas. As reservas vigentes são o valor original menos baixas e liberações. Disponível é o saldo total menos reservas vigentes. Solicitar reserva consome apenas disponibilidade. Efetivar reserva registra uma saída e reduz a reserva na mesma transação. Liberar devolve disponibilidade. Para lançar uma saída avulsa, o serviço valida o saldo disponível depois de bloquear o caixa.

O comando interno `executar` grava a operação e trava todos os caixas envolvidos em ordem de ID. As rotinas de fluxo passam a mesma transação para as gravações dependentes. A unicidade por usuário, tipo e chave impede duplicação por reenvio. A chave com outros dados devolve conflito. Transferência registra saída e entradas sob a mesma operação. Estorno de grupo exige justificativa e referência, valida a disponibilidade e cria inversos de todo o grupo. Operações que envolvam reservas ou baixas de reservas exigem regularização no fluxo de origem. Ao integrar módulos, autorize explicitamente a ação e confirme o fato financeiro, como o pagamento ou a devolução efetiva, antes de chamar o serviço.

Os fatos geradores ficam em `backend/constants/caixas.js`. A fundação reconhece saldo inicial, ajuste, doação, resultado de evento ou atividade, cobertura de déficit, transferência enviada ou recebida, utilização, devolução e estorno. A implantação do saldo inicial é exclusiva do ADMIN. Cada caixa admite um lançamento inicial, com data, justificativa e comprovante ou referência documental. O consolidado serve à consulta.

## Rateio

`backend/services/rateioService.js` é o motor genérico de rateio. Ele recebe o total em centavos, o critério e destinos com IDs distintos. O motor admite igualdade, participantes, convidados, ambos, associados ativos, receitas, contribuição, pesos personalizados, percentual manual, valor manual e destino exclusivo. Cada funcionalidade disponibiliza apenas os critérios pertinentes ao seu contexto e fornece as bases de cada destino. Os formulários exibem os campos condicionais apenas quando necessários. Percentuais manuais são centésimos de percentual e somam 10.000. Valores manuais somam exatamente o total.

O cálculo usa inteiros exatos. Cada parte recebe a divisão inteira do produto pelo peso total. Os centavos restantes seguem a ordem dos maiores restos, com desempate pelo menor ID. Base proporcional zero gera erro. O resultado devolve destinação, base, percentual e centavos para o documento armazenar e congelar nas próximas etapas. No exemplo de R$ 700,00 para 2 lobinhos da Seonee e 5 da Waigunga, o rateio é R$ 200,00 e R$ 500,00.

## Posição, extrato e permissões

O catálogo de acesso e a navegação têm os menus **Posição dos Caixas** e **Extrato de Movimentações**. A API exige a concessão correspondente. ADMIN consulta todos os caixas e pode implantar saldo inicial. Dirigente com concessão consulta os caixas e o consolidado gerencial. Chefe de Seção recebe as consultas do próprio caixa por padrão. Assistentes de seção também podem receber as consultas da seção por concessão. O acesso financeiro é validado novamente no detalhe e bloqueado para responsáveis e beneficiários.

A posição aceita período, ramo, seção, tipo de caixa e situação cadastral. O saldo anterior, entradas, saídas e saldo final usam a competência do recorte. O saldo total, o reservado e o disponível atuais são identificados separadamente. O extrato separa competência de horário de efetivação e ordena pela competência e ID do movimento. O saldo acumulado inclui todos os movimentos até aquela linha, mesmo quando um filtro de fato gerador ou documento oculta linhas. A consulta de uma operação mostra apenas os movimentos do caixa autorizado.

- `GET /api/caixas` retorna posição, opções de filtros e consolidado quando autorizado.
- `GET /api/caixas/opcoes` carrega os caixas acessíveis no Extrato.
- `GET /api/caixas/:id/extrato` aceita `de`, `ate`, `fato`, `atividadeId`, `eventoId` e `documento`. Retorna resumo, movimentos e reservas vigentes.
- `GET /api/caixas/:id/operacoes/:operacaoId` abre a referência de um movimento.
- `POST /api/caixas/:id/saldo-inicial` exige o cabeçalho `Idempotency-Key` em UUID e os campos `competencia`, `valor`, `justificativa` e `documento`. Retorna 201 na criação e 200 no reenvio idêntico.

As telas usam `PageShell`, `ThreeTonDataGridWithSearch` com `TagSearchPanel`, filtros compartilhados, seletores pesquisáveis e chips. A grade do Extrato oferece o formato XLSX do componente compartilhado. PDF e recibos integram a etapa de relatórios. Eventos e atividades passam a efetivar seus resultados sobre esta fundação nas Etapas 3 e 4.

## Etapa 2

- **Doações.** Registrar a entrada como Aberta, com caixa beneficiado, meio de recebimento, finalidade, doador opcional ou anonimato. A confirmação financeira credita o caixa, exige referência do recebimento e grava autoria. Quando a doação é vinculada, só uma solicitação para o mesmo caixa e a mesma finalidade pode reservar aquele recurso. O saldo livre exclui valores vinculados disponíveis. Transferências comuns usam saldo livre. Estornos e devoluções preservam a vinculação original.
- **Solicitações.** A chefia solicita para a própria seção e pode incluir parcelas do próprio caixa e do Caixa Geral. A diretoria autoriza todas as parcelas na mesma transação. A baixa consome essas reservas com favorecido, meio de pagamento e comprovante ou referência. Cancelar uma autorização libera as reservas. Usuários da diretoria autorizados registram utilização e devoluções parciais por parcela. O saldo pendente e o prazo aparecem no documento. A prestação concilia as solicitações vinculadas à atividade.
- **Transferências.** A diretoria transfere entre caixas distintos ou distribui do Geral entre seções. A simulação apresenta saldos, valor, destinatários e bases. Há destino único, divisão igualitária, associados ativos, percentuais e valores manuais. O critério por resultado de evento exige evento com resultados positivos efetivados. A apuração desses resultados integra a Etapa 3. A confirmação revalida o saldo e a simulação dentro da transação. Uma transferência grava todas as partidas ou nenhuma.
- **Estornos.** Exigem justificativa e referência da devolução ou correção efetiva. Uma baixa estornada não recria suas reservas. Valores já utilizados ou parcialmente devolvidos exigem regularização pelo documento. Os movimentos originais permanecem disponíveis.
- **Comprovantes e histórico.** Documentos têm histórico imutável de transições e aceitam PDF, PNG, JPEG e WebP validados, até 8 MB por arquivo e 32 MB por documento. O extrato vincula os movimentos ao documento do fluxo e permite emitir o recibo de uma operação efetivada.

A migration `004-caixas-movimentacoes.sql` instala `CAIXADOCUMENTO`, `CAIXADOCUMENTOITEM`, `CAIXADOCUMENTOHISTORICO` e `CAIXAANEXO` e vincula movimentos e reservas a doações de finalidade específica. Saldos anteriores seguem classificados como livres. O parâmetro `CAIXAS_IMPEDIR_AUTOAPROVACAO` começa desabilitado. O ADMIN pode ativá-lo na tela **Autorização e Baixa de Recursos**, exigindo outro aprovador nas solicitações e doações.

As rotas usam `/api/caixas/doacoes`, `/api/caixas/solicitacoes` e `/api/caixas/transferencias`. Cada recurso oferece listagem, `GET /opcoes`, `GET /:id`, criação por `POST /`, `POST /:id/acoes/:acao` e anexos em `/:id/anexos`. Solicitações aceitam `modo=financeiro` para consulta com autorização específica. Transferências simulam via `POST /simular`. Ações financeiras e criação exigem `Idempotency-Key` e data no corpo.

Os serviços operacionais ficam em `backend/services/caixa{Documentos,Opcoes,Doacoes,Solicitacoes,Transferencias}.js`. As rotas ficam em `backend/routes/caixaDocumentosRoutes.js`. A navegação em `frontend/src/App.js` aponta para `CaixaDocumentosPage.js` e seus formulários em `CaixaDocumentoForm.js`. Os novos cenários de integração HTTP ficam em `backend/test/caixaMovimentacoes.test.js`.

## Etapa 3

O cadastro de eventos tem duas opções independentes. A migração `005-prestacao-eventos.sql` mantém eventos existentes habilitados para créditos e começa com arrecadação coletiva desabilitada. A tela de créditos em lote lista eventos habilitados para essa modalidade. A consulta individual mantém acesso às ocorrências históricas.

**Prestação de Contas de Eventos** fica no menu Caixas. Cada evento tem uma prestação vigente, com operações de arrecadação vinculadas a um ou mais caixas. A diretoria tem escopo consolidado. Chefias com a concessão podem preparar rascunhos da própria seção e consultar operações nas quais seu caixa participa. A diretoria edita e aprova o documento compartilhado.

### Operações de arrecadação

- A inclusão começa na modalidade **Individual**. O Caixa Geral ou o caixa de seção selecionado recebe automaticamente 100% das receitas coletivas e despesas atribuídas à operação. Se houver um único caixa disponível, o formulário o seleciona. Ao reduzir uma operação compartilhada a um caixa, o rascunho descarta os critérios da operação e as destinações específicas dos lançamentos vinculados.
- A modalidade **Compartilhada** exige ao menos dois caixas e usa critérios independentes para receitas e despesas. O padrão é igualitário. Percentual manual, valor manual e pesos personalizados exibem somente as bases correspondentes. Os pesos aceitam até três casas decimais e exigem ao menos um valor positivo. O valor manual padrão deve fechar o total de cada lançamento que herdar a regra e admite substituição por lançamento.
- A proporção à arrecadação está disponível para despesas e destinações com base de receita já apurada. Nas despesas da operação, usa a receita bruta atribuída a cada caixa. O próprio rateio de uma receita coletiva usa uma base independente. Para uma divisão excepcional que use contagens, informe-as como pesos personalizados.
- Os formulários de eventos dispensam as contagens de participantes e convidados. Um rascunho anterior pode manter um critério legado já gravado até sua substituição. As bases históricas e a apuração dos documentos finalizados continuam armazenadas.

### Apuração e integridade

- A origem da receita identifica arrecadação coletiva, tickets da carteira individual ou receita coletiva que financia créditos individuais. Tickets individuais ficam fora do resultado coletivo. Em receitas mistas, a diretoria vincula os lançamentos de crédito do mesmo evento. A finalização registra os valores e impede edição ou exclusão desses lançamentos enquanto vinculados a uma versão finalizada.
- Quando há uma única operação, receitas e despesas próprias a selecionam automaticamente. A receita financeira registra bruto informado, bruto conferido, taxas, líquido, efetivamente recebido e pendência. A justificativa aparece em caso de divergência ou quando já foi registrada. A opção de vincular taxa a uma despesa aparece quando há uma receita elegível da mesma operação ou um vínculo existente. A taxa é deduzida uma vez.
- Despesas próprias, compartilhadas e exclusivas são apuradas por operação e caixa. O serviço central de rateio distribui centavos pelos maiores restos e guarda bases e valores usados na finalização. Despesas compartilhadas podem ser distribuídas primeiro entre operações e depois entre os caixas participantes. As categorias e regras de arquivos são compartilhadas com a prestação de atividades.
- A cobertura de déficit admite o próprio caixa, outro caixa ou uma fonte externa comprovada. A distribuição do resultado do Geral para seções usa uma transferência na mesma operação e guarda critérios, bases, valores e saldos. A transferência posterior com referência ao evento usa o resultado líquido aprovado por caixa, inclusive a dedução de obrigações a reembolsar.

### Aprovação, recebimentos e estorno

O rascunho tem versão para edição concorrente. Finalizar congela a base de apuração e encaminha a prestação para análise. Rejeitar exige motivo e permite retornar a rascunho. Cancelar preserva o histórico enquanto a prestação ainda não foi aprovada.

Uma prestação aprovada com valores a receber fica aguardando a liquidação integral das receitas coletivas. A diretoria registra o total progressivo recebido com evidência. A liquidação final efetiva o resultado uma vez, em transação. A conferência que altera o bruto ou o rateio passa por revisão do rascunho.

A efetivação registra o dinheiro de tesouraria e reserva as obrigações de reembolso no mesmo lançamento. Um reembolso parcial ou integral consome as reservas dos caixas responsáveis. O pagamento liquida uma despesa já reconhecida e não altera o resultado econômico.

Estornos exigem referência da devolução ou correção. Reembolsos pagos exigem confirmação da devolução de todos os pagamentos. Créditos individuais reservados ou consumidos devem ser regularizados no fluxo de créditos. O estorno preserva originais e aplica as movimentações inversas em uma única transação, incluindo a liberação de reservas vigentes.

### Implementação e endpoints

`/api/prestacoes-eventos` oferece listagem, opções, consulta dos créditos de um evento, prévia por `POST /prever`, gravação, `POST /:id/acoes/:acao` e comprovantes por `/:id/anexos`. Ações exigem chave de idempotência e versão. A migração cria `PRESTACAOEVENTO` e as tabelas de operações, caixas, linhas, créditos, ações, reservas de reembolso e comprovantes. As partidas levam o vínculo até o documento no extrato.

Os serviços `backend/services/eventoContas*.js` centralizam dados, cálculo, transições e efetivação. A entrada HTTP fica em `backend/routes/eventoContasRoutes.js`. A tela `frontend/src/components/caixas/EventoContasPage.js` e seus formulários usam os componentes de grade e busca compartilhados. Os testes HTTP ficam em `backend/test/eventoContas.test.js`, usando banco vazio local de teste e dados sintéticos.

## Etapa 4 — Atividades e prestação de contas

Autorizações externas de origem e derivadas podem apontar para a mesma atividade. A geração e o cancelamento de uma autorização são operações administrativas. O cadastro da atividade continua a controlar as seções financeiras, reservas e rateios. O cancelamento da atividade usa a prévia de impacto e a transação financeira existente. [Autorizações de atividades externas](AUTORIZACOES_ATIVIDADES_EXTERNAS.md#revisão-inclusão-e-cancelamento)

- A atividade tem uma seção organizadora e pode incluir seções de outros ramos, com participação operacional ou financeira. A gestão pode registrar os responsáveis e as bases previstas por seção. A chefia de cada seção vinculada pode consultar a mesma prestação e conferir a composição do rateio. A diretoria pode incluir o Caixa Geral entre os responsáveis financeiros.
- Em **Rateio entre Seções**, selecione os critérios padrão e simule a apuração. Cada receita ou despesa pode usar um critério próprio. O resultado por caixa considera pagamentos e receitas confirmados, créditos individuais baixados e despesas atribuídas. A finalização registra as bases e os valores. Ciência, concordância e contestação ficam vinculadas a essa versão.
- Em **Destinação do Resultado**, distribua integralmente as sobras entre caixas e carteiras elegíveis ou identifique todas as coberturas de déficit. A diretoria confere e aprova a prestação. A efetivação movimenta os caixas, cria os créditos individuais e reserva os reembolsos na mesma transação.
- Vincule previsões e adiantamentos à atividade em **Solicitações de Recursos**. Registre a utilização e a devolução de cada valor liberado. A prestação deduz da liquidação o que já foi utilizado. Para reservas autorizadas de saldo livre, selecione a substituição das reservas na prestação. Na aprovação, a autorização anterior é encerrada com histórico, os valores realizados são efetivados ou reservados e o excedente fica livre. Reservas restritas exigem tratamento na solicitação de origem.
- Um pagamento de reembolso pode consumir reservas de vários caixas e admite baixas parciais. A prestação mostra o devido, o pago e o pendente de cada caixa. Para estornar, registre a devolução dos adiantamentos na solicitação original, comprove o retorno de reembolsos pagos e regularize créditos individuais comprometidos. O estorno preserva os lançamentos originais.

A migração `006-prestacao-atividades-compartilhadas.sql` instala a apuração de atividades, as manifestações versionadas, os vínculos de reembolso e a origem do crédito individual. O teste `backend/test/atividadeCompartilhada.test.js` usa um banco PostgreSQL local vazio `scountas_atividade_teste_<sufixo>` e dados sintéticos para verificar rateio, escopo, reservas, reembolso, adiantamento, crédito e estorno.

## Solicitações independentes e recursos de atividades

Em **Caixas → Solicitação de Recursos**, informe finalidade, modalidade e valor. A solicitação independente atende despesas da seção e usa o vínculo opcional de atividade já existente no razão. O formulário permite detalhar categoria, favorecido, forma de liberação, data prevista, prazo de comprovação e anexos. Um rascunho pode receber anexos e ser enviado à autorização pelo próprio documento. A central reúne solicitações independentes, vinculadas e históricas. Os filtros incluem período, ramo, seção, solicitante, modalidade, atividade, origem e situação.

### Preenchimento da solicitação

- No desktop, o formulário distribui **Dados da solicitação** e **Parcelas por caixa** com **Anexos** em duas colunas de aproximadamente 55% e 45%. Em janelas estreitas, os blocos aparecem nessa ordem. O conteúdo pode rolar e as ações continuam disponíveis no rodapé. A solicitação aberta pelo painel de uma atividade mantém o vínculo e o escopo da seção.
- Use **Adicionar parcela** e selecione o caixa, o valor e a doação vinculada, quando aplicável. Selecione uma linha da grade para alterar ou excluir a parcela durante o preenchimento. O total solicitado soma centavos inteiros. **Disponível** usa o saldo livre ou o saldo da finalidade da doação. **Projetado** estima a disponibilidade depois de comprometer a parcela. Na consulta de uma solicitação autorizada, a disponibilidade já incorpora a reserva vigente. Os detalhes da linha mostram os saldos e demais valores conforme o acesso do usuário.
- **Anexar arquivos** admite seleção múltipla e arquivos arrastados para o painel. São aceitos PDF, PNG, JPEG e WebP de até 8 MB por arquivo, com limite de armazenamento de 32 MB por documento. O progresso e as falhas aparecem por arquivo. Na criação, a fila fica no navegador até a solicitação ser gravada. Em caso de falha, reenvie os itens pendentes a partir do formulário. Os arquivos enviados com sucesso ficam disponíveis no documento.
- Na aba **Comprovantes**, selecione um arquivo para visualizar ou baixar. A prévia usa a janela compartilhada `AnexoPreviewModal`. Os metadados ficam disponíveis nos detalhes da linha em telas estreitas. Para excluir um anexo gravado, confirme a ação enquanto a solicitação estiver em rascunho e o usuário tiver acesso ao menu Solicitação de Recursos. A retirada registra autoria e data. O conteúdo original retido para auditoria continua contando no limite de armazenamento do documento.
- Para Adiantamento financeiro e Custeio definitivo, quando preenchido, o prazo de comprovação deve ser igual ou posterior às datas da solicitação e da utilização prevista. A interface e a API validam o prazo. Alterações pendentes pedem confirmação ao fechar, cancelar a edição ou navegar. As ações de gravação mostram o processamento e utilizam a chave de idempotência da operação.

Os painéis usam o `ThreeTonDataGrid` em densidade compacta, com ações da linha ativa na barra de ferramentas e detalhes expansíveis. Os seletores e campos de data reutilizam `Seletor` e `DateField`. O `CollapsibleAlert` reúne os problemas de uma seleção múltipla de arquivos.

Na **Solicitação de Créditos**, selecione a atividade para acessar **Caixa da Seção**. O painel reúne saldos, reservas, recursos livres e restritos disponíveis, adiantamentos e custeios pendentes, e solicitações de recursos já vinculadas. **Solicitar recursos do caixa** abre o mesmo formulário com o contexto da atividade e da seção. É possível criar várias solicitações com a mesma atividade mesmo sem gravar créditos individuais. A referência a um documento de crédito persistido é opcional. A migração `007-solicitacao-recursos.sql` amplia as situações com `RASCUNHO`, acrescenta a referência em `CAIXADOCUMENTO` e permite sua remoção quando o documento de crédito for excluído. A atividade e o histórico do caixa permanecem na operação original. Nenhuma tabela de saldo ou conciliação é acrescentada.

### Reserva, liberação e comprovação

- A autorização pode reduzir o valor por parcela com justificativa. A tesouraria pode liberar integralmente o saldo autorizado ou efetuar vários pagamentos. O total reservado diminui a cada pagamento. O saldo disponível continua sendo saldo total menos reservas vigentes. A validação por finalidade usa saldo livre ou a doação restrita escolhida. O bloqueio transacional e a chave de idempotência do razão protegem saldo e histórico.
- A liberação registra favorecido, meio, forma escolhida, data e referência do pagamento confirmado. Encerrar uma liberação parcial devolve a reserva remanescente à disponibilidade. O estorno de pagamentos incorretos compensa as partidas originais com comprovação, libera a reserva restante e exige regularização prévia de valores usados ou devolvidos.
- **Comprovar utilização** registra despesa, data, quantidade, valor unitário, fornecedor, categoria e referência. Um anexo do mesmo documento pode identificar o comprovante. A chefia pode enviar vários registros e a tesouraria decide cada um. Para despesas independentes, o detalhe mostra liberado, comprovado, devolvido e pendente. Comprovações e conversões são eventos do histórico do documento.
- **Custeio definitivo** considera somente a utilização comprovada e aprovada para reduzir a cobertura restante na atividade. Exemplo de R$ 500,00 liberados, R$ 420,00 comprovados e R$ 80,00 devolvidos com confirmação. O custo líquido do caixa é R$ 420,00. A comprovação atualiza o documento e a devolução gera a entrada. A prestação considera o valor já custeado no acerto.
- **Adiantamento financeiro** vinculado à atividade mantém a obrigação de restituição após a aprovação do comprovante. Cada devolução confirmada liquida parte da obrigação. Em caso de insuficiência, a chefia solicita a conversão com justificativa e a tesouraria decide o valor pendente. Só a conversão autorizada conta como utilização definitiva na apuração. Em um adiantamento de R$ 2.400,00 para transporte pago com arrecadação dos participantes, devolva os R$ 2.400,00 pelo documento do caixa antes da aprovação da prestação. O adiantamento fica fora das receitas da atividade.
- Atividades canceladas encerram as solicitações sem liberação e liberam as reservas dentro da mesma transação. Valores liberados ainda exigem regularização antes de cancelar, conforme a Etapa 4. Solicitações independentes ficam fora desse processo.

### Integração com a Etapa 4

Em **Destinação do Resultado → Recursos do Caixa da Seção**, a prestação identifica automaticamente as solicitações autorizadas para consulta. É possível associar uma despesa a várias parcelas do caixa, com um valor para cada fonte. A Etapa 4 confere se cada fonte pertence à atividade e se os valores cabem no comprovado e na parcela do rateio. Despesas com reembolso continuam no fluxo já existente. A apuração usa as responsabilidades financeiras de cada caixa e deduz o custeio já realizado da liquidação, preservando critérios de rateio, manifestações das chefias, reservas restritas, reembolsos e estornos. O saldo pendente depois da comprovação de adiantamento vinculado permanece explícito. A aprovação com essa pendência continuaria a exigir uma mudança na política de efetivação e no tratamento do estorno, sujeita à autorização financeira do projeto.

`GET /api/caixas/solicitacoes/opcoes` aceita `atividadeId`, `secaoId` e `creditoOrigemId`. A opção por atividade aplica o escopo do usuário antes de retornar os saldos e documentos. `POST /api/caixas/solicitacoes` aceita `modalidade`, `formaLiberacao`, `rascunho`, `categoriaId`, `utilizacaoPrevista`, `descricao` e `creditoOrigemId`. A autorização aceita `parcelas` com `itemId` e `valor`. Na baixa, `itemId` e `valor` identificam uma liberação parcial. As novas ações ficam em `/:id/acoes/:acao`, com as mesmas chaves de idempotência. As parcelas de financiamento de uma despesa são guardadas no JSON da despesa com `itemId` e `valor` em centavos.

A consulta de uma solicitação retorna `disponivel` e `projetado` por parcela quando o usuário pode consultar o saldo da fonte. Os anexos incluem `criadoEm`. `DELETE /api/caixas/solicitacoes/:id/anexos/:anexoId` revalida permissão, documento e situação em transação. A migration `009-caixa-anexo-exclusao.sql` registra a retirada em `CAIXAANEXOEXCLUSAO`. A visão `CAIXAANEXO_ATIVO` atende listagem, downloads, deduplicação de uploads e seleção de comprovantes. A infraestrutura de conteúdo continua em `CAIXAANEXO`.

Os indicadores ficam na posição dos caixas, no painel da atividade e na central financeira. Os avisos do sino apontam para a central ou para a fila financeira, conforme a permissão. Os cenários de autorização concorrente, saldo, múltiplas liberações, devolução, comprovação, conversão, origem e histórico ficam em `backend/test/caixaMovimentacoes.test.js`. O teste de `atividadeCompartilhada.test.js` verifica a integração de custeio e adiantamento com múltiplos caixas e o resultado sem duplicação. Todas as escritas financeiras usam os serviços centralizados do caixa.

### Arquivos da integração

- Novos arquivos. `backend/migrations/007-solicitacao-recursos.sql` e os componentes `RecursosDaAtividade.js` e `caixaUi.js` em `frontend/src/components/caixas/`.
- Backend. Os serviços `caixaSolicitacoes.js`, `caixaDocumentos.js`, `caixaConsulta.js`, `caixaOpcoes.js`, `caixaService.js`, `migrarCaixas.js`, `atividadeService.js`, `atividadeFinanceiro.js`, `atividadeRateio.js`, `prestacaoContasService.js`, `prestacaoContasItens.js` e `notificacaoCreditoService.js`. As rotas `caixaDocumentosRoutes.js` e `notificacaoCreditoRoutes.js`.
- Frontend. `App.js`, `NotificacoesCredito.js`, `acaoNotificacaoCredito.js`, `CaixaDocumentoForm.js`, `CaixaDocumentosPage.js`, `CaixasPages.js`, `SolicitacaoPage.js`, `PrestacaoContasPage.js`, `PrestacaoDocumento.js`, `PrestacaoItens.js` e `PrestacaoRateio.js`.
- Testes atualizados. `caixas.test.js`, `caixaMovimentacoes.test.js`, `atividadeCompartilhada.test.js`, `CaixaDocumentoForm.test.js` e `NotificacoesCredito.test.js`.
- Documentação atualizada. [Prestação de contas](PRESTACAO_CONTAS.md) e [Notificações](NOTIFICACOES.md).

## Etapa 5 — Indicadores, notificações e documentos

- **Dashboard gerencial → Caixas coletivos** mostra saldos atuais, reservas, solicitações e prestações pendentes e reembolsos a pagar. Os filtros de período controlam a evolução mensal, as entradas por origem, as saídas por finalidade e o resultado dos eventos. A chefia consulta o próprio caixa. O acesso usa a concessão de Posição dos Caixas.
- O sino do sistema abre a atividade, a prestação, a doação ou a movimentação original. Os avisos incluem mudanças de rateio, pendências de análise e de reembolso, crédito, débito e estorno. A migração `008-caixas-notificacoes.sql` garante unicidade por conta e ocorrência. [Fluxo de notificações](NOTIFICACOES.md)
- Os recibos ficam nos documentos de origem e no extrato. Cada liberação parcial gera um recibo próprio. Os demonstrativos financeiros ficam em **Documentos em PDF** nas prestações de atividades e eventos e oferecem recorte por seção autorizada. Os PDFs leem os saldos históricos do razão e sinalizam estornos. [Relatórios e recibos](RELATORIOS.md)

## Testes e arquivos da fundação

O teste `backend/test/caixas.test.js` cobre rateios, migração de vínculos, criação dos caixas, unicidade, escopo em HTTP, saldo inicial, concorrência, idempotência, reserva, baixa parcial, liberação, transferência, rollback, estorno, extrato e preservação histórica. Execute `node --test test/caixas.test.js` a partir de `backend`. Para ativar a integração, informe `DB_NAME=scountas_caixas_teste_<sufixo>` com um banco local vazio e credenciais de teste. A suíte cria somente dados sintéticos.

- Backend: `backend/migrations/`, `backend/constants/caixas.js`, `backend/routes/caixaRoutes.js`, `backend/services/caixa*.js`, `migrarCaixas.js` e `rateioService.js`. Pontos de integração em `backend/index.js`, `cadastroRoutes.js`, `menuAcessoService.js` e `userAccessScope.js`.
- Frontend: `frontend/src/components/caixas/CaixasPages.js`, navegação em `App.js`, `DateField.js` e o hook reutilizável `frontend/src/api/usePostIdempotente.js`.
