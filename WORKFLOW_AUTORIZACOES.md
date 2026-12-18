# Tramitação de autorizações de atividades externas

## Causa original

O módulo arquivava o PDF substituído, limpava as conferências ativas e aceitava como evidência apenas as conferências que apontavam para o ID e o hash da via vigente. Um dirigente que acrescentasse uma assinatura à mesma autorização provocava a repetição das conferências anteriores. O parecer ou a última conferência também podia autorizar a atividade sem uma conclusão explícita da Presidência.

## Percurso da autorização

1. **Elaboração.** A chefia preenche os dados obrigatórios, seleciona os jovens, os assistentes e as seções convidadas, quando aplicável. Emite o padrão, usa **Baixar PDF para assinar** e anexa a via assinada. A confirmação do anexo registra a assinatura própria e a comparação de integridade. **Finalizar e Enviar para a Diretoria** exige dados válidos e a via assinada da revisão vigente. O envio bloqueia a edição e abre a análise da diretoria.
2. **Parecer da diretoria.** A Presidência, Métodos Educativos e ADMIN têm a atribuição de análise existente. Deferir encaminha a autorização a Métodos Educativos. Indeferir exige justificativa, encerra a tramitação e notifica a chefia. Devolver para ajustes exige motivo e devolve a autorização à chefia para preparar uma nova revisão.
3. **Métodos Educativos.** O diretor examina a assinatura da chefia na via vigente e registra o resultado. Depois, baixa essa via, acrescenta sua assinatura, compara os documentos e anexa o PDF. **Concluir e Encaminhar ao Diretor Presidente** abre a etapa da Presidência e notifica o responsável.
4. **Presidência.** O presidente examina e confere a assinatura de Métodos Educativos na via vigente. Depois, baixa o PDF, acrescenta sua assinatura e anexa a via definitiva. **Concluir e Autorizar Atividade** exige o parecer deferido da revisão, três assinaturas declaradas, duas conferências independentes aplicáveis e a confirmação final de integridade. A aplicação registra autor e data, marca o PDF como definitivo e notifica a chefia e Métodos Educativos.

A aba **Documentos e assinaturas** mostra situação, parecer, etapa, início, tempo de espera, última movimentação, responsável, versão vigente e signatários. O painel **Próximo passo** recebe do backend a ação da etapa. **Histórico de versões** permite visualizar e baixar cada via dentro do escopo da autorização. A aba **Histórico** apresenta os eventos da tramitação.

## Situação, decisão e etapa

A situação exibida pode ser Rascunho, Em tramitação, Aguardando parecer, Devolvida para ajustes, Devolvida para correção, Autorizada, Indeferida ou Cancelada. O parecer pode estar Pendente, Deferido ou Indeferido. As etapas seguem Elaboração, Análise da Diretoria, Assinatura de Métodos Educativos, Assinatura da Presidência e Concluída. A revisão administrativa identifica registros antigos que requerem decisão humana.

O banco mantém os valores históricos de situação para preservar integrações. A API expõe a situação agrupada em `workflow.situacao` e `situacaoWorkflow` na listagem. `etapa_fluxo` e `etapa_iniciada_em` registram a responsabilidade e seu início. `preparo_assinatura` identifica a conta, a etapa e a via disponibilizada para assinatura. A conferência da assinatura anterior precede essa operação. `autorizador_id` e `autorizada_em` registram a conclusão.

A responsabilidade de assinar acompanha o vínculo da conta. ADMIN pode analisar, consultar, auditar e regularizar tramitações antigas com justificativa. A emissão exige três pessoas com contas ativas e distintas para preservar a independência das conferências. Para substituição institucional, atualize o vínculo na configuração e reemita o padrão por uma devolução de dados. Essa reemissão registra os signatários que deverão atuar na nova via.

## Versões, conferências e integridade

**Emitir PDF padrão** atribui o número e arquiva a via da revisão atual. A autorização continua em elaboração e a chefia pode alterar os dados, os jovens, os assistentes e os convites até usar **Finalizar e Enviar para a Diretoria**. Só esse envio inicia a análise e gera, na mesma transação, os rascunhos das seções convidadas.

