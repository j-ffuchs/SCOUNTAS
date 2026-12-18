import { ThreeTonActionBar } from 'shared/components/ThreeTonActionBar';
import { ThreeTonButton } from 'shared/components/ThreeTonButton';
import { Dialog, DialogContent, DialogTitle, Typography } from '@mui/material';

function HelpBlock({ title, items }) {
  return (
    <>
      <Typography variant="subtitle2" sx={{ mt: 2, mb: 0.5 }}>{title}</Typography>
      <Typography variant="body2" component="ul" sx={{ pl: 2.5, m: 0 }}>
        {items.map((item) => <li key={item}>{item}</li>)}
      </Typography>
    </>
  );
}

export function HelpModal({ open, onClose, columnFilter = false }) {
  return (
    <Dialog open={open} onClose={onClose} aria-labelledby="tag-search-help-title" maxWidth="sm" fullWidth>
      <DialogTitle id="tag-search-help-title">Ajuda da pesquisa</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2">
          Digite o que procura e pressione Enter. Cada Enter cria uma etiqueta. A lista mostra só o que atende a todas as etiquetas ao mesmo tempo.
        </Typography>
        <Typography variant="body2" sx={{ mt: 1 }}>
          A pesquisa olha o que está escrito na tela: texto, data, mês e ano, ano e valor. Maiúsculas, minúsculas e acentos valem do mesmo jeito. HOJE e ONTEM viram a data de hoje e a de ontem.
        </Typography>
        {columnFilter && (
          <HelpBlock
            title="Filtrar uma coluna só"
            items={[
              'Digite =. A lista de colunas abre na hora.',
              'Digite parte do nome para achar a coluna. Escolha com Enter, com as setas ou com um clique.',
              'Digite o valor e pressione Enter de novo. A etiqueta fica no formato "Coluna: valor" e vale só para essa coluna.',
              'Esc, ou Backspace com o valor vazio, cancela a coluna escolhida.',
            ]}
          />
        )}
        <HelpBlock
          title="Como escrever o termo"
          items={[
            'Várias palavras separadas por espaço viram várias etiquetas.',
            'Frase com espaço: use aspas, por exemplo "nome completo".',
            '>10000 maior que o valor. <10000 menor que o valor.',
            '>=10000 maior ou igual. <=10000 menor ou igual.',
            '-10000 ou <>10000 significa diferente.',
          ]}
        />
        <HelpBlock
          title="Etiquetas"
          items={[
            'Clique na etiqueta para removê-la.',
            'Botão direito liga ou desliga. Desligada, ela fica de lado e deixa de filtrar.',
            'Backspace com o campo vazio remove a última etiqueta.',
            'Ctrl+Z desfaz a última alteração.',
            '* e Enter limpam todas as etiquetas.',
            '/? abre esta ajuda.',
          ]}
        />
      </DialogContent>
      <ThreeTonActionBar>
        <ThreeTonButton action="close" onClick={onClose} autoFocus>Fechar</ThreeTonButton>
      </ThreeTonActionBar>
    </Dialog>
  );
}
