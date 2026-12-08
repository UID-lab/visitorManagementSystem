import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../lib/api';

const schema = z.object({
  fullName: z.string().min(2),
  phone: z.string().regex(/^\+91[0-9]{10}$/),
  email: z.string().email().optional().or(z.literal('')),
  company: z.string().optional(),
  branchId: z.string().uuid(),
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

  const rooms = useQuery({
    queryKey: ['rooms', form.watch('branchId')],
    queryFn: () => api.get(`/branches/${form.watch('branchId')}/meeting-rooms`).then((r) => r.data.data),
    enabled: !!form.watch('branchId'),
  });

  const create = useMutation({
    mutationFn: (d: z.infer<typeof schema>) => api.post('/visits', {
      branchId: d.branchId, hostUserId: (JSON.parse(localStorage.getItem('user')!) as any).id,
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
      <div className="p-8 max-w-md mx-auto text-center space-y-4">
        <h1 className="text-2xl font-bold text-hal-blue">Invite sent</h1>
        <p>QR + details are being delivered by email and SMS.</p>
        <div className="bg-white p-6 rounded shadow w-fit mx-auto">
          <QRCodeSVG value={invite.qrToken} size={200} />
        </div>
        <a className="block underline" href="/host">Back to my visitors</a>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-hal-blue mb-6">Pre-register a visitor</h1>
      <form onSubmit={form.handleSubmit((d) => create.mutate(d))} className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <input className="border p-3 rounded" placeholder="Visitor full name" {...form.register('fullName')} />
          <input className="border p-3 rounded" placeholder="+919876543210" {...form.register('phone')} />
          <input className="border p-3 rounded" placeholder="Email" {...form.register('email')} />
          <input className="border p-3 rounded" placeholder="Company" {...form.register('company')} />
          <select className="border p-3 rounded" {...form.register('branchId')}>
            <option value="">Branch…</option>
            <option value="branch-blr">Bengaluru</option>
            <option value="branch-hyd">Hyderabad</option>
          </select>
          <select className="border p-3 rounded" {...form.register('purpose')}>
            {['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER'].map((p) => (
              <option key={p} value={p}>{p.replace('_', ' ')}</option>))}
          </select>
          <input type="date" className="border p-3 rounded" {...form.register('date')} />
          <div className="grid grid-cols-2 gap-2">
            <input type="time" className="border p-3 rounded" {...form.register('from')} />
            <input type="time" className="border p-3 rounded" {...form.register('to')} />
          </div>
          <select className="border p-3 rounded" {...form.register('approvalPolicy')}>
            <option value="HOST_ONLY">I approve (host)</option>
            <option value="HOST_THEN_APPROVER">Me + approver</option>
            <option value="APPROVER_ONLY">Approver only</option>
          </select>
          <select className="border p-3 rounded" {...form.register('meetingRoomId')}>
            <option value="">Meeting room (optional)</option>
            {rooms.data?.map((r: any) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <input type="number" min={1} max={50} className="border p-3 rounded" placeholder="Persons" {...form.register('noOfPersons')} />
          <input className="border p-3 rounded" placeholder="Recurring (e.g. Mon,Wed 10:00)" {...form.register('recurring')} />
        </div>
        {create.isError && <p className="text-red-600">{(create.error as any)?.response?.data?.message ?? 'Could not create'}</p>}
        <button className="bg-hal-blue text-white px-8 py-3 rounded font-semibold" disabled={create.isPending}>
          Send invite
        </button>
      </form>
    </div>
  );
}

import { useState } from 'react';
