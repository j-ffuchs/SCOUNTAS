# Botões e barras de ações do SCOUNTAS

O tema MUI define as cores, a tipografia, as bordas e os estados interativos. Os tokens de ação ficam em [`actionTokens.ts`](frontend/src/theme/actionTokens.ts). A altura mínima é de 44 px, ou 40 px no tamanho compacto. Os ícones de ação medem 20 px e o espaçamento entre botões é de 8 px. As cores de fundo e texto da saída têm valores próprios para os temas claro e escuro.

## `ThreeTonButton` (3TonButton)

| Ações | Aparência e ícones |
| --- | --- |
| `close`, `back`, `cancel` | Fundo cinza-azulado. X, seta para trás e círculo de cancelamento. |
| `save`, `send`, `add`, `apply`, `attach`, `import` | Cor primária. Ícones de salvar, enviar, incluir, aplicar ou anexar. |
| `confirm`, `approve`, `authorize` | Sucesso. Ícones de confirmação ou aprovação. |
| `returnForAdjustment` | Atenção. Ícone de retorno para ajustes. |
| `reject`, `delete`, `reverse`, `cancelRecord` | Perigo. Ícones de bloqueio, exclusão, estorno ou cancelamento. |
| `print`, `download`, `view`, `edit`, `custom` | Contorno neutro. Ícone da operação, quando definido. |

- `action` seleciona a semântica. Use `children` para complementar o rótulo, por exemplo `Salvar rascunho` ou `Cancelar autorização`.
- `onClick` recebe o evento do MUI. Retorne a promessa da operação. Enquanto ela estiver pendente, o botão mostra progresso e a barra bloqueia outras ações. Trate os erros no fluxo que conhece a operação e deixe o usuário tentar novamente.
- `loading` cobre processamento gerenciado pelo formulário, por exemplo uma submissão nativa com `type="submit"`. Use `loadingLabel` quando a descrição da espera precisar de contexto. `useExclusiveSubmit` protege o handler também contra submissões repetidas por teclado. Preserve a validação nativa do formulário.
- `disabledReason` informa a condição que precisa ser atendida para habilitar o botão. Quando a orientação for indispensável, apresente-a também no conteúdo, perto do campo ou como aviso. Use `tooltip` para informação complementar e mantenha o texto visível nas ações principais.
- `saveShortcut` habilita **Ctrl+S** no contexto ativo. Use em persistências explícitas permitidas, com um único alvo por formulário ou diálogo. A confirmação de uma operação financeira, o envio e as ações destrutivas continuam exigindo uma ação explícita.
- Use `variant`, `color`, `startIcon` e `sx` para exceções justificadas. A ação semântica é o ponto de partida para cor, ícone, texto e ordenação. Conserve o foco visível e um nome acessível.

## `ThreeTonActionBar` (3TonActionBar)

Renderize as ações como filhos diretos ou em fragmentos. A barra mantém a ordem das ações de trabalho e move as saídas para o fim do DOM, preservando a sequência de TAB. Normalmente há uma saída. Use **Fechar** para consulta, **Voltar** quando o usuário retorna à origem e **Cancelar** para abandonar uma operação em edição. Use `cancelRecord` com um rótulo específico para cancelamentos de negócio. A barra acrescenta espaço nas transições entre ações destrutivas e as demais.

`info` acomoda informações complementares à esquerda. A quebra de linha mantém textos legíveis. Em diálogos MUI, separe `DialogContent` e a barra para que o conteúdo role e o rodapé permaneça visível. Em páginas, `sticky` fica ativo a partir do breakpoint `sm`. Use a opção em formulários longos cuja área de rolagem comporta um rodapé persistente.

```jsx
import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';

<ThreeTonActionBar info={sujo && <span role="status">Alterações não salvas</span>}>
  <ThreeTonButton action="save" type="submit" form={formId} loading={salvando} saveShortcut />
  <ThreeTonButton action="cancel" onClick={pedirSaida} disabled={salvando} />
</ThreeTonActionBar>
```

## Rascunhos e navegação

`useUnsavedChanges({ dirty, busy, enabled, onLeave, onNavigate })` registra o editor no provedor da rota autenticada e retorna o callback para o botão de saída e para `Dialog.onClose`. O MUI entrega **Esc** ao diálogo ativo. O provedor trata navegação interna, histórico do navegador e o comando de sair da conta. Em recarregamento ou fechamento de aba, o navegador exibe a confirmação padrão quando permitido. Uma operação em andamento bloqueia a saída até terminar.

Calcule `dirty` a partir dos valores editados. `useDraftChanges` compara valores serializáveis e permite atualizar a referência com `markSaved`. Para dados iniciais assíncronos, use os valores recebidos como referência antes de habilitar a edição. Inclua o estado de células abertas, itens, seleções e arquivos quando fizerem parte do rascunho. O `Dialog` legado registra as alterações por `useDialogForm`, com `markDirty` após uma interação e `markSaved` depois da gravação.

```jsx
const { dirty, markSaved } = useDraftChanges(campos);
const pedirSaida = useUnsavedChanges({ dirty: dirty || arquivosPendentes.length > 0, busy: salvando, onLeave: fechar });
const enviar = useExclusiveSubmit(async () => {
  try {
    const gravado = await gravar(campos);
    setCampos(gravado);
    markSaved(gravado);
  } catch (erro) {
    setErro(apiError(erro, 'Não foi possível salvar.'));
  }
});
```

Em caso de erro, preserve os campos e os anexos pendentes. A confirmação de saída oferece **Descartar alterações** e **Continuar editando**. A gravação continua no fluxo original, com suas verificações, permissões e etapas obrigatórias. Para operações críticas, reutilize a chave de idempotência e os contratos de concorrência já exigidos pela API.

## Contextos específicos

Os diálogos de confirmação usam `ConfirmDialog`, diretamente ou através de `ConfirmProvider`. Passe `confirmAction` para uma confirmação destrutiva ou de atenção. Dê o foco inicial à opção segura. A toolbar, os atalhos próprios, a pesquisa por tags e os filtros do `3TonDataGrid` seguem [UI_GUIDELINES.md](UI_GUIDELINES.md) e [GRIDS.md](GRIDS.md). Ações internas de abas, cartões e grades mantêm seus controles contextuais.
