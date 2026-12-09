'use client'

import { useEffect, useMemo, useRef, useState } from 'react'

// ===================== 홈(메인) — 배너 + 청약 유형 선택 + 청약 스케줄 =====================
// 디자인: 캔버스 '최종안' (2026-12-09 확정)
//   - 상단: 배너(진행 공고·오늘 당첨자 발표·19:30 경쟁률 발표 카운트다운) + 유형 타일 3개(우측 큰 숫자)
//   - 하단: 청약 스케줄 — 일~토, 3주(전주·금주·차주, 오늘 기준 자동), 지난 날짜는 흐리게
//           신청일만 표시. 배지 특=특별공급 / 1=1순위(해당지역 기준) / 무=무순위·재공급 / 오=오피스텔·도시형(신청 기간 평일마다)
//           기본 APT만 체크, 무순위·오피스텔은 체크 시 추가
//   - 데이터: APT = 부모가 넘겨준 공고 목록(/api/apartments), 무순위·오피스텔 = /api/extra-notices (DB 캐시)

type AptLike = {
  id: string
  name: string
  status: string
  rceptBgnde: string
  spsplyRceptBgnde?: string
  spsplyRceptEndde?: string
  rank1RceptBgnde?: string
  przwnerPresnatnDe: string
  pdfUrl?: string
  hompageUrl?: string
}

type ExtraLike = {
  id: string
  name: string
  subType: string
  status?: string
  rceptBgnde: string
  rceptEndde: string
  przwnerPresnatnDe: string
  pdfUrl?: string
  hompageUrl?: string
}

type Cat = 'apt' | 'rem' | 'ofc'
type Mark = '특' | '1' | '무' | '오'
type CalEvent = { key: string; cat: Cat; mark: Mark; name: string; url: string }

const DAY_MS = 86400_000
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']
const MARK_STYLE: Record<Mark, { bg: string; fg: string; label: string }> = {
  '특': { bg: '#2F6BFF', fg: '#FFFFFF', label: '특별공급' },
  '1': { bg: '#03053E', fg: '#FFFFFF', label: '1순위' },
  '무': { bg: '#FFC531', fg: '#2A1E00', label: '무순위·재공급' },
  '오': { bg: '#0FA896', fg: '#FFFFFF', label: '오피스텔·도시형' },
}
const MARK_ORDER: Record<Mark, number> = { '특': 0, '1': 1, '무': 2, '오': 3 }

// 달력 칸 폭: 평일 1 : 주말 0.55 (주말엔 청약 일정이 거의 없다)
const CAL_COLS = 'minmax(0, 0.55fr) repeat(5, minmax(0, 1fr)) minmax(0, 0.55fr)'
// 하루에 보여줄 최대 건수 — 넘치면 '+N건 더보기'
const DAY_LIMIT = 8

// 단지명 → 본 이름 + 괄호 꼬리 ("고양 대시양 2블록 (공공분양)" → ["고양 대시양 2블록", "공공분양"])
function splitName(name: string): { main: string; tail: string } {
  const tails: string[] = []
  const main = name.replace(/\s*[(（]([^)）]*)[)）]/g, (_, t: string) => { if (t.trim()) tails.push(t.trim()); return ' ' }).replace(/\s+/g, ' ').trim()
  return { main: main || name, tail: tails.join(' · ') }
}

// KST 기준 '오늘' (UTC 자정 Date 로 표현 — getUTC* 로만 읽는다)
function kstToday(): Date {
  const k = new Date(Date.now() + 9 * 3600_000)
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()))
}
function ymd(d: Date): string { return d.toISOString().slice(0, 10) }
function parseYmd(v?: string): Date | null {
  const m = (v || '').trim().match(/^(\d{4})-?(\d{2})-?(\d{2})/)
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null
}

function useKstClock() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return now
}

