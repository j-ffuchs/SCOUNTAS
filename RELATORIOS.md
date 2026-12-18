# Relatórios impressos

Os relatórios do ScountaS imprimem os dados do Grupo Escoteiro e os logotipos do grupo e da União dos Escoteiros do Brasil configurados em **Configurações gerais → Identidade Institucional**.

Os dados ficam em `PARAMETRO`:

- `GRUPO_NOME` — nome do Grupo Escoteiro
- `GRUPO_NUMERAL` — numeral / UF
- `GRUPO_CNPJ` — CNPJ
- `GRUPO_ENDERECO` — endereço completo
- `GRUPO_LOGO_DADOS` e `GRUPO_LOGO_UEB` — logotipos PNG, JPG ou WebP de até 1,5 MB cada. O logotipo do grupo já armazenado em `backend/data/grupo-logo` continua disponível por `GRUPO_LOGO_TIPO` até ser substituído ou removido.

A leitura para quem está autenticado é `GET /api/grupo`. As imagens ficam em `GET /api/grupo/logo` e `GET /api/grupo/logo-ueb`.

`CabecalhoRelatorio` preserva a proporção das imagens no espaço de 72×72 e exibe o logotipo da UEB à direita. Sem o logotipo do grupo, aparece o selo GE.

Ao criar um novo relatório:

- o documento fica dentro de um elemento com a classe `relatorio-print`;
- o cabeçalho é o componente `CabecalhoRelatorio` de `frontend/src/components/relatorio/CabecalhoRelatorio`, com a prop `titulo`;
- botões e filtros da tela ficam com a classe `no-print`;
- a impressão usa `document.body.classList.add('imprimindo-relatorio')` e `window.print()`;
- a tabela do documento é uma tabela simples de impressão, não uma grade de trabalho.

O visual do cabeçalho está em `frontend/src/components/relatorio/cabecalhoRelatorio.css`, importado por `frontend/src/index.css`, nas classes `relatorio-cabecalho`, `relatorio-marca` e `relatorio-faixa`. A marcação é compartilhada por `montarCabecalhoRelatorio.js`. Não crie outro cabeçalho de relatório.

## Recibos de utilização de créditos

O servidor usa a mesma marcação e folha de estilos para gerar os PDFs com Chromium. A implantação deve incluir os dois arquivos compartilhados do cabeçalho no caminho acima. Instale as dependências do backend com Node.js 22.12 ou posterior. Configure `PUPPETEER_EXECUTABLE_PATH` se o Chrome, Chromium ou Edge estiver instalado fora dos caminhos padrão. A conta que executa o servidor precisa conseguir iniciar o navegador em modo headless.

O sequencial global é formado pelo identificador do recibo e pelo ano de emissão em São Paulo. A data de utilização vem da baixa. Os saldos são apurados com a carteira existente. No saldo anterior de cada recibo, a reserva do próprio item é reintegrada ao saldo disponível e os demais compromissos são mantidos. O saldo posterior é apurado depois que as reservas da baixa viram consumos.

Na primeira consulta, o servidor guarda o PDF produzido para reutilizá-lo nas próximas vias. A consulta de um recibo estornado apresenta uma via identificada com o estorno registrado na solicitação. O arquivo original permanece preservado quando já foi gerado.

A inicialização cria as tabelas de recibos e instala as proteções de imutabilidade. Baixas anteriores à implantação podem ter parcelas consumidas e histórico de eventos, mas esse histórico não inclui os saldos disponíveis nos dois momentos nem todos os dados cadastrais da época. A API sinaliza dados históricos incompletos para esses documentos.

Para retificar um recibo da versão que contabilizava a própria reserva no saldo anterior, identifique os registros com consumo positivo e saldos iguais. Confira os vínculos da baixa e do item e concilie as parcelas originais consumidas com o total histórico do recibo. Quando a conciliação confirmar os dados, o saldo anterior retificado é o saldo posterior gravado na baixa mais o consumo comprovado daquele item. A retificação deve registrar os valores, as evidências, o responsável e a data em um registro vinculado ao recibo original, com PDF próprio e preservação dos arquivos arquivados.

## Documentos dos caixas coletivos

Os recibos em PDF estão disponíveis após efetivação de doações, liberações, transferências, pagamentos de reembolso e resultados de eventos ou atividades. Para extrair o demonstrativo de uma prestação, abra **Documentos em PDF** e selecione, quando aplicável, a seção. O relatório inclui composição do rateio, responsáveis, reembolsos, aprovações e manifestações registradas. O cabeçalho usa a identificação do grupo configurada no SCOUNTAS.

Os saldos impressos correspondem às partidas registradas no razão. O recibo de uma liberação pode identificar a parcela recebida de outro caixa e mantém os saldos desse caixa restritos. Documentos estornados preservam a operação original e indicam o estorno.

## Autorizações de Atividades Externas

O padrão usa o número e os signatários da autorização emitida. Na origem, a descrição de participantes acrescenta os nomes das seções convidadas. A versão 3 do modelo oficial é arquivada na emissão com o hash dos bytes. O detalhado organiza os jovens por ramo e seção com totais distintos. Nas derivadas, identifica a organizadora e lista os jovens da própria seção. [Autorizações de atividades externas](AUTORIZACOES_ATIVIDADES_EXTERNAS.md#modelagem-segurança-e-auditoria)

A Autorização Padrão usa a variação institucional do cabeçalho compartilhado e o Chromium configurado para os recibos. O PDF original fica arquivado na emissão, com identificação da versão na própria via. A Autorização Detalhada usa o cabeçalho habitual e é gerada para consulta. Consulte [versões e integridade](WORKFLOW_AUTORIZACOES.md#versões-e-integridade).

