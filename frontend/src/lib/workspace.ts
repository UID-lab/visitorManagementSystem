import { useQuery } from '@tanstack/react-query';
import { readSession } from './session';
import { api } from './api';

export interface BranchOption {
  id: string;
  name: string;
  gateId: string | null;
  approvers?: { label: string; value: string }[];
  hosts: { label: string; value: string; employeeCode?: string | null }[];
  permissions: string[];
}

interface WorkspaceAccess {
  userId: string;
  fullName: string;
  isSuperAdmin: boolean;
  permissions: string[];
  branches: BranchOption[];
}

export function useWorkspace() {
  return useQuery({
    queryKey: ['workspace-access'],
    queryFn: () => api.get<WorkspaceAccess>('/auth/me').then(response => response.data),
    enabled: Boolean(readSession()),
  });
}

export function eligibleBranches(branches: BranchOption[] | undefined, permission: string) {
  return (branches ?? []).filter(branch => branch.permissions.includes(permission));
}
