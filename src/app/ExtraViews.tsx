'use client'

import { useEffect, useMemo, useState } from 'react'

// ===================== 무순위·재공급 / 오피스텔·도시형 — 청약공고 · 경쟁률 조회 · 접수현황 조회 =====================
//   데이터: /api/extra-notices (공고), /api/extra-competition?cat= (공고 + 경쟁률)
//   아파트 화면(page.tsx)과 같은 흰 카드 형식. 표기 원칙: "최고가 기준", 주택형 84A, 날짜 12월 9일(수)
//   오피스텔 평당가는 공급면적이 API에 없어 전용면적 기준으로 표기한다.

export type ExtraCat = 'rem' | 'ofc'

type TypeDetail = { type: string; typeLabel: string; area: number; areaKind: '전용' | '공급'; pyeong: number; topAmount: number; pyeongPrice: number; suplyHshldco: number }
type Item = {
  id: string; category: ExtraCat; subType: string; name: string; address: string; region: string; totalUnits: number
  rceptBgnde: string; rceptEndde: string; przwnerPresnatnDe: string; pblancDe: string
  hompageUrl: string; pdfUrl: string; developer: string; moveInDate: string; minPrice: number; maxPrice: number
  typeDetails: TypeDetail[]; status?: string
}
type OfcRateRow = { type: string; suply: number; priorReq: number; priorRate: string; otherReq: number; otherRate: string; totalReq: number }
type RemRateRow = { type: string; typeLabel: string; suply: number; req: number; rate: string; tycd: string }
type CancRateRow = { type: string; typeLabel: string; suply: number; cats: Array<{ name: string; hshld: number; req: number; rate: string }> }
type CmpetItem = Item & { kind: 'ofc' | 'rem' | 'canc' | 'none'; ofcRows?: OfcRateRow[]; remRows?: RemRateRow[]; cancRows?: CancRateRow[] }