O PDF pode estar pendente de emissão, atualizado, desatualizado ou assinado pela chefia. Mudanças de atividade, local, período, descrição, responsáveis, seleção ou convites que afetem o padrão ou a autorização incrementam a revisão dos dados. Salvar o mesmo conteúdo ou editar observações administrativas do modelo detalhado mantém a versão vigente. Quando a via já foi assinada, a interface pede confirmação antes de salvar. A versão desatualizada fica no histórico. Emita e assine uma nova via para liberar o envio.

A reemissão gera outro original para a revisão vigente e exige nova assinatura. O anexo para acrescentar assinaturas mantém o original e a revisão. O texto fixo `A atividade foi: [X] Deferida    [  ] Indeferida` integra o modelo padrão. O parecer administrativo continua sendo registrado no sistema durante a análise.

A emissão ou o anexo acrescenta uma linha a `AUTORIZACAOATIVIDADEDOCUMENTO`. A linha tem número sequencial por autorização, revisão dos dados, versão do padrão, documento original, via anterior arquivada, base usada para assinar, SHA-256, bytes, tipo, etapa, motivo, autor e data. A declaração guarda papel, autor, instante e modalidade. O índice único mantém uma via vigente por autorização e tipo. O definitivo tem uma restrição própria e permanece disponível mesmo após cancelamento ou revisão formal do registro.

Cada conferência aponta para o ID e o hash do PDF efetivamente examinado. A conferência continua aplicável quando a via vigente descende daquela via pela cadeia de bases confirmadas, dentro do mesmo padrão e revisão. O histórico preserva a evidência de uma versão que deixou de se aplicar. A Presidência declara a própria assinatura no anexo, com resultado exibido como autoconfirmação.

O validador local usa `pdf-lib` para ler os bytes, verificar a estrutura básica, detectar certas ações ativas, conferir a quantidade de páginas e inspecionar os campos de assinatura. Para PDFs com assinatura digital, também verifica os intervalos de bytes, detecta o desaparecimento de assinaturas anteriores e compara os fluxos de conteúdo das páginas quando os filtros são suportados. O arquivo arquivado mantém exatamente os bytes recebidos.

A opção `AAE_OPENSSL` recebe o caminho de uma instalação de OpenSSL mantida pelo servidor. Quando configurada, verifica a assinatura CMS e os bytes cobertos de assinaturas destacadas PKCS#7 e CAdES. A validade da cadeia, a revogação, o carimbo de tempo, a identidade institucional do certificado e a interpretação completa de revisões e políticas de um PDF dependem da conferência externa. A conta responsável declara o resultado do [VALIDAR do ITI](https://validar.iti.gov.br/) no anexo de PDFs com assinaturas digitais. Para assinaturas manuais ou evidências exclusivamente visuais, a conta confirma a comparação do documento e a presença das assinaturas anteriores. As modalidades ficam registradas separadamente. A orientação do [ETSI para PAdES](https://www.etsi.org/deliver/etsi_en/319100_319199/31914202/01.02.01_60/en_31914202v010201p.pdf) descreve os intervalos assinados e o CMS.

Uma via inconsistente é recusada antes da troca da versão vigente. A recusa de integridade registra motivo, base e hash do arquivo para auditoria. A operação pode ser repetida com o PDF corrigido.

## Devoluções e autorizações compartilhadas

