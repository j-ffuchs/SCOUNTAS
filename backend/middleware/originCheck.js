function allowedOrigin() {
  return process.env.FRONTEND_URL || 'http://localhost:3001';
}

function originCheck(req, res, next) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    return next();
  }
  const origin = req.get('origin');
  if (origin !== allowedOrigin()) {
    return res.status(403).json({ message: 'Origem não permitida.' });
  }
  return next();
}

module.exports = {
  originCheck,
  allowedOrigin,
};
