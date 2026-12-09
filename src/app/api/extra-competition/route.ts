import { NextResponse } from 'next/server'
import { loadExtraCompetition } from '@/lib/extraNotices'

// 무순위·재공급 / 오피스텔·도시형 경쟁률 — DB(extra_cache)만 읽는다
//   GET /api/extra-competition?cat=ofc|rem → { items: ExtraCompetitionItem[], updatedAt }
//   items 는 해당 유형 공고 전체(최근 400일), 경쟁률이 있으면 ofcRows / remRows / cancRows 가 붙는다.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 10

export async function GET(request: Request) {
  const cat = new URL(request.url).searchParams.get('cat') === 'ofc' ? 'ofc' : 'rem'
  const r = await loadExtraCompetition(cat)
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