- **Correção documental.** Preserva o parecer da revisão. A devolução retorna à assinatura da chefia ou de Métodos Educativos. Para corrigir Métodos Educativos, a via assinada pela chefia volta a ser vigente e a conferência correspondente continua aplicável. Quando a correção é da chefia, o padrão é a base da nova assinatura. A rejeição de uma conferência devolve à função que assinou, com justificativa.
- **Devolução para ajustes.** Métodos Educativos, Presidência e ADMIN podem devolver uma AAE guiada já submetida que está sob análise ou em uma etapa da diretoria, inclusive durante a correção de uma assinatura nessa etapa. A AAE conserva o ID e o número. O sistema registra motivo, função institucional, usuário, data e revisão arquivada, abre uma revisão de trabalho e avisa a chefia. Canceladas, indeferidas e autorizadas ficam fora dessa ação. Registros marcados para revisão administrativa usam o procedimento próprio.
- **Reenvio.** Salvar mantém a situação de devolução. A chefia pode emitir, revisar o conteúdo e continuar editando. Mudanças que afetam o padrão exigem reemissão e nova assinatura. O reenvio exige padrão vigente, assinatura da chefia e descrição dos ajustes. A diretoria recebe o aviso e pode usar **Visualizar alterações** para consultar os valores anteriores e atuais, o motivo e a resposta. A comparação de jovens informa movimentações por quantidade. Para assistentes e seções, também identifica os registros que mudaram.
- **Autorizações compartilhadas.** A finalização da origem aproveita as derivadas existentes e gera apenas as de novos convites. A devolução local mantém a etapa de cada seção. A chefia corrige sua seleção na autorização da própria seção. Os convites que já geraram uma derivada seguem as regras de proteção existentes. Alterações nos dados comuns da origem ou do cadastro da atividade são bloqueadas durante os ajustes se houver derivadas ativas. A mensagem identifica as seções e as autorizações afetadas para regularização com a diretoria. A regra também protege os rascunhos das demais seções contra atualizações automáticas durante os ajustes.

```mermaid
flowchart TD
  E[Elaboração pela chefia] -->|Emitir padrão e anexar via assinada| F[Finalizar e enviar]
  F --> P[Aguardando parecer]
  P -->|Indeferir com justificativa| I[Indeferida]
  P -->|Deferir| M[Métodos confere e assina]
  M -->|Encaminhar| D[Presidência confere e assina]
  D -->|Concluir| A[Autorizada]
  P -->|Devolver com motivo| R[Devolvida para ajustes]
  M -->|Devolver com motivo| R
  D -->|Devolver com motivo| R
  R -->|Salvar ajustes| R
  R -->|Emitir padrão e anexar nova via assinada| S[Reenviar com descrição]
  S --> P
  P -. Correção documental .-> C[Regularizar a via e retomar na etapa indicada]
  M -. Correção documental .-> C
  D -. Correção documental .-> C
  E -. Cancelamento justificado .-> X[Cancelada]
  R -. Cancelamento justificado .-> X
```

## API e concorrência

O prefixo é `/api/autorizacoes-atividades`. As operações verificam sessão, menu e escopo. As ações de gravação usam a versão vigente da autorização.

- `GET /` aceita `situacao`, `parecer`, `etapa` e `minhasPendencias=1`, além dos filtros existentes.
- `GET /:id` devolve `workflow`, `acoes`, signatários e versões. `GET /:id/historico` devolve os eventos de auditoria. `GET /diagnostico`, exclusivo de ADMIN, apresenta os registros que requerem revisão.
- `POST /` grava um rascunho. `PUT /:id` atualiza os rascunhos elegíveis. Quando a mudança relevante afeta uma via assinada vigente, a API responde com HTTP 409 e `codigo: CONFIRMAR_DESATUALIZACAO_PDF`. Após a confirmação, reenvie os mesmos dados e a mesma `versao` com `confirmarDesatualizacao: true`. `POST /:id/acoes/emitir` gera o padrão.
- `POST /:id/acoes/preparar-assinatura` recebe `documentoId` e registra a via para assinatura. `GET /:id/pdf/versao/:documentoId` visualiza ou baixa essa via. `visualizar=1` solicita exibição no navegador. Permanecem disponíveis as rotas `pdf/padrao`, `pdf/original`, `pdf/detalhado` e `pdf/assinado`.
- `POST /:id/pdf/assinado` aceita corpo binário `application/pdf`, cabeçalho `X-Nome-Arquivo` e parâmetros `versao`, `originalId`, `baseId`, `confirmado=1`, `assinaturaPropria=1`, `integridadeConfirmada=1` e `validacaoExterna=1` quando aplicável. Uma correção do anexo na mesma etapa exige `motivo`.
- `POST /:id/acoes/:acao` oferece `finalizar`, `parecer`, `conferir`, `encaminhar`, `autorizar`, `devolver`, `regularizar` e as operações legadas aplicáveis. A conferência usa `papel`, `documentoId`, `sha256`, `confirmado`, `conferida` e `observacao`. O encaminhamento e a autorização exigem ID e hash da via assinada. A autorização exige `conferenciaFinal=true`. A devolução indica `tipo`, `destino` quando documental e `motivo`. A regularização administrativa exige `motivo`.

