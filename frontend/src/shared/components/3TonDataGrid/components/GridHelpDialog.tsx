import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { Dialog, DialogContent, DialogTitle, Typography } from '@mui/material'

interface GridHelpDialogProps {
  open: boolean
  onClose: () => void
}

interface HelpSection {
  title: string
  intro?: string
  items: readonly string[]
}

const SECTIONS: readonly HelpSection[] = [
  {
    title: 'Pesquisa',
    intro:
      'A barra de pesquisa procura nas colunas da lista. Com uma coluna escolhida, pesquisa só nela; sem coluna escolhida, usa a pesquisa geral. Cada Enter cria uma etiqueta, e todas são consideradas na consulta.',
    items: [
      'Ctrl+F retorna à barra para uma busca geral, sem escolher a coluna da célula. Digitar ou colar diretamente numa célula sugere essa coluna e preserva o texto digitado.',
      'Texto: parte do nome, da cidade, da situação, Sim ou Não. Maiúsculas, minúsculas e acentos valem do mesmo jeito.',
      'Data como na tela: 01/09/2026 ou 1/9/2026. Mês e ano: 09/2026. Só o ano: 2026. HOJE e ONTEM também valem.',
      'Valor como na tela: 10,50 ou R$ 10,50.',
      'Várias palavras separadas por espaço viram várias etiquetas. Para uma frase com espaço, use aspas: "nome completo".',
      'O botão ? ao lado da barra abre a ajuda só da pesquisa. /? faz o mesmo com o cursor na barra.',
    ],
  },
  {
    title: 'Filtrar uma coluna só',
    intro: 'Digite = na barra de pesquisa. A lista de colunas abre na hora.',
    items: [
      'Digite parte do nome para achar a coluna. Escolha com Enter, com as setas ou com um clique.',
      'Digite o valor e pressione Enter. A etiqueta fica "Nome da coluna: valor" e vale só para essa coluna.',
      'Esc, ou Backspace com o valor vazio, cancela a coluna escolhida.',
      'Exemplo: =Cadastro, Enter, 01/09/2026, Enter. A lista fica só com o cadastro dessa data.',
    ],
  },
  {
    title: 'Comparar valores',
    intro: 'Nas colunas de dinheiro e decimais, o sinal fica no início do termo:',
    items: [
      '>10000 — maior que o valor.',
      '<10000 — menor que o valor.',
      '>=10000 — maior ou igual. <=10000 — menor ou igual.',
      '-10000 ou <>10000 — diferente desse valor.',
    ],
  },
  {
    title: 'Etiquetas da pesquisa',
    items: [
      'Clique na etiqueta para removê-la.',
      'Botão direito liga ou desliga. Desligada, ela fica de lado e deixa de filtrar.',
      'Backspace com o campo vazio remove a última etiqueta.',
      'Ctrl+Z desfaz. * e Enter limpam todas as etiquetas.',
    ],
  },
  {
    title: 'Navegar na lista',
    items: [
      'Setas para cima e para baixo: linha anterior e próxima. Setas para os lados: coluna anterior e próxima.',
      'Home e End: primeira e última coluna. Ctrl+Home e Ctrl+End: primeira e última linha.',
      'Page Up e Page Down: uma tela de linhas.',
      'Enter ou duplo clique: abre o registro. Se a célula puder ser alterada, Enter entra em edição.',
      'Alt+seta para baixo: menu da coluna. Botão direito ou Shift+F10: menu da linha.',
      'Esc fecha menu, edição e diálogos.',
    ],
  },
  {
    title: 'Ordenar',
    items: [
      'Clique no título da coluna: crescente, depois decrescente, depois sem ordem.',
      'Shift+clique adiciona uma segunda ordenação.',
      'No menu da coluna: Ordenar crescente, Ordenar decrescente ou Remover ordenação.',
    ],
  },
  {
    title: 'Colunas',
    items: [
      'Arraste a borda do título para mudar a largura. Duplo clique na borda ajusta ao conteúdo.',
      'Arraste o título para mudar a ordem das colunas.',
      'Botão Colunas: mostrar, ocultar e reordenar.',
      'Menu da coluna: fixar à esquerda, mover, ocultar e ajustar esta coluna. Ajustar todas fica no menu do grid.',
    ],
  },
  {
    title: 'Seleção e cópia',
    items: [
      'Quando a tela permite marcar várias linhas: checkbox, Espaço, Ctrl+clique, Shift+clique e Ctrl+A na página atual.',
      'Ctrl+C copia a célula em foco. Ctrl+Shift+C copia as linhas marcadas (ou a linha em foco).',
      'No menu do botão direito: Copiar célula, Copiar linha e Copiar selecionadas. O texto cola no Excel.',
    ],
  },
  {
    title: 'Exportar',
    items: [
      'O botão Exportar grava o que está visível, na ordem atual das colunas.',
      'Formatos: CSV (Excel), texto separado por tabulação, HTML e XML.',
      'Dá para escolher a página atual, as linhas filtradas ou as selecionadas, conforme a tela.',
    ],
  },
  {
    title: 'Agrupar',
    items: [
      'No menu da coluna: Agrupar por esta coluna.',
      'Enter, ou as setas para os lados, expande e recolhe o grupo.',
      'No menu do grid: Expandir todos e Recolher todos.',
      'Em Mais opções: Remover agrupamento.',
    ],
  },
  {
    title: 'Edição, inclusão e exclusão',
    items: [
      'Quando a célula puder ser alterada: clique, digite ou cole para editar; F2 e Enter também abrem a edição. Enter grava, Esc cancela, Tab vai para a próxima célula editável. Nas colunas somente de leitura, digitar ou colar continua pesquisando.',
      'Insert inclui um registro, quando a tela oferece esse botão.',
      'Delete exclui a linha em foco e pede confirmação.',
      'F5 atualiza a lista.',
    ],
  },
  {
    title: 'Aparência e visão salva',
    items: [
      'As linhas são zebradas para facilitar a leitura.',
      'A densidade alterna linhas mais baixas e mais altas, pela barra de ferramentas ou pelo menu de contexto (botão direito/Shift+F10).',
      'O botão de quebra de linha deixa o texto da célula ocupar mais de uma linha.',
      'Larguras, ordem, colunas ocultas, ordenação e densidade são salvas nesta tela quando ela permite. Em Mais opções: Salvar visão atual, Restaurar layout padrão e Limpar preferências pessoais.',
    ],
  },
  {
    title: 'Totais e páginas',
    items: [
      'No menu da coluna, abra Sumário desta coluna para escolher soma, média, mínimo, máximo ou contagem. Em Mais opções, Configurar sumários reúne todas as colunas. Nenhum remove o cálculo.',
      'Quantidade de registros conta as linhas, inclusive campos vazios; Valores preenchidos conta somente os campos com valor.',
      'Em Mais opções, escolha linhas filtradas, página atual ou selecionadas. O rodapé informa o conjunto calculado; em listas paginadas, um sumário personalizado usa apenas a página carregada.',
      'A escolha é salva junto com a visão pessoal quando a tela permite. Restaurar layout padrão recupera os sumários originais.',
      'No rodapé, escolha a página e quantas linhas aparecem por vez.',
      'Para ir direto a uma página, informe o número no campo Página e pressione Enter ou clique em Ir. Esc desfaz o número em edição.',
    ],
  },
]

export function GridHelpDialog({ open, onClose }: GridHelpDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="grid-help-title" maxWidth="sm" fullWidth>
      <DialogTitle id="grid-help-title">Ajuda do grid</DialogTitle>
      <DialogContent dividers>
        {SECTIONS.map((section, index) => (
          <section key={section.title}>
            <Typography variant="subtitle2" sx={{ mt: index === 0 ? 0 : 2, mb: 0.5 }}>
              {section.title}
            </Typography>
            {section.intro ? (
              <Typography variant="body2" sx={{ mb: 1 }}>
                {section.intro}
              </Typography>
            ) : null}
            <Typography variant="body2" component="ul" sx={{ pl: 2.5, m: 0 }}>
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </Typography>
          </section>
        ))}
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="close" onClick={onClose} autoFocus>
          Fechar
        </ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>
  )
}
