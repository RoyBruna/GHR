export const REPORT_ATTACHMENT_MAX_BYTES = 4 * 1024 * 1024;
export const REPORT_MAX_ATTACHMENTS = 5;

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMimeType = (typeof ALLOWED_IMAGE_MIME_TYPES)[number];

export interface ChecklistTemplateItemInput {
  id: string;
  label: string;
  isRequired: boolean;
  sortOrder: number;
  isActive: boolean;
}

export interface ChecklistResponseInput {
  itemId: string;
  checked: boolean;
  note?: string | null;
}

export interface ChecklistSnapshotItem {
  itemId: string;
  label: string;
  isRequired: boolean;
  checked: boolean;
  note: string | null;
}

export interface ChecklistValidationResult {
  valid: boolean;
  missingLabels: string[];
  snapshot: ChecklistSnapshotItem[];
}

export function validateChecklistResponses(
  templateItems: ChecklistTemplateItemInput[],
  submittedItems: ChecklistResponseInput[],
): ChecklistValidationResult {
  const responseMap = new Map<string, ChecklistResponseInput>();
  for (const item of submittedItems) {
    responseMap.set(item.itemId, item);
  }

  const activeItems = [...templateItems]
    .filter((item) => item.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const missingLabels: string[] = [];
  const snapshot: ChecklistSnapshotItem[] = [];

  for (const tplItem of activeItems) {
    const response = responseMap.get(tplItem.id);
    const checked = response?.checked ?? false;
    const rawNote = response?.note?.trim() ?? '';
    const note = rawNote.length > 0 ? rawNote.slice(0, 300) : null;

    if (tplItem.isRequired && !checked) {
      missingLabels.push(tplItem.label);
    }

    snapshot.push({
      itemId: tplItem.id,
      label: tplItem.label,
      isRequired: tplItem.isRequired,
      checked,
      note,
    });
  }

  return {
    valid: missingLabels.length === 0,
    missingLabels,
    snapshot,
  };
}

export function sanitizeAttachmentFilename(raw: string): string {
  const withoutControl = Array.from(raw, (ch) => {
    const code = ch.charCodeAt(0);
    return code < 32 || code === 127 ? '' : ch;
  }).join('');

  const basename = withoutControl.split(/[/\\]/).pop() ?? '';
  const cleaned = basename
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._\-\s]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '');

  if (!cleaned) {
    return 'adjunto.jpg';
  }
  return cleaned.slice(0, 120);
}
