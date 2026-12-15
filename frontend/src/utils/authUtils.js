const routePermissions = { "/logs": "audit.read", "/analytics": "audit.read", "/vault": "vault.manage" };

export function canAccessRoute(role, path, permissions = []) {
  if (!role) return false;
  const permission = routePermissions[path];
  return !permission || role === "admin" || permissions.includes(permission);
}
