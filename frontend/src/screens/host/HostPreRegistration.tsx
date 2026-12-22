import { api } from '../../lib/api';
import { visitorEmail } from '../../lib/emailSpeech';
import { refreshVisitLists } from '../../lib/visitQueries';
import { nationalityName, toVisitorPhone, VisitorPhoneFields } from '../../ui/VisitorPhoneFields';
import { BookingPanel, ReviewBooking, useBooking } from '../../ui/BookingDetails';
import { EntryDetailsFields, emptyEntry, entryPayload } from '../../ui/EntryDetails';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { ArrowRightOutlined, CalendarOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { Callout, Field, fieldError, PageHeader, Panel, PassSummary } from '../../ui/components';
import { CalendarField, purposes, TimeField, visitorTypes, WorkspaceSelect } from '../../ui/Controls';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import type { CreatedPass } from '../../ui/components';
import dayjs from 'dayjs';
import { isPastVisitTime, minuteFloor, visitTime } from '../../lib/visitTime';
import { useVisitSubmission } from '../../lib/visitSubmission';

const schema = z.object({
  hostUserId: z.string().max(36).optional(),
  fullName: z.string().min(2),
  visitorType: z.enum(['Pilot', 'Contractor', 'Family', 'Auditor', 'Govt Delegate', 'General']),
  phone: z.string(),
  nationality: z.string(),
  email: visitorEmail,
  company: z.string().max(120).optional(),
  division: z.string().trim().max(120).optional(),
  branchId: z.string().min(1),
  purpose: z.enum(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER']),
  date: z.string().min(1, 'Choose a visit date'),
  from: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Choose a start time'),
  to: z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/, 'Choose an end time'),
  approvalPolicy: z.enum(['AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY']).default('HOST_ONLY'),
  assignedApproverId: z.string().max(36).optional(),
  meetingRoomId: z.string().uuid().optional().or(z.literal('')),
  recurring: z.string().optional(),
}).refine(d => !isPastVisitTime(d.date, d.from), { message: 'Choose a start time in the current minute or later.', path: ['from'] })
  .refine((d) => d.to > d.from, { message: 'End time after start', path: ['to'] }).refine(d => Boolean(toVisitorPhone(d.phone, d.nationality)), { path: ['phone'], message: 'Choose a country and enter its phone number.' });

type SummaryRow = [string, string | undefined];
const approvalLabels = { AUTO: 'Automatic rules', HOST_ONLY: 'Host approval', HOST_THEN_APPROVER: 'Host and approver', APPROVER_ONLY: 'Approver only' };

export function HostPreRegistration() {
  const client = useQueryClient();
  const submitVisit = useVisitSubmission();
  const booking = useBooking();
  const [review, setReview] = useState<z.output<typeof schema> | null>(null);
  const [entry, setEntry] = useState(emptyEntry);
  const [imageBusy, setImageBusy] = useState(false);
  const [now, setNow] = useState(() => minuteFloor(Date.now()));
  useEffect(() => {
    const interval = window.setInterval(() => setNow(minuteFloor(Date.now())), 1000);
    return () => window.clearInterval(interval);
  }, []);
  const { data } = useWorkspace();
  const superAdmin = Boolean(data?.isSuperAdmin);
  const branches = eligibleBranches(data?.branches, 'visit.pre_register');
  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { nationality: 'IN', phone: '', branchId: branches[0]?.id, purpose: 'MEETING', visitorType: 'General', approvalPolicy: 'HOST_ONLY' } });
  const [invite, setInvite] = useState<CreatedPass | null>(null);

  const create = useMutation({
    meta: { successToast: 'Visit registered.', errorToast: 'Could not register the visit.' },
    mutationFn: (d: z.infer<typeof schema>) => submitVisit({
      branchId: d.branchId, hostUserId: superAdmin ? undefined : data?.permissions.includes('visit.walk_in') ? d.hostUserId || data?.userId : data?.userId,
      visitorType: d.visitorType,
      visitor: { fullName: d.fullName, phone: toVisitorPhone(d.phone, d.nationality), nationality: d.nationality, email: d.email, company: d.company, division: d.division || undefined },
      ...entryPayload(entry, d.purpose), source: 'PRE_REG',
      scheduledStart: visitTime(d.date, d.from).toISOString(),
      scheduledEnd: visitTime(d.date, d.to).toISOString(),
      approvalPolicy: superAdmin ? undefined : d.approvalPolicy, assignedApproverId: superAdmin ? undefined : d.assignedApproverId || undefined, meetingRoomId: d.meetingRoomId || undefined,
      ...booking.payload(), recurrenceRule: d.recurring || undefined,
    }),
    onSuccess: result => { setInvite(result); return refreshVisitLists(client); },
    onSettled: () => setReview(null),
  });

  const lookup = useMutation({
    mutationFn: (request: { email: string; branchId: string }) =>
      api.post<{ profile: { fullName: string; phone: string; nationality: string | null; company: string | null; division: string | null } | null }>(
        '/visits/returning-profile', request).then(({ data }) => data.profile),
    onSuccess: (profile, request) => {
      if (request.email !== form.getValues('email')?.trim() || request.branchId !== form.getValues('branchId') || !profile) return;
      const fresh = form.getValues();
      if (!fresh.fullName?.trim()) form.setValue('fullName', profile.fullName, { shouldValidate: true });
      if (!fresh.phone?.trim() && !form.getFieldState('nationality').isDirty) {
        if (profile.nationality) form.setValue('nationality', profile.nationality);
        if (profile.phone) form.setValue('phone', profile.phone, { shouldValidate: true });
      }
      if (!fresh.company?.trim() && profile.company) form.setValue('company', profile.company);
      if (!fresh.division?.trim() && profile.division) form.setValue('division', profile.division);
    },
  });

  if (invite) {
    return (
      <PassSummary title="Visit registered" instructions={invite.visit?.status === 'PENDING_APPROVAL' ? 'This pass cannot be used until approval is complete.' : 'Share this QR code with the visitor.'} pass={invite} visitor={form.getValues('fullName')} visitorType={form.getValues('visitorType')}>
        <Link className="button button--secondary" to="/">Back to home</Link>
      </PassSummary>
    );
  }

  const today = dayjs(now).format('YYYY-MM-DD');
  const minTime = form.watch('date') === today ? dayjs(now).format('HH:mm') : undefined;
  const chosenBranch = branches.find(branch => branch.id === form.watch('branchId'));
  const hosts = chosenBranch?.hosts;
  const approvers = chosenBranch?.approvers?.filter(option => option.value !== (form.watch('hostUserId') || data?.userId)) ?? [];
  const prepareReview = (values: z.output<typeof schema>) => {
    if (!superAdmin && values.assignedApproverId && !approvers.some(option => option.value === values.assignedApproverId)) {
      form.setError('assignedApproverId', { message: 'Select an approver for the current branch.' });
      return;
    }
    setReview(values);
  };
  const { errors } = form.formState;
  return (
    <>
      <PageHeader title="Pre-register a visitor" description="Schedule a visit and generate a QR pass for your guest." />
      <form onSubmit={form.handleSubmit(prepareReview)} className="form-stack booking-layout" aria-busy={create.isPending}>
        <BookingPanel booking={booking}
          lead={[
            { id: 'pre-name', label: 'Visitor name', apply: text => form.setValue('fullName', text, { shouldValidate: true }) },
            { id: 'pre-phone', label: 'Phone number (say the digits)', acceptsPhone: phone => Boolean(toVisitorPhone(phone, form.getValues('nationality'), true)), apply: text => form.setValue('phone', text, { shouldValidate: true }) },
            { id: 'pre-email', label: 'Visitor email', acceptsEmail: true, apply: text => form.setValue('email', text, { shouldValidate: true }) },
            { id: 'pre-company', label: 'Company', apply: text => form.setValue('company', text, { shouldValidate: true }) },
            { id: 'pre-division', label: 'Division/Department', apply: text => form.setValue('division', text, { shouldValidate: true }) },
          ]} shared={[
            { id: 'entry-subject', label: 'Meeting subject', apply: text => setEntry(previous => ({ ...previous, subject: text })) },
            { id: 'entry-agenda', label: 'Meeting agenda', apply: text => setEntry(previous => ({ ...previous, agenda: text })) },
            { id: 'entry-location', label: 'Meeting location', apply: text => setEntry(previous => ({ ...previous, location: text })) },
          ]}>
          <div className="form-grid">
            <Field id="pre-name" label="Visitor full name" error={errors.fullName?.message}>
              <input id="pre-name" placeholder="Visitor full name" autoComplete="name" {...fieldError('pre-name', errors.fullName?.message)} {...form.register('fullName')} />
            </Field>
            <Field id="pre-visitor-type" label="Visitor Type">
              <Controller name="visitorType" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-visitor-type" value={field.value} onChange={field.onChange} options={visitorTypes} />} />
            </Field>
            <VisitorPhoneFields id="pre-phone" nationality={form.watch('nationality')} phone={form.watch('phone')}
              setNationality={value => form.setValue('nationality', value, { shouldDirty: true })}
              setPhone={value => form.setValue('phone', value, { shouldValidate: Boolean(errors.phone) })}
              error={errors.phone?.message} />
            <Field id="pre-email" label="Visitor email" error={errors.email?.message}>
              <input id="pre-email" type="email" required maxLength={255} placeholder="Email" inputMode="email" autoComplete="email" {...fieldError('pre-email', errors.email?.message)} {...form.register('email')} />
              <button type="button" className="button button--secondary profile-lookup-button" disabled={lookup.isPending}
                onClick={() => {
                  const email = visitorEmail.safeParse(form.getValues('email'));
                  if (!email.success) { form.setError('email', { message: 'Enter a valid visitor email to look up a profile.' }); return; }
                  lookup.mutate({ email: email.data, branchId: form.getValues('branchId') });
                }}>{lookup.isPending ? 'Finding visitor…' : 'Find returning visitor'}</button>
              {lookup.isSuccess && lookup.variables.email === form.watch('email')?.trim() && lookup.variables.branchId === form.watch('branchId') &&
                <p role="status">{lookup.data ? 'Saved details filled in where possible.' : 'No saved profile at this branch.'}</p>}
              {lookup.isError && <p role="alert">Could not look up the visitor. You can continue typing.</p>}
            </Field>
            <Field id="pre-division" label="Division/Department" error={errors.division?.message}>
              <input id="pre-division" placeholder="e.g. Aerostructures" {...fieldError('pre-division', errors.division?.message)} {...form.register('division')} />
            </Field>
            <Field id="pre-company" label="Company (optional)">
              <input id="pre-company" placeholder="Company" autoComplete="organization" {...form.register('company')} />
            </Field>
          </div>
        </BookingPanel>
        <div className="form-stack booking-settings">
        <Panel title="Schedule and location" icon={<CalendarOutlined />}>
          <div className="form-grid">
            <Field id="pre-branch" label="Branch" error={errors.branchId?.message}>
              <Controller name="branchId" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-branch" value={field.value} onChange={value => { field.onChange(value); form.setValue('hostUserId', ''); form.setValue('assignedApproverId', ''); lookup.reset(); }} options={branches.map(branch => ({ value: branch.id, label: branch.name }))}
                invalid={Boolean(errors.branchId)} />} />
            </Field>
            {!superAdmin && data?.permissions.includes('visit.walk_in') && <Field id="pre-host" label="Host">
              <Controller name="hostUserId" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-host" value={field.value} onChange={field.onChange} options={hosts ?? []} />} />
            </Field>}
            <Field id="pre-purpose" label="Meeting category" error={errors.purpose?.message}>
              <Controller name="purpose" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-purpose" value={field.value} onChange={field.onChange} options={purposes}
                invalid={Boolean(errors.purpose)} />} />
            </Field>
            <Field id="pre-date" label="Visit date" error={errors.date?.message}>
              <Controller name="date" control={form.control} render={({ field }) => <CalendarField
                id="pre-date" minDate={today} value={field.value} onChange={field.onChange} invalid={Boolean(errors.date)} />} />
            </Field>
            <div className="form-grid form-grid--time">
              <Field id="pre-from" label="From" error={errors.from?.message}>
                <Controller name="from" control={form.control} render={({ field }) => <TimeField
                  id="pre-from" minTime={minTime} value={field.value} onChange={field.onChange} invalid={Boolean(errors.from)} />} />
              </Field>
              <Field id="pre-to" label="To" error={errors.to?.message}>
                <Controller name="to" control={form.control} render={({ field }) => <TimeField
                  id="pre-to" minTime={minTime} value={field.value} onChange={field.onChange} invalid={Boolean(errors.to)} />} />
              </Field>
            </div>
          </div>
        </Panel>
        <Panel title="Approval and visit settings" icon={<SafetyCertificateOutlined />}>
          {superAdmin && <div className="super-admin-prereg-callout"><Callout tone="success"><strong>Super Admin Pre-registration</strong> • Pre-approved (no approval workflow required)</Callout></div>}
          <div className="form-grid">
            {!superAdmin && <><Field id="pre-approval" label="Approval policy" error={errors.approvalPolicy?.message}>
              <Controller name="approvalPolicy" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-approval" value={field.value} onChange={field.onChange} options={[{value:'HOST_ONLY', label:'I approve (host)'}, {value:'HOST_THEN_APPROVER', label:'Me + approver'}, {value:'APPROVER_ONLY', label:'Approver only'}]}
                invalid={Boolean(errors.approvalPolicy)} />} />
            </Field>
            <Field id="pre-assigned-approver" label="Allocated approver (optional)" error={errors.assignedApproverId?.message}>
              <Controller name="assignedApproverId" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-assigned-approver" value={field.value || 'none'} onChange={value => field.onChange(value === 'none' ? '' : value)}
                options={[{ value: 'none', label: 'No named approver' }, ...approvers]} />} />
            </Field></>}
            <Field id="pre-room" label="Meeting room">
              <Controller name="meetingRoomId" control={form.control} render={({ field }) => <WorkspaceSelect
                id="pre-room" value="unavailable" onChange={field.onChange} disabled
                options={[{ value: 'unavailable', label: 'Meeting rooms unavailable' }]} />} />
            </Field>
            <Field id="pre-recurring" label="Recurrence (optional)">
              <input id="pre-recurring" placeholder="e.g. Mon, Wed 10:00" {...form.register('recurring')} />
            </Field>
          </div>
        </Panel>
        {create.isError && <Callout tone="error">{(create.error as any)?.response?.data?.message ?? 'Could not create'}</Callout>}
        <EntryDetailsFields value={entry} onChange={setEntry} onBusy={setImageBusy} employeeIdLabel={superAdmin ? 'Super Admin employee ID' : undefined} />
        <div className="form-actions">
          <button className="button button--primary" disabled={create.isPending || imageBusy}>
            {create.isPending ? 'Registering…' : 'Register visit'} <ArrowRightOutlined aria-hidden="true" />
          </button>
        </div>
        </div>
      </form>
      {review && <ReviewBooking booking={booking.payload()} entry={entry} pending={create.isPending}
        onClose={() => { if (!create.isPending) setReview(null); }} onConfirm={() => {
          if (isPastVisitTime(review.date, review.from)) {
            setReview(null);
            form.setError('from', { message: 'The selected start time has passed. Choose a new time.' });
          } else create.mutate(review);
        }}
        summary={[
          ['Visitor', review.fullName], ['Visitor Type', review.visitorType], ['Nationality', nationalityName(review.nationality)], ['Phone', toVisitorPhone(review.phone, review.nationality)], ['Email', review.email], ['Company', review.company], ['Division/Department', review.division],
          ['Branch', branches.find(branch => branch.id === review.branchId)?.name],
          ...(superAdmin ? [] : [['Host', hosts?.find(host => host.value === review.hostUserId)?.label ?? 'Signed-in host'] as SummaryRow]),
          [superAdmin ? 'Super Admin employee ID' : 'Host employee ID', entry.hostEmployeeId], ['Visit window', `${review.date} · ${review.from}–${review.to}`],
          ['Meeting category', purposes.find(purpose => purpose.value === review.purpose)?.label], ['Meeting subject', entry.subject],
          ['Meeting agenda', entry.agenda], ['Location', entry.location], ...(superAdmin ? [['Approval', 'Pre-approved (Super Admin)'] as SummaryRow] : [['Approval policy', approvalLabels[review.approvalPolicy]] as SummaryRow,
            ['Allocated approver', approvers.find(option => option.value === review.assignedApproverId)?.label] as SummaryRow]),
          ['Recurrence', review.recurring],
        ]} />}

    </>
  );
}
