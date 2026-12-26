import { describe, expect, it } from 'vitest';
import {
  amendShiftReportSchema,
  sanitizeAttachmentFilename,
  validateChecklistResponses,
} from '../../index';

const ITEM_1 = '01950000-0000-7000-8000-000000000001';
const ITEM_2 = '01950000-0000-7000-8000-000000000002';

describe('Shift report checklist & filename sanitization', () => {
  it('enforces all required active checklist items and produces an immutable snapshot', () => {
    const template = [
      { id: ITEM_1, label: 'Caja cerrada', isRequired: true, sortOrder: 0, isActive: true },
      { id: ITEM_2, label: 'Llaves verificadas', isRequired: false, sortOrder: 1, isActive: true },
    ];

    const missingReq = validateChecklistResponses(template, [
      { itemId: ITEM_1, checked: false },
      { itemId: ITEM_2, checked: true },
    ]);
    expect(missingReq.valid).toBe(false);
    expect(missingReq.missingLabels).toEqual(['Caja cerrada']);

    const valid = validateChecklistResponses(template, [
      { itemId: ITEM_1, checked: true, note: '  Cuadrada sin diferencias  ' },
    ]);
    expect(valid.valid).toBe(true);
    expect(valid.snapshot).toHaveLength(2);
    expect(valid.snapshot[0]).toEqual({
      itemId: ITEM_1,
      label: 'Caja cerrada',
      isRequired: true,
      checked: true,
      note: 'Cuadrada sin diferencias',
    });
    expect(valid.snapshot[1]?.checked).toBe(false);
  });

  it('neutralizes path traversal and control characters in attachment filenames', () => {
    expect(sanitizeAttachmentFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeAttachmentFilename('C:\\Windows\\System32\\cmd.exe')).toBe('cmd.exe');
    expect(sanitizeAttachmentFilename('foto..hab<101>.jpg')).toBe('foto.hab_101_.jpg');
    expect(sanitizeAttachmentFilename('   ')).toBe('adjunto.jpg');
  });

  it('validates amendShiftReportSchema requiring reason >= 10 chars and at least one change', () => {
    expect(
      amendShiftReportSchema.safeParse({
        reason: 'Corto',
        changes: { summary: 'Resumen actualizado correctamente.' },
      }).success,
    ).toBe(false);

    expect(
      amendShiftReportSchema.safeParse({
        reason: 'Corrección solicitada por gerencia de turno',
        changes: {},
      }).success,
    ).toBe(false);

    expect(
      amendShiftReportSchema.safeParse({
        reason: 'Corrección solicitada por gerencia de turno',
        changes: { summary: 'Se aclara que la habitación 204 quedó pendiente.' },
      }).success,
    ).toBe(true);
  });
});