const REGIONS = ['전체', '서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
const STATUSES = ['전체', '접수예정', '접수중']
const STATUS_STYLE: Record<string, string> = { '접수예정': 'bg-blue-100 text-blue-700', '접수중': 'bg-green-100 text-green-700', '접수마감': 'bg-gray-100 text-gray-500' }
const STATUS_DOT: Record<string, string> = { '접수예정': 'bg-blue-500', '접수중': 'bg-green-500', '접수마감': 'bg-gray-400' }
const CAT_LABEL: Record<ExtraCat, string> = { rem: '무순위·재공급', ofc: '오피스텔·도시형' }
const CAT_BADGE: Record<ExtraCat, string> = { rem: 'bg-amber-100 text-amber-800', ofc: 'bg-teal-50 text-teal-700' }

// 유형 안의 세부구분 — 한 번에 하나만 선택 (기본: 무순위 / 오피스텔)
export const SUB_OPTIONS: Record<ExtraCat, Array<{ key: string; label: string }>> = {
  rem: [{ key: '무순위', label: '무순위' }, { key: '재공급', label: '재공급' }],
  ofc: [{ key: '오피스텔', label: '오피스텔' }, { key: '도시형생활주택', label: '도시형생활주택' }],
}
export const DEFAULT_SUB: Record<ExtraCat, string> = { rem: '무순위', ofc: '오피스텔' }
// 무순위가 아닌 무순위 API 공고(불법행위 재공급 등)는 모두 '재공급'으로 묶는다
function matchSub(cat: ExtraCat, sub: string, item: { subType: string }): boolean {
  if (cat === 'rem') return sub === '무순위' ? item.subType === '무순위' : item.subType !== '무순위'
  return item.subType === sub
}
function subLabel(cat: ExtraCat, sub: string): string {
  return SUB_OPTIONS[cat].find((o) => o.key === sub)?.label || CAT_LABEL[cat]
}

function SubSwitch({ cat, sub, onSub }: { cat: ExtraCat; sub: string; onSub: (s: string) => void }) {
  return (
    <div className="flex gap-1 p-1 rounded-xl bg-gray-100 w-full sm:w-auto sm:inline-flex" role="group" aria-label="세부구분">
      {SUB_OPTIONS[cat].map((o) => (
        <button key={o.key} type="button" onClick={() => onSub(o.key)} aria-pressed={sub === o.key}
          className={`flex-1 sm:flex-none px-5 py-2 rounded-lg text-sm font-bold transition-colors ${sub === o.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'}`}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

// ----- 공통 유틸 -----
function formatDate(v: string): string {
  const s = (v || '').replace(/-/g, '')
  if (s.length !== 8) return v || '-'
  const d = new Date(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8))
  return `${d.getMonth() + 1}월 ${d.getDate()}일(${'일월화수목금토'[d.getDay()]})`
}
function formatRange(b: string, e: string): string {
  if (!b) return '-'
  if (!e || e === b) return formatDate(b)
  const sb = b.replace(/-/g, ''), se = e.replace(/-/g, '')
  const tail = sb.slice(0, 6) === se.slice(0, 6)
    ? `${+se.slice(6, 8)}일(${'일월화수목금토'[new Date(+se.slice(0, 4), +se.slice(4, 6) - 1, +se.slice(6, 8)).getDay()]})`
    : formatDate(e)
  return `${formatDate(b)} ~ ${tail}`
}
function formatPrice(num: number): string {
  if (!num) return '-'
  return num >= 10000 ? `${(num / 10000).toFixed(1)}억` : `${num.toLocaleString()}만원`
}
function formatMoveIn(ym: string): string {
  return ym && ym.length >= 6 ? `${ym.slice(0, 4)}년 ${parseInt(ym.slice(4, 6))}월` : '-'
}
function mapQuery(address: string, name: string): string {
  let s = (address || '').replace(/\(.*?\)/g, '').trim()
  s = s.replace(/\s*일\s*[대원].*$/g, '').replace(/\s*외\s*\d+\s*필지.*$/g, '').trim()
  const m = s.match(/^(.+?(?:동|읍|면|리|가|로|길)\s*\d+(?:-\d+)?)/)
  return m ? m[1].trim() : name
}
/** 청약홈 경쟁률 문자열 → 표시. "(△18)" = 미달 18세대, "824.00" = 824.00 : 1 */
function rateLabel(raw: string, suply?: number, req?: number): { text: string; deficit: boolean } {
  const r = (raw || '').trim()
  const m = r.match(/△\s*([\d,]+)/)
  if (m) return { text: `미달 ${m[1]}`, deficit: true }
  const x = parseFloat(r.replace(/[^\d.]/g, ''))
  if (r && Number.isFinite(x)) return x > 0 ? { text: `${x.toFixed(2)} : 1`, deficit: false } : { text: '-', deficit: false }
  if (suply && suply > 0 && req !== undefined) {
    if (req < suply) return { text: `미달 ${suply - req}`, deficit: true }
    return { text: `${(req / suply).toFixed(2)} : 1`, deficit: false }
  }
  return { text: '-', deficit: false }
}
function kstToday(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
}
function thisWeekRange(): { from: string; to: string } {
  const t = new Date(kstToday() + 'T00:00:00Z')
  const dow = t.getUTCDay()
  const mon = new Date(t.getTime() - ((dow + 6) % 7) * 86400_000)
  const sun = new Date(mon.getTime() + 6 * 86400_000)
  return { from: mon.toISOString().slice(0, 10), to: sun.toISOString().slice(0, 10) }
}
function monthsAgo(n: number): string {
  const t = new Date(kstToday() + 'T00:00:00Z')
  t.setUTCMonth(t.getUTCMonth() - n)
  return t.toISOString().slice(0, 10)
}
const typeSort = (a: { type: string }, b: { type: string }) => (parseFloat(a.type) || 0) - (parseFloat(b.type) || 0) || a.type.localeCompare(b.type)

// ----- 데이터 훅 (같은 화면 안에서 중복 요청하지 않도록 모듈 캐시) -----
const memo: Record<string, { at: number; data: unknown }> = {}
function useJson<T>(url: string, refreshKey: number): { data: T | null; loading: boolean } {
  const [data, setData] = useState<T | null>((memo[url]?.data as T) ?? null)
  const [loading, setLoading] = useState(!memo[url])
  useEffect(() => {
    let alive = true
    const hit = memo[url]
    if (hit && Date.now() - hit.at < 5 * 60_000 && refreshKey === 0) { setData(hit.data as T); setLoading(false); return }
    if (!hit) setData(null)   // 다른 기간·유형으로 바뀌면 이전 목록 대신 로딩 표시
    setLoading(!hit)
    fetch(url, { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { memo[url] = { at: Date.now(), data: j }; if (alive) setData(j as T) })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [url, refreshKey])
  return { data, loading }
}

// ----- 필터 UI -----
function Chips({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div>
      <p className="text-xs font-semibold text-gray-500 mb-2">{label}</p>
      <div className="flex flex-wrap gap-1.5 sm:gap-2">
        {options.map((o) => (
          <button key={o} type="button" onClick={() => onChange(o)}
            className={`filter-btn text-xs sm:text-sm px-2 sm:px-3 py-1.5 ${value === o ? 'filter-btn-active' : 'filter-btn-inactive'}`}>{o}</button>
        ))}
      </div>
    </div>
  )
}

function Empty({ icon, text }: { icon: string; text: string }) {
  return (
    <div className="col-span-full text-center py-16 text-gray-400">
      <div className="text-4xl mb-3">{icon}</div>
      <p>{text}</p>
    </div>
  )
}

function Skeleton() {
  return <div className="bg-white rounded-2xl p-5 h-64 animate-pulse" />
}

function CardHead({ item }: { item: Item }) {
  const st = item.status || '접수예정'
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className={`text-xs font-bold px-2 py-0.5 rounded ${CAT_BADGE[item.category]}`}>{item.subType || CAT_LABEL[item.category]}</span>
        <span className={`status-badge ${STATUS_STYLE[st]}`}>
          <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${STATUS_DOT[st]}`} />{st}
        </span>
      </div>
      <span className="text-xs text-gray-400">공고일: {formatDate(item.pblancDe)}</span>
    </div>
  )
}

function Links({ item }: { item: Item }) {
  const q = mapQuery(item.address, item.name)
  return (
    <div className="grid grid-cols-3 gap-2 pt-1">
      <a href={`https://map.naver.com/p/search/${encodeURIComponent(q)}`} target="_blank" rel="noopener noreferrer"
        className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm">
        <img src="/naver-map-logo.png" alt="" className="w-5 h-5 object-contain" />
        <span className="text-xs font-semibold text-gray-700">네이버지도</span>
      </a>
      <a href={item.pdfUrl || 'https://www.applyhome.co.kr'} target="_blank" rel="noopener noreferrer"
        className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm">
        <img src="/applyhome-logo.png" alt="" className="w-5 h-5 object-contain" />
        <span className="text-xs font-semibold text-gray-700">모집공고</span>
      </a>
      {item.hompageUrl
        ? <a href={item.hompageUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center text-xs font-semibold bg-gray-900 text-white rounded-xl py-2 hover:bg-gray-700 transition-colors">공식홈페이지</a>
        : <span className="flex items-center justify-center text-xs font-semibold bg-gray-100 text-gray-400 rounded-xl py-2">홈페이지 없음</span>}
    </div>
  )
}

const unitOf = (item: Item) => (item.subType === '오피스텔' ? '실' : '세대')

// ===================== 청약공고 카드 =====================
function ExtraNoticeCard({ item }: { item: Item }) {
  const isOfc = item.category === 'ofc'
  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 card-hover flex flex-col gap-3">
      <CardHead item={item} />
      <div>
        <h3 className="font-bold text-gray-900 text-base leading-snug">{item.name}</h3>
        <p className="text-xs text-gray-500 mt-1 flex items-center gap-1"><span className="text-red-400">📍</span>{item.address || '-'}</p>
        {item.developer && <p className="text-xs text-gray-400 mt-0.5">🏗 {item.developer}</p>}
      </div>
      <div className="border-t border-gray-50 pt-3 space-y-1.5">
        <div className="flex justify-between text-sm">
          <span className="text-gray-500">공급규모</span>
          <span className="font-semibold text-gray-800">{item.totalUnits.toLocaleString()}{unitOf(item)}</span>
        </div>
        {item.maxPrice > 0 && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-500">{isOfc ? '공급금액' : '분양가'}</span>
            <span className="font-semibold text-orange-600">{item.minPrice !== item.maxPrice ? `${formatPrice(item.minPrice)} ~ ${formatPrice(item.maxPrice)}` : formatPrice(item.maxPrice)}</span>
          </div>
        )}
        {item.typeDetails.length > 0 && (
          <div className="bg-gray-50 rounded-lg px-3 py-2 mt-1">
            <p className="text-xs text-gray-500 mb-1.5">📐 {isOfc ? '타입별 (전용면적 기준)' : '주택형별 (청약홈 최고가 기준)'}</p>
            <div className="space-y-1">
              {[...item.typeDetails].sort(typeSort).map((d, i) => (
                <div key={i} className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-blue-600 shrink-0">{d.typeLabel}{isOfc ? '' : '㎡'}</span>
                  <span className="text-gray-600 shrink-0">{d.area <= 0 ? '면적 미제공' : isOfc ? `${d.area.toFixed(2)}㎡ · ${d.pyeong.toFixed(2)}평` : `${d.pyeong.toFixed(2)}평형`}</span>
                  <span className="text-orange-600 font-semibold shrink-0">{isOfc ? '' : '최고가 '}{formatPrice(d.topAmount)}</span>
                  {d.pyeongPrice > 0 && <span className="text-gray-500 shrink-0">({d.pyeongPrice.toLocaleString()}만/평)</span>}
                </div>
              ))}
            </div>
            {isOfc && <p className="text-[11px] text-gray-400 mt-1.5">※ 평당가는 전용면적 기준 (청약홈 API에 공급·계약면적 없음)</p>}
          </div>
        )}
        <div className="flex justify-between text-sm">
          <span className="text-gray-500">청약 접수</span>
          <span className="font-semibold text-blue-600">{formatRange(item.rceptBgnde, item.rceptEndde)}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-gray-500">당첨자발표</span>
          <span className="font-semibold text-red-500">{formatDate(item.przwnerPresnatnDe)}</span>
        </div>
        {item.moveInDate && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-500">입주예정</span>
            <span className="font-semibold text-purple-600">{formatMoveIn(item.moveInDate)}</span>
          </div>
        )}
      </div>
      <Links item={item} />
    </div>
  )
}

export function ExtraNoticeTab({ cat, sub, onSub, refreshKey }: { cat: ExtraCat; sub: string; onSub: (s: string) => void; refreshKey: number }) {
  const { data, loading } = useJson<{ ofc: Item[]; rem: Item[] }>('/api/extra-notices', refreshKey)
  const [region, setRegion] = useState('전체')
  const [status, setStatus] = useState('전체')
  const all = useMemo(() => (data?.[cat] || []).filter((i) => i.status !== '접수마감' && matchSub(cat, sub, i)), [data, cat, sub])
  const list = all
    .filter((i) => region === '전체' || i.region === region)
    .filter((i) => status === '전체' || i.status === status)
    .sort((a, b) => (a.rceptBgnde || '').localeCompare(b.rceptBgnde || ''))

  return (
    <>
      <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-6 space-y-3">
        <SubSwitch cat={cat} sub={sub} onSub={onSub} />
        <Chips label="📍 지역 필터" options={REGIONS} value={region} onChange={setRegion} />
        <Chips label="📋 진행 상태" options={STATUSES} value={status} onChange={setStatus} />
      </div>
      <p className="text-sm text-blue-100 mb-4">
        총 <span className="font-bold text-blue-300">{list.length}건</span>의 {subLabel(cat, sub)} 청약 공고
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading && !data
          ? Array(6).fill(0).map((_, i) => <Skeleton key={i} />)
          : list.length > 0
            ? list.map((it) => <ExtraNoticeCard key={it.id} item={it} />)
            : <Empty icon="🔍" text={data && (data.ofc?.length || 0) + (data.rem?.length || 0) === 0 ? '데이터를 준비 중입니다. 자동 동기화 후 표시됩니다.' : '해당 조건의 청약 공고가 없습니다.'} />}
      </div>
    </>
  )
}

// ===================== 엑셀 다운로드 (/api/extra-excel) =====================
async function downloadExcel(cat: ExtraCat, ids: string[], label: string, filter: string) {
  const res = await fetch('/api/extra-excel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cat, ids, label, filter }),
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({}))
    throw new Error((j as { error?: string }).error || `서버 응답 실패: ${res.status}`)
  }
  let filename = `${label}_경쟁률.xlsx`
  const m = (res.headers.get('Content-Disposition') || '').match(/filename\*=UTF-8''([^;]+)/)
  if (m) { try { filename = decodeURIComponent(m[1]) } catch { /* 기본값 */ } }
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function useDownloader() {
  const [busy, setBusy] = useState<string | null>(null)
  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(key)
    try { await fn() } catch (e) { alert(`엑셀 생성에 실패했습니다.\n${(e as Error).message}`) } finally { setBusy(null) }
  }
  return { busy, run }
}

// ===================== 경쟁률 카드 =====================
function RateCell({ raw, suply, req }: { raw: string; suply?: number; req?: number }) {
  const r = rateLabel(raw, suply, req)
  return <span className={`font-bold ${r.deficit ? 'text-red-500' : 'text-blue-700'}`}>{r.text}</span>
}

function ExtraCompetitionCard({ item, cat, label }: { item: CmpetItem; cat: ExtraCat; label: string }) {
  const { busy, run } = useDownloader()
  const th = 'px-2 py-1.5 text-[11px] font-semibold text-gray-500 text-center whitespace-nowrap'
  const td = 'px-2 py-1.5 text-xs text-center whitespace-nowrap'
  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 flex flex-col gap-3">
      <CardHead item={item} />
      <div>
        <h3 className="font-bold text-gray-900 text-base leading-snug">{item.name}</h3>
        <p className="text-xs text-gray-500 mt-1">청약 접수 {formatRange(item.rceptBgnde, item.rceptEndde)} · 당첨자발표 {formatDate(item.przwnerPresnatnDe)}</p>
      </div>

      {item.kind === 'none' && (
        <div className="bg-gray-50 rounded-lg px-3 py-4 text-center text-sm text-gray-500">경쟁률 발표 전입니다</div>
      )}

      {item.kind === 'ofc' && item.ofcRows && (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead className="bg-gray-50">
              <tr><th className={th} rowSpan={2}>타입</th><th className={th} rowSpan={2}>공급</th><th className={th} colSpan={2}>거주자우선</th><th className={th} colSpan={2}>기타</th><th className={th} rowSpan={2}>전체 신청</th></tr>
              <tr><th className={th}>신청</th><th className={th}>결과</th><th className={th}>신청</th><th className={th}>결과</th></tr>
            </thead>
            <tbody>
              {item.ofcRows.map((r, i) => (
                <tr key={i} className="border-t border-gray-100">
                  <td className={`${td} font-semibold text-blue-600`}>{r.type}</td>
                  <td className={td}>{r.suply.toLocaleString()}</td>
                  <td className={td}>{r.priorReq.toLocaleString()}</td>
                  <td className={td}><RateCell raw={r.priorRate} /></td>
                  <td className={td}>{r.otherReq.toLocaleString()}</td>
                  <td className={td}><RateCell raw={r.otherRate} /></td>
                  <td className={`${td} font-semibold`}>{r.totalReq.toLocaleString()}</td>
                </tr>
              ))}
              {item.ofcRows.length > 1 && (() => {
                const sum = item.ofcRows.reduce((a, r) => ({ s: a.s + r.suply, p: a.p + r.priorReq, o: a.o + r.otherReq }), { s: 0, p: 0, o: 0 })
                return (
                  <tr className="border-t-2 border-gray-300 bg-amber-50">
                    <td className={`${td} font-bold`}>계</td><td className={`${td} font-bold`}>{sum.s.toLocaleString()}</td>
                    <td className={td}>{sum.p.toLocaleString()}</td><td className={td} /><td className={td}>{sum.o.toLocaleString()}</td><td className={td} />
                    <td className={`${td} font-bold`}><RateCell raw="" suply={sum.s} req={sum.p + sum.o} /></td>
                  </tr>
                )
              })()}
            </tbody>
          </table>
          <p className="text-[11px] text-gray-400 mt-1.5">※ 결과는 청약홈 발표값 그대로 (미달 N = N실 부족)</p>
        </div>
      )}

      {item.kind === 'rem' && item.remRows && (() => {
        const multi = new Set(item.remRows.map((r) => r.tycd)).size > 1
        const sum = item.remRows.reduce((a, r) => ({ s: a.s + r.suply, q: a.q + r.req }), { s: 0, q: 0 })
        return (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead className="bg-gray-50"><tr><th className={th}>주택형</th><th className={th}>공급</th><th className={th}>신청</th><th className={th}>경쟁률</th></tr></thead>
              <tbody>
                {item.remRows.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className={`${td} font-semibold text-blue-600`}>{r.typeLabel}{multi ? ` (${r.tycd})` : ''}</td>
                    <td className={td}>{r.suply.toLocaleString()}</td>
                    <td className={td}>{r.req.toLocaleString()}</td>
                    <td className={td}><RateCell raw={r.rate} suply={r.suply} req={r.req} /></td>
                  </tr>
                ))}
                {item.remRows.length > 1 && (
                  <tr className="border-t-2 border-gray-300 bg-amber-50">
                    <td className={`${td} font-bold`}>계</td><td className={`${td} font-bold`}>{sum.s.toLocaleString()}</td>
                    <td className={`${td} font-bold`}>{sum.q.toLocaleString()}</td>
                    <td className={`${td} font-bold`}><RateCell raw="" suply={sum.s} req={sum.q} /></td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )
      })()}

      {item.kind === 'canc' && item.cancRows && (
        <div className="space-y-2">
          {item.cancRows.map((r, i) => (
            <div key={i} className="bg-gray-50 rounded-lg px-3 py-2">
              <div className="flex justify-between text-xs mb-1">
                <span className="font-semibold text-blue-600">{r.typeLabel}㎡</span>
                <span className="text-gray-500">공급 {r.suply.toLocaleString()}세대</span>
              </div>
              {r.cats.length === 0 ? <p className="text-xs text-gray-400">신청 내역 없음</p> : r.cats.map((c) => (
                <div key={c.name} className="flex items-center justify-between text-xs py-0.5">
                  <span className="text-gray-600 w-16">{c.name}</span>
                  <span className="text-gray-500">배정 {c.hshld} · 신청 {c.req.toLocaleString()}</span>
                  <RateCell raw={c.rate} suply={c.hshld} req={c.req} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* 하단 버튼: 네이버지도 + 청약홈 상세 (APT 경쟁률 카드와 동일) + 단지별 보고서 엑셀 */}
      <div className="grid grid-cols-3 gap-2 pt-2 mt-auto border-t border-gray-100">
        <a href={`https://map.naver.com/p/search/${encodeURIComponent(mapQuery(item.address, item.name))}`} target="_blank" rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm"
          title={`네이버 지도 - ${item.name}`}>
          <img src="/naver-map-logo.png" alt="" className="w-5 h-5 object-contain" />
          <span className="text-xs font-semibold text-gray-700">네이버지도</span>
        </a>
        <a href={item.pdfUrl || 'https://www.applyhome.co.kr'} target="_blank" rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm"
          title="청약홈 상세정보 (공급금액, 공고문 확인)">
          <img src="/applyhome-logo.png" alt="" className="w-5 h-5 object-contain" />
          <span className="text-xs font-semibold text-gray-700">청약홈 상세</span>
        </a>
        <button type="button" disabled={item.kind === 'none' || !!busy}
          onClick={() => run('one', () => downloadExcel(cat, [item.id], label, ''))}
          className="flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold bg-green-600 text-white hover:bg-green-700 transition-colors disabled:bg-gray-200 disabled:text-gray-400"
          title={item.kind === 'none' ? '경쟁률 발표 후 다운로드할 수 있습니다' : '보고서 양식 엑셀 다운로드'}>
          {busy ? '⏳ 생성 중' : '📊 보고서 엑셀'}
        </button>
      </div>
    </div>
  )
}

// 기간 버튼 — APT 경쟁률 조회와 같은 구성: 최근 1·3개월 + 올해부터 2021년까지 연도별
const FIRST_YEAR = 2021
function periodList(): Array<{ key: string; label: string; from: string; to: string }> {
  const thisYear = +kstToday().slice(0, 4)
  const years = Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => thisYear - i)
  return [
    { key: '1m', label: '최근 1개월', from: monthsAgo(1), to: '9999-12-31' },
    { key: '3m', label: '최근 3개월', from: monthsAgo(3), to: '9999-12-31' },
    ...years.map((y) => ({ key: String(y), label: `${y}년`, from: `${y}-01-01`, to: `${y}-12-31` })),
  ]
}

/** mode='competition': 경쟁률 조회 / mode='thisweek': 이번 주 접수 단지 + 결과 */
export function ExtraCompetitionTab({ cat, sub, onSub, mode, refreshKey }: { cat: ExtraCat; sub: string; onSub: (s: string) => void; mode: 'competition' | 'thisweek'; refreshKey: number }) {
  const [region, setRegion] = useState('전체')
  const [period, setPeriod] = useState('1m')
  const periods = useMemo(() => periodList(), [])
  const range = mode === 'thisweek'
    ? { from: monthsAgo(2), to: '9999-12-31' }           // 이번 주 접수 단지만 쓰므로 최근 2개월만 받는다
    : periods.find((p) => p.key === period) || periods[0]
  const { data, loading } = useJson<{ items: CmpetItem[] }>(`/api/extra-competition?cat=${cat}&from=${range.from}&to=${range.to}`, refreshKey)
  const [input, setInput] = useState('')
  const [keyword, setKeyword] = useState('')

  const list = useMemo(() => {
    const items = (data?.items || []).filter((i) => matchSub(cat, sub, i))
    let base: CmpetItem[]
    if (mode === 'thisweek') {
      const w = thisWeekRange()
      base = items.filter((i) => i.rceptBgnde && i.rceptBgnde <= w.to && (i.rceptEndde || i.rceptBgnde) >= w.from)
    } else {
      base = items.filter((i) => i.kind !== 'none')   // 기간은 서버에서 이미 잘라서 온다
    }
    return base
      .filter((i) => region === '전체' || i.region === region)
      .filter((i) => !keyword || i.name.includes(keyword))
      .sort((a, b) => mode === 'thisweek'
        ? (a.rceptBgnde || '').localeCompare(b.rceptBgnde || '')
        : (b.rceptBgnde || '').localeCompare(a.rceptBgnde || ''))
  }, [data, cat, sub, mode, region, keyword])

  const week = thisWeekRange()
  const { busy, run } = useDownloader()
  const withRate = list.filter((i) => i.kind !== 'none')
  const label = subLabel(cat, sub)
  const filterText = (mode === 'thisweek' ? '이번주' : (periods.find((p) => p.key === period) || periods[0]).label) + (region !== '전체' ? `_${region}` : '')

  return (
    <>
      <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-6 space-y-3">
        <SubSwitch cat={cat} sub={sub} onSub={onSub} />
        {mode === 'competition' && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setKeyword(input.trim()) }}>
            <label htmlFor={`kw-${cat}`} className="sr-only">단지명 검색</label>
            <input id={`kw-${cat}`} value={input} onChange={(e) => setInput(e.target.value)} placeholder="단지명 검색"
              className="flex-1 min-w-0 border border-gray-200 rounded-xl px-3 py-2 text-sm text-gray-900" />
            <button type="submit" className="bg-gray-900 text-white text-sm font-semibold rounded-xl px-4">검색하기</button>
          </form>
        )}
        {mode === 'competition' && (
          <Chips label="📅 접수 기간" options={periods.map((p) => p.label)} value={(periods.find((p) => p.key === period) || periods[0]).label}
            onChange={(l) => setPeriod((periods.find((p) => p.label === l) || periods[0]).key)} />
        )}
        <Chips label="📍 지역 필터" options={REGIONS} value={region} onChange={setRegion} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
      <p className="text-sm text-blue-100">
        {mode === 'thisweek'
          ? <>이번 주({formatDate(week.from)} ~ {formatDate(week.to)}) {subLabel(cat, sub)} 접수 <span className="font-bold text-blue-300">{list.length}건</span></>
          : <>{subLabel(cat, sub)} 경쟁률 <span className="font-bold text-blue-300">{list.length}건</span></>}
      </p>
        <button type="button" disabled={withRate.length === 0 || !!busy}
          onClick={() => run('all', () => downloadExcel(cat, withRate.map((i) => i.id), label, filterText))}
          className="text-sm font-semibold px-4 py-2 rounded-xl bg-green-600 text-white hover:bg-green-700 transition-colors disabled:bg-gray-500 disabled:text-gray-300"
          title={withRate.length === 0 ? '다운로드할 경쟁률이 없습니다' : `경쟁률 발표 ${withRate.length}건을 엑셀로 일괄 다운로드`}>
          {busy ? '⏳ 생성 중...' : `📊 엑셀 다운로드${withRate.length ? ` (${withRate.length})` : ''}`}
        </button>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {loading && !data
          ? Array(4).fill(0).map((_, i) => <Skeleton key={i} />)
          : list.length > 0
            ? list.map((it) => <ExtraCompetitionCard key={it.id} item={it} cat={cat} label={label} />)
            : <Empty icon="📊" text={mode === 'thisweek' ? '이번 주 접수 단지가 없습니다.' : '검색 결과가 없습니다.'} />}
      </div>
    </>
  )
}
