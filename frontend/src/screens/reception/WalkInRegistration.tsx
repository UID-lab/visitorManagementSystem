import { visitorEmail } from '../../lib/emailSpeech';
import { refreshVisitLists } from '../../lib/visitQueries';
import { IdentityCapture, type IdentityEvidence } from '../../ui/IdentityCapture';
import { nationalityName, toVisitorPhone, VisitorPhoneFields } from '../../ui/VisitorPhoneFields';
import { BookingPanel, ReviewBooking, useBooking } from '../../ui/BookingDetails';
import { useState } from 'react';
import { EntryDetailsFields, emptyEntry, entryPayload } from '../../ui/EntryDetails';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { EnvironmentOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { Callout, Field, fieldError, PageHeader, Panel, PassSummary } from '../../ui/components';
import { BranchField, purposes, visitorTypes, WorkspaceSelect } from '../../ui/Controls';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { useVisitSubmission } from '../../lib/visitSubmission';

const schema = z.object({
  email: visitorEmail,
  fullName: z.string().min(2),
  visitorType: z.enum(['Pilot', 'Contractor', 'Family', 'Auditor', 'Govt Delegate', 'General']),
  phone: z.string(),
  nationality: z.string(),
  company: z.string().max(120).optional(),
  division: z.string().trim().max(120).optional(),
  hostUserId: z.string().min(1, 'Select a host'),
  branchId: z.string().min(1),
  purpose: z.enum(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY']),
}).refine(d => Boolean(toVisitorPhone(d.phone, d.nationality)), { path: ['phone'], message: 'Choose a country and enter its phone number.' });

export function WalkInRegistration() {
  const client = useQueryClient();
  const submitVisit = useVisitSubmission();
  const booking = useBooking();
  const [photos, setPhotos] = useState<Record<number, Partial<IdentityEvidence>>>({});
  const [identityError, setIdentityError] = useState(false);
  const [review, setReview] = useState<z.infer<typeof schema> | null>(null);
  const [entry, setEntry] = useState(emptyEntry);
  const { data } = useWorkspace();
  const branches = eligibleBranches(data?.branches, 'visit.walk_in');
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: {
    nationality: 'IN', phone: '', branchId: branches[0]?.id ?? '', hostUserId: '', purpose: 'MEETING', visitorType: 'General',
  } });
  const hosts = branches.find(branch => branch.id === form.watch('branchId'))?.hosts ?? [];
  const host = hosts.find(option => option.value === form.watch('hostUserId'));
  const assignedEntry = { ...entry, hostEmployeeId: host?.employeeCode ?? '' };
  const evidence = [0, ...booking.draft.companions.map(person => person.id)].map(id => photos[id]);
  const missingEvidence = evidence.some(person => !person?.face || !person.governmentId);
  const identity = (id: number) => <IdentityCapture id={'identity-' + id} value={photos[id]}
    onChange={patch => setPhotos(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }))} />;
  const startReview = (values: z.infer<typeof schema>) => {
    setIdentityError(missingEvidence);
    if (!missingEvidence) setReview(values);
  };
  const registration = useMutation({
    meta: { successToast: 'Walk-in registered.', errorToast: 'Could not register this walk-in.' },
    mutationFn: ({ fullName, phone, email, nationality, company, division, purpose, ...visit }: z.infer<typeof schema>) =>
      submitVisit({
        ...visit, ...booking.payload(), identityEvidence: evidence, ...entryPayload(assignedEntry, purpose), visitor: { fullName, email, phone: toVisitorPhone(phone, nationality), nationality, company, division: division || undefined }, source: 'WALK_IN',
      }, true),
    onSuccess: () => refreshVisitLists(client),
    onSettled: () => setReview(null),
  });

  if (registration.data) return (
    <PassSummary title="Walk-in registered" instructions="Share this pass with the gate. Entry requires branch approval." pass={registration.data} visitor={form.getValues('fullName')} visitorType={form.getValues('visitorType')} facePhoto={photos[0]?.face} facePhotos={Object.fromEntries([0, ...booking.draft.companions.map(person => person.id)].map((id, index) => [index, photos[id]?.face]))}>
      <button className="button button--primary" onClick={() => { registration.reset(); form.reset(); setEntry(emptyEntry()); booking.reset(); setPhotos({}); setIdentityError(false); }}>Register another visitor</button>
    </PassSummary>
  );

  const { errors } = form.formState;
  return (
    <>
      <PageHeader title="Register a walk-in" description="Capture visitor and host details to issue a gate pass for immediate arrival." />
      <form className="form-stack booking-layout" aria-busy={registration.isPending} onSubmit={form.handleSubmit(startReview)}>
        <BookingPanel booking={booking} companionDetails={identity}
          lead={[
            { id: 'walk-in-name', label: 'Visitor name', apply: text => form.setValue('fullName', text, { shouldValidate: true }) },
            { id: 'walk-in-phone', label: 'Phone number (say the digits)', acceptsPhone: phone => Boolean(toVisitorPhone(phone, form.getValues('nationality'), true)), apply: text => form.setValue('phone', text, { shouldValidate: true }) },
            { id: 'walk-in-email', label: 'Visitor email', acceptsEmail: true, apply: text => form.setValue('email', text, { shouldValidate: true }) },
            { id: 'walk-in-company', label: 'Company', apply: text => form.setValue('company', text, { shouldValidate: true }) },
            { id: 'walk-in-division', label: 'Division/Department', apply: text => form.setValue('division', text, { shouldValidate: true }) },
          ]} shared={[
            { id: 'entry-subject', label: 'Meeting subject', apply: text => setEntry(previous => ({ ...previous, subject: text })) },
            { id: 'entry-agenda', label: 'Meeting agenda', apply: text => setEntry(previous => ({ ...previous, agenda: text })) },
            { id: 'entry-location', label: 'Meeting location', apply: text => setEntry(previous => ({ ...previous, location: text })) },
          ]}>
          <div className="form-grid">
            <Field id="walk-in-name" label="Visitor name" error={errors.fullName?.message}>
              <input id="walk-in-name" placeholder="Full name" autoComplete="name" {...fieldError('walk-in-name', errors.fullName?.message)} {...form.register('fullName')} />
            </Field>
            <Field id="walk-in-visitor-type" label="Visitor Type">
              <Controller name="visitorType" control={form.control} render={({ field }) => <WorkspaceSelect
                id="walk-in-visitor-type" value={field.value} onChange={field.onChange} options={visitorTypes} />} />
            </Field>
            <VisitorPhoneFields id="walk-in-phone" nationality={form.watch('nationality')} phone={form.watch('phone')}
              setNationality={value => form.setValue('nationality', value)}
              setPhone={value => form.setValue('phone', value, { shouldValidate: Boolean(errors.phone) })}
              error={errors.phone?.message} />
            <Field id="walk-in-email" label="Visitor email" error={errors.email?.message}>
              <input id="walk-in-email" type="email" required maxLength={255} autoComplete="email" {...form.register('email')} />
            </Field>
            <Field id="walk-in-division" label="Division/Department" error={errors.division?.message}>
              <input id="walk-in-division" placeholder="e.g. Aerostructures" {...fieldError('walk-in-division', errors.division?.message)} {...form.register('division')} />
            </Field>
            <Field id="walk-in-company" label="Company" error={errors.company?.message}>
              <input id="walk-in-company" placeholder="Company name" autoComplete="organization" {...fieldError('walk-in-company', errors.company?.message)} {...form.register('company')} />
            </Field>
          </div>
        </BookingPanel>
        <div className="form-stack booking-settings">
        <Panel title="Visit details" icon={<EnvironmentOutlined />} subtitle="Assign the branch, host, and reason for the visit.">
          <div className="form-grid">
            <Controller name="branchId" control={form.control} render={({ field }) => <BranchField
              id="walk-in-branch" branches={branches} value={field.value} onChange={id => { field.onChange(id); form.setValue('hostUserId', ''); }} />} />
            <Field id="walk-in-host" label="Host" error={errors.hostUserId?.message}>
              <Controller name="hostUserId" control={form.control} render={({ field }) => <WorkspaceSelect
                id="walk-in-host" value={field.value} onChange={field.onChange} options={hosts} invalid={Boolean(errors.hostUserId)} />} />
            </Field>
            <Field id="walk-in-purpose" label="Meeting category" error={errors.purpose?.message}>
              <Controller name="purpose" control={form.control} render={({ field }) => <WorkspaceSelect
                id="walk-in-purpose" value={field.value} onChange={field.onChange}
                options={purposes.slice(0, 3)} invalid={Boolean(errors.purpose)} />} />
            </Field>
          </div>
        </Panel>
        <Panel title="Identity evidence" subtitle="Photograph the group lead’s face and government ID. Add evidence for companions on their own cards.">{identity(0)}</Panel>
        {identityError && missingEvidence && <Callout tone="error">Add a face photo and government ID for every visitor before review.</Callout>}
        {registration.isError && <Callout tone="error">Registration failed. Check the branch, host, and account permissions.</Callout>}
        <EntryDetailsFields value={assignedEntry} onChange={setEntry} employeeIdReadOnly />
        {host && !host.employeeCode && <Callout tone="error">The selected host has no employee ID. Choose another host or contact your branch admin.</Callout>}
        <div className="form-actions">
          <button className="button button--primary" disabled={registration.isPending || !host?.employeeCode}>
            {registration.isPending ? 'Registering…' : 'Register visit'} <ArrowRightOutlined aria-hidden="true" />
          </button>
        </div>
        </div>
      </form>
      {review && <ReviewBooking booking={booking.payload()} entry={assignedEntry} pending={registration.isPending}
        onClose={() => { if (!registration.isPending) setReview(null); }} onConfirm={() => registration.mutate(review)}
        summary={[
          ['Visitor', review.fullName], ['Visitor Type', review.visitorType], ['Nationality', nationalityName(review.nationality)], ['Phone', toVisitorPhone(review.phone, review.nationality)], ['Email', review.email], ['Company', review.company], ['Division/Department', review.division],
          ['Identity', `Face photo and government ID for ${evidence.length} ${evidence.length === 1 ? 'visitor' : 'visitors'}`],
          ['Branch', branches.find(branch => branch.id === review.branchId)?.name], ['Host', host?.label],
          ['Host employee ID', assignedEntry.hostEmployeeId], ['Arrival', 'Walk-in · valid for four hours'],
          ['Meeting category', purposes.find(purpose => purpose.value === review.purpose)?.label],
          ['Meeting subject', entry.subject], ['Meeting agenda', entry.agenda], ['Location', entry.location],
        ]} />}

    </>
  );
}
