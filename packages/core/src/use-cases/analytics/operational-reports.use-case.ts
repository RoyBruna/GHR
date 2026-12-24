import {
  reservationsRepository,
  roomsRepository,
  settingsRepository,
  shiftsRepository,
  withAuthContext,
} from '@ghr/db';
import type {
  DailyGuestsReportDto,
  DocumentType,
  OccupancyReportDto,
  PaymentMethod,
  PaymentStatus,
  ReservationStatus,
  WorkedHoursReportDto,
} from '@ghr/shared';
import {
  aggregateWorkedHours,
  AppError,
  assertCan,
  assertExportDateRange,
  computeDailyOccupancySeries,
  ERROR_CODES,
  escapeCsvCell,
  formatHotelDateTime,
  formatMoneyCents,
  getHotelDayUtcBounds,
  getTodayDateOnlyInTimeZone,
} from '@ghr/shared';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';
import { buildOperationalPdf } from './pdf-builder';

const DOC_LABELS: Record<DocumentType, string> = {
  DNI: 'DNI',
  PASSPORT: 'Pasaporte',
  OTHER: 'Otro',
};

const PAY_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  DEBIT: 'Débito',
  CREDIT: 'Crédito',
  TRANSFER: 'Transferencia',
  OTHER: 'Otro',
};

const PAY_STATUS_LABELS: Record<PaymentStatus, string> = {
  PAID: 'Pagado',
  PENDING: 'Pendiente',
  PARTIAL: 'Parcial',
};

const RES_STATUS_LABELS: Record<ReservationStatus, string> = {
  RESERVED: 'Reservada',
  CHECKED_IN: 'Alojado',
  CHECKED_OUT: 'Check-out',
  CANCELLED: 'Cancelada',
  NO_SHOW: 'No-show',
};

