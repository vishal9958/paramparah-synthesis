import { useAuthStore } from '../store/authStore';

export type UserRole = 'finance' | 'operations' | 'admin' | 'superadmin' | 'analyst' | 'manager' | 'executive';

export const useRole = () => {
  const user = useAuthStore((state) => state.user);
  const role = user?.role;

  return {
    role,
    isSuperAdmin: role === 'superadmin',
    isAdmin: role === 'admin',
    isFinance: role === 'finance',
    isOperations: role === 'operations',
    isAnalyst: role === 'analyst',
    isManager: role === 'manager',
    isExecutive: role === 'executive',
    hasRole: (r: UserRole) => role === r,
    hasAnyRole: (roles: UserRole[]) => !!role && roles.includes(role),
  };
};

