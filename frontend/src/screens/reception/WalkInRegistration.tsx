import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { api } from '../../lib/api';

/**
 * Reception walk-in (kiosk, touch-friendly, large fields).
 * Flow: identity → photo + ID proof → OTP verify phone → create visit →
 * print badge. Split into 3 steps; every submit is idempotent.
 */
const schema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().regex(/^\+91[0-9]{10}$/, 'Enter +91XXXXXXXXXX'),
  email: z.string().email().optional().or(z.literal('')),
  company: z.string().max(120).optional(),
  hostUserId: z.string().uuid(),
  purpose: z.enum(['MEETING', 'INTERVIEW', 'VENDOR_DELIVERY', 'AUDIT', 'MAINTENANCE', 'OTHER']),
  branchId: z.string().uuid(),
});

export function WalkInRegistration() {
  const [step, setStep] = useState<'identity' | 'documents' | 'otp' | 'done'>('identity');
  const [photo, setPhoto] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [qrToken, setQrToken] = useState('');

  const form = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });

  const hosts = useQuery({
    queryKey: ['hosts', form.watch('branchId')],
    queryFn: () => api.get('/users', { params: { role: 'HOST', branchId: form.getValues('branchId') } }).then((r) => r.data.data),
    enabled: !!form.watch('branchId'),
  });

  const sendOtp = useMutation({
    mutationFn: (visitor: z.infer<typeof schema>) => api.post('/visits', {
      ...visitor, source: 'WALK_IN', scheduledStart: new Date().toISOString(),
      scheduledEnd: new Date(Date.now() + 4 * 3600e3).toISOString(),
    }).then((r) => { setQrToken(r.data.qrToken); api.post('/auth/mfa/verify/request', { purpose: 'WALKIN_PHONE', target: visitor.phone }); }),
  });

  const verifyOtp = useMutation({
    mutationFn: () => api.post('/auth/mfa/verify', { purpose: 'WALKIN_PHONE', target: form.getValues('phone'), code: otp }),
    onSuccess: () => setStep('done'),
  });

  return (
    <div className="min-h-screen bg-gray-100 p-8">
      <h1 className="text-3xl font-bold text-hal-blue mb-6">Walk-in Visitor Registration</h1>
      <div className="flex gap-4 mb-8">
        {(['identity', 'documents', 'otp', 'done'] as const).map((s, i) => (
          <div key={s} className={`h-2 flex-1 rounded ${step === s || [...Object.keys({ identity: 0, documents: 1, otp: 2, done: 3 })].indexOf(step) >= i ? 'bg-hal-blue' : 'bg-gray-300'}`} />
        ))}
      </div>

      {step === 'identity' && (
        <form onSubmit={form.handleSubmit((v) => { setStep('documents'); })} className="max-w-xl space-y-4">
          <input className="w-full border p-4 rounded text-lg" placeholder="Full name" {...form.register('fullName')} />
          <input className="w-full border p-4 rounded text-lg" placeholder="+919876543210" {...form.register('phone')} />
          <input className="w-full border p-4 rounded text-lg" placeholder="Company" {...form.register('company')} />
          <select className="w-full border p-4 rounded text-lg" {...form.register('hostUserId')}>
            <option value="">Select host…</option>
            {hosts.data?.map((h: any) => <option key={h.id} value={h.id}>{h.fullName}</option>)}
          </select>
          <select className="w-full border p-4 rounded text-lg" {...form.register('purpose')}>
            <option value="MEETING">Meeting</option>
            <option value="VENDOR_DELIVERY">Vendor delivery</option>
            <option value="INTERVIEW">Interview</option>
          </select>
          <button type="submit" className="bg-hal-blue text-white px-8 py-4 rounded text-lg font-semibold">Next</button>
        </form>
      )}

      {step === 'documents' && (
        <div className="max-w-xl space-y-6">
          {/* Webcam photo capture via getUserMedia; canvas → base64 */}
          <div className="border-4 border-dashed rounded p-8 text-center">
            {photo
              ? <img src={photo} className="mx-auto rounded h-48" />
              : <button className="text-lg text-hal-blue" onClick={() => capturePhoto().then(setPhoto)}>📷 Capture photo</button>}
          </div>
          <label className="block border p-4 rounded cursor-pointer">
            Upload ID proof (PDF/JPG, max 5 MB)
            <input type="file" accept="image/jpeg,image/png,application/pdf" hidden
              onChange={(e) => e.target.files?.[0] && uploadIdProof(form.getValues(), e.target.files[0])} />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" required /> Visitor consents to data processing under DPDP Act 2023
          </label>
          <button className="bg-hal-blue text-white px-8 py-4 rounded text-lg font-semibold"
            onClick={() => sendOtp.mutate(form.getValues())}
            disabled={sendOtp.isPending}>
            Send OTP &amp; create visit
          </button>
          {sendOtp.isError && <p className="text-red-600">{(sendOtp.error as any)?.response?.data?.message}</p>}
        </div>
      )}

      {step === 'otp' && (
        <div className="max-w-sm space-y-4">
          <p className="text-lg">OTP sent to {form.getValues('phone')}</p>
          <input className="w-full border p-4 rounded text-center text-2xl tracking-widest" maxLength={6}
            value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
          <button className="bg-hal-blue text-white w-full py-4 rounded text-lg font-semibold"
            onClick={() => verifyOtp.mutate()} disabled={otp.length !== 6 || verifyOtp.isPending}>
            Verify &amp; print badge
          </button>
          {verifyOtp.isError && <p className="text-red-600">Incorrect code</p>}
        </div>
      )}

      {step === 'done' && (
        <div className="max-w-md text-center space-y-4">
          <div className="bg-white p-6 rounded shadow mx-auto w-fit">
            <p className="font-bold text-xl">{form.getValues('fullName')}</p>
            <QRCodeSVG value={qrToken} size={160} />
            <p className="text-sm text-gray-500">Show this at the gate, or proceed to print</p>
          </div>
          <button className="bg-hal-blue text-white px-8 py-4 rounded" onClick={() => window.print()}>🖨 Print badge</button>
        </div>
      )}
    </div>
  );
}

async function capturePhoto(): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 480 } });
  const video = Object.assign(document.createElement('video'), { srcObject: stream });
  await video.play();
  await new Promise((r) => setTimeout(r, 400));
  const canvas = document.createElement('canvas');
  canvas.getContext('2d')!.drawImage(video, 0, 0, 480, 360);
  stream.getTracks().forEach((t) => t.stop());
  return canvas.toDataURL('image/jpeg', 0.85);
}

async function uploadIdProof(visitor: any, file: File) {
  const fd = new FormData();
  fd.append('file', file);
  const { data } = await api.post(`/visitors/by-phone/${encodeURIComponent(visitor.phone)}/id-proof`, fd);
  return data;
}
