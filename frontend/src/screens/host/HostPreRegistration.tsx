import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { ArrowRightOutlined, CalendarOutlined, IdcardOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { Callout, Field, fieldError, PageHeader, Panel, PassSummary } from '../../ui/components';
import { api } from '../../lib/api';

const schema = z.object({
  fullName: z.string().min(2),
  phone: z.string().regex(/^\+91[0-9]{10}$/),
  email: z.string().email().optional().or(z.literal('')),
  company: z.string().optional(),
  branchId: z.string().min(1),
  purpose: z.enum(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER']),
  date: z.string(),
  from: z.string(),
  to: z.string(),
  approvalPolicy: z.enum(['AUTO', 'HOST_ONLY', 'HOST_THEN_APPROVER', 'APPROVER_ONLY']).default('HOST_ONLY'),
  meetingRoomId: z.string().uuid().optional().or(z.literal('')),
  noOfPersons: z.coerce.number().min(1).max(50).default(1),
  recurring: z.string().optional(),
}).refine((d) => d.to > d.from, { message: 'End time after start', path: ['to'] });

export function HostPreRegistration() {
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { approvalPolicy: 'HOST_ONLY', noOfPersons: 1 } });
  const [invite, setInvite] = useState<{ qrToken: string; visitId: string } | null>(null);

  const create = useMutation({
    mutationFn: (d: z.infer<typeof schema>) => api.post('/visits', {
      branchId: d.branchId, hostUserId: (JSON.parse(localStorage.getItem('user') ?? '{}') as { userId: string }).userId,
      visitor: { fullName: d.fullName, phone: d.phone, email: d.email || undefined, company: d.company },
      purpose: d.purpose, source: 'PRE_REG',
      scheduledStart: new Date(`${d.date}T${d.from}`).toISOString(),
      scheduledEnd: new Date(`${d.date}T${d.to}`).toISOString(),
      approvalPolicy: d.approvalPolicy, meetingRoomId: d.meetingRoomId || undefined,
      noOfPersons: d.noOfPersons, recurrenceRule: d.recurring || undefined,
    }).then((r) => r.data),
    onSuccess: (d) => setInvite({ qrToken: d.qrToken, visitId: d.visit.id }),
  });

  if (invite) {
    return (
      <PassSummary title="Visit registered" instructions="Share this QR code with the visitor." token={invite.qrToken}>
        <Link className="button button--secondary" to="/">Back to home</Link>
      </PassSummary>
    );
  }

  const { errors } = form.formState;
  return (
    <>
      <PageHeader title="Pre-register a visitor" description="Schedule a visit and generate a QR pass for your guest." />
      <form onSubmit={form.handleSubmit((d) => create.mutate(d))} className="form-stack" aria-busy={create.isPending}>
        <Panel title="Visitor details" icon={<IdcardOutlined />}>
          <div className="form-grid">
            <Field id="pre-name" label="Visitor full name" error={errors.fullName?.message}>
              <input id="pre-name" placeholder="Visitor full name" autoComplete="name" {...fieldError('pre-name', errors.fullName?.message)} {...form.register('fullName')} />
            </Field>
            <Field id="pre-phone" label="Phone (+91)" error={errors.phone?.message}>
              <input id="pre-phone" placeholder="+919876543210" type="tel" autoComplete="tel" {...fieldError('pre-phone', errors.phone?.message)} {...form.register('phone')} />
            </Field>
            <Field id="pre-email" label="Email (optional)" error={errors.email?.message}>
              <input id="pre-email" placeholder="Email" inputMode="email" autoComplete="email" {...fieldError('pre-email', errors.email?.message)} {...form.register('email')} />
            </Field>
            <Field id="pre-company" label="Company (optional)">
              <input id="pre-company" placeholder="Company" autoComplete="organization" {...form.register('company')} />
            </Field>
          </div>
        </Panel>
        <Panel title="Schedule and location" icon={<CalendarOutlined />}>
          <div className="form-grid">
            <Field id="pre-branch" label="Branch" error={errors.branchId?.message}>
              <select id="pre-branch" {...fieldError('pre-branch', errors.branchId?.message)} {...form.register('branchId')}>
                <option value="">Select branch</option>
                <option value="branch-blr">Bengaluru</option>
                <option value="branch-hyd">Hyderabad</option>
              </select>
            </Field>
            <Field id="pre-purpose" label="Purpose" error={errors.purpose?.message}>
              <select id="pre-purpose" {...fieldError('pre-purpose', errors.purpose?.message)} {...form.register('purpose')}>
                {['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER'].map((p) => (
                  <option key={p} value={p}>{p.replace('_', ' ').toLowerCase().replace(/^./, (letter) => letter.toUpperCase())}</option>
                ))}
              </select>
            </Field>
            <Field id="pre-date" label="Visit date" error={errors.date?.message}>
              <input type="date" id="pre-date" {...fieldError('pre-date', errors.date?.message)} {...form.register('date')} />
            </Field>
            <div className="form-grid form-grid--time">
              <Field id="pre-from" label="From" error={errors.from?.message}>
                <input type="time" id="pre-from" {...fieldError('pre-from', errors.from?.message)} {...form.register('from')} />
              </Field>
              <Field id="pre-to" label="To" error={errors.to?.message}>
                <input type="time" id="pre-to" {...fieldError('pre-to', errors.to?.message)} {...form.register('to')} />
              </Field>
            </div>
          </div>
        </Panel>
        <Panel title="Approval and visit settings" icon={<SafetyCertificateOutlined />}>
          <div className="form-grid">
            <Field id="pre-approval" label="Approval policy" error={errors.approvalPolicy?.message}>
              <select id="pre-approval" {...fieldError('pre-approval', errors.approvalPolicy?.message)} {...form.register('approvalPolicy')}>
                <option value="HOST_ONLY">I approve (host)</option>
                <option value="HOST_THEN_APPROVER">Me + approver</option>
                <option value="APPROVER_ONLY">Approver only</option>
              </select>
            </Field>
            <Field id="pre-room" label="Meeting room">
              <select id="pre-room" disabled {...form.register('meetingRoomId')}>
                <option value="">Meeting rooms unavailable</option>
              </select>
            </Field>
            <Field id="pre-count" label="Number of visitors" error={errors.noOfPersons?.message}>
              <input id="pre-count" type="number" min={1} max={50} placeholder="Persons" {...fieldError('pre-count', errors.noOfPersons?.message)} {...form.register('noOfPersons')} />
            </Field>
            <Field id="pre-recurring" label="Recurrence (optional)">
              <input id="pre-recurring" placeholder="e.g. Mon, Wed 10:00" {...form.register('recurring')} />
            </Field>
          </div>
        </Panel>
        {create.isError && <Callout tone="error">{(create.error as any)?.response?.data?.message ?? 'Could not create'}</Callout>}
        <div className="form-actions">
          <button className="button button--primary" disabled={create.isPending}>
            {create.isPending ? 'Registering…' : 'Register visit'} <ArrowRightOutlined aria-hidden="true" />
          </button>
        </div>
      </form>
    </>
  );
}
