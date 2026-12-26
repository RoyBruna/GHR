import {
  mapHydratedShiftToDto,
  settingsRepository,
  shiftsRepository,
  withAuthContext,
} from '@ghr/db';
import type { ExportRosterQuery, ShiftDto, ShiftStatus } from '@ghr/shared';
import {
  AppError,
  diffDaysDateOnly,
  ERROR_CODES,
  escapeCsvCell,
  formatHotelDateTime,
} from '@ghr/shared';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';
import { resolveRosterVisibility } from './roster.use-case';

const STATUS_LABELS: Record<ShiftStatus, string> = {
  SCHEDULED: 'Programado',
  CONFIRMED: 'Confirmado',
  COVERED: 'Cubierto',
  SWAP_PENDING: 'Cambio pendiente',
  ABSENT: 'Ausente',
};

function sanitizePdfText(value: string): string {
  // pdf-lib StandardFonts use WinAnsi encoding; replace non-WinAnsi chars safely.
  return value.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

async function fetchExportData(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ExportRosterQuery,
  formatName: 'csv' | 'pdf',
  meta: RequestMeta,
): Promise<{
  hotelName: string;
  timezone: string;
  areaFilterName: string;
  shifts: ShiftDto[];
}> {
  if (diffDaysDateOnly(query.from, query.to) > 93) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'La exportación admite un rango máximo de 93 días.',
    );
  }

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const scope = resolveRosterVisibility(session.actor, settings.allowEmployeeAreaRosterView, {
        areaId: query.areaId,
        employeeId: query.employeeId,
      });

      let areaFilterName = 'Todas las áreas';
      if (query.areaId) {
        const area = await settingsRepository.findWorkAreaById(tx, query.areaId);
        if (area) areaFilterName = area.name;
      }

      const rows = await shiftsRepository.listByRange(tx, {
        from: query.from,
        to: query.to,
        areaId: scope.areaId,
        allowedAreaIds: scope.allowedAreaIds,
        employeeId: scope.employeeId,
        includeCarryover: false,
      });

      const dtos = rows.map((row) => mapHydratedShiftToDto(row, settings.timezone));

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: formatName === 'csv' ? 'ROSTER_EXPORTED_CSV' : 'ROSTER_EXPORTED_PDF',
        entityType: 'roster',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          from: query.from,
          to: query.to,
          areaId: query.areaId ?? null,
          rowCount: dtos.length,
        },
      });

      return {
        hotelName: settings.name,
        timezone: settings.timezone,
        areaFilterName,
        shifts: dtos,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function exportRosterCsvUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ExportRosterQuery,
  meta: RequestMeta,
): Promise<{ filename: string; content: string }> {
  const data = await fetchExportData(deps, session, query, 'csv', meta);

  const header = [
    'Fecha jornada',
    'Hora inicio',
    'Hora fin',
    'Cruza medianoche',
    'Horas',
    'Área',
    'Empleado',
    'Estado',
    'Notas',
  ]
    .map(escapeCsvCell)
    .join(',');

  const lines = data.shifts.map((shift) => {
    const hours = (shift.durationMinutes / 60).toFixed(2);
    return [
      shift.workDate,
      shift.localStartTime,
      shift.localEndTime,
      shift.crossesMidnight ? 'Sí' : 'No',
      hours,
      shift.areaName,
      shift.employeeName,
      STATUS_LABELS[shift.status],
      shift.notes ?? '',
    ]
      .map(escapeCsvCell)
      .join(',');
  });

  // Prefix UTF-8 BOM so Spanish characters render accurately in Excel on Windows.
  const content = `\uFEFF${[header, ...lines].join('\r\n')}\r\n`;
  return {
    filename: `ghr-roster-${query.from}_a_${query.to}.csv`,
    content,
  };
}

export async function exportRosterPdfUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ExportRosterQuery,
  meta: RequestMeta,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const data = await fetchExportData(deps, session, query, 'pdf', meta);

  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 841.89; // A4 landscape
  const pageHeight = 595.28;
  const margin = 36;
  const rowHeight = 20;

  const columns = [
    { label: 'FECHA', x: margin, maxChars: 12 },
    { label: 'HORARIO', x: margin + 78, maxChars: 16 },
    { label: 'HORAS', x: margin + 178, maxChars: 7 },
    { label: 'AREA', x: margin + 225, maxChars: 20 },
    { label: 'EMPLEADO', x: margin + 355, maxChars: 26 },
    { label: 'ESTADO', x: margin + 520, maxChars: 18 },
    { label: 'NOTAS', x: margin + 625, maxChars: 28 },
  ];

  const generatedLabel = formatHotelDateTime(new Date(), data.timezone, 'dd/MM/yyyy');

  const createPageWithHeader = () => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    page.drawText(sanitizePdfText(`${data.hotelName} - ROSTER DE PERSONAL`), {
      x: margin,
      y,
      size: 13,
      font: fontBold,
      color: rgb(0.118, 0.227, 0.373),
    });

    y -= 16;
    page.drawText(
      sanitizePdfText(
        `Periodo: ${query.from} a ${query.to}  |  Filtro: ${data.areaFilterName}  |  TZ: ${data.timezone}  |  Emitido: ${generatedLabel}`,
      ),
      {
        x: margin,
        y,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.3, 0.33, 0.38),
      },
    );

    y -= 14;
    page.drawRectangle({
      x: margin,
      y: y - 16,
      width: pageWidth - margin * 2,
      height: 18,
      color: rgb(0.945, 0.953, 0.961),
      borderColor: rgb(0.87, 0.886, 0.902),
      borderWidth: 0.75,
    });

    for (const col of columns) {
      page.drawText(sanitizePdfText(col.label), {
        x: col.x + 3,
        y: y - 11,
        size: 8,
        font: fontBold,
        color: rgb(0.22, 0.25, 0.3),
      });
    }

    return { page, cursorY: y - 30 };
  };

  let { page, cursorY } = createPageWithHeader();

  if (data.shifts.length === 0) {
    page.drawText('Sin turnos programados para los filtros seleccionados.', {
      x: margin + 4,
      y: cursorY,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.4, 0.44, 0.5),
    });
  } else {
    for (const shift of data.shifts) {
      if (cursorY < margin + 28) {
        ({ page, cursorY } = createPageWithHeader());
      }

      const timeLabel = `${shift.localStartTime}-${shift.localEndTime}${shift.crossesMidnight ? ' (+1d)' : ''}`;
      const cells = [
        shift.workDate,
        timeLabel,
        `${(shift.durationMinutes / 60).toFixed(1)}h`,
        shift.areaName,
        shift.employeeName,
        STATUS_LABELS[shift.status],
        shift.notes ?? '-',
      ];

      page.drawLine({
        start: { x: margin, y: cursorY - 5 },
        end: { x: pageWidth - margin, y: cursorY - 5 },
        thickness: 0.5,
        color: rgb(0.91, 0.925, 0.937),
      });

      columns.forEach((col, index) => {
        const raw = cells[index] ?? '';
        const text = sanitizePdfText(truncateText(raw, col.maxChars));
        page.drawText(text, {
          x: col.x + 3,
          y: cursorY,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.07, 0.09, 0.15),
        });
      });

      cursorY -= rowHeight;
    }
  }

  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    p.drawText(sanitizePdfText(`GHR Operacion Hotelera - Pagina ${idx + 1} de ${pages.length}`), {
      x: margin,
      y: 16,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.42, 0.45, 0.5),
    });
  });

  const bytes = await pdfDoc.save();
  return {
    filename: `ghr-roster-${query.from}_a_${query.to}.pdf`,
    bytes,
  };
}
