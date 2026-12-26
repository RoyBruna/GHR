import { getReportAttachmentSignedUrlUseCase } from '@ghr/core';
import { uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string; attachmentId: string }>(
  { auth: 'required' },
  async ({ session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const reportId = uuidSchema.parse(params.id);
    const attachmentId = uuidSchema.parse(params.attachmentId);
    const signed = await getReportAttachmentSignedUrlUseCase(
      getCoreDeps(),
      session,
      reportId,
      attachmentId,
    );
    return NextResponse.json(signed, { status: 200 });
  },
);
