export function isAdmin(user) {
  return user?.perfil === 'ADMIN';
}

export function isDirigente(user) {
  return user?.perfil === 'ASSOCIADO' && user.categoria === 'Dirigente';
}

export function hasMenu(user, ...ids) {
  return isAdmin(user) || ids.some((id) => user?.menus?.includes(id));
}

function itemVisible(item, user) {
  if (item.somenteAdmin) return isAdmin(user);
  if (isAdmin(user) || isDirigente(user) || Array.isArray(user?.menus)) return hasMenu(user, ...[].concat(item.menuId));
  if (item.gestor) return false;
  if (item.staff) return user?.perfil !== 'RESPONSAVEL';
  return true;
}

export function visibleNav(items, user) {
  return items.flatMap((item) => {
    if (!item.children) return itemVisible(item, user) ? [item] : [];
    const children = item.children.filter((child) => itemVisible(child, user));
    return children.length ? [{ ...item, children }] : [];
  });
}
