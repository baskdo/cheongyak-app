import { NextResponse } from 'next/server'
import { syncExtraNotices } from '@/lib/extraNotices'

// 오피스텔·무순위 공고·경쟁률 동기화 — 공공데이터 → Neon(extra_notices / extra_competition, 누적 보관)
//   GET /api/sync-extra?key=CRON_SECRET  (또는 Authorization: Bearer CRON_SECRET)
//   /api/sync-notices 도 아파트 동기화 뒤 시간이 남으면 이것을 이어서 실행한다.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const secret = process.env.CRON_SECRET
  const given = searchParams.get('key') || request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') || ''
  if (!secret || given !== secret) return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 })
  const r = await syncExtraNotices(45000)
  return NextResponse.json(r, { status: r.ok ? 200 : 500 })
}
