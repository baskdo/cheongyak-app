import { neon } from '@neondatabase/serverless'
import { fetchAllPagesParallel, getStatus, COMPETITION_BASE_URL, loadNoticeCache } from '@/lib/notices'

// 오피스텔·도시형 / 무순위·재공급 공고 — 아파트(notices.ts)와 완전히 분리된 저장 구조
//
//   공공데이터 4개 엔드포인트(공고상세·타입별 × 2유형)를 한 번에 받아 조립 → Neon(extra_cache)에 저장
//   /api/extra-notices 는 DB만 읽는다 (방문자는 공공데이터 API를 기다리지 않음)
//   갱신: /api/sync-notices 가 아파트 동기화 뒤 시간이 남으면 이어서 호출 + /api/sync-extra (cron)
//   아파트 쪽 테이블(notices_pages / notices_cache)은 건드리지 않는다.

const EP = {
  ofcDetail: 'getUrbtyOfctlLttotPblancDetail',
  ofcMdl: 'getUrbtyOfctlLttotPblancMdl',
  remDetail: 'getRemndrLttotPblancDetail',
  remMdl: 'getRemndrLttotPblancMdl',
  ofcCmpet: 'getUrbtyOfctlLttotPblancCmpet',   // 오피스텔 경쟁률 (거주자우선/기타 2행)
  remCmpet: 'getRemndrLttotPblancCmpet',       // 무순위 경쟁률
  cancCmpet: 'getCancResplLttotPblancCmpet',   // 불법행위 재공급(취소후재공급) — 특공 유형별 + 일반
} as const

// 오피스텔 탭에 넣을 세부구분 (민간임대·생활형숙박시설 제외)
const OFC_KINDS = ['오피스텔', '도시형생활주택']
// 저장 범위: 모집공고일 기준 최근 400일
const KEEP_DAYS = 400

type Row = Record<string, string | number | null | undefined>

export type ExtraCategory = 'ofc' | 'rem'

export type ExtraTypeDetail = {
  type: string          // 원본 (오피스텔 "35A" / 무순위 "084.9903C")
  typeLabel: string     // 표시용 ("35A" / "84C")
  area: number          // ㎡ — 오피스텔은 전용면적, 무순위는 공급면적
  areaKind: '전용' | '공급'
  pyeong: number        // area × 0.3025 (소수점 2자리)
  topAmount: number     // 만원 — 오피스텔 공급금액 / 무순위 최고분양가
  pyeongPrice: number   // 만원/평
  suplyHshldco: number
}

export type ExtraItem = {
  id: string
  category: ExtraCategory
  subType: string        // 오피스텔 / 도시형생활주택 / 무순위 / 불법행위 재공급 …
  name: string
  address: string
  region: string
  totalUnits: number
  rceptBgnde: string     // 청약 신청 시작일 (SUBSCRPT_RCEPT_BGNDE)
  rceptEndde: string     // 청약 신청 종료일
  przwnerPresnatnDe: string
  pblancDe: string
  hompageUrl: string
  pdfUrl: string
  developer: string      // 사업주체
  moveInDate: string
  minPrice: number
  maxPrice: number
  typeDetails: ExtraTypeDetail[]
  status?: string        // 읽을 때 계산 (접수예정/접수중/접수마감)
}

const s = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
const n = (v: unknown) => { const x = parseFloat(s(v)); return Number.isFinite(x) ? x : 0 }

