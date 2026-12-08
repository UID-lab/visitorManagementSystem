import { useMutation } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { QRCodeSVG } from 'qrcode.react';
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
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-bold text-hal-blue">Walk-in registered</h1>
      <p>Present this QR code at the gate for check-in.</p>
      <QRCodeSVG value={registration.data.qrToken} size={200} />
      <button className="underline" onClick={() => { registration.reset(); form.reset(); }}>Register another visitor</button>
    </main>
  );

  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-bold text-hal-blue">Register a walk-in</h1>
      <p>Photo capture, ID proof upload, and phone OTP are outside this working flow.</p>
      <form className="grid gap-4" onSubmit={form.handleSubmit((values) => registration.mutate(values))}>
        <label className="grid gap-1">Visitor name<input className="rounded border p-2" {...form.register('fullName')} /></label>
        <label className="grid gap-1">Phone (+91)<input className="rounded border p-2" type="tel" {...form.register('phone')} /></label>
        <label className="grid gap-1">Company<input className="rounded border p-2" {...form.register('company')} /></label>
        <label className="grid gap-1">Branch ID<input className="rounded border p-2" {...form.register('branchId')} /></label>
        <label className="grid gap-1">Host ID<input className="rounded border p-2" {...form.register('hostUserId')} /></label>
        <label className="grid gap-1">Purpose
          <select className="rounded border p-2" {...form.register('purpose')}>
            <option value="MEETING">Meeting</option>
            <option value="INTERVIEW">Interview</option>
            <option value="VENDOR_DELIVERY">Vendor delivery</option>
          </select>
        </label>
        {Object.values(form.formState.errors).map((error) => <p key={error.message} role="alert">{error.message}</p>)}
        {registration.isError && <p role="alert">Registration failed. Check the branch, host, and account permissions.</p>}
        <button className="rounded bg-hal-blue p-3 text-white" disabled={registration.isPending}>Register visit</button>
      </form>
    </main>
  );
}
