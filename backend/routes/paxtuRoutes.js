const { Router } = require('express');
const { asyncRoute } = require('../services/httpError');
const { importarPaxtu } = require('../services/paxtuService');

const router = Router();

function processar(confirmar) {
  return asyncRoute(async (req, res) => {
    try {
      const { status, dados } = await importarPaxtu(req.body, req.user.id, confirmar);
      res.status(status).json(dados);
    } catch (error) {
      console.error('Falha na importação PAXTU:', error.name, error.parent?.code);
      res.status(500).json({ message: confirmar
        ? 'Não foi possível importar. As alterações do lote foram revertidas.'
        : 'Não foi possível gerar a prévia da importação.' });
    }
  });
}

router.post('/previa', processar(false));
router.post('/', processar(true));

module.exports = router;
