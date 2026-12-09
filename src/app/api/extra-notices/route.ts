import { NextResponse } from 'next/server'
import { loadExtraCache, applyExtraStatus } from '@/lib/extraNotices'

// 오피스텔·도시형 / 무순위·재공급 공고 목록 — DB(extra_cache)만 읽는다
//   GET /api/extra-notices → { ofc: ExtraItem[], rem: ExtraItem[], updatedAt }
//   비어 있으면 /api/sync-extra 또는 /api/sync-notices 크론이 한 번 돌아야 채워진다.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 10

export async function GET() {
  const c = await loadExtraCache()
  return NextResponse.json(
    { ofc: applyExtraStatus(c.ofc), rem: applyExtraStatus(c.rem), updatedAt: c.updatedAt },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
