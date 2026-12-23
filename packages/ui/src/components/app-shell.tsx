'use client';

import { type ReactNode, useEffect, useState } from 'react';
import { formatInHotelTimeZone } from '@ghr/shared';
import { cn } from '../utils/cn';
import { Button } from './button';

export interface NavItem {
  href: string;
  label: string;
  badge?: string;
  disabled?: boolean;
}

export interface AppShellProps {
  hotelName: string;
  timezone: string;
  userFullName: string;
  userRoleLabel: string;
  activePath: string;
  navItems: NavItem[];
  renderLink: (item: NavItem, className: string) => ReactNode;
  onLogout: () => void;
  loggingOut?: boolean;
  topbarActions?: ReactNode;
  children: ReactNode;
}

export function AppShell({
  hotelName,
  timezone,
  userFullName,
  userRoleLabel,
  activePath,
  navItems,
  renderLink,
  onLogout,
  loggingOut = false,
  topbarActions,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [clockText, setClockText] = useState('');

  useEffect(() => {
    const updateClock = () => {
      try {
        setClockText(formatInHotelTimeZone(new Date(), timezone, 'dd/MM/yyyy HH:mm'));
      } catch {
        setClockText('');
      }
    };
    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(timer);
  }, [timezone]);

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-[#DEE2E6] bg-white">
      <div className="flex h-12 items-center border-b border-[#DEE2E6] px-4">
        <span className="font-mono text-[13px] font-bold tracking-tight text-[#1E3A5F]">GHR</span>
        <span className="ml-2 truncate text-[12px] font-medium text-[#4B5563]">{hotelName}</span>
      </div>

      <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto p-2">
        <ul className="space-y-0.5">
          {navItems.map((item) => {
            const isActive =
              activePath === item.href ||
              (item.href !== '/dashboard' && activePath.startsWith(`${item.href}/`));
            const itemClasses = cn(
              'flex w-full items-center justify-between rounded-[4px] px-2.5 py-1.5 text-[13px] font-medium transition-colors',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]',
              isActive
                ? 'bg-[#EBF1F6] text-[#1E3A5F]'
                : 'text-[#374151] hover:bg-[#F1F3F5] hover:text-[#111827]',
              item.disabled && 'cursor-not-allowed opacity-50 hover:bg-transparent',
            );

            return (
              <li key={item.href}>
                {item.disabled ? (
                  <span aria-disabled="true" className={itemClasses}>
                    <span>{item.label}</span>
                    {item.badge && (
                      <span className="rounded-[2px] border border-[#DEE2E6] bg-[#F8F9FA] px-1 text-[10px] text-[#6B7280]">
                        {item.badge}
                      </span>
                    )}
                  </span>
                ) : (
                  renderLink(item, itemClasses)
                )}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-[#DEE2E6] p-3">
        <p className="truncate text-[12px] font-medium text-[#111827]">{userFullName}</p>
        <p className="text-[11px] text-[#6B7280]">{userRoleLabel}</p>
        <Button
          variant="secondary"
          size="sm"
          className="mt-2.5 w-full"
          onClick={onLogout}
          loading={loggingOut}
        >
          Cerrar sesión
        </Button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8F9FA] text-[#111827]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-[4px] focus:bg-[#1E3A5F] focus:px-3 focus:py-1.5 focus:text-[12px] focus:text-white"
      >
        Saltar al contenido principal
      </a>

      <div className="flex min-h-screen">
        <aside className="hidden w-[224px] shrink-0 lg:block">{sidebarContent}</aside>

        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div className="w-[224px] shrink-0">{sidebarContent}</div>
            <button
              type="button"
              aria-label="Cerrar menú lateral"
              className="flex-1 bg-black/30"
              onClick={() => setMobileMenuOpen(false)}
            />
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 items-center justify-between border-b border-[#DEE2E6] bg-white px-4">
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                className="lg:hidden"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú de navegación"
              >
                Menú
              </Button>
              <span className="text-[12px] font-medium text-[#4B5563]">
                Operación Hotelera · {hotelName}
              </span>
            </div>

            <div className="flex items-center gap-3 text-[12px] text-[#4B5563]">
              {topbarActions}
              {clockText && (
                <span className="font-mono tabular-nums" title={`Zona horaria: ${timezone}`}>
                  {clockText}
                </span>
              )}
              <span className="hidden border-l border-[#DEE2E6] pl-3 sm:inline">
                {userRoleLabel}
              </span>
            </div>
          </header>

          <main id="main-content" className="mx-auto w-full max-w-[1360px] flex-1 p-4 md:p-6">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