- `POST /:id/acoes/parecer` com `decisao: DEVOLVER_PARA_AJUSTES` ou `POST /:id/acoes/devolver-para-ajustes` recebe `motivo`, `versao` e `revisao`. A variante sequencial `devolver` com `tipo: DADOS` usa a mesma transição e aceita a versão de concorrência dos clientes anteriores. O reenvio usa `finalizar` com `ajustes`, `versao` e `revisao`.
- `GET /pendencias-ajustes` usa o escopo da listagem de AAE para contar devolvidas e reenviadas sob responsabilidade do usuário. Os atalhos do dashboard aplicam **Minhas pendências** e **Devolvida para ajustes** ou **Reenviadas aguardando novo parecer**. Os avisos usam a revisão como referência para deduplicação.

O motor de workflow usa transação, bloqueio por família e `FOR UPDATE` da autorização. A devolução e o reenvio validam a etapa, a revisão, a versão e as permissões. Repetições reconhecidas retornam o estado atual. A chave da revisão arquivada e a chave de cada aviso preservam a unicidade. A revisão submetida aparece na auditoria do parecer e da conclusão. A devolução e o reenvio registram função, usuário, data, situação e os textos informados.

## Histórico da autorização

A aba **Histórico** apresenta os registros dos fluxos sequencial e legados em uma linha do tempo somente de leitura. O componente `ThreeTonTimeline` usa o eixo vertical, a tipografia, os ícones e os tokens de cor do Histórico do Associado. Na AAE, ele ocupa a largura disponível da aba e tem rolagem interna. Os títulos identificam cada acontecimento mesmo quando a cor do ícone não é perceptível.

`GET /:id/historico` mantém a verificação de acesso à autorização. O banco ordena pelo instante gravado em `AUDITORIA.createdAt` e pelo `ID_AUDITORIA` em caso de empate, ambos em ordem decrescente. A linha do tempo mantém a ordem recebida e agrupa os eventos pela data em `America/Sao_Paulo`, com cabeçalhos **Hoje**, **Ontem** ou a data do dia. O primeiro item recebe **Último acontecimento**. A aba consulta novamente o histórico ao ser aberta e quando o editor recebe a autorização atualizada após uma operação.

A apresentação usa o nome e a função gravados no evento. O papel associado à assinatura aparece como informação do documento. Situação e etapa aparecem como transições quando os registros contêm os dois valores. A situação usa os rótulos já adotados na AAE. Textos longos têm resumo e os controles **Ver mais** e **Ver menos**. Quando disponíveis, os hashes podem ser consultados em **Dados do documento**.

| Acontecimentos registrados | Tratamento visual |
| --- | --- |
| `CRIACAO`, `GERADA_DA_ORIGEM`, `DERIVADA_GERADA`, `REVISAO`, `REVISAO_CRIADA`, `REVISAO_INICIADA` | Documento com adição, azul |
| `ALTERACAO`, `DADOS_COMPARTILHADOS_ATUALIZADOS`, `ATIVIDADE_ALTERADA` | Lápis, cinza |
| `PARTICIPANTE_INCLUIDO`, `ASSISTENTE_INCLUIDO`, `SECAO_INCLUIDA` | Inclusão, azul |
| `PARTICIPANTE_REMOVIDO`, `ASSISTENTE_REMOVIDO`, `SECAO_REMOVIDA` | Remoção, cinza |
| `PDF_GERADO`, `PDF_DISPONIBILIZADO_ASSINATURA`, `PDF_ANEXADO`, `PDF_SUBSTITUIDO` | PDF, assinatura ou documento, azul |
| `FINALIZACAO`, `REENVIO_AJUSTES`, `ENCAMINHAMENTO` | Envio, azul. O título acompanha o encaminhamento gravado. |
| `PARECER`, `CONCORDANCIA`, `AUTORIZACAO` | Confirmação, verde, para deferimento, concordância e autorização. Cancelamento, vermelho, para indeferimento. Parecer sem decisão conhecida usa documento cinza. |
| `ASSINATURA_CONFERIDA`, `ASSINATURA_REJEITADA`, `CONFERENCIA_REVOGADA`, `CONFERENCIAS_INVALIDADAS` | Escudo verde para conferência, cancelamento vermelho para rejeição e retorno laranja para revogação ou arquivamento. |
| `DEVOLUCAO`, `DEVOLUCAO_AJUSTES`, `PARECER_REABERTO`, `CONCORDANCIAS_REABERTAS`, `REGULARIZACAO_ADMINISTRATIVA`, `ELABORACAO_RECUPERADA` | Retorno, laranja |
| `PDF_REMOVIDO`, `PDF_DESATUALIZADO`, `REVISAO_DOCUMENTAL`, `REVISAO_DOCUMENTAL_NECESSARIA` | Remoção ou documento, laranja |
| `CANCELAMENTO`, `ATIVIDADE_CANCELADA`, `ORIGEM_CANCELADA`, `EXCLUSAO`, `PDF_RECUSADO` | Cancelamento ou remoção, vermelho |
| `REVISAO_PRESERVADA`, `SITUACAO_ALTERADA` e tipos novos ou legados sem mapeamento | Documento ou histórico, cinza, com descrição registrada |

