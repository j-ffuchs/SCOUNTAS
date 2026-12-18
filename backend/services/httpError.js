function fail(status, message, dadosPublicos) {
  const error = new Error(message);
  error.status = status;
  error.dadosPublicos = dadosPublicos;
  throw error;
}

function asyncRoute(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch((err) => {
      if (err.status) {
        return res.status(err.status).json({ ...err.dadosPublicos, message: err.message });
      }
      if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ message: 'Já existe um registro com estes dados.' });
      }
      if (err.name === 'SequelizeForeignKeyConstraintError') {
        return res.status(409).json({ message: 'Este registro está em uso e não pode ser excluído.' });
      }
      console.error(err);
      return res.status(500).json({ message: 'Erro interno.' });
    });
  };
}

module.exports = {
  fail,
  asyncRoute,
};
