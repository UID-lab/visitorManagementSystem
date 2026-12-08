export interface AuthedUser {
  userId: string;
  tenantId: string;
  roles: { roleCode: string; branchId: string | null }[];
}

export interface DecodedToken extends AuthedUser {
  iat: number; exp: number; iss: string;
}
