export type GuideRole = 'HOST' | 'SECURITY' | 'RECEPTION' | 'APPROVER' | 'BRANCH_ADMIN' | 'SUPER_ADMIN';
export interface ModuleGuide {
  id: string; title: string; route: string; keywords: string[]; roles: GuideRole[];
  summary: string; steps: string[];
}
export const rolePermissions: Record<GuideRole, string[]> = {
  HOST: ['visit.pre_register', 'visitor.directory'],
  SECURITY: ['checkin.execute', 'presence.read'],
  RECEPTION: ['visit.walk_in', 'visitor.directory'],
  APPROVER: ['visit.approve'],
  BRANCH_ADMIN: ['employee.manage', 'report.read', 'visitor.directory', 'visit.approve'],
  SUPER_ADMIN: ['*'],
};
export const moduleGuides: ModuleGuide[] = [
  { id: 'pre-registration', title: 'Pre-registration', route: '/host/pre-register', keywords: ['pre register', 'preregister', 'invite', 'schedule', 'visitor type', 'group roster', 'gadgets'], roles: ['HOST','BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Create a visit before the guest arrives, assign its host and schedule, and share the pass.', steps: ['Open Pre-registration from the workspace.', 'Enter the visitor details and select a Visitor Type.', 'Add companions to create a group roster when needed.', 'Declare gadgets and complete the visit details.', 'Submit the registration and share the generated pass.'] },
  { id: 'walk-in', title: 'Walk-in registration', route: '/reception/walk-in', keywords: ['walk in', 'walk-in', 'reception', 'visitor type', 'nationality', 'face photo', 'identity capture'], roles: ['RECEPTION','BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Register a guest who has arrived without a pre-registration.', steps: ['Open Walk-in registration.', 'Enter visitor details and choose a Visitor Type.', 'Choose Indian or Foreign National and enter the phone details.', 'Capture the face photo and Government ID.', 'Complete visit details and submit the registration.'] },
  { id: 'gate-checkin', title: 'Gate check-in', route: '/security/checkin', keywords: ['gate', 'check in', 'check-in', 'checkin', 'qr', 'scan', 'badge', 'gadget photo'], roles: ['SECURITY','BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Verify a visitor pass, capture required evidence and issue an active gate badge.', steps: ['Open Gate operations and select the correct branch.', 'Scan or enter the visitor QR pass.', 'Verify the scanned visitor record.', 'Capture the required face photo and Government ID.', 'Optionally add a gadget photo, then generate the pass and allow entry.'] },
  { id: 'approvals', title: 'Visit approvals', route: '/approvals', keywords: ['approval', 'approver', 'approve', 'reject', 'visit request'], roles: ['APPROVER','BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Review visit requests assigned to your approval scope.', steps: ['Open Visit approvals.', 'Review visitor, host, schedule and declared equipment.', 'Open the request to inspect details.', 'Approve or reject with the required decision notes.'] },
  { id: 'directory', title: 'Visitor directory', route: '/visitors', keywords: ['directory', 'visitor details', 'records', 'identity', 'evidence'], roles: ['HOST','RECEPTION','BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Find visitor records and review their visit, identity and equipment details.', steps: ['Open Visitor directory.', 'Search by visitor, company, host or badge.', 'Choose the branch and status filters.', 'Select View details to inspect the visit and captured evidence.'] },
  { id: 'employees', title: 'Employee management', route: '/admin/employees', keywords: ['employee', 'staff', 'employee id', 'branch', 'role', 'bulk import'], roles: ['BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Manage employee profiles and workspace roles within your permitted scope.', steps: ['Open Employee management.', 'Create an employee or choose Bulk import.', 'Complete employee ID, branch and role fields.', 'Save and review the employee directory.'] },
  { id: 'reports', title: 'Admin dashboard', route: '/admin/dashboard', keywords: ['dashboard', 'report', 'analytics', 'footfall', 'overstay', 'export'], roles: ['BRANCH_ADMIN','SUPER_ADMIN'], summary: 'Review visitor activity, daily footfall, peak hours and overstays.', steps: ['Open Admin dashboard.', 'Choose a branch and reporting date range.', 'Review the activity cards and charts.', 'Export the report or send the daily report if permitted.'] },
  { id: 'settings', title: 'Super Admin settings', route: '/workspace/admin/settings', keywords: ['settings', 'branding', 'logo', 'announcement', 'theme', 'media'], roles: ['SUPER_ADMIN'], summary: 'Manage organization branding, sign-in imagery and announcements.', steps: ['Open Super Admin settings.', 'Update the logo and sign-in or overview media.', 'Edit the announcement and brand accents.', 'Save changes to publish the settings.'] },
];
export function rolesForAccess(permissions: string[], isSuperAdmin: boolean): GuideRole[] {
  if (isSuperAdmin) return ['SUPER_ADMIN'];
  return (Object.keys(rolePermissions) as GuideRole[]).filter(role => role !== 'SUPER_ADMIN' &&
    rolePermissions[role].some(permission => permissions.includes(permission)));
}
export function guidesForRoles(roles: GuideRole[]): ModuleGuide[] {
  return moduleGuides.filter(guide => guide.roles.some(role => roles.includes(role)));
}
export function answerGuideQuestion(question: string, roles: GuideRole[]): { guide: ModuleGuide; answer: string } | { unavailable: true; message: string } {
  const query = question.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ');
  const accessible = guidesForRoles(roles);
  const score = (guide: ModuleGuide) => guide.keywords.reduce((total, keyword) =>
    total + (query.includes(keyword) ? Math.max(2, keyword.split(' ').length) : 0), 0) +
    (query.includes(guide.title.toLowerCase()) ? 5 : 0);
  const ranked = accessible.map(guide => ({ guide, score: score(guide) })).sort((a, b) => b.score - a.score);
  if (ranked[0]?.score) return { guide: ranked[0].guide, answer: ranked[0].guide.summary + ' ' + ranked[0].guide.steps.join(' ') };
  const restricted = moduleGuides.find(guide => score(guide) > 0);
  return restricted
    ? { unavailable: true, message: 'That topic is outside the modules available to your current role. Contact your administrator if you need access.' }
    : { unavailable: true, message: 'I could not match that question to the local module guide. Try a module name such as approvals, walk-in, gate check-in or visitor directory.' };
}
export function tourForRoute(route: string, roles: GuideRole[]): ModuleGuide | undefined {
  return guidesForRoles(roles).find(guide => guide.route === route);
}
