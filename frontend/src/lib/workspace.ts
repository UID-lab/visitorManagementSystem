import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface BranchOption {
  id: string;
  name: string;
  gateId: string | null;
  hosts: { label: string; value: string; employeeCode?: string | null }[];
  permissions: string[];
}

interface WorkspaceAccess {
  userId: string;
  permissions: string[];
  branches: BranchOption[];
}

export function useWorkspace() {
  return useQuery({
    queryKey: ['workspace-access'],
    queryFn: () => api.get<WorkspaceAccess>('/auth/me').then(response => response.data),
    enabled: Boolean(localStorage.getItem('at')),
  });
}

export function eligibleBranches(branches: BranchOption[] | undefined, permission: string) {
  return (branches ?? []).filter(branch => branch.permissions.includes(permission));
}
