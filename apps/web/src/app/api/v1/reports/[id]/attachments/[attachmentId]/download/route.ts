import { readLocalReportAttachmentUseCase, verifyAttachmentSignature } from '@ghr/core';
import { AppError, ERROR_CODES, sanitizeAttachmentFilename, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string; attachmentId: string }>(
  { auth: 'required' },
  async ({ request, session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const reportId = uuidSchema.parse(params.id);
    const attachmentId = uuidSchema.parse(params.attachmentId);

    const exp = Number(request.nextUrl.searchParams.get('exp'));
    const sig = request.nextUrl.searchParams.get('sig') ?? '';

    const valid = verifyAttachmentSignature(
      { reportId, attachmentId, exp, sig },
      getServerEnv().AUTH_CSRF_SECRET,
    );
    if (!valid) {
      throw new AppError(ERROR_CODES.FORBIDDEN, 'El enlace firmado es inválido o expiró.');
    }

    const file = await readLocalReportAttachmentUseCase(
      getCoreDeps(),
      session,
      reportId,
      attachmentId,
    );
    const safeFilename = sanitizeAttachmentFilename(file.filename).replace(/"/g, '');

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        'Content-Type': file.mimeType,
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    });
  },
);