### Limites dos registros e oportunidades

- A visualização e o download de PDF nas rotas `GET /:id/pdf/...` não geram evento na auditoria da AAE. A preparação da via para assinatura registra `PDF_DISPONIBILIZADO_ASSINATURA`. Avalie com os responsáveis pela auditoria se as consultas e os downloads precisam de eventos próprios e qual retenção deve ser aplicada.
- A exclusão de rascunho é registrada como `EXCLUSAO` na auditoria. A consulta da aba depende da existência da autorização e retorna HTTP 404 após a exclusão do rascunho.
- Alguns registros legados trazem apenas a descrição e, em certos fluxos, a função gravada vem do papel da etapa. Caso seja necessário comprovar a função efetivamente exercida pelo operador em toda ação, revise a captura desse dado para eventos futuros. A apresentação exibe os campos disponíveis de cada registro.
- A consulta devolve todos os eventos de uma autorização. Se o volume crescer, meça o tempo da consulta e avalie paginação por data e identificador e um índice que cubra essa ordenação.

### Arquivos e validação do histórico

- **Interface.** [`ThreeTonTimeline.js`](frontend/src/shared/components/ThreeTonTimeline.js) compartilha a apresentação. [`AutorizacaoHistorico.js`](frontend/src/components/autorizacoes/AutorizacaoHistorico.js) consulta e adapta os eventos da AAE. [`AutorizacaoEditor.js`](frontend/src/components/autorizacoes/AutorizacaoEditor.js) acomoda a linha do tempo na aba. [`HistoricoAssociadoModal.js`](frontend/src/components/cadastros/HistoricoAssociadoModal.js) usa a mesma apresentação, com os controles de origem, filtros, tabela, paginação e exportação existentes.
- **Backend.** [`autorizacaoAtividadeService.js`](backend/services/autorizacaoAtividadeService.js) ordena os eventos de auditoria para a autorização consultada.
- **Verificações.** `AutorizacaoEditor.test.js` cobre agrupamento no fuso de São Paulo, destaque, dados ausentes, textos expansíveis, criação, consulta vazia, recuperação de erro e atualização após cancelamento. `HistoricoAssociadoPage.test.js` cobre a linha do tempo do associado, navegação para a origem, filtros, paginação e exportação. `autorizacaoWorkflow.test.js` verifica pelo HTTP a ordem por data e identificador, o histórico vazio, as permissões e os novos eventos após operações. O mesmo teste exercita devolução, reenvio, parecer, assinaturas, conferências e cancelamento. `autorizacaoAtividade.test.js` verifica o contrato de ordenação também para uma autorização legada.
- **Navegador.** A versão compilada foi verificada no Chromium com dados de teste, em tema claro e escuro, nas áreas de 1440 × 900, 390 × 740 e 844 × 390 px. A verificação cobriu a rolagem interna, a visibilidade dos marcadores e a expansão e o recolhimento dos textos.
- **Documentação.** Este guia detalha a auditoria e a [visão geral do módulo](AUTORIZACOES_ATIVIDADES_EXTERNAS.md) aponta para a linha do tempo.

## Migração e auditoria

