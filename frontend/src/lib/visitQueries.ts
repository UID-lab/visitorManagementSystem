import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';

const visitLists = new Set(['visitor-directory', 'approvals', 'approval-history', 'gate-list', 'gate-approval-queue',
  'rollcall', 'rollcall-departures', 'branch-activity']);
const channelName = 'hatsoff-visit-updates';

function invalidate(client: QueryClient) {
  return client.invalidateQueries({ predicate: query => visitLists.has(String(query.queryKey[0])) });
}

export function refreshVisitLists(client: QueryClient) {
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(channelName);
    channel.postMessage('refresh');
    channel.close();
  }
  return invalidate(client);
}

export function useVisitUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(channelName);
    channel.onmessage = () => { void invalidate(client); };
    return () => channel.close();
  }, [client]);
}
