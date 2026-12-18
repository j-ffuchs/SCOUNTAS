import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Dialog, ThemeProvider } from '@mui/material';
import { getContrastRatio } from '@mui/material/styles';
import { actionColors } from 'theme/actionTokens';
import { createAppTheme } from 'theme/theme';
import { ThreeTonActionBar } from './ThreeTonActionBar';
import { ThreeTonButton } from './ThreeTonButton';

let host;
let root;
const buttons = () => [...host.querySelectorAll('button')];

beforeEach(() => {
  global.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete global.IS_REACT_ACT_ENVIRONMENT;
});

test('ordena as saídas no DOM, sem classificar um cancelamento de negócio como saída', async () => {
  await act(async () => root.render(<ThreeTonActionBar info="Alterações pendentes">
    <><ThreeTonButton action="cancel" /><ThreeTonButton action="save" /></>
    {false && <ThreeTonButton action="delete" />}
    <ThreeTonButton action="cancelRecord">Cancelar solicitação</ThreeTonButton>
    <ThreeTonButton action="print" />
  </ThreeTonActionBar>));
  expect(buttons().map((button) => button.textContent)).toEqual(['Salvar', 'Cancelar solicitação', 'Imprimir', 'Cancelar']);
});

test('impede cliques repetidos e ações incompatíveis durante a operação', async () => {
  let concluir;
  const salvar = jest.fn(() => new Promise((resolve) => { concluir = resolve; }));
  const cancelar = jest.fn();
  await act(async () => root.render(<ThreeTonActionBar>
    <ThreeTonButton action="save" onClick={salvar} />
    <ThreeTonButton action="cancel" onClick={cancelar} />
  </ThreeTonActionBar>));
  await act(async () => { buttons()[0].click(); buttons()[0].click(); buttons()[1].click(); });
  expect(salvar).toHaveBeenCalledTimes(1);
  expect(cancelar).not.toHaveBeenCalled();
  expect(buttons()[0].getAttribute('aria-busy')).toBe('true');
  expect(buttons().every((button) => button.disabled)).toBe(true);
  await act(async () => concluir());
  expect(buttons().every((button) => !button.disabled)).toBe(true);
});

test('Ctrl+S salva somente no contexto ativo e respeita ações desabilitadas', async () => {
  const salvar = jest.fn();
  const confirmar = jest.fn();
  const teclado = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true }));
  const Form = ({ nested, disabled }) => <ThemeProvider theme={createAppTheme()}>
    <Dialog open>
      <input aria-label="Campo do editor" />
      <ThreeTonActionBar><ThreeTonButton action="save" onClick={salvar} saveShortcut disabled={disabled} /></ThreeTonActionBar>
      {nested && <Dialog open><input aria-label="Campo interno" />
        <ThreeTonActionBar><ThreeTonButton action="delete" onClick={confirmar} /></ThreeTonActionBar>
      </Dialog>}
    </Dialog>
  </ThemeProvider>;
  await act(async () => root.render(<Form nested />));
  await act(async () => teclado(document.querySelector('[aria-label="Campo interno"]')));
  expect(salvar).not.toHaveBeenCalled();
  expect(confirmar).not.toHaveBeenCalled();
  await act(async () => root.render(<Form />));
  await act(async () => teclado(document.querySelector('[aria-label="Campo do editor"]')));
  expect(salvar).toHaveBeenCalledTimes(1);
  await act(async () => root.render(<Form disabled />));
  await act(async () => teclado(document.querySelector('[aria-label="Campo do editor"]')));
  expect(salvar).toHaveBeenCalledTimes(1);
});

test.each(['light', 'dark'])('mantém contraste AA nos botões do tema %s', (mode) => {
  const colors = actionColors(createAppTheme(mode).palette);
  for (const background of [colors.primary, colors.success, colors.warning, colors.error]) {
    expect(getContrastRatio(background, colors.contrast)).toBeGreaterThanOrEqual(4.5);
  }
  expect(getContrastRatio(colors.exit.background, colors.exit.text)).toBeGreaterThanOrEqual(4.5);
  expect(getContrastRatio(colors.exit.hover, colors.exit.text)).toBeGreaterThanOrEqual(4.5);
});
