const { Ramo, Categoria, Parametro, Usuario } = require('./models');
const { hashPassword } = require('./services/passwordService');
const { validatePassword } = require('./services/authValidators');
const { CATEGORIA_DIRIGENTE } = require('./services/accessPolicy');

const RAMOS = ['Filhotes', 'Lobinho', 'Escoteiro', 'Sênior', 'Pioneiro'];
const CATEGORIAS = ['Beneficiário', 'Chefe de Seção', 'Assistente'];

async function seed() {
  if (await Ramo.count() === 0) {
    await Ramo.bulkCreate(RAMOS.map((nome) => ({ RAM_NOME: nome })));
  }
  for (const nome of CATEGORIAS) {
    const existing = await Categoria.findOne({ where: { CAT_NOME: nome } });
    if (!existing) await Categoria.create({ CAT_NOME: nome });
  }
  if (!await Categoria.findOne({ where: { CAT_DIRIGENTE: true } })) {
    await Categoria.findOrCreate({
      where: { CAT_NOME: CATEGORIA_DIRIGENTE }, defaults: { CAT_DIRIGENTE: true },
    });
  }
  const percentual = await Parametro.findOne({ where: { PAR_CHAVE: 'PERCENTUAL_CREDITO' } });
  if (!percentual) {
    await Parametro.create({ PAR_CHAVE: 'PERCENTUAL_CREDITO', PAR_VALOR: '10' });
  }

  const admin = await Usuario.findOne({ where: { USU_LOGIN: 'ADMIN' } });
  if (!admin) {
    const passwordResult = validatePassword(process.env.ADMIN_INITIAL_PASSWORD || '');
    if (passwordResult.error) {
      throw new Error(`Senha inicial do ADMIN inválida: ${passwordResult.error}`);
    }
    await Usuario.create({
      USU_LOGIN: 'ADMIN',
      USU_NOME: 'Administrador',
      USU_SENHA_HASH: await hashPassword(passwordResult.password),
      USU_PERFIL: 'ADMIN',
      USU_ATIVO: true,
    });
    console.log('Usuário ADMIN criado. Troque a senha no primeiro acesso.');
  }
}

module.exports = seed;
