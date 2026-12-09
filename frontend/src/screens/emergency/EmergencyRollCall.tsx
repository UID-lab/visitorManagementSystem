import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { SafetyCertificateOutlined } from '@ant-design/icons';
import { api } from '../../lib/api';
import { eligibleBranches, useWorkspace } from '../../lib/workspace';
import { BranchField } from '../../ui/Controls';
import { Callout, Field, PageHeader, Panel } from '../../ui/components';
import { PresenceTable, type PresentVisitor } from '../../ui/PresenceTable';

export function EmergencyRollCall() {
  const access = useWorkspace();
  const branches = eligibleBranches(access.data?.branches, 'presence.read');
  const [selected, setSelected] = useState('');
  const [division, setDivision] = useState('');
  const branch = branches.find(item => item.id === selected) ?? branches[0];
  const presence = useQuery({
    queryKey: ['rollcall', branch?.id, division],
    enabled: Boolean(branch),
    queryFn: () => api.get<PresentVisitor[]>(`/checkin/emergency/${branch?.id}/presence`,
      { params: { division: division.trim() || undefined } }).then(({ data }) => data),
    refetchInterval: 10_000,
  });

  return <>
    <PageHeader title={`Current presence — ${branch?.name ?? 'Branch'}`} description="Live visitor presence for emergency roll-call." />
    <div className="form-stack">
      <Callout tone="warning">Use this live list as a reference for manual roll-call.</Callout>
      <div className="report-filters">
        <BranchField id="rollcall-branch" branches={branches} value={branch?.id ?? ''} onChange={setSelected} />
        <Field id="rollcall-division" label="Filter by division">
          <input id="rollcall-division" value={division} onChange={event => setDivision(event.target.value)} placeholder="All divisions" />
        </Field>
      </div>
      <Panel title="Visitors inside" icon={<SafetyCertificateOutlined />} subtitle="Refreshes every 10 seconds."
        actions={presence.data && <span className="status-pill"><i /> {presence.data.length} inside</span>}>
        <PresenceTable visitors={presence.data ?? []} loading={presence.isLoading} error={presence.isError} />
      </Panel>
    </div>
  </>;
}
