# Ações nas notificações de créditos

O sino também entrega avisos de autorizações externas. Os avisos de geração de derivada, revisão, parecer, assinatura e cancelamento abrem o registro ao qual o destinatário tem acesso. A chave por conta, autorização, evento e referência deduplica os avisos. [Autorizações de atividades externas](AUTORIZACOES_ATIVIDADES_EXTERNAS.md#notificações)

O mesmo sino recebe os avisos de **Autorizações de Atividades Externas**. O atalho abre a autorização com a sessão atual. Consulte [destinatários e deduplicação dos avisos](AUTORIZACOES_ATIVIDADES_EXTERNAS.md#notificações).

Ao confirmar uma autorização, rejeição ou baixa, o serviço `notificacaoCreditoService.registrar` grava o evento na transação financeira. O destinatário é o chefe do documento. O campo JSONB `NTC_DADOS` guarda o resumo histórico e o identificador inteiro `solicitacaoId`. A baixa usa a situação histórica `PAGA`.

O frontend resolve a ação em `acaoNotificacaoCredito.js`. Para os três eventos conhecidos, um identificador válido habilita **Consultar solicitação**. O resolvedor escolhe o rótulo, a rota interna e o estado de navegação. Avisos antigos seguem o mesmo contrato. Um vínculo ausente ou inválido mantém o aviso disponível apenas para leitura.

O sino marca o aviso pela API existente se ele ainda estiver não lido e atualiza a contagem. O React Router abre `/solicitacoes` com `consultarSolicitacao` no estado da navegação. A tela preserva a instância da grade e consulta `GET /api/solicitacoes/:id` diretamente. A barra da grade e seus menus usam a mesma função de carregamento e o mesmo diálogo de detalhes. Uma navegação posterior cancela o carregamento anterior.

Se houver um formulário de inclusão ou edição aberto, a consulta aguarda o salvamento ou fechamento. Uma falha no carregamento do detalhe oferece a ação **Tentar novamente** na tela de solicitações.

A rota exige sessão e um dos menus de solicitações. O backend revalida esses menus e aplica as verificações de titularidade e vínculo do serviço de documentos. A consulta mostra a situação atual. A leitura do aviso altera apenas sua marca de leitura.

Para acrescentar uma ação, registre a chave estável do documento na origem do evento, associe os eventos conhecidos a um destino interno no resolvedor e reaproveite a consulta autorizada da tela de destino. Cubra nos testes documentos antigos sem vínculo, acesso revogado e o estado atual do documento. As pendências consolidadas da Baixa de Créditos continuam apontando para a aba da situação correspondente.

Eventos das solicitações de recursos usam `tipo = SOLICITACAO_CAIXA` e `caixaSolicitacaoId` no mesmo histórico de notificações. A abertura, os envios de comprovação e os pedidos de conversão avisam a tesouraria. As decisões, liberações, cancelamentos e devoluções avisam o solicitante. O atraso de comprovação é detectado ao atualizar o sino enquanto houver valor pendente e gera um aviso por conta e documento. Os atalhos aplicam as permissões de Solicitação de Recursos ou de Autorização e Baixa. [Fluxo de solicitações](CAIXAS.md#solicitações-independentes-e-recursos-de-atividades)

Os avisos coletivos usam `tipo = CAIXA`, uma origem conhecida pelo aplicativo e uma chave de deduplicação por ocorrência. Doações para conferência, prestações em análise, contestações, coberturas complementares, insuficiências e reembolsos pendentes entram na caixa de entrada da equipe autorizada. Chefias das seções recebem avisos de vínculo, conferência e mudanças no rateio, aprovação, rejeição, movimentações e estorno conforme o próprio escopo. Os links da notificação revalidam a permissão no documento.
