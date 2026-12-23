import { DocumentBuilder, OpenAPIObject } from '@nestjs/swagger';
import type { OperationObject, ParameterObject, ReferenceObject, SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';

type Schema = SchemaObject | ReferenceObject;
const str: SchemaObject = { type: 'string' };
const date: SchemaObject = { type: 'string', format: 'date-time' };
const int: SchemaObject = { type: 'integer', minimum: 0 };
const bool: SchemaObject = { type: 'boolean' };
const obj = (properties: Record<string, Schema>, required = Object.keys(properties)): SchemaObject => ({ type: 'object', properties, required });
const arr = (items: Schema): SchemaObject => ({ type: 'array', items });
const ref = (name: string): ReferenceObject => ({ $ref: `#/components/schemas/${name}` });
const enums = (...values: string[]): SchemaObject => ({ type: 'string', enum: values });
const nullable = (value: SchemaObject): SchemaObject => ({ ...value, nullable: true });
const body = (schema: Schema, example: unknown) => ({ required: true, content: { 'application/json': { schema, example } } });
const reply = (description: string, schema?: Schema, mime = 'application/json') =>
  ({ description, ...(schema && { content: { [mime]: { schema } } }) });
const parameter = (name: string, where: 'path' | 'query', example: string, required = true, schema = str): ParameterObject =>
  ({ name, in: where, required, schema, example });
const branch = parameter('branchId', 'path', 'branch-blr');
const division = parameter('division', 'query', 'Flight Test', false, { ...str, maxLength: 120 });
const state = enums('INVITED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CHECKED_IN', 'CHECKED_OUT', 'EXPIRED', 'CANCELLED');
const category = enums('MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER');
const idempotency: ParameterObject = {
  in: 'header', name: 'Idempotency-Key', schema: str, description: 'Optional. Reuse only when retrying the identical write.',
};
const failure: Record<number, [string, string]> = {
  400: ['BAD_REQUEST', 'Invalid request fields'],
  401: ['UNAUTHENTICATED', 'Missing or invalid bearer token'],
  403: ['FORBIDDEN', 'Permission, branch scope, host identity, or visit status denied the action'],
  404: ['NOT_FOUND', 'Resource not found'],
  409: ['CONFLICT', 'The visit or approval step is in a conflicting state'],
  410: ['QR_INVALID_OR_EXPIRED', 'The pass is invalid, expired, or revoked'],
  422: ['IDEMPOTENCY_KEY_REUSED', 'Invalid visit data or a key used with a different payload'],
  429: ['RATE_LIMITED', 'Too many requests'],
  503: ['SERVICE_UNAVAILABLE', 'A required service is unavailable'],
};
function operation(tag: string, summary: string, success: number, schema?: Schema | string,
  options: Partial<OperationObject> = {}, errors = [400, 401, 403, 429]): OperationObject {
  const result = typeof schema === 'string' ? ref(schema) : schema;
  return { tags: [tag], summary, ...options, responses: {
    [success]: reply('Successful response', result),
    ...Object.fromEntries(errors.map(status => {
      const [code, message] = failure[status];
      return [status, { description: message, content: { 'application/json': {
        schema: ref('Error'), example: { code, message },
      } } }];
    })),
    ...options.responses,
  } };
}

const vehicleNo = { ...str, maxLength: 24, description: 'Optional shared vehicle registration. Stored in uppercase.' };
const identityImage = { ...str, maxLength: 87500, writeOnly: true, description: 'JPEG data URL, up to 64,000 decoded bytes.' };
const identityEvidence = { ...arr(obj({ face: identityImage, governmentId: identityImage })), maxItems: 50,
  description: 'Required for walk-ins. One object per person in roster order, lead first. Omit for pre-registered visits.' };
const companions = { ...arr(ref('Companion')), maxItems: 49, description: 'Additional group members. The primary visitor is the lead.' };
const booking = { vehicleNo: nullable(vehicleNo), companions: nullable(companions), noOfPersons: { ...int, minimum: 1, maximum: 50 } };
const employeeRole = enums('HOST', 'APPROVER', 'SECURITY', 'RECEPTION', 'BRANCH_ADMIN', 'SUPER_ADMIN');
const employeeInput = {
  fullName: { ...str, minLength: 2, maxLength: 120 }, email: { ...str, format: 'email', maxLength: 255 },
  employeeCode: { ...str, minLength: 1, maxLength: 32 }, department: { ...str, maxLength: 120 },
  branchId: str, role: employeeRole,
};
const employeeExample = { fullName: 'Example Employee', email: 'employee@example.com', employeeCode: 'EMP-4082',
  department: 'Aerostructures', branchId: 'branch-blr', role: 'HOST' };
const counts =  { total: int, checkIns: int, checkOuts: int, inside: int, pending: int, overstays: int };
const brandImage = nullable({ ...str, maxLength: 6800000, description: 'JPEG, PNG or WebP data URL up to 5 MB, or null to use the default image.' });
const brandSettings = obj({ headline: { ...str, minLength: 1, maxLength: 90 }, announcement: { ...str, maxLength: 300 },
  position: enums('center', 'left', 'right'), syncHero: bool, hero: brandImage, overview: brandImage,
  logo: nullable({ ...str, maxLength: 1400000, description: 'SVG, JPEG, PNG or WebP data URL up to 1 MB, or null to use the default logo.' }),
  primaryAccentColor: { ...str, pattern: '^#[0-9A-Fa-f]{6}$' }, secondaryAccentColor: { ...str, pattern: '^#[0-9A-Fa-f]{6}$' },
  brandName: { ...str, minLength: 2, maxLength: 60 } }, ['headline', 'announcement', 'position', 'syncHero']);
const schemas: Record<string, SchemaObject> = {
  Error: obj({ code: str, message: { oneOf: [str, arr(str)] }, requestId: str, details: arr(str) }, ['code', 'message']),
  Session: obj({ accessToken: str, refreshToken: str, expiresIn: int,
    user: obj({ userId: str, tenantId: str, roles: arr(obj({ roleCode: str, branchId: nullable(str) })) }) }),
  BrandingSettings: brandSettings,
  BrandingResponse: obj({ revision: str, unchanged: bool, settings: nullable(brandSettings), updatedAt: date }, ['revision']),
  GateApproval: obj({ visitId: str, visitor: str, host: str, starts: date, remindedAt: nullable(date) }),
  Workspace: obj({ userId: str, fullName: str, isSuperAdmin: bool, permissions: arr(str), branches: arr(obj({ id: str, name: str,
    gateId: nullable(str), permissions: arr(str), approvers: arr(obj({ value: str, label: str })), hosts: arr(obj({ value: str, label: str, employeeCode: nullable(str) })) })) }),
  EmployeeInput: obj(employeeInput),
  CreateEmployee: obj({ ...employeeInput, password: { ...str, format: 'password', minLength: 16, maxLength: 128, writeOnly: true } }),
  EmployeeImport: obj({ branchId: str, rows: { ...arr(obj({
    fullName: employeeInput.fullName, email: employeeInput.email, employeeCode: employeeInput.employeeCode,
    department: employeeInput.department, password: { ...str, format: 'password', minLength: 16, maxLength: 128, writeOnly: true },
  })), minItems: 1, maxItems: 50 } }),
  EmployeeDirectory: obj({ page: int, pageSize: int, total: int, rows: arr(obj({
    id: str, fullName: str, email: str, employeeCode: nullable(str), department: nullable(str), role: nullable(employeeRole),
    branchId: nullable(str), branchName: nullable(str), active: bool, editable: bool,
  })) }),
  Visitor: obj({ fullName: { ...str, minLength: 2, maxLength: 120 }, phone: { ...str, pattern: '^\\+[1-9][0-9]{6,14}$' }, nationality: { ...str, description: 'Two-letter region code, e.g. IN or GB.' },
    email: { ...str, format: 'email' }, company: { ...str, maxLength: 120 }, division: { ...str, maxLength: 120 } }, ['fullName', 'phone', 'email']),
  Companion: obj({ fullName: { ...str, minLength: 2, maxLength: 120 }, phone: { ...str, pattern: '^\\+[1-9][0-9]{6,14}$' }, nationality: { ...str, description: 'Two-letter region code.' }, email: { ...str, format: 'email' } }, ['fullName', 'email']),
  Meeting: obj({ category, subject: { ...str, minLength: 2, maxLength: 120 },
    agenda: { ...str, minLength: 2, maxLength: 1000 }, location: { ...str, maxLength: 120 } }, ['category', 'subject', 'agenda']),
  Gadget: obj({ name: { ...str, maxLength: 120 }, serialNumber: { ...str, maxLength: 80 },
    picture: { ...str, maxLength: 48000, description: 'Optional JPEG, PNG or WebP data URL.' } }, ['name', 'serialNumber']),
  VisitInput: obj({ branchId: str, hostUserId: { ...str, description: 'Required except for Super Admin pre-registration, where the Super Admin is the host, hostEmployeeId must be their own employee ID, and the visit is pre-approved.' }, hostEmployeeId: { ...str, maxLength: 32 },
    source: enums('PRE_REG', 'WALK_IN'), assignedApproverId: { ...str, maxLength: 36,
      description: 'Active approver in the visit branch. With HOST_ONLY, records the host approval at registration and awaits the named approver.' },
    approvalPolicy: enums('AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY'),
    visitor: ref('Visitor'), identityEvidence, meeting: ref('Meeting'), gadgets: { ...arr(ref('Gadget')), maxItems: 6 },
    scheduledStart: date, scheduledEnd: date, vehicleNo, companions,
    noOfPersons: { ...booking.noOfPersons, description: 'Legacy count, used only when companions is omitted.' },
    meetingRoomId: str, notes: str, recurrenceRule: str,
  }, ['branchId', 'hostEmployeeId', 'visitor', 'meeting', 'scheduledStart', 'scheduledEnd']),
  CreatedVisit: obj({ visit: obj({ ...booking, id: str, branchId: str, status: state, purpose: category, scheduledStart: date, scheduledEnd: date }),
    qrToken: { ...str, description: 'Lead visitor signed pass token. Share with the visitor or authorised gate staff.' },
    passes: arr(obj({ personIndex: int, name: str, visitorType: str, qrToken: str })),
    hostName: str, branchName: str,
    passEmailScheduled: { ...bool, description: 'The email with the QR image was queued in the same transaction as the visit.' } }),
  ApprovalHistory: obj({ page: int, pageSize: int, total: int, approved: int, rejected: int, rows: arr(obj({
    id: str, visitId: str, status: enums('APPROVED', 'REJECTED'), decidedAt: date, comment: nullable(str),
    reviewer: nullable(str), visitor: str, company: nullable(str), host: str, division: nullable(str),
    persons: int, vehicleNo: nullable(str), gadgets: arr(ref('Gadget')),
  })) }),
  VisitorDirectory: obj({ total: int, page: int, pageSize: int, inside: int, approved: int, invited: int,
    rows: arr(obj({ id: str, visitor: str, source: enums('PRE_REG', 'WALK_IN'), status: state, company: nullable(str),
      phone: nullable(str), email: nullable(str), nationality: nullable(str), host: str, division: nullable(str), badgeNo: nullable(str),
      starts: date, checkedInAt: nullable(date), checkedOutAt: nullable(date), vehicleNo: nullable(vehicleNo),
      companions: nullable(companions), meeting: nullable({ type: 'object' }), gadgetCount: nullable(int), gadgetNames: arr(str), evidenceCount: int })) }),
  ApprovalStep: obj({ ...booking, remindedAt: nullable(date), id: str, visitId: str, visitor: str, host: str, category,
    starts: date, ends: date, branchCode: str, hostDepartment: nullable(str), nationality: nullable(str), company: nullable(str), division: nullable(str),
    email: nullable(str), phone: nullable(str), evidenceCount: int, approvalStage: nullable(enums('HOST', 'APPROVER')), canDecide: bool, visitStatus: state,
    meeting: { type: 'object', nullable: true }, gadgets: nullable(arr(ref('Gadget'))), requiresGadgetReview: bool }),
  ApprovalReminder: obj({ status: enums('QUEUED') }, ['status']),
  ApprovalDecision: obj({ status: enums('APPROVED', 'REJECTED'), visitApproved: bool, invitationQueued: bool }, ['status', 'visitApproved']),
  PassReview: obj({ ...booking, source: enums('PRE_REG','WALK_IN'), evidenceCount: int, identityMissing: bool, visitId: str, status: state, branch: str, branchId: str, host: str, starts: date, ends: date,
    approvalPolicy: str, branchApproved: bool, scannedPerson: obj({ personIndex: int, name: str, visitorType: str }),
    fields: arr(obj({ key: str, submitted: nullable(str), stored: nullable(str), match: nullable(bool) })),
    history: arr(obj({ id: str, status: state, purpose: category, scheduledStart: date, checkedInAt: nullable(date),
      checkedOutAt: nullable(date), division: nullable(str), host: str })),
    meeting: { type: 'object', nullable: true }, gadgets: arr(ref('Gadget')) }),
  GateResult: obj({ visitId: str, status: enums('CHECKED_IN', 'CHECKED_OUT'), badgeNo: nullable(str), badgeHtml: str,
    hostNotified: { ...bool, description: 'Notification was queued. SMTP delivery is asynchronous.' },
    qrToken: str, passEmailScheduled: bool }, ['visitId', 'status', 'badgeNo', 'badgeHtml', 'hostNotified']),
  PrintedPass: obj({ visitId: str, personIndex: int, badgeNo: str, badgeHtml: str }, ['visitId', 'personIndex', 'badgeNo', 'badgeHtml']),
  Presence: obj({ visit_id: str, visitor_name: str, host_name: str, badge_no: nullable(str), since: date, division: nullable(str), accounted: int, persons: int, company: nullable(str) }),
  Departure: obj({ visit_id: str, visitor_name: str, host_name: str, badge_no: nullable(str), since: nullable(date),
    checkedOutAt: date, division: nullable(str), persons: int, company: nullable(str) }),
  Activity: obj({ ...counts, branch: obj({ id: str, name: str, tenantId: str }), from: str, to: str, timezone: str,
    byDay: arr(obj({ day: str, checkins: int })), byHour: arr(obj({ hour: str, checkins: int })),
    byDivision: arr(obj({ division: nullable(str), ...counts })) }),
};

export function createOpenApi(now = Date.now()): OpenAPIObject {
  const visitStart = new Date(now + 3600_000).toISOString();
  const visitEnd = new Date(now + 7200_000).toISOString();
  const reportQuery = [branch, parameter('from', 'query', visitStart.slice(0, 10), true, { ...str, format: 'date' }),
    parameter('to', 'query', visitEnd.slice(0, 10), true, { ...str, format: 'date' }), division];
  const tokenInput = body(obj({ refreshToken: str }), { refreshToken: 'paste-refresh-token' });
  const pass = 'paste-signed-qr-token';
  const metadata = new DocumentBuilder().setTitle('HATSOFF Visitor Management API').setVersion('1.0.0')
    .setDescription([
      'Branch-scoped visitor registration, approval, gate operations, and reporting.',
      '### Local walkthrough',
      '1. Sign in under **Auth**, then paste the `accessToken` into **Authorize**.',
      '2. Register a visit and retain its visit ID and QR token. Resolve assigned approvals in order.',
      '3. Sign in as Security to review, check in, and check out. Inspect local emails in Mailpit.',
      '4. Sign in as Branch Admin for branch activity, exports, and daily reports.',
      'Seed credentials in the examples apply to local development.',
    ].join('\n\n')).addBearerAuth().addServer('/', 'Current API host').build();

  const activity = (summary: string, mime?: string) => operation('Reports', summary, 200, 'Activity', {
    parameters: reportQuery,
    description: 'Requires report.read. Dates are inclusive in the reporting timezone, with a maximum span of 93 days.',
    ...(mime && { responses: { 200: reply('Report attachment', { type: 'string', format: 'binary' }, mime) } }),
  }, [400, 401, 403, 404, 429]);
  return {
    ...metadata, openapi: '3.0.3', security: [{ bearer: [] }],
    tags: ['Health', 'Auth', 'Visits', 'Approvals', 'Check-in', 'Reports', 'Employees'].map(name => ({ name })),
    paths: {
      '/v1/branding': {
        get: operation('Branding', 'Read organization branding', 200, 'BrandingResponse', {
          security: [{}, { bearer: [] }], parameters: [parameter('revision', 'query', 'default', false)],
          description: 'Authenticated staff read their tenant settings. Anonymous sign-in pages read the designated public tenant. A matching revision returns unchanged without image data.',
        }, [401, 429]),
        patch: operation('Branding', 'Publish organization branding', 200, 'BrandingResponse', {
          description: 'Super Admin only. Changes update the sign-in page and Overview. Null images restore built-in assets.',
          requestBody: body(ref('BrandingSettings'), { headline: 'Visitor operations', announcement: 'Welcome to HATSOFF', syncHero: true,
            position: 'center', hero: null, overview: null, logo: null }),
        }),
      },
      '/v1/health/live': { get: operation('Health', 'Check API process liveness', 200, obj({ status: str }), { security: [] }) },
      '/v1/health': { get: operation('Health', 'Check API readiness', 200, obj({ status: str, service: str, uptime: { type: 'number' } }), { security: [] }, [503]) },
      '/v1/auth/login': { post: operation('Auth', 'Sign in with a staff account', 200, { oneOf: [ref('Session'), obj({ mfaRequired: bool })] }, {
        security: [], requestBody: body(obj({ email: { ...str, format: 'email' }, password: { ...str, format: 'password' } }),
          { email: 'host.ravi@hal.example.com', password: 'Dev@12345' }),
        description: 'Use the returned bearer access token for protected requests.',
      }, [400, 401, 429]) },
      '/v1/auth/refresh': { post: operation('Auth', 'Rotate a refresh token', 201, 'Session', { security: [], requestBody: tokenInput }, [400, 401, 429]) },
      '/v1/auth/logout': { post: operation('Auth', "Revoke this session's access and refresh tokens", 201, undefined, { requestBody: tokenInput }) },
      '/v1/auth/me': { get: operation('Auth', 'Read workspace permissions, branches, gates and hosts', 200, 'Workspace') },
      '/v1/auth/password-reset/request': { post: operation('Auth', 'Request an administrator-reviewed reset', 202, obj({ message: str }), {
        security: [], requestBody: body(obj({ email: { ...str, format: 'email' } }), { email: 'employee@example.test' }),
        description: 'Returns the same confirmation whether or not an eligible account matches.',
      }, [400, 429]) },
      '/v1/auth/password-reset/complete': { post: operation('Auth', 'Set a new password with a one-time token', 200, obj({ status: enums('COMPLETED') }), {
        security: [], requestBody: body(obj({ token: { ...str, minLength: 43, maxLength: 43 },
          password: { ...str, format: 'password', minLength: 5, maxLength: 128, writeOnly: true } }), {}),
      }, [400, 409, 429]) },
      '/v1/employees/password-resets': { get: operation('Employees', 'List pending reset requests in administrator scope', 200,
        arr(obj({ userId: str, email: str, fullName: str, requestedAt: date }))) },
      '/v1/employees/{id}/password-reset': { post: operation('Employees', 'Send a single-use reset link', 200, obj({ status: enums('ISSUED') }), {
        parameters: [parameter('id', 'path', 'employee-id')],
        description: 'Requires employee.manage and tenant or branch authorization. The mail relay must permit the approving administrator sender.',
      }, [401, 403, 429, 503]) },
      '/v1/employees': {
        get: operation('Employees', 'List scoped employees', 200, 'EmployeeDirectory', {
          description: 'Requires employee.manage. Results default to active accounts, newest first, six assignments per page.',
          parameters: [parameter('branchId', 'query', 'branch-blr', false), parameter('role', 'query', 'HOST', false, employeeRole),
            parameter('status', 'query', 'active', false, enums('active', 'inactive', 'all')),
            parameter('search', 'query', 'Example Employee', false), parameter('page', 'query', '1', false)],
        }),
        post: operation('Employees', 'Create an employee or administrator', 201, obj({ id: str, welcomeEmailSent: bool, welcomeEmail: str }), {
          description: 'Creates the account before attempting SMTP. welcomeEmailSent reports whether the configured mail server accepted the message; welcomeEmail is the same outcome as sent or failed. The email carries a one-time password setup link. Branch Admins create non-admin employees in their branches. Super Admins may create administrator accounts.',
          parameters: [idempotency], requestBody: body(ref('CreateEmployee'), { ...employeeExample, password: 'use-a-long-random-initial-password' }),
        }, [400, 401, 403, 404, 409, 429]),
      },
      '/v1/employees/bulk': { post: operation('Employees', 'Import a branch roster as Hosts', 201, obj({ created: int, employees: arr(obj({ id: str, email: str, welcomeEmail: str })) }), {
        description: 'Requires employee.manage in the target branch. The browser maps CSV or XLSX to these JSON fields. All rows are written atomically as HOST accounts.',
        parameters: [idempotency], requestBody: body(ref('EmployeeImport'), {
          branchId: 'branch-blr', rows: [{ fullName: employeeExample.fullName, email: employeeExample.email,
            employeeCode: employeeExample.employeeCode, department: employeeExample.department, password: 'use-a-long-random-initial-password' }],
        }),
      }, [400, 401, 403, 404, 409, 429]) },
      '/v1/employees/{id}': {
        patch: operation('Employees', 'Update an employee and role', 200, obj({ id: str }), {
          parameters: [parameter('id', 'path', 'employee-account-id'), idempotency],
          requestBody: body(ref('EmployeeInput'), employeeExample),
          description: 'Replaces a single role assignment and revokes existing access and refresh tokens.',
        }, [400, 401, 403, 404, 409, 429]),
        delete: operation('Employees', 'Deactivate an employee', 204, undefined, {
          parameters: [parameter('id', 'path', 'employee-account-id')],
          description: 'Revokes access and preserves historical visits and decisions. Self-deactivation is forbidden.',
        }, [401, 403, 404, 409, 429]),
      },
      '/v1/visits/returning-profile': { post: operation('Visits', 'Find a returning visitor in the booking branch', 200,
        obj({ profile: nullable(obj({ fullName: str, phone: nullable(str), company: nullable(str), nationality: nullable(str), division: nullable(str) })) }), {
          description: 'Requires pre-registration permission at the branch. Returns contact details from the latest matching visit or a null profile.',
          requestBody: body(obj({ branchId: str, email: { ...str, format: 'email' } }), { branchId: 'branch-blr', email: 'visitor@example.test' }),
        }) },
      '/v1/visits': { post: operation('Visits', 'Register a pre-booked visit or walk-in', 201, 'CreatedVisit', {
        description: 'Requires visit.create and the matching visit.pre_register or visit.walk_in permission. The employee ID must match the selected host. Walk-ins and visits with declared gadgets require branch approval. A walk-in also requires a face photo and government ID image for every visitor in the booking. Start cannot precede the current minute. The visitor and companions receive a QR pass by email; a pending pass does not permit entry.',
        parameters: [idempotency], requestBody: body(ref('VisitInput'), {
          branchId: 'branch-blr', hostUserId: 'user-host-ravi', hostEmployeeId: 'EMP-0005', source: 'PRE_REG',
          visitor: { fullName: 'Sample Visitor', phone: '+919000000111', email: 'visitor@example.com', division: 'Flight Test' },
          meeting: { category: 'MEETING', subject: 'Safety briefing', agenda: 'Review entry and equipment requirements', location: 'Hangar 2' },
          gadgets: [{ name: 'Laptop', serialNumber: 'EX-1234' }], scheduledStart: visitStart, scheduledEnd: visitEnd,
          approvalPolicy: 'HOST_THEN_APPROVER', vehicleNo: 'KA 01 AB 1234',
          companions: [{ fullName: 'Sample Companion', email: 'companion@example.test', phone: '+919000000112' }],
        }),
      }, [400, 401, 403, 409, 422, 429]) },
      '/v1/visits/directory': { get: operation('Visits', 'List branch visits newest first', 200, 'VisitorDirectory', {
        description: 'Requires visitor.directory for the selected branch. Results and summary counts use the same filters.',
        parameters: [parameter('branchId', 'query', 'branch-blr'), parameter('search', 'query', 'Sample visitor', false),
          parameter('page', 'query', '1', false), parameter('status', 'query', 'CHECKED_IN', false, state)],
      }) },
      '/v1/visits/{id}/identity/{index}/{kind}': { get: operation('Visits', 'Read an authorized visitor identity image', 200, undefined, {
        description: 'Available to branch directory staff and the current assigned reviewer. Lead index is 0. Successful reads are audited and responses are not cached. With S3 configured, sends a 302 to a 60-second signed URL. The app requests a JSON link with Accept: application/vnd.hatsoff.identity-link+json.',
        parameters: [parameter('id', 'path', 'visit-id'), parameter('index', 'path', '0', true, int),
          parameter('kind', 'path', 'face', true, enums('face', 'government-id'))],
        responses: {
          200: { description: 'Private JPEG or a short-lived identity link', content: {
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'application/json': { schema: obj({ url: { type: 'string', format: 'uri' }, expiresIn: int }) },
          } },
          302: { description: 'Short-lived private S3 location', headers: { Location: { schema: { type: 'string', format: 'uri' } } } },
        },
      }, [400, 401, 403, 404, 429]) },
      '/v1/approvals/history': { get: operation('Approvals', 'List recorded approval decisions', 200, 'ApprovalHistory', {
        description: 'Requires visit.approve in the branch. Hosts and approvers see their own decisions, while administrators can see all decisions in the branch. The date range is inclusive in Asia/Kolkata and limited to 93 days.',
        parameters: [{ ...branch, in: 'query' }, parameter('from', 'query', '2026-12-01'), parameter('to', 'query', '2026-12-10'),
          parameter('status', 'query', 'APPROVED', false, enums('APPROVED', 'REJECTED')),
          parameter('search', 'query', 'Sample Visitor', false), parameter('page', 'query', '1', false)],
      }) },
      '/v1/approvals/pending': { get: operation('Approvals', 'List actionable approvals for a branch', 200, arr(ref('ApprovalStep')), {
        parameters: [{ ...branch, in: 'query' }, parameter('includeTracked', 'query', 'true', false)],
        description: 'Requires visit.approve. Unresolved earlier steps block decisions. includeTracked=true adds read-only pre-registrations owned by the host or assigned to the reviewer. Reminders are first, then newest visits.',
      }) },
      '/v1/approvals/gate-queue': { get: operation('Approvals', 'List pending visits for gate staff', 200, arr(ref('GateApproval')), {
        parameters: [{ ...branch, in: 'query' }], description: 'Requires checkin.execute. Latest reminder first, then newest registrations.',
      }) },
      '/v1/approvals/visits/{visitId}/remind': { post: operation('Approvals', 'Queue a reminder for the current visit reviewer', 202, 'ApprovalReminder', {
        parameters: [parameter('visitId', 'path', 'paste-visit-id'), idempotency],
        description: 'Requires checkin.execute for the visit branch. Queues email for the assigned person or active reviewers in the assigned branch role. One reminder per step per minute. A 202 confirms queue acceptance.',
      }, [401, 403, 404, 409, 429, 503]) },
      '/v1/approvals/{stepId}/decide': { post: operation('Approvals', 'Decide an assigned step', 200, 'ApprovalDecision', {
        parameters: [parameter('stepId', 'path', 'paste-step-id'), idempotency],
        requestBody: body(obj({ decision: enums('APPROVED', 'REJECTED'), comment: { ...str, maxLength: 500 }, gadgetsReviewed: bool }, ['decision']),
          { decision: 'APPROVED', gadgetsReviewed: true }),
        description: 'Requires visit.approve and an eligible assignment. The branch reviewer must confirm gadget review when approving declared gadgets. Final approval queues a confirmed QR pass for email delivery.',
      }, [400, 401, 403, 404, 409, 429]) },
      '/v1/checkin/qr/review': { post: operation('Check-in', 'Review a visitor pass without changing presence', 200, 'PassReview', {
        description: 'Requires checkin.execute. Check the visit source. Pending pre-registrations can be verified with photos at arrival and walk-ins retain their approval requirement.',
        requestBody: body(obj({ qrToken: str }), { qrToken: pass }),
      }, [400, 401, 403, 410, 429]) },
      '/v1/checkin/qr': { post: operation('Check-in', 'Check in using a signed visitor pass', 200, 'GateResult', {
        parameters: [idempotency], requestBody: body(obj({ qrToken: str, gateId: str }), { qrToken: pass, gateId: 'gate-blr-main' }),
      }, [400, 401, 403, 409, 410, 429]) },
      '/v1/checkin/qr/arrival': { post: operation('Check-in', 'Verify pre-registered visitor arrival and issue an active pass', 200, 'GateResult', {
        description: 'Gate staff only. Capture a face photo and government ID per visitor. Eligible pre-registrations are marked inside, outstanding approval steps are skipped, and an active pass is queued for email. Rejected, revoked, blacklisted, expired, and already checked-in visits remain blocked.',
        parameters: [idempotency], requestBody: body(obj({ qrToken: str, gateId: str, identityEvidence }),
          { qrToken: pass, gateId: 'gate-blr-main', identityEvidence: [{ face: 'data:image/jpeg;base64,paste-jpeg', governmentId: 'data:image/jpeg;base64,paste-jpeg' }] }),
      }, [400, 401, 403, 409, 410, 422, 429]) },
      '/v1/checkin/qr/pass': { post: operation('Check-in', 'Print an approved visitor pass without checking in', 200, 'PrintedPass', {
        description: 'Requires checkin.execute. Re-validates approval server-side; returns 403 VISIT_NOT_APPROVED until approval is granted. Allocates and reuses the badge number; printing does not change presence.',
        parameters: [idempotency], requestBody: body(obj({ qrToken: str, gateId: str, personIndex: int, facePhoto: str }),
          { qrToken: pass, gateId: 'gate-blr-main', personIndex: 0 }),
      }, [400, 401, 403, 409, 410, 422, 429]) },
      '/v1/checkin/manual': { post: operation('Check-in', 'Check in an eligible visit by ID', 200, 'GateResult', {
        parameters: [idempotency], requestBody: body(obj({ visitId: str, gateId: str }), { visitId: 'paste-visit-id', gateId: 'gate-blr-main' }),
      }, [400, 401, 403, 409, 410, 429]) },
      '/v1/checkin/{visitId}/checkout': { post: operation('Check-in', 'Check out a visitor and clear presence', 200, 'GateResult', {
        parameters: [parameter('visitId', 'path', 'paste-visit-id'), idempotency],
      }, [400, 401, 403, 409, 429]) },
      '/v1/checkin/emergency/{branchId}/presence/{visitId}/accounted': { post: operation('Check-in', 'Update emergency roll-call for a present booking', 200, obj({ accounted: bool }), {
        description: 'Requires branch.emergency.set in the visit branch. One mark applies to the complete booking.',
        parameters: [branch, parameter('visitId', 'path', 'paste-visit-id'), idempotency],
        requestBody: body(obj({ accounted: bool }, ['accounted']), { accounted: true }),
      }, [400, 401, 403, 409, 429]) },
      '/v1/checkin/emergency/{branchId}/departures': { get: operation('Check-in', 'List today’s recent branch departures', 200, arr(ref('Departure')), {
        description: 'Requires presence.read. Up to 50 checkouts for the current India Standard Time day, newest first.', parameters: [branch],
      }) },
      '/v1/checkin/emergency/{branchId}/presence': { get: operation('Check-in', 'List current branch presence newest first', 200, arr(ref('Presence')), { parameters: [branch, division] }) },
      '/v1/reports/branches/{branchId}/activity': { get: activity('Read branch activity') },
      '/v1/reports/branches/{branchId}/activity.csv': { get: activity('Download branch activity as CSV', 'text/csv') },
      '/v1/reports/branches/{branchId}/activity.pdf': { get: activity('Download branch activity as PDF', 'application/pdf') },
      '/v1/reports/branches/{branchId}/daily/send': { post: operation('Reports', 'Send the daily report for your role', 200,
        obj({ sent: bool, recipientCount: int, reason: str }, ['sent']),
        { parameters: [branch, idempotency], description: 'Requires report.send. Delivery uses the configured SMTP relay.' },
        [400, 401, 403, 404, 429, 503]) },
    },
    components: { ...metadata.components, schemas },
  };
}
