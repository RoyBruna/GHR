import { pingDatabase } from '@ghr/db';
import { type NextRequest, NextResponse } from 'next/server';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

const DB_PROBE_TIMEOUT_MS = 3000;

export async function GET(request: NextRequest): Promise<NextResponse> {
  const check = request.nextUrl.searchParams.get('check');
  const timestamp = new Date().toISOString();

  if (check !== 'db') {
    return NextResponse.json(
      { status: 'ok', service: 'ghr-web', timestamp },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const deps = getCoreDeps();
    const probe = pingDatabase(deps.db);
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error('DB health probe timed out'));
      }, DB_PROBE_TIMEOUT_MS);
    });

    await Promise.race([probe, timeout]);
    return NextResponse.json(
      { status: 'ok', service: 'ghr-web', db: 'ok', timestamp },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { status: 'degraded', service: 'ghr-web', db: 'error', timestamp },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}
