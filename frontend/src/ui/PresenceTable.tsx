import type { ReactNode } from 'react';
import { StatusMessage } from './components';

export interface PresentVisitor {
  visit_id: string;
  visitor_name: string;
  host_name: string;
  badge_no: string;
  since: string;
  division?: string;
}

export function PresenceTable({ visitors, loading, error, action }: {
  visitors: PresentVisitor[];
  loading: boolean;
  error: boolean;
  action?: (visitor: PresentVisitor) => ReactNode;
}) {
  if (!visitors.length) {
    if (loading) return <StatusMessage kind="loading">Loading branch presence…</StatusMessage>;
    if (error) return <StatusMessage kind="error">Could not load branch presence.</StatusMessage>;
    return <StatusMessage>No visitors are currently inside.</StatusMessage>;
  }

  return (
    <>
      {error && <StatusMessage kind="error">Could not refresh branch presence. Showing the last available list.</StatusMessage>}
      <table className={`presence-table ${action ? 'presence-table--actions' : ''}`} role="table" aria-label="Visitors currently inside">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">Visitor</th>
          <th role="columnheader" scope="col">Host</th>
          <th role="columnheader" scope="col">Division/Department</th>
          <th role="columnheader" scope="col">{action ? 'Status' : 'Badge'}</th>
          <th role="columnheader" scope="col">{action ? 'Gate' : 'Inside since'}</th>
        </tr></thead>
        <tbody role="rowgroup">
          {visitors.map((visitor) => (
            <tr role="row" key={visitor.visit_id}>
              <th scope="row" role="rowheader" className="presence-name">{visitor.visitor_name}</th>
              <td role="cell"><span className="mobile-cell-label" aria-hidden="true">Host</span>{visitor.host_name}</td>
              <td role="cell"><span className="mobile-cell-label" aria-hidden="true">Division/Department</span>{visitor.division || '—'}</td>
              <td role="cell">
                <span className="mobile-cell-label" aria-hidden="true">{action ? 'Status' : 'Badge'}</span>
                {action ? <span className="status-pill"><i /> Inside</span> : visitor.badge_no}
              </td>
              <td role="cell">
                {action ? action(visitor) : <>
                  <span className="mobile-cell-label" aria-hidden="true">Inside since</span>
                  {new Date(visitor.since).toLocaleTimeString()}
                </>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
