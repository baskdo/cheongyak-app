import { NextResponse } from 'next/server'
import { loadExtraCompetition } from '@/lib/extraNotices'

// 무순위·재공급 / 오피스텔·도시형 경쟁률 — DB(extra_notices + extra_competition)만 읽는다
//   GET /api/extra-competition?cat=ofc|rem&from=YYYY-MM-DD&to=YYYY-MM-DD
//     → { items: ExtraCompetitionItem[], updatedAt }
//   기간은 신청 시작일(없으면 모집공고일) 기준. 생략하면 전체.

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 10

const ymd = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined)

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams
  const cat = sp.get('cat') === 'ofc' ? 'ofc' : 'rem'
  const r = await loadExtraCompetition(cat, { from: ymd(sp.get('from')), to: ymd(sp.get('to')) })
  return NextResponse.json(r, { headers: { 'Cache-Control': 'no-store' } })
}