function extractRegion(text: string): string {
  const keys = ['서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
  for (const k of keys) if (text.includes(k)) return k
  return '기타'
}

function aptTypeLabel(ty: string): string {
  const m = ty.match(/^0*(\d+)(?:\.\d+)?\s*([A-Za-z]*)\s*$/)
  return m ? `${parseInt(m[1], 10)}${m[2].toUpperCase()}` : ty
}

// 단지명 비교용: 공백·괄호 표기 차이를 없앤다
const normName = (v: string) => v.replace(/\s+/g, '').replace(/[()（）]/g, '').toLowerCase()

/** APT 공고 캐시에서 (단지명 → 주택형 → 공급면적) 색인. 무순위 API가 SUPLY_AR 를 비워 줄 때 원 분양공고 값으로 채운다 */
export async function aptAreaIndex(): Promise<Map<string, Map<string, number>>> {
  const idx = new Map<string, Map<string, number>>()
  const cache = await loadNoticeCache()
  for (const it of cache?.items || []) {
    const m = new Map<string, number>()
    for (const d of it.typeDetails || []) if (d.supplyArea > 0) { m.set(d.type.trim(), d.supplyArea); m.set(d.typeLabel, d.supplyArea) }
    if (m.size) idx.set(normName(it.name), m)
  }
  return idx
}

function detailsByNo(rows: Row[], category: ExtraCategory, nameOf: Map<string, string> = new Map(), aptAreas?: Map<string, Map<string, number>>): Map<string, ExtraTypeDetail[]> {
  const map = new Map<string, ExtraTypeDetail[]>()
  for (const r of rows) {
    const no = s(r.PBLANC_NO)
    if (!no) continue
    let d: ExtraTypeDetail
    if (category === 'ofc') {
      const area = n(r.EXCLUSE_AR)
      const pyeong = Math.round(area * 0.3025 * 100) / 100
      const amount = n(r.SUPLY_AMOUNT)
      d = { type: s(r.TP), typeLabel: s(r.TP).toUpperCase(), area, areaKind: '전용', pyeong, topAmount: amount,
        pyeongPrice: pyeong > 0 ? Math.round(amount / pyeong) : 0, suplyHshldco: n(r.SUPLY_HSHLDCO) }
    } else {
      const ty = s(r.HOUSE_TY)
      let area = n(r.SUPLY_AR)
      // 무순위 API에 공급면적이 비어 있으면(예: 공공주택지구 일부 단지) 같은 단지의 APT 분양공고 공급면적으로 보완
      if (area <= 0 && aptAreas) {
        const byType = aptAreas.get(normName(nameOf.get(no) || ''))
        area = byType?.get(ty) || byType?.get(aptTypeLabel(ty)) || 0
      }
      const pyeong = Math.round(area * 0.3025 * 100) / 100
      const amount = n(r.LTTOT_TOP_AMOUNT)
      d = { type: ty, typeLabel: aptTypeLabel(ty), area, areaKind: '공급', pyeong, topAmount: amount,
        pyeongPrice: pyeong > 0 ? Math.round(amount / pyeong) : 0, suplyHshldco: n(r.SUPLY_HSHLDCO) + n(r.SPSPLY_HSHLDCO) }
    }
    if (!map.has(no)) map.set(no, [])
    map.get(no)!.push(d)
  }
  for (const list of Array.from(map.values())) list.sort((a, b) => a.area - b.area)
  return map
}

export function buildExtraItems(category: ExtraCategory, detail: Row[], mdl: Row[], aptAreas?: Map<string, Map<string, number>>): ExtraItem[] {
  const nameOf = new Map(detail.map((r) => [s(r.PBLANC_NO), s(r.HOUSE_NM)] as [string, string]))
  const types = detailsByNo(mdl, category, nameOf, aptAreas)
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString().slice(0, 10)
  const out: ExtraItem[] = []
  for (const r of detail) {
    const id = s(r.PBLANC_NO)
    if (!id) continue
    const subType = category === 'ofc' ? s(r.HOUSE_DTL_SECD_NM) : s(r.HOUSE_SECD_NM)
    if (category === 'ofc' && !OFC_KINDS.includes(subType)) continue
    const pblancDe = s(r.RCRIT_PBLANC_DE)
    if (pblancDe && pblancDe < cutoff) continue
    const rceptBgnde = s(r.SUBSCRPT_RCEPT_BGNDE) || s(r.GNRL_RCEPT_BGNDE) || s(r.SPSPLY_RCEPT_BGNDE)
    const rceptEndde = s(r.SUBSCRPT_RCEPT_ENDDE) || s(r.GNRL_RCEPT_ENDDE) || s(r.SPSPLY_RCEPT_ENDDE) || rceptBgnde
    const typeDetails = types.get(id) || []
    const prices = typeDetails.map((t) => t.topAmount).filter((x) => x > 0)
    out.push({
      id, category, subType,
      name: s(r.HOUSE_NM) || '단지명 없음',
      address: s(r.HSSPLY_ADRES),
      region: extractRegion(s(r.SUBSCRPT_AREA_CODE_NM) || s(r.HSSPLY_ADRES)),
      totalUnits: n(r.TOT_SUPLY_HSHLDCO),
      rceptBgnde, rceptEndde,
      przwnerPresnatnDe: s(r.PRZWNER_PRESNATN_DE),
      pblancDe,
      hompageUrl: s(r.HMPG_ADRES),
      pdfUrl: s(r.PBLANC_URL),
      developer: s(r.BSNS_MBY_NM),
      moveInDate: s(r.MVN_PREARNGE_YM),
      minPrice: prices.length ? Math.min(...prices) : 0,
      maxPrice: prices.length ? Math.max(...prices) : 0,
      typeDetails,
    })
  }
  out.sort((a, b) => (b.pblancDe || '').localeCompare(a.pblancDe || ''))
  return out
}

export function applyExtraStatus(items: ExtraItem[]): ExtraItem[] {
  return items.map((it) => ({ ...it, status: getStatus(it.rceptBgnde, it.rceptEndde) }))
}

// ===== DB (Neon) =====
let ready = false
async function sqlClient() {
  const url = process.env.DATABASE_URL
  if (!url) return null
  const sql = neon(url, { fetchOptions: { cache: 'no-store' } })
  if (!ready) {
    await sql`CREATE TABLE IF NOT EXISTS extra_cache (
      id text PRIMARY KEY,
      items jsonb NOT NULL,
      count int NOT NULL DEFAULT 0,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`
    ready = true
  }
  return sql
}

export type ExtraCache = { ofc: ExtraItem[]; rem: ExtraItem[]; updatedAt: string | null }

export async function loadExtraCache(): Promise<ExtraCache> {
  const empty: ExtraCache = { ofc: [], rem: [], updatedAt: null }
  try {
    const sql = await sqlClient()
    if (!sql) return empty
    const rows = (await sql`SELECT id, items, updated_at FROM extra_cache WHERE id IN ('ofc', 'rem')`) as Array<{ id: string; items: ExtraItem[]; updated_at: string }>
    const out = { ...empty }
    for (const r of rows) {
      if (r.id === 'ofc') out.ofc = r.items
      if (r.id === 'rem') out.rem = r.items
      const at = new Date(r.updated_at).toISOString()
      if (!out.updatedAt || at < out.updatedAt) out.updatedAt = at   // 둘 중 오래된 시각
    }
    return out
  } catch (e) {
    console.error('[extra] cache read fail', e)
    return empty
  }
}

export async function extraCacheAgeMs(): Promise<number> {
  try {
    const sql = await sqlClient()
    if (!sql) return Infinity
    const rows = (await sql`SELECT min(updated_at) AS at, count(*)::int AS c FROM extra_cache WHERE id IN ('ofc', 'rem')`) as Array<{ at: string | null; c: number }>
    if (!rows[0]?.at || rows[0].c < 2) return Infinity
    return Date.now() - new Date(rows[0].at).getTime()
  } catch { return Infinity }
}

async function saveExtra(id: string, items: unknown[]) {
  const sql = await sqlClient()
  if (!sql) throw new Error('DATABASE_URL 없음')
  await sql`INSERT INTO extra_cache (id, items, count, updated_at) VALUES (${id}, ${JSON.stringify(items)}::jsonb, ${items.length}, now())
            ON CONFLICT (id) DO UPDATE SET items = EXCLUDED.items, count = EXCLUDED.count, updated_at = now()`
}

export type ExtraSyncResult = { ok: boolean; ms: number; ofc: number | string; rem: number | string; error?: string }

/** 두 유형을 동시에 받아 저장. 공고상세를 못 받은 유형은 기존 캐시를 그대로 둔다 */
export async function syncExtraNotices(budgetMs = 25000): Promise<ExtraSyncResult> {
  const t0 = Date.now()
  const one = async (category: ExtraCategory): Promise<number | string> => {
    const [dEp, mEp] = category === 'ofc' ? [EP.ofcDetail, EP.ofcMdl] : [EP.remDetail, EP.remMdl]
    const cmpetEps = category === 'ofc' ? [EP.ofcCmpet] : [EP.remCmpet, EP.cancCmpet]
    const [detail, mdl, ...cmpets] = await Promise.all([
      fetchAllPagesParallel<Row>(dEp, 5),
      fetchAllPagesParallel<Row>(mEp, 10),
      ...cmpetEps.map((ep) => fetchAllPagesParallel<Row>(ep, 10, COMPETITION_BASE_URL)),
    ])
    if (detail.length === 0) return '공고상세 수신 실패 — 기존 캐시 유지'
    const aptAreas = category === 'rem' ? await aptAreaIndex().catch(() => undefined) : undefined
    const items = buildExtraItems(category, detail, mdl, aptAreas)
    await saveExtra(category, items)
    // 경쟁률: 저장 범위(최근 400일) 공고만 남겨 저장. 못 받은 엔드포인트는 기존 캐시 유지
    const ids = new Set(items.map((i) => i.id))
    await Promise.all(cmpetEps.map(async (ep, i) => {
      const rows = cmpets[i]
      if (rows.length === 0) return
      const kept = rows.filter((r) => ids.has(s(r.PBLANC_NO)))
      await saveExtra(CMPET_ID[ep], kept)
    }))
    return items.length
  }
  const work = Promise.all([one('ofc'), one('rem')]).then(([ofc, rem]) =>
    ({ ok: typeof ofc === 'number' && typeof rem === 'number', ms: Date.now() - t0, ofc, rem }) as ExtraSyncResult)
  const guard = new Promise<ExtraSyncResult>((resolve) =>
    setTimeout(() => resolve({ ok: false, ms: Date.now() - t0, ofc: '시간 초과', rem: '시간 초과', error: 'timeout' }), budgetMs))
  try { return await Promise.race([work, guard]) }
  catch (e) { return { ok: false, ms: Date.now() - t0, ofc: '-', rem: '-', error: String(e) } }
}


// ===================== 경쟁률 =====================
const CMPET_ID: Record<string, string> = { [EP.ofcCmpet]: 'ofc_cmpet', [EP.remCmpet]: 'rem_cmpet', [EP.cancCmpet]: 'canc_cmpet' }

export type OfcRateRow = { type: string; suply: number; priorReq: number; priorRate: string; otherReq: number; otherRate: string; totalReq: number }
export type RemRateRow = { type: string; typeLabel: string; suply: number; req: number; rate: string; tycd: string }
export type CancCat = { name: string; hshld: number; req: number; rate: string }
export type CancRateRow = { type: string; typeLabel: string; suply: number; cats: CancCat[] }

export type ExtraCompetitionItem = ExtraItem & {
  kind: 'ofc' | 'rem' | 'canc' | 'none'   // 어떤 경쟁률 형식인지 (none = 아직 결과 없음)
  ofcRows?: OfcRateRow[]
  remRows?: RemRateRow[]
  cancRows?: CancRateRow[]
}

const typeNum = (t: string) => parseFloat(t) || 0
const byType = (a: { type: string }, b: { type: string }) =>
  typeNum(a.type) - typeNum(b.type) || a.type.localeCompare(b.type)

const CANC_CATS: Array<[string, string]> = [
  ['NORMAL', '일반'], ['LFE_FRST', '생애최초'], ['NWWDS', '신혼부부'], ['MNYCH', '다자녀'],
  ['OLD_PARNTS_SUPORT', '노부모'], ['INSTT_RECOMEND', '기관추천'],
]

/** 유형별 공고 목록에 경쟁률 행을 붙여 돌려준다 (경쟁률이 아직 없는 공고는 kind='none') */
export async function loadExtraCompetition(category: ExtraCategory): Promise<{ items: ExtraCompetitionItem[]; updatedAt: string | null }> {
  const cache = await loadExtraCache()
  const items = applyExtraStatus(category === 'ofc' ? cache.ofc : cache.rem)
  const ids = category === 'ofc' ? ['ofc_cmpet'] : ['rem_cmpet', 'canc_cmpet']
  let raw: Array<{ id: string; items: Row[] }> = []
  try {
    const sql = await sqlClient()
    if (sql) raw = (await sql`SELECT id, items FROM extra_cache WHERE id = ANY(${ids})`) as Array<{ id: string; items: Row[] }>
  } catch (e) { console.error('[extra] cmpet read fail', e) }
  const rowsOf = (id: string) => raw.find((r) => r.id === id)?.items || []

  const group = (rows: Row[]) => {
    const m = new Map<string, Row[]>()
    for (const r of rows) { const no = s(r.PBLANC_NO); if (!no) continue; if (!m.has(no)) m.set(no, []); m.get(no)!.push(r) }
    return m
  }

  if (category === 'ofc') {
    const g = group(rowsOf('ofc_cmpet'))
    return { updatedAt: cache.updatedAt, items: items.map((it) => {
      const rows = g.get(it.id)
      if (!rows?.length) return { ...it, kind: 'none' as const }
      const byKey = new Map<string, OfcRateRow>()
      for (const r of rows) {
        const key = s(r.MODEL_NO) || s(r.HOUSE_TY)
        const cur = byKey.get(key) || { type: s(r.HOUSE_TY), suply: n(r.SUPLY_HSHLDCO), priorReq: 0, priorRate: '', otherReq: 0, otherRate: '', totalReq: 0 }
        const prior = s(r.RESIDNT_PRIOR_AT) === 'Y' || s(r.RESIDNT_PRIOR_SENM).includes('거주자')
        if (prior) { cur.priorReq = n(r.REQ_CNT); cur.priorRate = s(r.CMPET_RATE) }
        else { cur.otherReq = n(r.REQ_CNT); cur.otherRate = s(r.CMPET_RATE) }
        cur.suply = Math.max(cur.suply, n(r.SUPLY_HSHLDCO))
        cur.totalReq = cur.priorReq + cur.otherReq
        byKey.set(key, cur)
      }
      return { ...it, kind: 'ofc' as const, ofcRows: Array.from(byKey.values()).sort(byType) }
    }) }
  }

  const gRem = group(rowsOf('rem_cmpet'))
  const gCanc = group(rowsOf('canc_cmpet'))
  return { updatedAt: cache.updatedAt, items: items.map((it) => {
    const canc = gCanc.get(it.id)
    if (canc?.length) {
      const cancRows: CancRateRow[] = canc.map((r) => ({
        type: s(r.HOUSE_TY), typeLabel: aptTypeLabel(s(r.HOUSE_TY)), suply: n(r.SUPLY_HSHLDCO),
        cats: CANC_CATS.map(([k, name]) => ({ name, hshld: n(r[`${k}_HSHLDCO`]), req: n(r[`${k}_REQ_CNT`]), rate: s(r[`${k}_CMPET_RATE`]) }))
          .filter((c) => c.hshld > 0 || c.req > 0),
      })).sort(byType)
      return { ...it, kind: 'canc' as const, cancRows }
    }
    const rem = gRem.get(it.id)
    if (rem?.length) {
      const remRows: RemRateRow[] = rem.map((r) => ({
        type: s(r.HOUSE_TY), typeLabel: aptTypeLabel(s(r.HOUSE_TY)), suply: n(r.SUPLY_HSHLDCO), req: n(r.REQ_CNT),
        rate: s(r.CMPET_RATE), tycd: s(r.REMNDR_HSHLD_PBLANC_TYCD),
      })).sort(byType)
      return { ...it, kind: 'rem' as const, remRows }
    }
    return { ...it, kind: 'none' as const }
  }) }
}