function Countdown() {
  const now = useKstClock()
  const k = new Date(now + 9 * 3600_000)
  const dow = k.getUTCDay()
  const sec = k.getUTCHours() * 3600 + k.getUTCMinutes() * 60 + k.getUTCSeconds()
  const target = 19 * 3600 + 30 * 60
  let label = '오늘 19:30 경쟁률 발표까지'
  let value = ''
  if (dow === 0 || dow === 6) { label = '주말 — 경쟁률 발표 없음'; value = '월 19:30' }
  else if (sec >= target) { label = '오늘 경쟁률 발표'; value = '발표 완료' }
  else {
    const left = target - sec
    const p = (x: number) => String(x).padStart(2, '0')
    value = `${p(Math.floor(left / 3600))}:${p(Math.floor((left % 3600) / 60))}:${p(left % 60)}`
  }
  return (
    <div className="rounded-2xl px-5 py-4" style={{ gridColumn: 'span 2', background: 'linear-gradient(90deg, rgba(255,197,49,0.18), rgba(255,197,49,0.04))', border: '1px solid rgba(255,197,49,0.5)' }}>
      <div className="text-[13px]" style={{ color: '#FFD66B' }}>{label}</div>
      <div style={{ fontFamily: 'Rajdhani, sans-serif', fontWeight: 700, fontSize: 40, letterSpacing: 2, color: '#FFC531', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  )
}

function TileIcon({ cat }: { cat: Cat }) {
  const stroke = cat === 'apt' ? '#FFFFFF' : cat === 'rem' ? '#FFC531' : '#22D3C5'
  const d = cat === 'apt'
    ? 'M4 21V5l7-2v18M11 21V8l9 3v10M2 21h20M7 8h1M7 12h1M7 16h1M15 13h1M15 17h1'
    : cat === 'rem'
      ? 'M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2'
      : 'M6 21V3h12v18M3 21h18M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M11 21v-3h2v3'
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth="1.6" aria-hidden="true">
      <path d={d} />
      {cat === 'rem' && <circle cx="12" cy="12" r="3" />}
    </svg>
  )
}

const TILES: Array<{ cat: Cat; ghost: string; title: string; sub: string; bg: string; border: string; ghostColor: string; subColor: string }> = [
  { cat: 'apt', ghost: 'APARTMENT', title: 'APT 분양', sub: '일반분양 · 특별공급 · 1·2순위', bg: 'linear-gradient(160deg, #1E4FE0 0%, #0B1A8C 70%)', border: 'rgba(158,194,255,0.45)', ghostColor: 'rgba(255,255,255,0.16)', subColor: '#C9D8FF' },
  { cat: 'rem', ghost: 'REMAINDER', title: '무순위 · 재공급', sub: '무순위(줍줍) · 불법행위 재공급', bg: 'linear-gradient(160deg, #6A4A00 0%, #2A1E3A 75%)', border: 'rgba(255,197,49,0.55)', ghostColor: 'rgba(255,197,49,0.22)', subColor: '#F3DFA8' },
  { cat: 'ofc', ghost: 'OFFICETEL', title: '오피스텔 · 도시형', sub: '오피스텔 · 도시형생활주택', bg: 'linear-gradient(160deg, #00706A 0%, #062B55 75%)', border: 'rgba(34,211,197,0.55)', ghostColor: 'rgba(34,211,197,0.22)', subColor: '#B8F1EB' },
]

export default function HomeHub({
  aptItems,
  aptLoading,
  onOpenCategory,
  refreshKey,
}: {
  aptItems: AptLike[]
  aptLoading: boolean
  onOpenCategory: (cat: Cat) => void
  refreshKey: number
}) {
  const [rem, setRem] = useState<ExtraLike[]>([])
  const [ofc, setOfc] = useState<ExtraLike[]>([])
  const [extraLoaded, setExtraLoaded] = useState(false)
  const [show, setShow] = useState<Record<Cat, boolean>>({ apt: true, rem: false, ofc: false })
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const scheduleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/extra-notices', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { if (!alive) return; setRem(j.rem || []); setOfc(j.ofc || []); setExtraLoaded(true) })
      .catch(() => { if (alive) setExtraLoaded(true) })
    return () => { alive = false }
  }, [refreshKey])

  const today = kstToday()
  const todayStr = ymd(today)

  // 진행·예정 공고 수 (청약공고 탭과 같은 기준: 접수마감 제외)
  const counts: Record<Cat, number> = {
    apt: aptItems.filter((i) => i.status !== '접수마감').length,
    rem: rem.filter((i) => i.status !== '접수마감').length,
    ofc: ofc.filter((i) => i.status !== '접수마감').length,
  }
  const inProgress = [...aptItems, ...rem, ...ofc].filter((i) => i.status === '접수중').length
  const winnersToday = [...aptItems, ...rem, ...ofc].filter((i) => (i.przwnerPresnatnDe || '').slice(0, 10) === todayStr).length

  const weekTag = `${MONTHS[today.getUTCMonth()]} ${today.getUTCFullYear()} · WEEK ${Math.ceil((today.getUTCDate() + new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)).getUTCDay()) / 7)}`

  // 3주 달력: 전주 일요일 ~ 차주 토요일
  const start = new Date(today.getTime() - (today.getUTCDay() + 7) * DAY_MS)
  const end = new Date(start.getTime() + 20 * DAY_MS)

  const events = useMemo(() => {
    const map = new Map<string, CalEvent[]>()
    const seen = new Set<string>()
    const add = (date: Date, ev: Omit<CalEvent, 'key'>, id: string) => {
      if (date < start || date > end) return
      const key = ymd(date)
      const uniq = `${key}|${id}|${ev.mark}`
      if (seen.has(uniq)) return
      seen.add(uniq)
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push({ ...ev, key: uniq })
    }
    // 기간 일정: 하루짜리는 그대로, 여러 날이면 평일만 (최대 14일)
    const addRange = (b: string | undefined, e: string | undefined, ev: Omit<CalEvent, 'key'>, id: string) => {
      const from = parseYmd(b)
      if (!from) return
      const to = parseYmd(e) || from
      const multi = to.getTime() > from.getTime()
      for (let t = from.getTime(), i = 0; t <= to.getTime() && i < 14; t += DAY_MS, i++) {
        const d = new Date(t)
        if (multi && (d.getUTCDay() === 0 || d.getUTCDay() === 6)) continue
        add(d, ev, id)
      }
    }
    const link = (i: { pdfUrl?: string; hompageUrl?: string }) => i.pdfUrl || i.hompageUrl || 'https://www.applyhome.co.kr'

    if (show.apt) for (const it of aptItems) {
      if (it.spsplyRceptBgnde) addRange(it.spsplyRceptBgnde, it.spsplyRceptEndde, { cat: 'apt', mark: '특', name: it.name, url: link(it) }, it.id)
      const r1 = it.rank1RceptBgnde || (it.spsplyRceptBgnde ? '' : it.rceptBgnde)
      if (r1) addRange(r1, r1, { cat: 'apt', mark: '1', name: it.name, url: link(it) }, it.id)
    }
    if (show.rem) for (const it of rem) addRange(it.rceptBgnde, it.rceptEndde, { cat: 'rem', mark: '무', name: it.name, url: link(it) }, it.id)
    if (show.ofc) for (const it of ofc) addRange(it.rceptBgnde, it.rceptEndde, { cat: 'ofc', mark: '오', name: it.name, url: link(it) }, it.id)

    for (const list of Array.from(map.values())) list.sort((a, b) => MARK_ORDER[a.mark] - MARK_ORDER[b.mark] || a.name.localeCompare(b.name, 'ko'))
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aptItems, rem, ofc, show, todayStr])

  const weeks = [0, 1, 2].map((w) => Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + (w * 7 + i) * DAY_MS)))

  // 타일 → 청약공고 탭의 해당 유형으로 이동
  const openTile = (cat: Cat) => onOpenCategory(cat)

  const numFont = { fontFamily: "'Barlow Condensed', sans-serif", fontWeight: 500, letterSpacing: '-0.01em', fontVariantNumeric: 'tabular-nums' as const }

  return (
    <div className="text-white" style={{ fontFamily: "'Noto Sans KR', sans-serif" }}>
      {/* ===== 배너 ===== */}
      <section className="relative overflow-hidden rounded-3xl mb-10"
        style={{ background: 'radial-gradient(ellipse at 78% 30%, rgba(47,107,255,0.45), rgba(3,5,62,0) 60%), linear-gradient(115deg, rgba(3,5,62,0) 0 52%, rgba(158,194,255,0.10) 52% 53.5%, rgba(3,5,62,0) 53.5% 60%, rgba(158,194,255,0.07) 60% 64%, rgba(3,5,62,0) 64%), #050A5C' }}>
        <div className="flex flex-wrap items-center gap-8 px-6 sm:px-10 py-10 sm:py-14">
          <div className="flex flex-col gap-4" style={{ flex: '999 1 420px', minWidth: 0 }}>
            <span className="self-start" style={{ background: '#FFC531', color: '#03053E', fontFamily: 'Rajdhani, sans-serif', fontWeight: 700, fontSize: 14, letterSpacing: 2, padding: '5px 13px', transform: 'skewX(-12deg)' }}>{weekTag}</span>
            <h1 className="m-0" style={{ fontWeight: 800, fontSize: 'clamp(36px, 5vw, 58px)', lineHeight: 1.2, letterSpacing: '-0.03em', wordBreak: 'keep-all' }}>이번 주 청약,<br />한 화면에.</h1>
            <p className="m-0 text-[15px] sm:text-[17px]" style={{ color: '#C9D8FF', lineHeight: 1.6, wordBreak: 'keep-all' }}>APT · 무순위 · 오피스텔 청약 일정을 유형별로 한눈에 확인하세요.</p>
          </div>
          <div className="grid grid-cols-2 gap-3" style={{ flex: '1 1 320px', minWidth: 0 }}>
            <div className="rounded-2xl p-5" style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(158,194,255,0.25)' }}>
              <div className="text-[13px]" style={{ color: '#9EC2FF' }}>접수 중인 공고</div>
              <div style={{ fontFamily: 'Rajdhani, sans-serif', fontWeight: 700, fontSize: 48, lineHeight: 1.1 }}>{inProgress}<span className="ml-1" style={{ fontSize: 18 }}>건</span></div>
            </div>
            <div className="rounded-2xl p-5" style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(158,194,255,0.25)' }}>
              <div className="text-[13px]" style={{ color: '#9EC2FF' }}>오늘 당첨자 발표</div>
              <div style={{ fontFamily: 'Rajdhani, sans-serif', fontWeight: 700, fontSize: 48, lineHeight: 1.1 }}>{winnersToday}<span className="ml-1" style={{ fontSize: 18 }}>건</span></div>
            </div>
            <Countdown />
          </div>
        </div>
      </section>

      {/* ===== 청약 유형 선택 ===== */}
      <section className="mb-12">
        <div className="flex items-baseline gap-3 mb-5">
          <span style={{ fontFamily: 'Rajdhani, sans-serif', fontWeight: 700, fontSize: 15, letterSpacing: 3, color: '#FFC531' }}>SELECT MODE</span>
          <h2 className="m-0 text-[22px] sm:text-[26px] font-black">청약 유형 선택</h2>
        </div>
        <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))' }}>
          {TILES.map((t) => (
            <button key={t.cat} type="button" onClick={() => openTile(t.cat)}
              className="text-left flex flex-col gap-3 rounded-[20px] p-6 sm:p-7 transition-transform hover:-translate-y-0.5"
              style={{ background: t.bg, border: `1px solid ${t.border}`, color: '#FFFFFF' }}>
              <span style={{ fontFamily: 'Rajdhani, sans-serif', fontWeight: 600, fontSize: 28, lineHeight: 1, letterSpacing: 3, color: t.ghostColor }}>{t.ghost}</span>
              <div className="flex items-end justify-between gap-3">
                <div className="flex flex-col gap-3 min-w-0">
                  <TileIcon cat={t.cat} />
                  <div style={{ fontWeight: 800, fontSize: 24, wordBreak: 'keep-all' }}>{t.title}</div>
                  <div className="text-[14px]" style={{ color: t.subColor }}>{t.sub}</div>
                </div>
                <div className="flex flex-col items-end">
                  <span style={{ ...numFont, fontSize: 112, lineHeight: 0.85 }}>
                    {t.cat === 'apt' ? (aptLoading ? '–' : counts.apt) : (extraLoaded ? counts[t.cat] : '–')}
                  </span>
                  <span className="text-[13px] mt-1.5" style={{ color: t.subColor }}>진행·예정 공고</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* ===== 청약 스케줄 ===== */}
      <section ref={scheduleRef} style={{ scrollMarginTop: 120 }}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 mb-4">
          <div className="flex items-baseline gap-3">
            <span style={{ fontFamily: 'Rajdhani, sans-serif', fontWeight: 700, fontSize: 15, letterSpacing: 3, color: '#FFC531' }}>SCHEDULE</span>
            <h2 className="m-0 text-[22px] sm:text-[26px] font-black">청약 스케줄</h2>
          </div>
          <span className="text-[15px] font-bold" style={{ color: '#FFC531' }}>오늘 {today.getUTCMonth() + 1}월 {today.getUTCDate()}일({WEEKDAYS[today.getUTCDay()]})</span>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            {([
              ['apt', 'APT', 'rgba(47,107,255,0.22)', '#5B86FF'],
              ['rem', '무순위·재공급', 'rgba(255,197,49,0.16)', '#FFC531'],
              ['ofc', '오피스텔·도시형', 'rgba(25,211,190,0.16)', '#19D3BE'],
            ] as Array<[Cat, string, string, string]>).map(([cat, label, bg, bd]) => (
              <label key={cat} className="flex items-center gap-2 cursor-pointer rounded-full px-4 text-[14px] font-bold select-none" style={{ minHeight: 44, background: bg, border: `1px solid ${bd}` }}>
                <input type="checkbox" className="w-[18px] h-[18px] cursor-pointer" checked={show[cat]} onChange={() => setShow((p) => ({ ...p, [cat]: !p[cat] }))} />
                {label}
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-4 text-[13px] mb-3" style={{ color: '#C9D3FF' }}>
          {(Object.keys(MARK_STYLE) as Mark[]).map((m) => (
            <span key={m} className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center rounded-full" style={{ width: 19, height: 19, fontSize: 11, fontWeight: 800, background: m === '1' ? '#FFFFFF' : MARK_STYLE[m].bg, color: m === '1' ? '#03053E' : MARK_STYLE[m].fg }}>{m}</span>
              {MARK_STYLE[m].label}
            </span>
          ))}
        </div>

        <div className="overflow-x-auto pb-2">
          <div style={{ minWidth: 900 }}>
            <div className="grid gap-1.5 mb-1.5" style={{ gridTemplateColumns: CAL_COLS }}>
              {WEEKDAYS.map((w, i) => (
                <div key={w} className="px-2 py-1.5 text-[13px] font-bold" style={{ color: i === 0 ? '#FF8A99' : i === 6 ? '#8FB0FF' : '#8E9BD6' }}>{w}</div>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              {weeks.map((days, wi) => (
                <div key={wi} className="grid gap-1.5" style={{ gridTemplateColumns: CAL_COLS }}>
                  {days.map((d) => {
                    const key = ymd(d)
                    const isToday = key === todayStr
                    const past = d.getTime() < today.getTime()
                    const list = events.get(key) || []
                    const dow = d.getUTCDay()
                    const open = !!expanded[key]
                    const shown = open ? list : list.slice(0, DAY_LIMIT)
                    return (
                      <div key={key} className="flex flex-col gap-1 rounded-xl p-2 min-w-0"
                        style={{
                          minHeight: 96,
                          background: isToday ? 'rgba(255,197,49,0.10)' : 'rgba(255,255,255,0.04)',
                          border: isToday ? '2px solid #FFC531' : '1px solid rgba(158,194,255,0.16)',
                          opacity: past ? 0.45 : 1,
                        }}>
                        <div className="flex items-center justify-between">
                          <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700, fontSize: 19, lineHeight: 1.2, color: dow === 0 ? '#FF8A99' : dow === 6 ? '#8FB0FF' : '#FFFFFF' }}>
                            {d.getUTCDate() === 1 ? `${d.getUTCMonth() + 1}/1` : d.getUTCDate()}
                          </span>
                          {isToday && <span className="rounded-md text-[11px] font-black px-1.5 py-0.5" style={{ background: '#FFC531', color: '#03053E' }}>오늘</span>}
                        </div>
                        {shown.map((ev) => {
                          const nm = splitName(ev.name)
                          return (
                            <a key={ev.key} href={ev.url} target="_blank" rel="noopener noreferrer" title={ev.name}
                              className="flex items-start gap-1.5 rounded-md bg-white px-1.5 py-1 text-[12px] font-medium hover:-translate-y-0.5 transition-transform min-w-0"
                              style={{ color: '#03053E', letterSpacing: '-0.02em', lineHeight: 1.3 }}>
                              <span className="inline-flex flex-none items-center justify-center rounded-full mt-px" style={{ width: 16, height: 16, fontSize: 10, fontWeight: 800, lineHeight: 1, background: MARK_STYLE[ev.mark].bg, color: MARK_STYLE[ev.mark].fg }}>{ev.mark}</span>
                              <span className="min-w-0" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                                {nm.main}
                                {nm.tail && <span className="text-[10.5px] text-gray-400 font-normal"> {nm.tail}</span>}
                              </span>
                            </a>
                          )
                        })}
                        {list.length > DAY_LIMIT && (
                          <button type="button" onClick={() => setExpanded((p) => ({ ...p, [key]: !open }))}
                            className="rounded-md py-1 text-[11px] font-bold transition-colors"
                            style={{ background: 'rgba(255,255,255,0.10)', color: '#C9D8FF' }}>
                            {open ? '접기' : `+${list.length - DAY_LIMIT}건 더보기`}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
        {(show.rem || show.ofc) && extraLoaded && rem.length + ofc.length === 0 && (
          <p className="mt-3 text-[13px]" style={{ color: '#9EC2FF' }}>무순위·오피스텔 데이터를 준비 중입니다. 다음 자동 동기화 후 표시됩니다.</p>
        )}
      </section>
    </div>
  )
}
