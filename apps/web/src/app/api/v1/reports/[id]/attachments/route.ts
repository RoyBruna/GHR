import { uploadReportAttachmentUseCase } from '@ghr/core';
import { AppError, ERROR_CODES, REPORT_ATTACHMENT_MAX_BYTES, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const reportId = uuidSchema.parse(params.id);

    const formData = await request.formData();
    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'Adjuntá una imagen en el campo "file".');
    }
    if (fileEntry.size === 0 || fileEntry.size > REPORT_ATTACHMENT_MAX_BYTES) {
      throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'La imagen debe pesar entre 1 byte y 4 MB.');
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const attachment = await uploadReportAttachmentUseCase(
      getCoreDeps(),
      session,
      reportId,
      {
        buffer: Buffer.from(arrayBuffer),
        originalFilename: fileEntry.name || 'adjunto.jpg',
      },
      meta,
    );

    return NextResponse.json({ attachment }, { status: 201 });
  },
);
