// All permission codes; SUPER_ADMIN implicitly holds everything.
// Standalone (no imports) so guards, modules, and seeds can share it without cycles.
export const PERMISSION_CODES = [
  'visit.create', 'visit.read', 'visit.update', 'visit.approve',
  'visitor.read', 'visitor.directory', 'visitor.create', 'visitor.blacklist',
  'checkin.execute', 'checkout.execute',
  'branch.manage', 'branch.emergency.set', 'role.assign',
  'report.read', 'report.send', 'visit.pre_register', 'visit.walk_in', 'presence.read', 'audit.read', 'screening.manage', 'employee.manage',
] as const;

export type Permission = typeof PERMISSION_CODES[number];
