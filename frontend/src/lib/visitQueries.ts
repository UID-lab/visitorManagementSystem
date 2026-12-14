import type { QueryClient } from '@tanstack/react-query';

const visitLists = ['visitor-directory', 'approvals', 'approval-history', 'gate-list', 'rollcall', 'rollcall-departures', 'branch-activity'];

export function refreshVisitLists(client: QueryClient) {
  return client.invalidateQueries({ predicate: query => visitLists.some(key => key === query.queryKey[0]) });
}
