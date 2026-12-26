'use client';

import type { NotificationDto, PaginatedResult } from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import { Button } from '@ghr/ui';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '@/lib/http/client-api';

interface NotificationBellProps {
  timezone: string;
}

type NotificationsResponse = PaginatedResult<NotificationDto> & { unreadCount: number };

export function NotificationBell({ timezone }: NotificationBellProps) {
  const router = useRouter();
  const containerRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  const fetchNotifications = useCallback(async () => {
    try {
      const res = await apiRequest<NotificationsResponse>('/api/v1/notifications?pageSize=15');
      setItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch {
      // Polling fails silently to avoid disrupting active reception workflows.
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
    const timer = window.setInterval(() => {
      void fetchNotifications();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  async function markAllRead() {
    setLoading(true);
    try {
      await apiRequest('/api/v1/notifications/read', { method: 'POST', body: { all: true } });
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((item) => ({ ...item, readAt: item.readAt ?? nowIso })));
      setUnreadCount(0);
    } finally {
      setLoading(false);
    }
  }

  async function handleItemClick(item: NotificationDto) {
    if (!item.readAt) {
      try {
        await apiRequest('/api/v1/notifications/read', {
          method: 'POST',
          body: { notificationId: item.id },
        });
        setItems((prev) =>
          prev.map((n) => (n.id === item.id ? { ...n, readAt: new Date().toISOString() } : n)),
        );
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        // Proceed with navigation even if mark-read fails transiently.
      }
    }
    setOpen(false);
    if (item.entityType === 'shift_request') {
      router.push('/requests');
    } else if (item.entityType === 'shift_report') {
      router.push('/reports');
    } else if (item.entityType === 'shift' || item.entityType === 'roster') {
      router.push('/roster');
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={`Notificaciones${unreadCount > 0 ? ` (${unreadCount} sin leer)` : ''}`}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) {
            void fetchNotifications();
          }
        }}
        className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-[#DEE2E6] bg-white px-2.5 text-[12px] font-medium text-[#374151] hover:bg-[#F1F3F5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]"
      >
        <span>Avisos</span>
        {unreadCount > 0 && (
          <span className="rounded-[2px] bg-[#1E3A5F] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Centro de notificaciones"
          className="absolute right-0 top-10 z-50 w-[340px] max-w-[90vw] rounded-[4px] border border-[#CED4DA] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.06)]"
        >
          <div className="flex items-center justify-between border-b border-[#DEE2E6] bg-[#F8F9FA] px-3 py-2">
            <span className="text-[12px] font-semibold text-[#111827]">
              Notificaciones {unreadCount > 0 ? `(${unreadCount})` : ''}
            </span>
            {unreadCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                loading={loading}
                onClick={() => {
                  void markAllRead();
                }}
              >
                Marcar todas
              </Button>
            )}
          </div>

          <div className="max-h-[340px] overflow-y-auto divide-y divide-[#E9ECEF]">
            {items.length === 0 ? (
              <p className="px-3 py-6 text-center text-[12px] text-[#6B7280]">
                No tenés notificaciones registradas.
              </p>
            ) : (
              items.map((item) => {
                const unread = !item.readAt;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      void handleItemClick(item);
                    }}
                    className={`block w-full px-3 py-2.5 text-left transition-colors hover:bg-[#F8F9FA] ${
                      unread ? 'bg-[#EFF6FF]/60' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-[12px] ${
                          unread ? 'font-semibold text-[#1E3A5F]' : 'font-medium text-[#111827]'
                        }`}
                      >
                        {item.title}
                      </p>
                      {unread && (
                        <span
                          aria-hidden="true"
                          className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1D4ED8]"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#4B5563]">{item.body}</p>
                    <p className="mt-1 font-mono text-[10px] tabular-nums text-[#6B7280]">
                      {formatHotelDateTime(item.createdAt, timezone, 'dd/MM/yyyy')}
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
