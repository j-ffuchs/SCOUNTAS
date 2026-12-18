# Instruções do projeto

## Arquitetura e qualidade de software

- Atue como arquiteto e engenheiro de software. Antes de implementar, entenda o problema, os requisitos e as restrições, leia o código relevante e avalie as alternativas arquiteturais que cabem no projeto. Explique a escolha e os trade-offs quando houver impacto relevante.
- Use KISS para escolher a solução mais simples que satisfaça os requisitos. Aplique SOLID e padrões de projeto quando ajudarem a organizar responsabilidades, reduzir acoplamento ou facilitar testes e manutenção. Reutilize os padrões e componentes existentes quando forem adequados.
- Aplique Clean Code com nomes claros, responsabilidades coesas e dependências explícitas. Preserve os contratos existentes, exceto quando a mudança fizer parte do pedido.
- Valide a alteração pelos pontos de entrada reais, com as verificações e os testes aplicáveis ao projeto.

## Interfaces

- Toda nova tela deve seguir os padrões de espaçamento, responsividade, altura de controles e ações em [UI_GUIDELINES.md](UI_GUIDELINES.md).
- Use `ThreeTonActionBar` e `ThreeTonButton` nos rodapés de formulários, consultas e diálogos. Escolha a ação pela semântica e registre os rascunhos não salvos conforme o [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).
- Em listagens com filtros adicionais, use `additionalFilters` no `3TonDataGrid`. A limpeza deve preservar a pesquisa por tags e o escopo obrigatório do usuário.
