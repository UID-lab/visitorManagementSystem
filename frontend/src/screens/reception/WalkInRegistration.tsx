import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { IdcardOutlined, EnvironmentOutlined, ArrowRightOutlined } from '@ant-design/icons';
import { Callout, Field, fieldError, PageHeader, Panel, PassSummary } from '../../ui/components';
import { api } from '../../lib/api';

const schema = z.object({
  fullName: z.string().min(2),
  phone: z.string().regex(/^\+91[0-9]{10}$/),
  company: z.string(),
  hostUserId: z.string().min(1),
  branchId: z.string().min(1),
  purpose: z.enum(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY']),
});

export function WalkInRegistration() {
  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema), defaultValues: {
    branchId: 'branch-blr', hostUserId: 'user-host-ravi', purpose: 'MEETING',
  } });
  const registration = useMutation({
    mutationFn: ({ fullName, phone, company, ...visit }: z.infer<typeof schema>) =>
      api.post('/visits', {
        ...visit, visitor: { fullName, phone, company }, source: 'WALK_IN',
        scheduledStart: new Date().toISOString(),
        scheduledEnd: new Date(Date.now() + 4 * 3600e3).toISOString(),
      }).then(({ data }) => data),
  });

  if (registration.data) return (
    <PassSummary title="Walk-in registered" instructions="Present this QR code at the gate for check-in." token={registration.data.qrToken}>
      <button className="button button--primary" onClick={() => { registration.reset(); form.reset(); }}>Register another visitor</button>
    </PassSummary>
  );

  const { errors } = form.formState;
  return (
    <>
      <PageHeader title="Register a walk-in" description="Capture visitor and host details to issue a gate pass." />
      <form className="form-stack" aria-busy={registration.isPending} onSubmit={form.handleSubmit((values) => registration.mutate(values))}>
        <Panel title="Visitor details" icon={<IdcardOutlined />} subtitle="Use the visitor’s contact information.">
          <div className="form-grid">
            <Field id="walk-in-name" label="Visitor name" error={errors.fullName?.message}>
              <input id="walk-in-name" placeholder="Full name" autoComplete="name" {...fieldError('walk-in-name', errors.fullName?.message)} {...form.register('fullName')} />
            </Field>
            <Field id="walk-in-phone" label="Phone (+91)" error={errors.phone?.message}>
              <input id="walk-in-phone" type="tel" placeholder="+919876543210" autoComplete="tel" {...fieldError('walk-in-phone', errors.phone?.message)} {...form.register('phone')} />
            </Field>
            <Field id="walk-in-company" label="Company" error={errors.company?.message}>
              <input id="walk-in-company" placeholder="Company name" autoComplete="organization" {...fieldError('walk-in-company', errors.company?.message)} {...form.register('company')} />
            </Field>
          </div>
        </Panel>
        <Panel title="Visit details" icon={<EnvironmentOutlined />} subtitle="Assign the branch, host, and reason for the visit.">
          <div className="form-grid">
            <Field id="walk-in-branch" label="Branch ID" error={errors.branchId?.message}>
              <input id="walk-in-branch" {...fieldError('walk-in-branch', errors.branchId?.message)} {...form.register('branchId')} />
            </Field>
            <Field id="walk-in-host" label="Host ID" error={errors.hostUserId?.message}>
              <input id="walk-in-host" {...fieldError('walk-in-host', errors.hostUserId?.message)} {...form.register('hostUserId')} />
            </Field>
            <Field id="walk-in-purpose" label="Purpose" error={errors.purpose?.message}>
              <select id="walk-in-purpose" {...fieldError('walk-in-purpose', errors.purpose?.message)} {...form.register('purpose')}>
                <option value="MEETING">Meeting</option>
                <option value="VENDOR_DELIVERY">Vendor delivery</option>
                <option value="INTERVIEW">Interview</option>
              </select>
            </Field>
          </div>
        </Panel>
        <Callout>Photo capture, ID proof upload, and phone OTP are unavailable in this workflow.</Callout>
        {registration.isError && <Callout tone="error">Registration failed. Check the branch, host, and account permissions.</Callout>}
        <div className="form-actions">
          <button className="button button--primary" disabled={registration.isPending}>
            {registration.isPending ? 'Registering…' : 'Register visit'} <ArrowRightOutlined aria-hidden="true" />
          </button>
        </div>
      </form>
    </>
  );
}
