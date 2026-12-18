const CATEGORIA_DIRIGENTE = 'Dirigente';

function isAdmin(user) {
  return user?.perfil === 'ADMIN';
}

function isDirigente(user) {
  return user?.perfil === 'ASSOCIADO' && user.dirigente === true;
}

function hasMenu(user, ...ids) {
  return isAdmin(user) || ids.some((id) => user?.menus?.includes(id));
}

function hasManagementScope(user, ...ids) {
  return isAdmin(user) || (isDirigente(user) && hasMenu(user, ...ids));
}

module.exports = { CATEGORIA_DIRIGENTE, isAdmin, isDirigente, hasMenu, hasManagementScope };

