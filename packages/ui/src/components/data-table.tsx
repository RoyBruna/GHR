'use client';

import type { ReactNode } from 'react';
import { cn } from '../utils/cn';
import { Button } from './button';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  align?: 'left' | 'right';
  className?: string;
  render: (row: T) => ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  pagination?: {
    page: number;
    totalPages: number;
    totalItems: number;
    onPageChange: (page: number) => void;
  };
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  error = null,
  onRetry,
  emptyTitle = 'Sin registros',
  emptyDescription = 'No se encontraron datos con los filtros aplicados.',
  pagination,
}: DataTableProps<T>) {
  if (error) {
    return (
      <div
        role="alert"
        className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[13px] text-[#991B1B]"
      >
        <p className="font-medium">No se pudo cargar el listado</p>
        <p className="mt-1 text-[12px]">{error}</p>
        {onRetry && (
          <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
            Reintentar
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-[4px] border border-[#DEE2E6] bg-white">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#DEE2E6] bg-[#F8F9FA]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={cn(
                    'whitespace-nowrap px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]',
                    col.align === 'right' && 'text-right',
                    col.className,
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E9ECEF]">
            {loading ? (
              Array.from({ length: 5 }).map((_, index) => (
                <tr key={index} className="h-[38px]">
                  {columns.map((col) => (
                    <td key={col.key} className="px-3 py-2">
                      <div className="h-3.5 w-3/4 animate-pulse rounded-[2px] bg-[#E9ECEF]" />
                    </td>
                  ))}
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-10 text-center">
                  <p className="text-[13px] font-medium text-[#111827]">{emptyTitle}</p>
                  <p className="mt-1 text-[12px] text-[#6B7280]">{emptyDescription}</p>
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={rowKey(row)} className="h-[38px] hover:bg-[#F8F9FA]">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={cn(
                        'whitespace-nowrap px-3 py-2 text-[#111827]',
                        col.align === 'right' && 'text-right',
                        col.className,
                      )}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pagination && (
        <div className="flex items-center justify-between border-t border-[#DEE2E6] bg-[#F8F9FA] px-3 py-2 text-[12px] text-[#4B5563]">
          <span className="font-mono tabular-nums">
            Total: {pagination.totalItems} — Página {pagination.page} de {pagination.totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page <= 1 || loading}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
            >
              Anterior
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              Siguiente
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
