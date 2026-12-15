const ROLE_LEVEL = new Map([
  ["intern", 0],
  ["employee", 1],
  ["admin", 2]
]);

const ACCESS_LEVEL = new Map([
  ["public", 0],
  ["employee", 1],
  ["confidential", 2]
]);

export function isDemoRole(role) {
  return ROLE_LEVEL.has(role);
}

const common = ["chat.general", "chat.enterprise", "history.read", "history.delete", "scanner.use", "vault.read"];
export const builtinPermissions = {
  intern: [...common, "document.public"],
  employee: [...common, "document.public", "document.employee"],
  admin: [...common, "document.public", "document.employee", "document.confidential",
    "vault.manage", "audit.read", "incidents.read", "incidents.update"]
};
export const permissionNames = new Set(builtinPermissions.admin);

export function hasPermission(session, permission) {
  const permissions = session.permissions ?? (isDemoRole(session.role) ? builtinPermissions[session.role] : []);
  return permissions.includes(permission);
}

export function canRead(role, access, permissions) {
  if (permissions !== undefined) return ACCESS_LEVEL.has(access) && permissions.includes(`document.${access}`);
  return isDemoRole(role) &&
    ACCESS_LEVEL.has(access) &&
    ROLE_LEVEL.get(role) >= ACCESS_LEVEL.get(access);
}