export async function getDailyGuestsReportUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  targetDate?: string,
): Promise<DailyGuestsReportDto> {
  assertCan(session.actor, 'finance:read');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const currencyCode = settings?.currencyCode.trim().toUpperCase() ?? 'ARS';
      const today = getTodayDateOnlyInTimeZone(timezone);
      const date = targetDate ?? today;

      const rows = await reservationsRepository.listGuestsPresentOnDate(tx, date, date === today);
      const totalGuestsCount = rows.reduce((sum, r) => sum + r.guestsCount, 0);

      return {
        date,
        timezone,
        currencyCode,
        maxGuestCapacity: settings?.maxGuestCapacity ?? 0,
        totalGuestsCount,
        totalRoomsCount: rows.length,
        rows,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function exportDailyGuestsCsvUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  targetDate: string | undefined,
  meta: RequestMeta,
): Promise<{ filename: string; content: string }> {
  const report = await getDailyGuestsReportUseCase(deps, session, targetDate);

  await withAuthContext(
    deps.db,
    session.actor,
    (tx) =>
      recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'OPERATIONAL_REPORT_EXPORTED',
        entityType: 'daily_guests_report',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { format: 'csv', date: report.date, rowCount: report.rows.length },
      }),
    { enforceAppRole: deps.enforceAppRole },
  );

  const header = [
    'Habitación',
    'Piso/Ala',
    'Código',
    'Huésped titular',
    'Tipo doc.',
    'Documento',
    'Nacionalidad',
    'Personas',
    'Acompañantes',
    'Check-in',
    'Check-out',
    'Estado',
    'Método pago',
    'Estado pago',
    'Total',
    'Pagado',
    'Moneda',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = report.rows.map((r) =>
    [
      r.roomNumber,
      r.floorOrWing,
      r.confirmationCode,
      r.guestFullName,
      DOC_LABELS[r.documentType],
      r.documentNumber,
      r.nationality,
      r.guestsCount,
      r.companionsCount,
      r.checkInDate,
      r.checkOutDate,
      RES_STATUS_LABELS[r.status],
      PAY_METHOD_LABELS[r.paymentMethod],
      PAY_STATUS_LABELS[r.paymentStatus],
      (r.totalAmountCents / 100).toFixed(2),
      (r.paidAmountCents / 100).toFixed(2),
      r.currencyCode,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return {
    filename: `ghr-huespedes-${report.date}.csv`,
    content: `\uFEFF${[header, ...lines].join('\r\n')}\r\n`,
  };
}

export async function exportDailyGuestsPdfUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  targetDate: string | undefined,
  meta: RequestMeta,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const report = await getDailyGuestsReportUseCase(deps, session, targetDate);

  const hotelName = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'OPERATIONAL_REPORT_EXPORTED',
        entityType: 'daily_guests_report',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { format: 'pdf', date: report.date, rowCount: report.rows.length },
      });
      return settings?.name ?? 'GHR';
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const margin = 36;
  const generatedLabel = formatHotelDateTime(new Date(), report.timezone, 'dd/MM/yyyy');
  const bytes = await buildOperationalPdf({
    title: `${hotelName} - PLANILLA DE HUESPEDES DEL DIA`,
    subtitle: `Fecha: ${report.date}  |  TZ: ${report.timezone}  |  Emitido: ${generatedLabel}`,
    columns: [
      { label: 'HAB.', x: margin, maxChars: 8 },
      { label: 'CODIGO', x: margin + 52, maxChars: 12 },
      { label: 'HUESPED TITULAR', x: margin + 125, maxChars: 28 },
      { label: 'DOCUMENTO', x: margin + 295, maxChars: 18 },
      { label: 'NAC.', x: margin + 402, maxChars: 5 },
      { label: 'PERS.', x: margin + 438, maxChars: 5 },
      { label: 'ESTADIA', x: margin + 478, maxChars: 23 },
      { label: 'PAGO', x: margin + 602, maxChars: 16 },
      { label: 'TOTAL', x: margin + 690, maxChars: 15 },
    ],
    rows: report.rows.map((r) => [
      r.roomNumber,
      r.confirmationCode,
      r.guestFullName,
      `${DOC_LABELS[r.documentType]} ${r.documentNumber}`,
      r.nationality,
      String(r.guestsCount),
      `${r.checkInDate} - ${r.checkOutDate}`,
      `${PAY_METHOD_LABELS[r.paymentMethod]} (${PAY_STATUS_LABELS[r.paymentStatus]})`,
      formatMoneyCents(r.totalAmountCents, r.currencyCode),
    ]),
    summaryLines: [
      `Resumen de ocupacion al ${report.date}`,
      `Total de huespedes presentes: ${report.totalGuestsCount} / ${report.maxGuestCapacity}  |  Habitaciones ocupadas: ${report.totalRoomsCount}`,
    ],
    emptyMessage: 'Sin huespedes alojados para la fecha indicada.',
  });

  return { filename: `ghr-huespedes-${report.date}.pdf`, bytes };
}

export async function getHistoricalOccupancyReportUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  from: string,
  to: string,
): Promise<OccupancyReportDto> {
  assertCan(session.actor, 'finance:read');
  assertExportDateRange(from, to, 90);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const [settings, roomCounts, resRows] = await Promise.all([
        settingsRepository.getHotelSettings(tx),
        roomsRepository.countByStatus(tx),
        reservationsRepository.listForOccupancyRange(tx, from, to),
      ]);

      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const maxGuestCapacity = settings?.maxGuestCapacity ?? 0;

      const series = computeDailyOccupancySeries({
        from,
        to,
        maxGuestCapacity,
        totalCatalogRooms: roomCounts.total,
        reservations: resRows,
      });

      return {
        from,
        to,
        timezone,
        summary: series.summary,
        days: series.days,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function exportHistoricalOccupancyCsvUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  from: string,
  to: string,
  meta: RequestMeta,
): Promise<{ filename: string; content: string }> {
  const report = await getHistoricalOccupancyReportUseCase(deps, session, from, to);

  await withAuthContext(
    deps.db,
    session.actor,
    (tx) =>
      recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'OPERATIONAL_REPORT_EXPORTED',
        entityType: 'occupancy_report',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { format: 'csv', from, to, daysCount: report.days.length },
      }),
    { enforceAppRole: deps.enforceAppRole },
  );

  const header = [
    'Fecha',
    'Habitaciones ocupadas',
    'Habitaciones catálogo',
    'Huéspedes',
    'Capacidad máxima',
    'Ocupación %',
    'Reservas activas',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = report.days.map((d) =>
    [
      d.date,
      d.occupiedRooms,
      d.totalCatalogRooms,
      d.guestsCount,
      d.maxGuestCapacity,
      d.occupancyPercent.toFixed(1),
      d.activeReservations,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return {
    filename: `ghr-ocupacion-${from}_a_${to}.csv`,
    content: `\uFEFF${[header, ...lines].join('\r\n')}\r\n`,
  };
}

export async function exportHistoricalOccupancyPdfUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  from: string,
  to: string,
  meta: RequestMeta,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const report = await getHistoricalOccupancyReportUseCase(deps, session, from, to);

  const hotelName = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'OPERATIONAL_REPORT_EXPORTED',
        entityType: 'occupancy_report',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { format: 'pdf', from, to, daysCount: report.days.length },
      });
      return settings?.name ?? 'GHR';
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const margin = 36;
  const generatedLabel = formatHotelDateTime(new Date(), report.timezone, 'dd/MM/yyyy');
  const bytes = await buildOperationalPdf({
    title: `${hotelName} - OCUPACION HISTORICA`,
    subtitle: `Periodo: ${from} a ${to}  |  Dias: ${report.summary.daysCount}  |  TZ: ${report.timezone}  |  Emitido: ${generatedLabel}`,
    columns: [
      { label: 'FECHA', x: margin, maxChars: 12 },
      { label: 'HAB. OCUP.', x: margin + 100, maxChars: 14 },
      { label: 'CATALOGO', x: margin + 205, maxChars: 12 },
      { label: 'HUESPEDES', x: margin + 305, maxChars: 12 },
      { label: 'CAPACIDAD', x: margin + 410, maxChars: 12 },
      { label: 'OCUPACION %', x: margin + 520, maxChars: 14 },
      { label: 'RESERVAS', x: margin + 645, maxChars: 12 },
    ],
    rows: report.days.map((d) => [
      d.date,
      String(d.occupiedRooms),
      String(d.totalCatalogRooms),
      String(d.guestsCount),
      String(d.maxGuestCapacity),
      `${d.occupancyPercent.toFixed(1)}%`,
      String(d.activeReservations),
    ]),
    summaryLines: [
      'Resumen del periodo',
      `Promedio: ${report.summary.averageOccupancyPercent.toFixed(1)}%  |  Pico: ${report.summary.peakOccupancyPercent.toFixed(1)}% (${report.summary.peakDate ?? '-'})  |  Noches-hab: ${report.summary.totalRoomNights}  |  Noches-huesped: ${report.summary.totalGuestNights}`,
    ],
  });

  return { filename: `ghr-ocupacion-${from}_a_${to}.pdf`, bytes };
}

