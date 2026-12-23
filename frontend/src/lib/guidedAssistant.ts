export type GuideRole = 'HOST' | 'SECURITY' | 'RECEPTION' | 'APPROVER' | 'BRANCH_ADMIN' | 'SUPER_ADMIN';
export interface GuideField { id: string; label: string; keywords: string[]; required: boolean; instruction: string; options?: string[]; }
export interface ModuleGuide { id: string; title: string; route: string; keywords: string[]; roles: GuideRole[]; summary: string; steps: string[]; fields: GuideField[]; }
export interface GuideContext { guideId: string; fieldId?: string; }
const field = (id: string, label: string, keywords: string[], required: boolean, instruction: string, options?: string[]): GuideField =>
  ({ id, label, keywords, required, instruction, ...(options ? { options } : {}) });
export const rolePermissions: Record<GuideRole, string[]> = {
  HOST: ['visit.pre_register', 'visitor.directory'], SECURITY: ['checkin.execute', 'presence.read'],
  RECEPTION: ['visit.walk_in', 'visitor.directory'], APPROVER: ['visit.approve'],
  BRANCH_ADMIN: ['employee.manage', 'report.read', 'visitor.directory', 'visit.approve', 'presence.read'], SUPER_ADMIN: ['*'],
};
export const moduleGuides: ModuleGuide[] = [
  { id: 'pre-registration', title: 'Pre-registration', route: '/host/pre-register', keywords: ['pre register','preregister','invite','schedule','visitor type','group roster','gadget','gadgets'], roles: ['HOST','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Create a visit before the guest arrives, assign its branch and host, schedule the visit and share the generated QR pass.',
    steps: ['Enter the lead visitor profile and Visitor Type.','Add companions and vehicle information when needed.','Choose the branch, visit purpose, date and start/end times.','Complete host employee and meeting details. Do not enter gadgets here; gate staff record optional gadgets during check-in.','Review the visit and submit. The pass remains pending until required approvals are complete.'],
    fields: [
      field('fullName','Visitor full name',['visitor name','full name','name'],true,'Enter the visitor’s full name; at least 2 characters are required.'),
      field('visitorType','Visitor Type',['visitor type','type'],true,'Choose the category that best describes the visitor.',['Pilot','Contractor','Family','Auditor','Govt Delegate','General']),
      field('phone','Phone / nationality',['phone','mobile','telephone','nationality','country code'],true,'Choose the visitor nationality and enter a valid phone number. The application normalizes the number for the selected country.'),
      field('email','Visitor email',['email','mail'],true,'Enter a valid email address. This is used for visitor communications and the QR pass.'),
      field('company','Company',['company','organization'],false,'Enter the visitor’s organization; maximum 120 characters.'),
      field('division','Division/Department',['division','department'],false,'Enter the visitor’s division or department; surrounding whitespace is trimmed and the maximum is 120 characters.'),
      field('branchId','Branch',['branch','location'],true,'Select the branch where the visit will take place. Changing branch clears host and approver selections.'),
      field('purpose','Meeting category',['purpose','meeting category','category'],true,'Choose the reason for the visit.',['MEETING','INTERVIEW','VENDOR_DELIVERY','AUDIT','MAINTENANCE','OTHER']),
      field('date','Visit date',['visit date','date'],true,'Choose today or a future date. Past visit times are rejected.'),
      field('from','From / start time',['from','start time','start'],true,'Enter a 24-hour HH:mm start time; it must not be in the past.'),
      field('to','To / end time',['to','end time','end'],true,'Enter a 24-hour HH:mm end time later than the start time.'),
      field('hostUserId','Host',['host','host user'],false,'Select the employee who will host the visitor when host selection is available. Super Admin pre-registration uses its configured bypass.'),
      field('approvalPolicy','Approval policy',['approval policy','approval workflow'],true,'Choose who must approve the visit. Super Admin pre-registration is pre-approved and does not show this workflow.',['HOST_ONLY','HOST_THEN_APPROVER','APPROVER_ONLY']),
      field('assignedApproverId','Allocated approver',['approver','allocated approver'],false,'Optionally select an approver available for the selected branch.'),
      field('meetingRoomId','Meeting room',['meeting room','room'],false,'Meeting room selection is currently unavailable in this form.'),
      field('recurring','Recurrence',['recurrence','recurring','repeat'],false,'Optionally describe a recurrence pattern, for example Mon, Wed 10:00.'),
      field('vehicleNo','Vehicle No',['vehicle','vehicle number','registration number'],false,'Enter the vehicle registration; it is trimmed, uppercased and limited to 24 letters, numbers, spaces or hyphens.'),
      field('companion','Companion details',['companion','group roster','visitor count'],false,'Add each companion in the group roster. Group size is limited to 50 visitors.'),
      field('companionFullName','Additional visitor full name',['additional visitor name','companion name','companion full name'],true,'Enter each additional visitor’s full name; at least 2 characters are required.'),
      field('companionEmail','Additional visitor email',['additional visitor email','companion email'],true,'Enter a valid email address for each additional visitor; it is used for that visitor’s pass and communications.'),
      field('companionPhone','Additional visitor phone',['additional visitor phone','companion phone','companion mobile'],false,'Optionally enter each additional visitor’s phone number in a valid format for their nationality.'),
      field('companionNationality','Additional visitor nationality',['additional visitor nationality','companion nationality','companion country'],false,'Choose each additional visitor’s nationality so the phone number and identity details are interpreted correctly.'),
      field('companionVisitorType','Additional visitor Visitor Type',['additional visitor type','companion visitor type','group visitor type','each additional visitor','every additional visitor','each added visitor','additional visitor','visitor type for each additional visitor','visitor type should i choose for each additional visitor'],true,'Choose a Visitor Type separately for every added visitor. Each companion defaults to General and can be classified as Pilot, Contractor, Family, Auditor, Govt Delegate or General.'),
      field('hostEmployeeId','Host employee ID',['host employee id','employee id'],true,'Enter the host employee ID; maximum 32 characters. It is read-only in flows where the selected host supplies it.'),
      field('subject','Meeting subject',['meeting subject','subject'],true,'Enter a meeting subject of at least 2 and at most 120 characters.'),
      field('location','Location',['meeting location','location'],false,'Enter the meeting location if known; maximum 120 characters.'),
      field('agenda','Meeting agenda',['agenda','meeting agenda'],true,'Describe the meeting agenda in 2–1000 characters.'),
    ] },
  { id: 'walk-in', title: 'Walk-in registration', route: '/reception/walk-in', keywords: ['walk in','walk-in','reception','visitor type','nationality','face photo','identity capture','gadget','gadgets'], roles: ['RECEPTION','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Register a guest who has arrived without a pre-registration. A face photo and Government ID are required for each visitor before submission.',
    steps: ['Enter the lead visitor profile and Visitor Type.','Choose Indian or Foreign National and provide a valid phone number.','Capture a face photo and Government ID for the lead and each companion.','Choose the branch, host and meeting category.','Complete the host employee and meeting details. Do not add gadgets in Walk-in registration; gate staff record optional gadgets during check-in.','Review and register. The visit requires branch approval before gate entry.'],
    fields: [
      field('fullName','Visitor name',['visitor name','full name','name'],true,'Enter the visitor’s full name; at least 2 characters are required.'),
      field('visitorType','Visitor Type',['visitor type','type'],true,'Choose the category that best describes the visitor.',['Pilot','Contractor','Family','Auditor','Govt Delegate','General']),
      field('phone','Phone / nationality',['phone','mobile','nationality','country code'],true,'Choose Indian National or Foreign National and enter a valid phone number for that country.'),
      field('email','Visitor email',['email','mail'],true,'Enter a valid visitor email address.'),
      field('company','Company',['company','organization'],false,'Enter the visitor’s organization; maximum 120 characters.'),
      field('division','Division/Department',['division','department'],false,'Enter the visitor’s division or department; maximum 120 characters.'),
      field('branchId','Branch',['branch','location'],true,'Select the branch where the visitor has arrived.'),
      field('hostUserId','Host',['host','host user'],true,'Select a host from the selected branch. The selected host must have an employee ID.'),
      field('purpose','Meeting category',['purpose','meeting category'],true,'Choose the visit reason.',['MEETING','INTERVIEW','VENDOR_DELIVERY']),
      field('face','Face photo',['face','face photo','visitor photo','identity photo'],true,'Open the camera, frame the visitor’s face clearly and capture the image. Retake it if the image is unclear.'),
      field('governmentId','Government ID',['government id','id document','aadhaar','pan card','driving license'],true,'Capture a readable Government ID. Accepted types are Aadhaar Card, PAN Card and Driving License.'),
      field('companion','Companion identity',['companion','group visitor','group roster'],false,'Add each companion and capture that person’s own face photo and Government ID before registration.'),
      field('companionVisitorType','Additional visitor Visitor Type',['additional visitor type','companion visitor type','group visitor type','each additional visitor','every additional visitor','each added visitor','additional visitor','visitor type for each additional visitor','visitor type should i choose for each additional visitor'],true,'Choose a Visitor Type separately for every added visitor. Each companion defaults to General and can be classified as Pilot, Contractor, Family, Auditor, Govt Delegate or General.'),
      field('hostEmployeeId','Host employee ID',['host employee id','employee id'],true,'The selected host’s employee ID is populated in the entry details and is required.'),
      field('subject','Meeting subject',['meeting subject','subject'],true,'Enter a meeting subject of at least 2 and at most 120 characters.'),
      field('location','Location',['meeting location','location'],false,'Enter the meeting location if known; maximum 120 characters.'),
      field('agenda','Meeting agenda',['agenda','meeting agenda'],true,'Describe the agenda in 2–1000 characters.'),
    ] },
  { id: 'gate-checkin', title: 'Gate check-in', route: '/security/checkin', keywords: ['gate','check in','check-in','checkin','qr','scan','badge','gadget','gadgets','multiple gadgets','equipment photo','identity capture'], roles: ['SECURITY','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Verify a visitor pass, compare the scanned record, capture required arrival evidence and issue the active gate badge.',
    steps: ['Choose the gate branch.','Start the QR camera and scan the visitor pass to review the decoded visit.','Capture a face photo and Government ID for every pre-registered visitor. Walk-in identity evidence is already captured by Reception.','Immediately below the face photo and Government ID evidence, optionally add up to six gadgets for each visitor. Enter each device name and serial number; attach a camera photo or choose an image file if available. You can skip gadgets entirely.','Review the device list and generate the active pass. Gadget entry is optional and never replaces required identity evidence.'],
    fields: [
      field('branch','Gate branch',['branch','gate branch'],true,'Choose the branch associated with the active gate. A pass for another branch must be reviewed at its own branch.'),
      field('division','Division/Department filter',['division filter','department filter','gate division'],false,'Optionally filter the gate list to one division or department, or choose all divisions to see every visitor for the branch.'),
      field('qrToken','QR token',['qr','qr token','pass token','scan'],true,'Scan the visitor QR code with the camera, then review the visitor record before check-in.'),
      field('face','Face photo',['face','face photo','visitor photo'],true,'Capture a clear face photo for each person on a pre-registered visit.'),
      field('governmentId','Government ID',['government id','id document'],true,'Capture a readable Government ID for each person on a pre-registered visit.'),
      field('gadgets','Optional gadgets',['gadget','gadgets','multiple gadgets','equipment','serial number','gadget photo','device photo','optional gadgets'],false,'Gadgets are optional and are recorded in Gate Operations, not in Pre-registration or Walk-in registration. You can skip gadgets entirely and still check in. In Gate Operations, immediately below the face photo and Government ID evidence, choose Add gadget to add up to six devices for each visitor. Each added device needs a name and serial number; its photo is optional. Mobile devices can open the rear camera, while desktop users can select an image. You may remove an entry before check-in. Saved gadget details and photos appear in Visitor Directory visit details.')
    ] },
  { id: 'approvals', title: 'Visit approvals', route: '/approvals', keywords: ['approval','approver','approve','reject','visit request','decision note','gadget review'], roles: ['APPROVER','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Review visit requests assigned to your approval scope, verify visitor and equipment details, and record decisions.',
    steps: ['Open Visit approvals and select a branch when the selector is available.','Search by visitor, host, company or division.','Use All pending, Upcoming or Recent decisions.','Review identity, schedule, meeting and declared gadgets.','Confirm required gadget reviews before approving, or reject the visit.'],
    fields: [
      field('search','Search pending approvals',['search','visitor search','host search'],false,'Search by visitor name, host, company or division.'),
      field('branchId','Branch filter',['branch','branch filter'],false,'Select a branch. Super Admin can choose All branches; other roles remain limited to their permitted branch scope.'),
      field('view','Approval view',['pending','upcoming','recent decisions','decisions'],true,'Choose which records to display.',['All pending','Upcoming','Recent decisions']),
      field('gadgetReview','Gadget review',['gadget review','equipment review','review gadget'],true,'When equipment review is required, check every declared gadget before approving.'),
      field('decision','Decision',['approve','reject','decision'],true,'Approve or reject the current approval step. A visit may continue to another approval stage after one approval.',['Approve visit','Reject visit'])
    ] },
  { id: 'directory', title: 'Visitor directory', route: '/visitors', keywords: ['directory','visitor details','records','identity','evidence','entry status','search visitors'], roles: ['HOST','RECEPTION','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Find visitor records at an accessible branch and inspect visit, identity, equipment and entry details.',
    steps: ['Open Visitor directory.','Search by visitor name, company, host or badge.','Choose a branch and entry status.','Use View details to inspect visitor and visit information, gadget photos and identity evidence.'],
    fields: [
      field('search','Search visitors',['search','visitor name','company','host','badge'],false,'Search by name, company, host or badge number; maximum 120 characters.'),
      field('branchId','Branch',['branch','branch filter'],true,'Choose one of the branches where your role has visitor-directory permission.'),
      field('status','Entry status',['entry status','status','checked in','approved','pending'],false,'Filter by an entry status or choose All statuses.',['All statuses','INVITED','PENDING_APPROVAL','APPROVED','REJECTED','CHECKED_IN','CHECKED_OUT','EXPIRED','CANCELLED']),
      field('visitorType','Visitor Type',['visitor type','type'],false,'The visitor type selected at registration is displayed beside the visitor name in the directory.'),
      field('identity','Identity evidence',['identity','face photo','government id','evidence'],false,'View the captured face photo and Government ID in the visitor detail view.'),
      field('gadgets','Gadget photos',['gadgets','gadget photo','equipment'],false,'Gadget records are captured by Gate Operations after identity verification. Open the visit details to review each device name, serial number, visitor association and saved photo. If no gadget was added, the visit can still be checked in.')
    ] },
  { id: 'employees', title: 'Employee management', route: '/admin/employees', keywords: ['employee','staff','employee id','branch','role','bulk import','password reset'], roles: ['BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Create, edit, deactivate and import employee accounts, assign roles and branches, and manage password reset requests.',
    steps: ['Open Employee management.','Choose Single employee or Bulk import.','Complete employee identity, employee ID, department, branch and role.','Bulk imports accept CSV or XLSX rosters; default role is Host.','Review the employee directory and password-reset queue.'],
    fields: [
      field('fullName','Full name',['full name','employee name','name'],true,'Enter the employee’s full name; 2–120 characters.'),
      field('email','Email address',['email','email address'],true,'Enter a valid email address; maximum 255 characters.'),
      field('employeeCode','Employee ID',['employee id','employee code','employee number'],true,'Enter a unique employee identifier; maximum 32 characters.'),
      field('branchId','Branch',['branch','branch assignment'],true,'Choose the branch where the employee will work.'),
      field('role','System role',['role','access role','permission'],true,'Choose the least-privileged role required for the employee. Branch Admin can assign Host, Approver, Security or Reception; Super Admin can additionally assign Branch Admin and Super Admin.',['HOST','APPROVER','SECURITY','RECEPTION','BRANCH_ADMIN','SUPER_ADMIN']),
      field('department','Department',['department','division'],true,'Enter the employee’s department; maximum 120 characters.'),
      field('bulkFile','Bulk import file',['bulk import','bulk employee import','csv','xlsx','roster'],false,'Upload a CSV or XLSX roster of up to 50 employees. Required columns are Full name, Email, Employee ID and Department. Imported employees receive the Host role by default.'),
      field('employeeSearch','Search employees',['search employees','employee search','find employee'],false,'Search the employee directory by name, email or employee ID.'),
      field('branchFilter','Branch filter',['branch filter','filter by branch'],false,'Filter the employee directory to one branch, or show employees from all branches in your scope.'),
      field('roleFilter','Role filter',['role filter','filter by role'],false,'Filter the employee directory to one system role, or show all roles.'),
      field('statusFilter','Status filter',['status filter','active employees','inactive employees'],false,'Filter employees by account status, for example active or deactivated, or show all statuses.'),
      field('targetBranch','Bulk import target branch',['target branch','import branch','bulk import branch'],false,'Choose the branch imported employees will be assigned to before uploading the roster.'),
      field('passwordReset','Password reset request',['password reset','reset password','password request'],false,'The password-reset queue shows the requested employee email and request timestamp. Use the reset action to send a reset link.')
    ] },
  { id: 'reports', title: 'Admin dashboard', route: '/admin/dashboard', keywords: ['dashboard','report','analytics','footfall','overstay','export','date range','division'], roles: ['BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Review visitor activity, daily footfall, peak hours, overstays and division-level totals for a permitted branch.',
    steps: ['Open Admin dashboard.','Choose a branch and date range.','Optionally filter by Division/Department.','Review KPI cards, daily footfall, peak hours and division totals.','Export CSV/PDF or send the daily report when permitted.'],
    fields: [
      field('branch','Branch',['branch','report branch'],true,'Select a branch for which report.read permission is available.'),
      field('from','From date',['from date','start date','date range'],true,'Choose the first date in the reporting period.'),
      field('to','To date',['to date','end date'],true,'Choose the last date; it must not be earlier than the From date. The API limits report ranges to 93 days.'),
      field('division','Division/Department',['division','department'],false,'Optionally filter activity to a division or department.'),
      field('export','Export',['export','csv','pdf','download'],false,'Download the currently filtered report as CSV or PDF.'),
      field('send','Send daily report',['send daily report','email report'],false,'Send the daily report only when your branch permissions include report.send.')
    ] },
  { id: 'settings', title: 'Super Admin settings', route: '/workspace/admin/settings', keywords: ['settings','branding','logo','announcement','theme','media','accent color','brand name'], roles: ['SUPER_ADMIN'],
    summary: 'Manage organization branding, sign-in imagery, Overview announcement and portal theme accents.',
    steps: ['Open Super Admin settings.','Upload the logo and sign-in or Overview media.','Choose image position and whether the hero is shared with Overview.','Edit headline, announcement, accent color and brand display name.','Save changes to publish the settings.'],
    fields: [
      field('hero','Sign-in media',['sign-in media','hero','background image'],false,'Upload a JPEG, PNG or WebP image up to 5 MB. Choose image position: center, left or right.'),
      field('overview','Overview media',['overview media','overview banner'],false,'When Use the same image on Overview banner is enabled, the hero image is reused. Otherwise upload a separate JPEG, PNG or WebP image up to 5 MB.'),
      field('logo','Organization logo',['logo','organization logo'],false,'Upload a logo image; the form accepts SVG, JPEG, PNG or WebP up to 1 MB.'),
      field('position','Image position',['image position','position','center left right'],false,'Choose how the sign-in image is positioned in its frame: Center, Left or Right.'),
      field('syncHero','Use the same image on Overview banner',['same image','overview banner checkbox','sync hero','use same image'],false,'When checked, the sign-in image is also used on the Overview banner. Uncheck it to upload a separate Overview image.'),
      field('headline','Sign-in headline',['headline','sign in headline'],true,'Enter a sign-in headline; maximum 60 characters.'),
      field('announcement','Overview announcement',['announcement','overview announcement'],false,'Enter the announcement shown on Overview; maximum 200 characters.'),
      field('primaryAccentColor','Primary Accent Color',['accent','accent color','primary color'],true,'Choose the primary and secondary accent colors shown as a pair, for example Teal (#0ea5e9 / #06b6d4).'),
      field('secondaryAccentColor','Secondary Accent Color',['secondary accent','secondary color','accent pair'],true,'Choose the secondary accent color shown with the primary color as a pair, for example Teal (#0ea5e9 / #06b6d4). It is used for hover and gradient accents.'),
      field('brandName','Brand Name Display',['brand name','brand display'],true,'Enter the displayed organization name; 2–60 characters.')
    ] },
  { id: 'overview', title: 'Overview', route: '/', keywords: ['overview','home','workspace','workflow cards','announcement'], roles: ['HOST','SECURITY','RECEPTION','APPROVER','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Overview is the workspace landing page. It displays the organization announcement and only the workflow cards permitted for your signed-in role.',
    steps: ['Open Overview from the workspace navigation.','Read the current organization announcement.','Choose one of the workflow cards available to your role.'],
    fields: [
      field('announcement','Overview announcement',['announcement','overview message'],false,'This is published by Super Admin in branding settings and is read-only on Overview.'),
      field('workflowCards','Available workflow cards',['workflow cards','modules','available modules'],false,'Only workflows permitted by the signed-in role are shown. If a module is missing, ask an administrator to review role permissions.')
    ] },
  { id: 'emergency-rollcall', title: 'Emergency roll-call', route: '/emergency/rollcall', keywords: ['emergency','roll call','roll-call','muster','accounted','unaccounted','assembly point'], roles: ['SECURITY','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Track people currently on site during an emergency and mark each booking accounted for only after confirming every person has reached the assembly point.',
    steps: ['Open Emergency roll-call and select the branch.','Use search, Division/Department and roll-call status filters to narrow the muster list.','Confirm each visitor or group at the assembly point.','Mark a booking accounted for only when all people in it are present.','Print the muster sheet or export the CSV when needed.'],
    fields: [
      field('branch','Branch',['branch','muster branch'],true,'Choose the branch whose on-site visitors need to be accounted for.'),
      field('search','Search muster checklist',['search','visitor','host','badge','group'],false,'Search visitor, host, badge, company or individual/group label.'),
      field('division','Division/Department',['division','department'],false,'Filter the checklist to one division or choose All divisions/departments.'),
      field('filter','Roll-call status',['roll-call status','accounted','unaccounted','departed'],false,'Choose All bookings, Unaccounted, Accounted or Checked out today.'),
      field('accounted','Accounted for',['accounted for','mark accounted','assembly point'],false,'Check the box only after confirming everyone in the booking is present at the assembly point. The control is available only when branch.emergency.set permission is granted.'),
      field('export','Print or export',['print muster','export csv','muster sheet'],false,'Print the muster sheet or download the visible checklist as CSV.')
    ] },
  { id: 'approval-history', title: 'Approvals history', route: '/approvals/history', keywords: ['approval history','history','decision log','approved','rejected','reviewer','export decisions'], roles: ['APPROVER','BRANCH_ADMIN','SUPER_ADMIN'],
    summary: 'Review recorded approval decisions, filter by branch, date, visitor and decision status, and export the current page.',
    steps: ['Open Visit approvals history.','Select a branch and a valid date range.','Search by visitor, host or company.','Filter to All, Approved or Rejected decisions.','Open a decision for its comment and equipment details or export the page CSV.'],
    fields: [
      field('branch','Branch',['branch','history branch'],true,'Select an accessible branch.'),
      field('search','Search decisions',['search','visitor','host','company'],false,'Search by visitor, host or company; maximum 120 characters.'),
      field('from','From date',['from date','start date'],true,'Choose the first date for the decision history.'),
      field('to','To date',['to date','end date'],true,'Choose the last date; it must be on or after From and within the 93-day API limit.'),
      field('status','Decision',['decision status','approved','rejected'],false,'Filter to all decisions, approved decisions or rejected decisions.',['All statuses','Approved','Rejected'])
    ] }
];
export function rolesForAccess(permissions: string[], isSuperAdmin: boolean): GuideRole[] {
  if (isSuperAdmin) return ['SUPER_ADMIN'];
  return (Object.keys(rolePermissions) as GuideRole[]).filter(role => role !== 'SUPER_ADMIN' && rolePermissions[role].some(permission => permissions.includes(permission)));
}
export function guidesForRoles(roles: GuideRole[]): ModuleGuide[] {
  return moduleGuides.filter(guide => guide.roles.some(role => roles.includes(role)));
}
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
export function answerGuideQuestion(question: string, roles: GuideRole[], previous?: GuideContext): { guide: ModuleGuide; answer: string; context: GuideContext } | { unavailable: true; message: string } {
  const query = normalize(question);
  const accessible = guidesForRoles(roles);
  const guideScore = (guide: ModuleGuide) => guide.keywords.reduce((total, keyword) => total + (query.includes(normalize(keyword)) ? 2 + normalize(keyword).split(' ').length * 2 : 0), 0) + (query.includes(normalize(guide.title)) ? 5 : 0);
  const ranked = accessible.map(guide => ({ guide, score: guideScore(guide) })).sort((a, b) => b.score - a.score);
  let guide = ranked[0]?.score ? ranked[0].guide : accessible.find(item => item.id === previous?.guideId);
  if (!guide) {
    const fieldMatches = accessible.flatMap(candidate => candidate.fields.map(item => ({
      guide: candidate,
      score: item.keywords.reduce((total, keyword) => total + (query.includes(normalize(keyword)) ? 2 + normalize(keyword).split(' ').length * 2 : 0), 0) +
        (query.includes(normalize(item.label)) ? 4 : 0),
    }))).sort((a, b) => b.score - a.score);
    if (fieldMatches[0]?.score) guide = fieldMatches[0].guide;
  }
  if (!guide) {
    const restricted = moduleGuides.find(item => guideScore(item) > 0);
    return restricted
      ? { unavailable: true, message: 'That topic is outside the modules available to your current role. Contact your administrator if you need access.' }
      : { unavailable: true, message: 'I could not match that question to the local module guide. Try a module name or field label from your workspace.' };
  }
  const fieldScore = (item: GuideField) => item.keywords.reduce((total, keyword) => total + (query.includes(normalize(keyword)) ? 2 + normalize(keyword).split(' ').length * 2 : 0), 0) + (query.includes(normalize(item.label)) ? 4 : 0);
  const rankedFields = guide.fields.map(item => ({ item, score: fieldScore(item) })).sort((a, b) => b.score - a.score);
  let selected = rankedFields[0]?.score ? rankedFields[0].item : undefined;
  if (!selected && previous?.guideId === guide.id && previous.fieldId && /^(how|what|why|where|which|is it|required|optional|explain|tell me|and|it|this|that)/.test(query)) {
    selected = guide.fields.find(item => item.id === previous.fieldId);
  }
  if (!selected && /\b(fields|form fields|inputs)\b/.test(query)) {
    const fieldList = guide.fields.map(item => item.label + (item.required ? ' (required)' : ' (optional)')).join('; ');
    return { guide, answer: guide.title + ' form fields: ' + fieldList + '.', context: { guideId: guide.id } };
  }
  if (selected) {
    const required = selected.required ? 'Required field.' : 'Optional field.';
    const options = selected.options?.length ? ' Options: ' + selected.options.join(', ') + '.' : '';
    return { guide, answer: guide.title + ' — ' + selected.label + '. ' + required + ' ' + selected.instruction + options, context: { guideId: guide.id, fieldId: selected.id } };
  }
  return { guide, answer: guide.summary + ' ' + guide.steps.join(' '), context: { guideId: guide.id } };
}
export function tourForRoute(route: string, roles: GuideRole[]): ModuleGuide | undefined {
  return guidesForRoles(roles).find(guide => guide.route === route);
}
