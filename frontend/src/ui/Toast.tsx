import { CheckCircleOutlined, CloseCircleOutlined, WarningOutlined } from '@ant-design/icons';
import { useEffect, useState } from 'react';

type Tone = 'success' | 'error' | 'status';
type Toast = { text: string; tone: Tone; id: number };
let sequence = 0;

export function toast(text: string, tone: Tone) {
  window.dispatchEvent(new CustomEvent('vms-toast', { detail: { text, tone, id: ++sequence } }));
}

export function ToastRegion() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    const pending = new Map<number, number>();
    function receive(event: Event) {
      const item = (event as CustomEvent<Toast>).detail;
      setItems(current => [...current, item].slice(-3));
      pending.set(item.id, window.setTimeout(() => {
        setItems(current => current.filter(value => value.id !== item.id));
        pending.delete(item.id);
      }, 5500));
    }
    window.addEventListener('vms-toast', receive);
    return () => {
      window.removeEventListener('vms-toast', receive);
      pending.forEach(timer => window.clearTimeout(timer));
    };
  }, []);
  return <div className="toast-region" aria-label="Notifications">
    {items.map(item => <div key={item.id} className={`vms-toast vms-toast--${item.tone}`}>
      {item.tone === 'success' ? <CheckCircleOutlined aria-hidden="true" /> : item.tone === 'error'
        ? <CloseCircleOutlined aria-hidden="true" /> : <WarningOutlined aria-hidden="true" />}
      <span role={item.tone === 'error' ? 'alert' : 'status'}>{item.text}</span>
      <button type="button" aria-label="Dismiss notification" onClick={() => setItems(current => current.filter(value => value.id !== item.id))}>×</button>
    </div>)}
  </div>;
}