A migração [016](backend/migrations/016-tramitacao-sequencial-autorizacoes.sql) é registrada pelo migrador existente. Ela numera as versões arquivadas, identifica a via vigente de autorizações históricas concluídas como definitiva, preserva as situações terminais, mantém pareceres e conferências e sinaliza as tramitações antigas cuja ordem e autoria não podem ser reconstruídas. ADMIN pode revisar a documentação e reabrir a elaboração mediante justificativa. Datas, autores e resultados ausentes permanecem sem preenchimento.

A migração [017](backend/migrations/017-enquadramento-rascunhos-autorizacoes.sql) inclui os rascunhos antigos sem emissão e sem parecer na elaboração sequencial, usando a data de criação registrada. Tramitações antigas sem etapa conclusiva e com parecer prévio passam pela revisão administrativa.

A migração [018](backend/migrations/018-recuperar-elaboracao-apos-emissao.sql) corrige o caso em que a emissão já tinha numerado o rascunho quando a migração 016 o classificou como revisão administrativa. Ela recupera a elaboração dos rascunhos guiados com padrão emitido e sem registro de envio, parecer, conferência, conclusão ou derivada gerada. A recuperação incrementa a versão de concorrência e registra a mudança na auditoria. Os PDFs e as evidências arquivadas ficam disponíveis pelo histórico. Casos ambíguos continuam sujeitos à revisão administrativa.

A migração [019](backend/migrations/019-revisoes-ajustes-autorizacoes.sql) inclui a nova situação, registra a revisão da autorização nos PDFs existentes e cria `AUTORIZACAOATIVIDADEREVISAO`. Os registros existentes conservam seus estados, pareceres e conferências. A versão já registrada na autorização identifica os PDFs migrados.

- `revisao` identifica o ciclo de trabalho da mesma AAE e avança uma vez a cada devolução para ajustes. `revisao_dados` identifica o conteúdo relevante para o PDF e muda se houver alteração que exija reemissão. `versao_documento` identifica cada via gerada ou recebida. `versao` controla a concorrência das alterações.
- A devolução conserva um retrato dos dados submetidos, vínculos, seleção, parecer, documentos e conferências. As vias ficam acessíveis em **Documentação**, com indicação de revisão anterior. Assinaturas declaradas, hashes e conferências ficam na auditoria e no arquivo correspondente. A nova revisão começa sem via vigente. A validação do arquivo e a cadeia de assinaturas usam a via da revisão atual. O PDF detalhado exibe a revisão no rodapé. A identificação do padrão fica no sistema.

Para diagnosticar a base após a migração, consulte `GET /diagnostico` com ADMIN ou, a partir de `backend`, execute com a configuração do banco que será consultado.

```powershell
node -e "const db=require('./database'); require('./services/autorizacaoDiagnostico').diagnosticar().then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.close())"
```

