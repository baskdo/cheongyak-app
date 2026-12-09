import { NextResponse } from 'next/server'
import { loadRecentExtra } from '@/lib/extraNotices'

// 오피스텔·도시형 / 무순위·재공급 공고 목록 — DB(extra_notices)만 읽는다
//   GET /api/extra-notices → { ofc: ExtraItem[], rem: ExtraItem[], updatedAt }
//   홈·청약공고·스케줄용이라 최근 공고만 (신청 종료 45일 이내 + 일정 미정). 과거 경쟁률은 /api/extra-competition
//   비어 있으면 /api/sync-extra 또는 /api/sync-notices 크론이 한 번 돌아야 채워진다.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 10

export async function GET() {
  const r = await loadRecentExtra(45)
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
