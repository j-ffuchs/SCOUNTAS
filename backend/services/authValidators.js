const COMMON_PASSWORDS = new Set([
  '1234567890',
  '123456789',
  'password123',
  'senha12345',
  'qwertyuiop',
  'abcdefghij',
  '1111111111',
  '0000000000',
  'admin12345',
]);

function validateInscricao(value) {
  const inscricao = String(value || '').trim();
  if (!inscricao || inscricao.length > 40) {
    return { error: 'Informe o nº de inscrição da UEB.' };
  }
  if (inscricao.toUpperCase() === 'ADMIN') {
    return { inscricao: 'ADMIN' };
  }
  if (!/^[A-Za-z0-9.\-]+$/.test(inscricao)) {
    return { error: 'Nº de inscrição inválido.' };
  }
  return { inscricao };
}

function validatePassword(value) {
  const password = String(value || '');
  if (password.length < 10 || password.length > 128) {
    return { error: 'A senha deve ter entre 10 e 128 caracteres.' };
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return { error: 'Escolha uma senha menos comum.' };
  }
  return { password };
}

module.exports = {
  validateInscricao,
  validatePassword,
};
