# Autorizações de Atividades Externas

O SCOUNTAS elabora, emite e arquiva as autorizações de atividades do Grupo Escoteiro. O módulo fica em **Atividades → Autorizações de Atividades Externas**. A listagem e os seletores de pessoas usam o 3TonDataGrid com TagSearchPanel. Os filtros avançados abrem na barra da grade e as colunas secundárias seguem as preferências do usuário. A aba **Histórico** exibe a [linha do tempo da auditoria](WORKFLOW_AUTORIZACOES.md#histórico-da-autorização).

A Autorização Padrão é o documento oficial destinado às assinaturas digitais. A Autorização Detalhada é um documento complementar para consulta e controle administrativo. O [fluxo guiado](WORKFLOW_AUTORIZACOES.md) descreve as etapas atuais, as transições e os testes.

## Configurações gerais

Em **Identidade Institucional**, cadastre o **Nome do Grupo Escoteiro**, o numeral, o CNPJ, o endereço, o CEP, o telefone e o e-mail. O nome identifica oficialmente o grupo nos documentos. A aba permite visualizar, enviar, substituir ou remover os dois logotipos em PNG, JPG ou WebP de até 1,5 MB cada.

O cabeçalho do modelo padrão apresenta o nome do grupo, seu numeral, endereço e contato entre os logotipos. Os valores históricos de entidade, região e site ou blog continuam armazenados como parâmetros legados. Os documentos arquivados preservam a identidade da emissão.

Em **Atividades e Autorizações**, selecione a sede com UF e defina o distrito, seus municípios e os intervalos regulares. O distrito é usado nas regras da atividade e no modelo detalhado. A configuração inicial inclui Blumenau/SC, Gaspar/SC e o horário regular de sábado das 14h30 às 17h30. [Tabela de códigos dos municípios do IBGE](https://www.ibge.gov.br/explica/codigos-dos-municipios.php)

Os intervalos regulares ativos podem ser contíguos. A gravação recusa sobreposições e término igual ou anterior ao início. Configure a antecedência dos avisos e o limite individual de upload entre 1 e 32 MB. A configuração inicial usa sete dias e 8 MB. Também é possível definir as URLs HTTPS do assinador e do validador, o prefixo e a quantidade mínima de dígitos da sequência. O padrão é AAE com seis dígitos.

Em **Configurações gerais → Responsáveis institucionais**, vincule um dirigente ativo a cada cargo. O nome e o registro UEB vêm do cadastro do associado. Cada dirigente entra com a inscrição UEB e define a própria senha no primeiro acesso. Depois, o ADMIN libera **Autorizações de Atividades Externas** em **Segurança → Controle de acesso de usuários**. Os campos de nome e UEB em texto livre atendem às emissões legadas.

## Obrigatoriedade e cadastro

`autorizacaoObrigatoriedade.js` avalia o período, o município e se a atividade ocorre na sede do Grupo Escoteiro. A antecedência é contada em dias corridos até a data inicial, no fuso de São Paulo.

- Na sede, dentro do horário regular, a autorização é dispensada.
- Na sede, fora do horário regular, a antecedência mínima é de 7 dias.
- Fora da sede, dentro do distrito, a antecedência mínima é de 15 dias, inclusive no município da sede.
- Fora do distrito, a antecedência mínima é de 21 dias.

O cadastro de atividades, a emissão da Autorização Padrão e a finalização da solicitação verificam o prazo. O rascunho da autorização aceita dados incompletos com seção e chefia válidas.

O formulário começa com a seção, o ramo e a chefia da conta quando houver vínculo. Informe descrição, município, endereço, período e transporte. O sistema sugere um horário descritivo e sinaliza a revisão quando o período mudou depois de uma edição manual. A finalização exige esses campos, chefia ativa e os dirigentes signatários configurados.

Selecione jovens ativos da categoria Beneficiário e chefes assistentes das categorias elegíveis. A mesma pessoa só pode ocupar uma posição. Os adultos responsáveis têm contagem própria. A aba **Seções participantes** reúne os convites a outras seções e permite selecionar jovens por seção com pesquisa, filtros e caixas de seleção. A chefia organizadora, o ADMIN e o dirigente com acesso de gestão podem editar os convites nos rascunhos sob sua responsabilidade.

Na aba **Participantes**, edite a **Descrição dos participantes** para personalizar o texto da seção responsável. O modelo padrão acrescenta os nomes completos das seções convidadas ao texto da origem, com flexão de singular e plural. Use **Usar descrição sugerida** para retornar ao preenchimento automático. A seleção nominal continua disponível para a Autorização Detalhada.

### Convites, geração e acompanhamento

1. A chefia responsável pela autorização de origem seleciona as outras seções, inclusive de outros ramos. A seleção deve usar jovens ativos da seção escolhida. A opção **Participação exclusivamente de adultos** registra os convites sem jovens.
2. Com um único chefe de seção ativo, com conta e acesso ao módulo, o sistema preenche o responsável. Se houver mais de um, a chefia organizadora escolhe. É possível salvar um rascunho com pendências. A finalização exige um responsável válido e jovens selecionados ou a indicação explícita de participação exclusiva de adultos.
3. A chefia revisa os dados e usa **Finalizar e Enviar para a Diretoria** com a via assinada anexada. O envio da origem gera um rascunho por seção na mesma transação. A chefia convidada recebe um aviso com o identificador do rascunho. Cada rascunho recebe seu número na própria emissão.
4. A chefia da seção convidada confere os jovens, seleciona os adultos e informa o contato de emergência e as observações da seção. A derivada percorre a tramitação com seus próprios documentos, assinaturas e parecer.
5. A aba **Autorizações vinculadas** mostra a origem e a última versão de cada derivada, com situação, parecer, documentos, conferências e pendências. As versões anteriores ficam acessíveis pelo histórico e pela listagem. A consulta completa respeita o escopo de cada documento. O conjunto fica regularizado quando a origem e cada seção exigida concluem suas autorizações com a documentação vigente.

Autorizações cadastradas antes da migração 013, suas revisões e suas duplicatas mantêm as regras de responsáveis adicionais e concordâncias. A migração preserva o conteúdo e as revisões existentes. Use **Adicionar** na listagem para começar uma autorização de origem com geração de derivadas.

O cadastro de associados aceita **Nome usual**. O modelo padrão usa esse campo para os chefes assistentes e recorre ao nome completo quando o campo estiver vazio. O modelo detalhado apresenta sempre os nomes completos.

## Integração com atividades

Informe município, local e período ao gravar uma atividade. A coluna **Autorização externa** apresenta a avaliação ou situação do documento vinculado. As ações da grade abrem a autorização ou criam um formulário preenchido com os dados disponíveis. A solicitação vinculada usa o município, o local e o período já registrados na atividade. A integração reutiliza a seção organizadora e os vínculos de `ATIVIDADESECAO`.

Se já houver uma lista nominal de presenças na prestação vinculada, a aba **Participantes** oferece a importação dos jovens participantes ativos nas seções autorizadas. A operação requer permissão para consultar a prestação e uma confirmação. A seleção fica no rascunho da autorização. O cadastro original e os dados da prestação permanecem com seus próprios participantes.

O banco admite uma autorização de origem vigente por atividade e uma versão vigente por seção convidada na mesma família de autorizações. As derivadas reutilizam o identificador da atividade da origem. Um cadastro de autorização avulso pode compartilhar a atividade descrita no formulário por meio do vínculo com a origem.

Os convites administrativos ficam nas autorizações. Participação financeira, rateio, créditos e caixa continuam definidos na atividade e na prestação de contas. A seleção importada da prestação exige permissão sobre ela e segue o escopo da autorização.

### Campos compartilhados e específicos

- **Compartilhados:** atividade vinculada, descrição, objetivo, município, indicação de sede, endereço, local, referência, datas e horas, horário descritivo, transporte e observações gerais. Programação e orientações gerais podem ser registradas nos campos existentes de horário e observações.
- **Específicos:** ramo, seção, chefe responsável, jovens efetivos, assistentes, descrição dos participantes da própria seção, contato de emergência e observações da seção. A chefia da derivada preenche os dados de sua seção.
- **Registros próprios:** identificador, numeração e versão, parecer, situação, documentos, assinaturas, conferências e histórico. A geração aproveita apenas o convite guardado na origem e os dados gerais da atividade.

### Revisão, inclusão e cancelamento

- A origem coordena os campos compartilhados. A revisão existente permite atualizar o rascunho de origem. Os campos compartilhados atualizam as derivadas em rascunho sem PDF assinado arquivado, preservando os dados da própria seção. O histórico registra a atualização.
- Para uma derivada emitida com dados divergentes, o sistema sinaliza a revisão e avisa a chefia. Novas conferências e autorização aguardam a revisão exigida. A revisão arquiva a versão anterior com seus documentos e confere todas as novas assinaturas. Mudanças no cadastro de uma atividade vinculada também entram na verificação de divergência.
- A seleção inicial de jovens é preservada na origem. Após a geração, as listas efetivas vêm das derivadas vigentes. Durante uma revisão da origem, a finalização gera somente as novas seções. A remoção de uma seção com derivada exige seu cancelamento justificado antes da retirada do convite na revisão da origem.
- Cancelar uma derivada encerra sua autorização. Cancelar somente a origem avisa as chefias vinculadas e impede o avanço das derivadas enquanto a origem estiver cancelada. Para cancelar a atividade inteira, consulte os impactos no cadastro de atividades e informe a justificativa. Uma atividade compartilhada avulsa tem a ação correspondente na aba **Autorizações vinculadas**.
- O cancelamento da atividade aplica o fluxo financeiro existente uma única vez, com as autorizações abrangidas na mesma transação. Documentos e conferências ficam disponíveis para auditoria.

## Situações, PDFs e assinaturas

O editor mostra as etapas concluídas e a próxima ação. A chefia salva o rascunho, emite a Autorização Padrão, baixa a via para assinatura e anexa o PDF assinado. A emissão e o anexo da revisão vigente habilitam **Finalizar e Enviar para a Diretoria**, que bloqueia a edição e abre a análise.

Após o deferimento, Métodos Educativos confere a assinatura da chefia, assina e encaminha. A Presidência confere a assinatura de Métodos Educativos, assina e conclui a autorização. Cada anexo registra a assinatura da função e a confirmação de integridade. As conferências permanecem vinculadas às vias examinadas e continuam aplicáveis quando a cadeia documental é preservada.

O [workflow de autorizações](WORKFLOW_AUTORIZACOES.md) descreve as permissões, o uso do GOV.BR e do ITI, as versões dos PDFs e o histórico.

### Parecer administrativo e autorização final

O padrão contém o texto fixo `A atividade foi: [X] Deferida    [  ] Indeferida`. A emissão registra somente a versão do PDF. O parecer, as conferências e a autorização efetiva continuam sendo registrados nas etapas da tramitação.

A Diretoria de Métodos Educativos, a Presidência ou o ADMIN registra o parecer após a finalização. O registro inclui decisão, revisão, responsável e data. O indeferimento e a devolução exigem justificativa. Uma devolução documental reabre a etapa afetada. **Devolver para ajustes** mantém o número, abre uma nova revisão para a chefia e exige nova emissão, assinatura da chefia e análise. O reenvio registra os ajustes realizados. A diretoria consulta a comparação e a documentação anterior no editor. O [workflow de AAE](WORKFLOW_AUTORIZACOES.md#devoluções-e-autorizações-compartilhadas) descreve as transições, as permissões e a proteção das seções vinculadas.

As grades exibem parecer, situação e etapa em colunas próprias. A migração 012 acrescentou o campo de parecer às emissões existentes sem preenchê-lo retroativamente. A migração 016 sinaliza tramitações antigas que necessitam de revisão no [diagnóstico administrativo](WORKFLOW_AUTORIZACOES.md#migração-e-auditoria).

## Modelagem, segurança e auditoria

A migração [010-autorizacoes-atividades.sql](backend/migrations/010-autorizacoes-atividades.sql) criou o módulo. A migração [013-autorizacoes-compartilhadas.sql](backend/migrations/013-autorizacoes-compartilhadas.sql) entra na mesma inicialização e usa o registro `MIGRACAO_AUTORIZACOES`.

- A migração 013 acrescenta `compartilhada`, `familia_id` e `origem_id` em `AUTORIZACAOATIVIDADE`. `familia_id` aponta para a primeira autorização de origem e é preenchido nas revisões preexistentes. Em uma derivada, `origem_id` identifica a versão de origem usada na criação da versão da derivada. O autor e o horário da geração usam os campos de criação e o histórico. `AUTORIZACAOATIVIDADESECAO` aceita a chefia pendente e guarda a seleção inicial no JSON existente.
- A finalização bloqueia a família e o registro durante uma única transação. A unicidade de atividade vigente vale para a origem. Há índices únicos para a primeira derivada por família e seção e para a respectiva versão vigente. Reenvios da versão submetida recuperam a finalização já registrada. Se houver falha, a transação reverte a finalização, as derivadas, o histórico e os avisos.

- `AUTORIZACAOATIVIDADE` vincula atividade, seção, chefia, revisão e emissão e guarda dados históricos. `AUTORIZACAOATIVIDADESEQUENCIA` tem uma linha por ano de emissão em São Paulo. O bloqueio e a atualização da linha anual serializam emissões simultâneas e uma restrição única protege o número oficial.
- `AUTORIZACAOATIVIDADESECAO` guarda seções adicionais, representantes e concordâncias. `AUTORIZACAOATIVIDADEMEMBRO` tem uma linha por associado e seu retrato histórico.
- `AUTORIZACAOATIVIDADESIGNATARIO` guarda papéis, nomes históricos, vínculos opcionais e conferências. A chave estrangeira composta associa a conferência ao PDF de sua própria autorização.
- `AUTORIZACAOATIVIDADEDOCUMENTO` usa PostgreSQL `bytea`, como os anexos existentes. O backend verifica extensão, MIME, estrutura interna e tamanho. A troca do arquivo vigente e o arquivamento da nova via pertencem à mesma transação. A substituição conserva os arquivos anteriores para auditoria. Os downloads devolvem os bytes arquivados.
- `AUDITORIA` guarda criação, edições, inclusão e remoção de pessoas, emissão, PDFs, conferências, mudanças de situação e revisões. As alterações verificam a versão lida e bloqueiam a linha da autorização durante a transação.

O PDF reutiliza Chromium, a marca e os estilos de cabeçalho dos relatórios. As tabelas repetem o cabeçalho por página. As áreas das três assinaturas ficam no mesmo bloco. A configuração de Chromium está em [RELATORIOS.md](RELATORIOS.md).

A migração [012-modelos-autorizacao.sql](backend/migrations/012-modelos-autorizacao.sql) introduziu o nome usual, o parecer, o UEB histórico dos signatários e os metadados do modelo oficial. Novos originais usam o tipo `PADRAO` e a versão de modelo `5`. O vínculo com a autorização identifica o número, a revisão, a data e o usuário da emissão. O documento guarda nome, hash SHA-256 dos bytes e a identidade institucional usada na emissão, com as imagens.

O relatório detalhado é renderizado sob demanda. A origem vigente apresenta os jovens efetivos por ramo e seção, com totais por seção e total geral distinto. A derivada identifica a seção organizadora e apresenta os jovens sob sua responsabilidade. Uma revisão anterior usa seus dados históricos. A identificação **Modelo legado** indica um original arquivado sem versão de template registrada. Para essa emissão, **Visualizar autorização padrão** abre uma visualização complementar baseada nos dados históricos disponíveis.

Os originais e arquivos assinados anteriores à migração continuam disponíveis com os mesmos bytes. A versão assinada vigente continua separada do original, com as versões substituídas preservadas para auditoria.

Todas as rotas verificam sessão, menu e escopo. A chefia comum consulta sua seção, elabora como responsável ou autora de rascunho próprio e usa o seletor de convites na origem editável. A consulta de jovens convidados devolve identificador, nome, registro e situação, dentro da seção indicada. O acesso ao documento completo da derivada segue o escopo da seção responsável. As assinaturas e conferências seguem o vínculo e a etapa institucional. A Presidência autoconfirma a própria assinatura e conclui a autorização.

### API

- `GET /api/autorizacoes-atividades/secoes-participantes` lista seções elegíveis para a origem editável. `GET /api/autorizacoes-atividades/secoes-participantes/:secaoId/jovens` lista candidatos e chefes elegíveis. Ambas recebem `organizadoraId` e, na edição, `autorizacaoId`.
- `POST /` e `PUT /:id` do módulo aceitam `secoes[]` com `id`, `responsavelId`, `participantes[]` e `somenteAdultos`. A lista principal `participantes[]` da origem fica restrita à organizadora.
- `GET /:id` inclui `grupo` e `origemGeradora`. `GET /` aceita `tipo`, `organizadoraId`, `secaoId`, `atividadeId`, `compartilhadas`, `derivadasPendentes` e `vinculadasPendentes` junto aos filtros existentes.
- `POST /:id/acoes/finalizar` encaminha a solicitação para parecer e devolve o grupo. `POST /:id/acoes/cancelar-atividade` cancela o grupo avulso. Na atividade cadastrada, `GET /api/atividades/:id/impacto-cancelamento` fornece a prévia e `POST /api/atividades/:id/cancelar` executa o fluxo integrado.

## Notificações

O sino avisa a chefia na emissão e os responsáveis ao entrar em cada etapa. Após o deferimento, Métodos Educativos recebe o aviso. Após o encaminhamento, a Presidência recebe o aviso. Devoluções, conclusões e cancelamentos notificam os responsáveis aplicáveis. A atualização de pendências por antecedência usa o polling do sino. A chave única por conta, documento, tipo e referência evita duplicatas. A listagem oferece **Minhas pendências** e filtros de situação, parecer e etapa.

As chefias das derivadas recebem aviso de geração, alterações da atividade, revisão documental, parecer desfavorável e cancelamento. Os avisos vêm do mesmo sino e apontam para a autorização a que a conta tem acesso.

## Etapas e validação

`backend/test/autorizacaoCompartilhada.test.js` exercita escopo, convites, concorrência, rollback, seleção efetiva, documentos independentes, sincronização, inclusão e remoção em revisão, cancelamentos, prontidão, notificações e ausência de duplicação financeira. Execute com um banco vazio exclusivo para esse arquivo. Defina `TESTAR_PDF_COMPARTILHADO=1` para gerar os PDFs com Chromium também nessa suíte. `autorizacaoPdf.test.js` cobre singular, plural, redação por ramo, grupos e deduplicação.

- **Fundação.** O catálogo `backend/data/municipios-ibge.json`, a migração 010 e os serviços de configuração e obrigatoriedade definem as regras iniciais. Confira a configuração em um banco de teste e cadastre os signatários.
- **Cadastro.** `autorizacaoDados.js`, `autorizacaoAtividadeService.js` e `frontend/src/components/autorizacoes/` implementam listas, seleção, escopo e concordância. Salve um rascunho voluntário e use outra conta para registrar a concordância de uma seção adicional.
- **Documentos.** `autorizacaoWorkflow.js`, `autorizacaoDocumentos.js` e `autorizacaoIntegridadePdf.js` cobrem tramitação, anexos, evidências e correções. Após anexar uma nova assinatura, verifique se a conferência anterior continua vinculada à via examinada.
- **Integrações.** `autorizacaoIntegracaoAtividade.js` e `autorizacaoNotificacoes.js` mantêm os indicadores e avisos. Edite uma atividade após emitir, confira a divergência e abra o atalho do sino.
- **Testes.** `backend/test/autorizacaoObrigatoriedade.test.js` cobre o motor de regras. `backend/test/autorizacaoAtividade.test.js` cobre PostgreSQL e Chromium, escopo, rascunho, atividade conjunta, números concorrentes, PDFs, etapas das assinaturas, revisão, importação, notificações e rotas HTTP autenticadas.

Execute a partir de `backend` com Node.js e Chromium disponíveis. Use um banco local vazio com o prefixo abaixo.

```powershell
$env:DB_NAME = 'scountas_aae_teste_local'
node --test test/autorizacaoObrigatoriedade.test.js test/autorizacaoAtividade.test.js
```

Execute também `node --test test/autorizacaoPdf.test.js` para verificar os campos do modelo padrão, o texto fixo do parecer e as diferenças entre os dois relatórios. A integração cobre emissão, download por modelo, hash do original, escopo das rotas, preservação de históricos e dos documentos legados, além de indeferimento após a conferência das três assinaturas.

Na validação manual, crie um rascunho e teste os dois relatórios com uma atividade de um dia, outra com várias seções e um caso com endereço, transporte e nomes extensos. Confira os logotipos, o horário descritivo, a emissão em português e os três espaços de assinatura na última página. Emita a autorização padrão e confira a data e o SHA-256 no download do PDF arquivado. Compare o layout ao Word de referência em tamanho A4.

Para validar o fluxo institucional em ambiente de teste, configure os responsáveis reais, conceda o menu e percorra o fluxo com um PDF de teste aprovado para uso no assinador e no validador.

### Integrações alteradas

- O backend registra as rotas em `backend/index.js`, concede o menu em `backend/services/menuAcessoService.js` e acrescenta município e horas em `backend/models/index.js` e `backend/routes/cadastroRoutes.js`. O sino usa `backend/routes/notificacaoCreditoRoutes.js` e `backend/services/notificacaoCreditoService.js`.
- `backend/services/migracoesSql.js` é o executor SQL que os módulos de caixas e autorizações usam com registros de versão próprios. `backend/services/prestacaoContasAnexos.js` fornece a validação de formato compartilhada. `backend/package.json` e o arquivo de dependências fixadas incluem `pdf-lib`.
- No frontend, `src/App.js` recebe a navegação. `src/components/cadastros/ParametroPage.js` e `CadastroPages.js` recebem os campos de configuração e atividade. A grade de cadastros, as notificações e os chips existentes recebem as ações e os estados do módulo. `src/components/ui/MunicipioSelect.js` compartilha a busca de municípios entre as telas.

### Verificação da implementação original

Passaram 24 testes do módulo, 32 testes direcionados de frontend e a compilação de produção. As regressões de atividade compartilhada, documentos de crédito, caixas e prestação de contas também passaram. A suíte completa do frontend registrou 120 aprovados e quatro falhas nas expectativas de cabeçalho do resumo da Agenda. Os testes de acesso e recibos também registraram falhas fora do fluxo de autorizações.

Os testes de emissão e conferência usaram dados sintéticos e o Chromium local. Um PDF de cinco páginas com 130 participantes foi revisado visualmente para conferir a repetição dos cabeçalhos, a numeração das páginas e o espaço reservado para as três assinaturas. O fluxo com certificados reais fica para a validação institucional.

### Verificação dos dois modelos

- **Configurações e cadastro.** `ParametroPage.js`, `ConfiguracaoAutorizacoes.js` e `CadastroPages.js` usam os cadastros e as rotas existentes. O novo arquivo `descricaoParticipantes.js` fornece a mesma sugestão de texto ao formulário e ao PDF.
- **Relatórios.** O novo `autorizacaoPadraoTemplate.js` apresenta os dados preparados por `autorizacaoPdf.js` e usa a variante institucional de `montarCabecalhoRelatorio.js`. Os PDFs de teste foram renderizados e comparados ao Word em A4. O modelo padrão coube em uma página no caso usual e teve quatro páginas no caso de duas seções, transporte longo e 162 assistentes. O caso extenso preservou os três signatários na última página.
- **Tela e persistência.** `AutorizacaoEditor.js`, `AutorizacaoDocumentos.js` e `AutorizacoesPage.js` oferecem as novas ações. O fluxo reutiliza as transações de `autorizacaoDocumentos.js`. A migração 012 foi aplicada e repetida em banco de teste, com verificação do download e das conferências de uma emissão legada.
- **Testes.** Passaram 40 testes direcionados de backend com PostgreSQL e Chromium e 27 testes direcionados de frontend. A compilação de produção passou em modo serial, sem mapas de código-fonte. A conferência de assinaturas foi exercitada com arquivos de teste. O uso de certificados reais no GOV.BR e no ITI depende da validação institucional.

### Arquivos da implementação compartilhada

- **Criados:** `backend/migrations/013-autorizacoes-compartilhadas.sql`, `backend/services/autorizacaoCompartilhada.js`, `backend/test/autorizacaoCompartilhada.test.js` e `frontend/src/components/autorizacoes/AutorizacaoSecoes.js`.
- **Serviços alterados em `backend/services/`:** `atividadeService.js`, `autorizacaoAtividadeService.js`, `autorizacaoConfiguracao.js`, `autorizacaoDados.js`, `autorizacaoDocumentos.js`, `autorizacaoIntegracaoAtividade.js`, `autorizacaoNotificacoes.js`, `autorizacaoPdf.js`, `migrarAutorizacoes.js` e `notificacaoCreditoService.js`.
- **Rotas alteradas em `backend/routes/`:** `autorizacaoAtividadeRoutes.js` e `cadastroRoutes.js`.
- **Frontend alterado em `frontend/src/components/autorizacoes/`:** `AutorizacaoCampos.js`, `AutorizacaoDocumentos.js`, `AutorizacaoEditor.js`, `AutorizacaoEditor.test.js`, `AutorizacaoPessoas.js`, `AutorizacoesPage.js` e `descricaoParticipantes.js`. A prévia do cancelamento da atividade está em `frontend/src/components/cadastros/CadastroPages.js`.
- **Testes atualizados em `backend/test/`:** `autorizacaoAtividade.test.js`, `autorizacaoPdf.test.js`, `documentosCredito.test.js` e `prestacaoContas.test.js`.
- **Documentação atualizada:** `AUTORIZACOES_ATIVIDADES_EXTERNAS.md`, `ACESSO.md`, `CAIXAS.md`, `NOTIFICACOES.md`, `PRESTACAO_CONTAS.md` e `RELATORIOS.md`.
