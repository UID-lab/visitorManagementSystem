import { visitorEmail } from '../lib/emailSpeech';
import { DictationFlow, LocalDictation, type DictationTarget } from './LocalDictation';
import { useRef, useState, type ReactNode } from 'react';
import { CheckCircleOutlined, DeleteOutlined, PlusOutlined, TeamOutlined } from '@ant-design/icons';
import { ConfigProvider, Modal } from 'antd';
import { DeclaredGadgets, type EntryDetails } from './EntryDetails';
import { nationalityName, toVisitorPhone, VisitorPhoneFields } from './VisitorPhoneFields';
import { Field, Panel } from './components';
import { visitorTypes, WorkspaceSelect } from './Controls';

export type Companion = { fullName: string; email?: string; phone?: string; nationality?: string; visitorType?: string };
export type Booking = { vehicleNo?: string; companions?: Companion[]; noOfPersons?: number };

type Draft = { vehicleNo: string; companions: (Companion & { id: number })[] };

export function useBooking() {
  const nextId = useRef(0);
  const [draft, setDraft] = useState<Draft>({ vehicleNo: '', companions: [] });
  const add = (): Companion & { id: number } => ({ fullName: '', email: '', phone: '', nationality: 'IN', visitorType: 'General', id: ++nextId.current });
  return {
    draft,
    setVehicle: (vehicleNo: string) => setDraft(previous => ({ ...previous, vehicleNo })),
    setCount: (count: number) => {
      const added = Array.from({ length: Math.max(0, count - 1 - draft.companions.length) }, add);
      setDraft(previous => ({ ...previous, companions: [...previous.companions.slice(0, count - 1), ...added] }));
    },
    update: (id: number, patch: Partial<Companion>) => setDraft(previous => ({
      ...previous, companions: previous.companions.map(person => person.id === id ? { ...person, ...patch } : person),
    })),
    remove: (id: number) => setDraft(previous => ({
      ...previous, companions: previous.companions.filter(person => person.id !== id),
    })),
    reset: () => setDraft({ vehicleNo: '', companions: [] }),
    payload: (): Booking => ({
      vehicleNo: draft.vehicleNo.trim().toUpperCase() || undefined,
      companions: draft.companions.map(({ fullName, email, phone, nationality, visitorType }) => ({
        fullName: fullName.trim(), email: email?.trim(), phone: toVisitorPhone(phone ?? '', nationality ?? 'IN'), nationality: nationality || undefined, visitorType: visitorType ?? 'General',
      })),
    }),
  };
}

