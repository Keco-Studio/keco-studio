import { readBuildInfo } from '@/lib/buildInfo';

const headers = { 'Cache-Control': 'no-store' };

export async function GET(): Promise<Response> {
  try {
    return Response.json(readBuildInfo(), { headers });
  } catch {
    return Response.json({ error: 'build_identity_unavailable' }, { status: 500, headers });
  }
}
