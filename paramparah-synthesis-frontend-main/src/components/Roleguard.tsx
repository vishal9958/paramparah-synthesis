
import { useRole } from '../hooks/userRoles';

type Role = 'finance' | 'operations' | 'admin' | 'superadmin';

interface Props {
  roles: Role[];           // allowed roles
  fallback?: React.ReactNode;  // shown if access denied
  children: React.ReactNode;
}

export const RoleGuard = ({ roles, fallback = null, children }: Props) => {
  const { hasAnyRole } = useRole();
  return hasAnyRole(roles) ? <>{children}</> : <>{fallback}</>;
};