export async function getWorkedHoursReportUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: { from: string; to: string; areaId?: string; employeeId?: string },
): Promise<WorkedHoursReportDto> {
  assertCan(session.actor, 'finance:read');
  assertExportDateRange(input.from, input.to, 90);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const timezone = settings.timezone;
      const { dayStartUtc: rangeStartUtc } = getHotelDayUtcBounds(input.from, timezone);
      const { dayEndUtc: rangeEndUtc } = getHotelDayUtcBounds(input.to, timezone);

      let areaFilterName = 'Todas las áreas';
      if (input.areaId) {
        const area = await settingsRepository.findWorkAreaById(tx, input.areaId);
        if (area) areaFilterName = area.name;
      }

      const shiftRows = await shiftsRepository.listForWorkedHoursRange(tx, {
        rangeStartUtc,
        rangeEndUtc,
        areaId: input.areaId,
        employeeId: input.employeeId,
      });

      const aggregated = aggregateWorkedHours({
        from: input.from,
        to: input.to,
        timeZone: timezone,
        shifts: shiftRows.map((row) => ({
          employeeId: row.employee.id,
          employeeName: row.employee.fullName,
          areaId: row.area.id,
          areaName: row.area.name,
          startsAt: row.shift.startsAt,
          endsAt: row.shift.endsAt,
          status: row.shift.status,
        })),
      });

      return {
        from: input.from,
        to: input.to,
        timezone,
        areaFilterName,
        rows: aggregated.rows,
        totals: aggregated.totals,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function exportWorkedHoursCsvUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: { from: string; to: string; areaId?: string; employeeId?: string },
  meta: RequestMeta,
): Promise<{ filename: string; content: string }> {
  const report = await getWorkedHoursReportUseCase(deps, session, input);

  await withAuthContext(
    deps.db,
    session.actor,
    (tx) =>
      recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'OPERATIONAL_REPORT_EXPORTED',
        entityType: 'worked_hours_report',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          format: 'csv',
          from: input.from,
          to: input.to,
          areaId: input.areaId ?? null,
          rowCount: report.rows.length,
        },
      }),
    { enforceAppRole: deps.enforceAppRole },
  );

  const header = [
    'Empleado',
    'Área',
    'Turnos',
    'Horas diurnas',
    'Horas nocturnas (22:00-06:00)',
    'Total horas',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = report.rows.map((r) =>
    [
      r.employeeName,
      r.areaName,
      r.shiftCount,
      r.dayHours.toFixed(2),
      r.nightHours.toFixed(2),
      r.totalHours.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  lines.push(
    [
      'TOTAL',
      report.areaFilterName,
      report.totals.totalShifts,
      report.totals.dayHours.toFixed(2),
      report.totals.nightHours.toFixed(2),
      report.totals.totalHours.toFixed(2),
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return {
    filename: `ghr-horas-trabajadas-${input.from}_a_${input.to}.csv`,
    content: `\uFEFF${[header, ...lines].join('\r\n')}\r\n`,
  };
}

export async function exportWorkedHoursPdfUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: { from: string; to: string; areaId?: string; employeeId?: string },
  meta: RequestMeta,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const report = await getWorkedHoursReportUseCase(deps, session, input);

  const hotelName = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'OPERATIONAL_REPORT_EXPORTED',
        entityType: 'worked_hours_report',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          format: 'pdf',
          from: input.from,
          to: input.to,
          areaId: input.areaId ?? null,
          rowCount: report.rows.length,
        },
      });
      return settings?.name ?? 'GHR';
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const margin = 36;
  const generatedLabel = formatHotelDateTime(new Date(), report.timezone, 'dd/MM/yyyy');
  const bytes = await buildOperationalPdf({
    title: `${hotelName} - HORAS TRABAJADAS POR EMPLEADO`,
    subtitle: `Periodo: ${input.from} a ${input.to}  |  Filtro: ${report.areaFilterName}  |  Nocturnas: 22:00-06:00  |  Emitido: ${generatedLabel}`,
    columns: [
      { label: 'EMPLEADO', x: margin, maxChars: 34 },
      { label: 'AREA', x: margin + 235, maxChars: 24 },
      { label: 'TURNOS', x: margin + 405, maxChars: 8 },
      { label: 'H. DIURNAS', x: margin + 475, maxChars: 12 },
      { label: 'H. NOCTURNAS', x: margin + 565, maxChars: 14 },
      { label: 'TOTAL HORAS', x: margin + 670, maxChars: 14 },
    ],
    rows: report.rows.map((r) => [
      r.employeeName,
      r.areaName,
      String(r.shiftCount),
      `${r.dayHours.toFixed(2)}h`,
      `${r.nightHours.toFixed(2)}h`,
      `${r.totalHours.toFixed(2)}h`,
    ]),
    summaryLines: [
      'Totales del periodo (excluye turnos AUSENTE)',
      `Turnos: ${report.totals.totalShifts}  |  Diurnas: ${report.totals.dayHours.toFixed(2)}h  |  Nocturnas: ${report.totals.nightHours.toFixed(2)}h  |  Total: ${report.totals.totalHours.toFixed(2)}h`,
    ],
  });

  return { filename: `ghr-horas-trabajadas-${input.from}_a_${input.to}.pdf`, bytes };
}