Os testes de integração usam bancos locais vazios com nome `scountas_aae_teste_*`. Execute as suítes de workflow, autorizações individuais e compartilhadas com um banco distinto por suíte. `TESTAR_PDF_WORKFLOW=1` usa o renderizador Chromium nas suítes de workflow. `AAE_OPENSSL` habilita o teste de assinatura digital com certificado sintético em `test/autorizacaoIntegridadePdf.test.js`. A validação institucional com documentos assinados no GOV.BR ou ICP-Brasil usa o [VALIDAR do ITI](https://validar.iti.gov.br/).

### Validação da devolução para ajustes

`backend/test/autorizacaoWorkflow.test.js` cobre devolução antes e depois do parecer, dois ciclos, escopo e HTTP autenticado, emissão e reenvio, assinaturas antigas, concorrência, revisão das derivadas e indeferimento. Na interface, confira o alerta da chefia, os diálogos de parecer e reenvio, a comparação, o histórico das vias e o atalho filtrado no dashboard.

### Arquivos da devolução para ajustes

- **Criados.** `backend/migrations/019-revisoes-ajustes-autorizacoes.sql` e `backend/services/autorizacaoRevisoes.js`.
- **Backend.** `backend/routes/autorizacaoAtividadeRoutes.js` e, em `backend/services`, `migrarAutorizacoes.js`, `autorizacaoAtividadeService.js`, `autorizacaoDados.js`, `autorizacaoDiagnostico.js`, `autorizacaoDocumentos.js`, `autorizacaoWorkflow.js`, `autorizacaoIntegridadePdf.js`, `autorizacaoCompartilhada.js`, `autorizacaoIntegracaoAtividade.js` e `autorizacaoNotificacoes.js`.
- **Interface.** Em `frontend/src/components/autorizacoes`, `AutorizacaoCampos.js`, `AutorizacaoDocumentos.js`, `AutorizacaoEditor.js`, `AutorizacaoIndicadores.js`, `AutorizacaoWorkflow.js`, `AutorizacoesPage.js` e `autorizacaoUi.js`. O dashboard e os chips usam também `frontend/src/components/cadastros/DashboardPage.js` e `frontend/src/components/ui/InfoBadge.js`.
- **Testes.** `backend/test/autorizacaoWorkflow.test.js`, `backend/test/autorizacaoAtividade.test.js`, `backend/test/autorizacaoIntegridadePdf.test.js` e `frontend/src/components/autorizacoes/AutorizacaoEditor.test.js`.
- **Documentação.** `WORKFLOW_AUTORIZACOES.md` e `AUTORIZACOES_ATIVIDADES_EXTERNAS.md`.

## Arquivos do ajuste de elaboração e emissão

- **Configurações gerais:** `frontend/src/components/cadastros/ParametroPage.js`, `backend/routes/creditoRoutes.js` e `backend/services/creditoService.js`.
- **Modelo padrão:** `backend/services/autorizacaoPdf.js`, `backend/services/autorizacaoPadraoTemplate.js` e `frontend/src/components/relatorio/montarCabecalhoRelatorio.js`.
- **Tramitação e documentos:** `autorizacaoAtividadeService.js`, `autorizacaoDados.js`, `autorizacaoDocumentos.js`, `autorizacaoWorkflow.js` e `autorizacaoCompartilhada.js` em `backend/services`.
- **Interface:** `AutorizacaoEditor.js`, `AutorizacaoDocumentos.js` e `AutorizacaoWorkflow.js` em `frontend/src/components/autorizacoes`.
- **Dados históricos:** `backend/migrations/018-recuperar-elaboracao-apos-emissao.sql` e `backend/services/migrarAutorizacoes.js`.
- **Testes:** `autorizacaoAtividade.test.js`, `autorizacaoPdf.test.js` e `autorizacaoWorkflow.test.js` em `backend/test`, além de `frontend/src/components/autorizacoes/AutorizacaoEditor.test.js`.
- **Documentação:** `WORKFLOW_AUTORIZACOES.md` e `AUTORIZACOES_ATIVIDADES_EXTERNAS.md`.

## Arquivos da tramitação sequencial original

- **Migrações:** `backend/migrations/016-tramitacao-sequencial-autorizacoes.sql`, `backend/migrations/017-enquadramento-rascunhos-autorizacoes.sql` e `backend/services/migrarAutorizacoes.js`.
- **Workflow e evidências:** `backend/services/autorizacaoWorkflow.js`, `autorizacaoDocumentos.js`, `autorizacaoIntegridadePdf.js` e `autorizacaoDiagnostico.js`.
- **Cadastro, acesso e integrações:** `backend/routes/autorizacaoAtividadeRoutes.js` e os serviços `autorizacaoAtividadeService.js`, `autorizacaoConfiguracao.js`, `autorizacaoCompartilhada.js` e `autorizacaoNotificacoes.js`.
- **Interface:** `AutorizacaoWorkflow.js`, `AutorizacaoDocumentos.js`, `AutorizacaoEditor.js`, `AutorizacaoIndicadores.js`, `AutorizacaoSecoes.js`, `AutorizacoesPage.js` e `autorizacaoUi.js` em `frontend/src/components/autorizacoes`, além de `frontend/src/components/ui/InfoBadge.js`.
- **Testes:** `backend/test/autorizacaoWorkflow.test.js`, `backend/test/autorizacaoIntegridadePdf.test.js` e `frontend/src/components/autorizacoes/AutorizacaoEditor.test.js`.
- **Documentação:** `WORKFLOW_AUTORIZACOES.md` e `AUTORIZACOES_ATIVIDADES_EXTERNAS.md`.
