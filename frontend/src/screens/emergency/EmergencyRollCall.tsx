import { useQuery } from '@tanstack/react-query';
import { SafetyCertificateOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { Callout, PageHeader, Panel } from '../../ui/components';
import { PresenceTable, type PresentVisitor } from '../../ui/PresenceTable';

export function EmergencyRollCall() {
  const branchId = 'branch-blr';
  const presence = useQuery({
    queryKey: ['rollcall', branchId],
    queryFn: () => api.get<PresentVisitor[]>(`/checkin/emergency/${branchId}/presence`).then(({ data }) => data),
    refetchInterval: 10_000,
  });

  return (
    <>
      <PageHeader title="Current presence — Bengaluru" description="Live visitor presence for emergency roll-call." />
      <div className="form-stack">
        <Callout tone="warning">Evacuation marking is unavailable. Use this list as a reference for a manual roll-call.</Callout>
        <Panel title="Visitors inside" icon={<SafetyCertificateOutlined />} subtitle="Refreshes every 10 seconds."
          actions={presence.data && <span className="status-pill"><i /> {presence.data.length} inside</span>}>
          <PresenceTable visitors={presence.data ?? []} loading={presence.isLoading} error={presence.isError} />
        </Panel>
      </div>
    </>
  );
}
