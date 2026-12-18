require('dotenv').config();

const { Client } = require('pg');
const { Sequelize } = require('sequelize');

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variável de ambiente ausente: ${name}`);
  }
  return value;
}

function dbConfig() {
  const database = required('DB_NAME');
  if (!/^[A-Za-z0-9_]+$/.test(database)) {
    throw new Error('Nome do banco inválido.');
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    database,
    user: required('DB_USER'),
    password: required('DB_PASSWORD'),
  };
}

async function ensureDatabase() {
  const config = dbConfig();
  const client = new Client({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: 'postgres',
  });
  await client.connect();
  try {
    const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [config.database]);
    if (!existing.rowCount) {
      await client.query(`CREATE DATABASE "${config.database}"`);
    }
  } finally {
    await client.end();
  }
}

const config = dbConfig();

const sequelize = new Sequelize(config.database, config.user, config.password, {
  host: config.host,
  port: config.port,
  dialect: 'postgres',
  logging: false,
  define: {
    freezeTableName: true,
  },
});

module.exports = sequelize;
module.exports.ensureDatabase = ensureDatabase;
