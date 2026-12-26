'use client';

import type { UserRole } from '@ghr/shared';
import { AppShell, type NavItem } from '@ghr/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { apiRequest, setClientCsrfToken } from '@/lib/http/client-api';
import { NotificationBell } from './notification-bell';

interface AuthenticatedShellProps {
  csrfToken: string;
  hotelName: string;
  timezone: string;
  userFullName: string;
  userRole: UserRole;
  isFrontDesk: boolean;
  children: ReactNode;
}

const ROLE_LABELS: Record<UserRole, string> = {
  OWNER: 'Propietario / Admin',
  MANAGER: 'Jefe de Turno',
  EMPLOYEE: 'Empleado',
};

export function AuthenticatedShell({
  csrfToken,
  hotelName,
  timezone,
  userFullName,
  userRole,
  isFrontDesk,
  children,
}: AuthenticatedShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setClientCsrfToken(csrfToken);
  }, [csrfToken]);

  const navItems = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      { href: '/dashboard', label: 'Panel principal' },
      { href: '/roster', label: 'Roster y turnos' },
      { href: '/requests', label: 'Solicitudes' },
      { href: '/reports', label: 'Reportes de turno' },
    ];

    if (userRole === 'OWNER' || userRole === 'MANAGER' || isFrontDesk) {
      items.push(
        { href: '/guests', label: 'Huéspedes y ocupación' },
        { href: '/cash', label: 'Caja y arqueo' },
      );
    }

    items.push({ href: '/housekeeping', label: 'Housekeeping' });

    if (userRole === 'OWNER') {
      items.push(
        { href: '/users', label: 'Usuarios y roles' },
        { href: '/settings', label: 'Configuración hotel' },
        { href: '/audit', label: 'Auditoría y reportes' },
      );
    }

    items.push({ href: '/profile', label: 'Mi perfil' });
    return items;
  }, [userRole, isFrontDesk]);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setClientCsrfToken(null);
      router.push('/login');
      router.refresh();
    }
  }

  return (
    <AppShell
      hotelName={hotelName}
      timezone={timezone}
      userFullName={userFullName}
      userRoleLabel={ROLE_LABELS[userRole]}
      activePath={pathname}
      navItems={navItems}
      loggingOut={loggingOut}
      topbarActions={<NotificationBell timezone={timezone} />}
      onLogout={() => {
        void handleLogout();
      }}
      renderLink={(item, className) => (
        <Link href={item.href} className={className}>
          <span>{item.label}</span>
          {item.badge && (
            <span className="rounded-[2px] border border-[#DEE2E6] bg-[#F8F9FA] px-1 text-[10px] text-[#6B7280]">
              {item.badge}
            </span>
          )}
        </Link>
      )}
    >
      {children}
    </AppShell>
  );
}