export function BookingPanel({ booking, children, companionDetails, lead, shared }: { booking: ReturnType<typeof useBooking>;
  children: ReactNode; companionDetails?: (id: number) => ReactNode; lead: DictationTarget[]; shared: DictationTarget[] }) {
  const count = booking.draft.companions.length + 1;
  const companions = booking.draft.companions.map((person): DictationTarget[] => [
        { id: `companion-name-${person.id}`, label: 'Full name', apply: text => booking.update(person.id, { fullName: text }) },
        { id: `companion-phone-${person.id}`, label: 'Phone number (say the digits)', acceptsPhone: phone => Boolean(toVisitorPhone(phone, person.nationality ?? 'IN', true)), apply: text => booking.update(person.id, { phone: text }) },
        { id: `companion-email-${person.id}`, label: 'Visitor email', acceptsEmail: true, apply: email => booking.update(person.id, { email }) },
      ]);
  return <DictationFlow targets={[...lead, ...companions.flat(), ...shared]}><Panel className="booking-panel" title="Group & visitor details" icon={<TeamOutlined />}
    subtitle="Register one visitor or add a roster for the group.">
    <div className="booking-controls">
      <div role="group" aria-label="Number of visitors" className="booking-segments">
        {[1, 2, 3, 4, 5].map(size => <button key={size} type="button"
          aria-label={size === 5 ? 'At least 5 visitors' : `${size} ${size === 1 ? 'visitor' : 'visitors'}`}
          aria-pressed={Math.min(5, count) === size} onClick={() => booking.setCount(size === 5 ? Math.max(size, count) : size)}>
          {size === 5 ? '5+' : size}
        </button>)}
      </div>
      <span aria-live="polite" className="booking-count">{count === 1 ? 'Individual visit' : `${count} visitors · Group booking`}</span>
    </div>
    <article className="booking-person">
      <h3>{count === 1 ? 'Visitor 01' : 'Visitor 01 · Group lead'}</h3>
      <LocalDictation label="Group lead input mode" fields={[...lead, ...shared]} />
      {children}
      <Field id="booking-vehicle" label="Vehicle No (optional)">
        <input id="booking-vehicle" placeholder="e.g. KA 01 AB 1234" maxLength={24} pattern={/^[A-Za-z0-9][A-Za-z0-9 \-]{0,23}$/.source}
          title="Use letters, numbers, spaces or hyphens" value={booking.draft.vehicleNo}
          onChange={event => booking.setVehicle(event.target.value.toUpperCase())} />
      </Field>
    </article>
    {booking.draft.companions.map((person, index) => <article key={person.id} className="booking-person">
      <div className="booking-person-heading">
        <h3>Visitor {String(index + 2).padStart(2, '0')}</h3>
        <button type="button" className="booking-remove" aria-label={`Remove visitor ${index + 2}`} onClick={() => booking.remove(person.id)}>
          <DeleteOutlined aria-hidden="true" />
        </button>
      </div>
      <LocalDictation label={`Visitor ${index + 2} input mode`} fields={companions[index]} />
      <div className="form-grid">
        <Field id={`companion-name-${person.id}`} label="Full name">
          <input id={`companion-name-${person.id}`} required minLength={2} maxLength={120} pattern={/.*\S.*\S.*/.source} value={person.fullName}
            placeholder="Visitor full name" onChange={event => booking.update(person.id, { fullName: event.target.value })} />
        </Field>
        <Field id={`companion-type-${person.id}`} label="Visitor Type">
          <WorkspaceSelect id={`companion-type-${person.id}`} value={person.visitorType} onChange={visitorType => booking.update(person.id, { visitorType })} options={visitorTypes} />
        </Field>
        <VisitorPhoneFields id={`companion-phone-${person.id}`} nationality={person.nationality ?? 'IN'}
          phone={person.phone ?? ''} optional
          setNationality={value => booking.update(person.id, { nationality: value })}
          setPhone={value => booking.update(person.id, { phone: value })} />
        <Field id={`companion-email-${person.id}`} label="Visitor email">
          <input id={`companion-email-${person.id}`} type="email" required maxLength={255} value={person.email ?? ''}
            ref={element => {
              if (element) element.setCustomValidity(!person.email || visitorEmail.safeParse(person.email).success ? '' : 'Enter a complete visitor email address.');
            }}
            onChange={event => booking.update(person.id, { email: event.target.value })} />
        </Field>
      </div>
      {companionDetails?.(person.id)}
    </article>)}
    <button type="button" className="button button--secondary booking-add" disabled={count >= 50} onClick={() => booking.setCount(count + 1)}>
      <PlusOutlined aria-hidden="true" /> Add visitor
    </button>
  </Panel></DictationFlow>;
}

export function BookingSummary({ vehicleNo, companions, noOfPersons }: Booking) {
  if (!vehicleNo && !companions?.length && !(Number(noOfPersons) > 1)) return null;
  return <section className="booking-summary" aria-label="Group and vehicle">
    {vehicleNo && <p><strong>Vehicle No</strong> <span>{vehicleNo}</span></p>}
    {Number(noOfPersons ?? (companions?.length ?? 0) + 1) > 1 &&
      <p><strong>Visitors</strong> <span>{noOfPersons ?? (companions?.length ?? 0) + 1} including the lead</span></p>}
    {Boolean(companions?.length) && <ol start={2}>{companions?.map((person, index) => <li key={index}>
      {person.fullName} · {person.visitorType ?? 'General'}{person.nationality && <span> · {nationalityName(person.nationality)}</span>}{person.phone && <span> · {person.phone}</span>}{person.email && <span> · {person.email}</span>}
    </li>)}</ol>}
  </section>;
}

export function ReviewBooking({ summary, booking, entry, onClose, onConfirm, pending }: {
  summary: [string, string | undefined][]; booking: Booking; entry: EntryDetails;
  onClose: () => void; onConfirm: () => void; pending: boolean;
}) {
  return <ConfigProvider theme={{ token: {
    colorPrimary: '#006a62', fontFamily: 'Manrope, system-ui, sans-serif', borderRadius: 12, controlHeight: 42,
  } }}><Modal open title={<span className="booking-modal-title"><CheckCircleOutlined /> Review visit details</span>}
    centered width={680} onCancel={onClose} onOk={onConfirm} okText="Confirm and register" cancelText="Back to edit"
    confirmLoading={pending} okButtonProps={{ disabled: pending }}>
    <div className="booking-modal-body">
      <p>Please re-verify the visitor, host and visit details before registering.</p>
      <dl className="booking-review-grid">
        {summary.filter(([, value]) => Boolean(value?.trim())).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <BookingSummary {...booking} />
      <DeclaredGadgets gadgets={entry.gadgets} />
    </div>
  </Modal></ConfigProvider>;
}
