require('dotenv').config();

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const sequelize = require('./database');
const { ensureDatabase } = require('./database');
require('./models');
const seed = require('./seed');
const migrate = require('./migrate');
const migrarCaixas = require('./services/migrarCaixas');
const { repararEstruturaParcial } = require('./services/migrarPrestacaoContas');
const { originCheck } = require('./middleware/originCheck');
const { requireAuth, requireAdmin } = require('./middleware/requireAuth');
const autorizacoesAtividades = require('./routes/autorizacaoAtividadeRoutes');

const app = express();
const PORT = Number(process.env.PORT || 5001);
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3001';

app.set('trust proxy', 1);
app.use(cors({
  origin: FRONTEND_URL,
  credentials: true,
  exposedHeaders: ['Content-Disposition'],
}));
app.use(cookieParser());
app.use('/api/grid-preferences', originCheck, requireAuth, require('./routes/gridPreferencesRoutes'));
app.put('/api/configuracoes', express.json({ limit: '5mb' }));
app.use(express.json({ limit: '4mb' }));
app.use(originCheck);

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/inicio', requireAuth, require('./routes/inicioRoutes'));
app.use('/api/notificacoes', require('./routes/notificacaoCreditoRoutes'));
app.use('/api/dashboard', requireAuth, require('./routes/dashboardRoutes'));
app.use('/api/caixas', requireAuth, require('./routes/caixaRoutes'));
app.use('/api/prestacoes-eventos', requireAuth, require('./routes/eventoContasRoutes'));
app.use('/api/prestacoes-contas', requireAuth, require('./routes/prestacaoContasRoutes'));
app.use('/api/autorizacoes-atividades', requireAuth, autorizacoesAtividades.router);
app.use('/api/configuracoes/atividades-autorizacoes', requireAuth, autorizacoesAtividades.configuracoes);
app.get('/api/municipios', requireAuth, autorizacoesAtividades.listarMunicipios);
app.use('/api/historico-associado', requireAuth, require('./routes/historicoAssociadoRoutes'));
app.use('/api/associados/importar-paxtu', requireAuth, requireAdmin, require('./routes/paxtuRoutes'));
app.use('/api', requireAuth, require('./routes/cadastroRoutes'));
app.use('/api', requireAuth, require('./routes/creditoRoutes'));
app.use('/api', requireAuth, require('./routes/baixaRoutes'));
app.use('/api', requireAuth, require('./routes/usuarioRoutes'));
app.use('/api', requireAuth, require('./routes/menuAcessoRoutes'));

app.use((req, res) => {
  res.status(404).json({ message: 'Recurso não encontrado.' });
});

async function start() {
  await ensureDatabase();
  await sequelize.authenticate();
  await migrate.renomearIndicesNotificacoes();
  await sequelize.transaction(repararEstruturaParcial);
  await sequelize.sync();
  await migrate();
  await migrarCaixas();
  await require('./services/migrarAutorizacoes')();
  await seed();
  return new Promise((resolve, reject) => {
    const server = app.listen(PORT, () => resolve(server));
    server.on('error', reject);
  });
}

if (require.main === module) {
  start()
    .then(() => {
      console.log(`ScountaS ouvindo na porta ${PORT}`);
    })
    .catch((err) => {
      console.error('Falha ao iniciar o servidor:', err);
      process.exit(1);
    });
}

module.exports = { app, start };
