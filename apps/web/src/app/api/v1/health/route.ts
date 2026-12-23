import { NextResponse } from 'next/server';

export function GET(): NextResponse {
  return NextResponse.json(
    { status: 'ok', service: 'ghr-web', timestamp: new Date().toISOString() },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
