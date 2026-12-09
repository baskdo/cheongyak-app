import { neon } from '@neondatabase/serverless'
import { fetchAllPagesParallel, getStatus, COMPETITION_BASE_URL, loadNoticeCache } from '@/lib/notices'

// 오피스텔·도시형 / 무순위·재공급 공고 — 아파트(notices.ts)와 완전히 분리된 저장 구조
//
//   공공데이터 7개 엔드포인트(공고상세·타입별·경쟁률)를 받아 조립 → Neon 누적 테이블에 저장
//     extra_notices     : 공고 1건 = 1행 (있으면 갱신, 없으면 추가, 지우지 않음)
//     extra_competition : 공고 1건 × 경쟁률 형식(ofc/rem/canc) = 1행 (빈 값·부분 수신으로는 덮어쓰지 않음)
//     extra_sync        : 마지막 동기화 시각·결과
//   API가 과거 공고를 빼도 DB에는 남는다 → 해가 갈수록 쌓이는 자산. Python(psycopg)으로 직접 조회 가능.
//   /api/extra-notices · /api/extra-competition 은 DB만 읽는다 (방문자는 공공데이터 API를 기다리지 않음)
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

// ===== APT 분양공고(notices_cache)와 연결 — 무순위 API에 공급면적(SUPLY_AR)이 비어 있을 때 원 분양공고 값으로 채운다 =====
//   무순위 공고번호는 원 분양공고와 달라서 번호로는 못 잇는다 → 아래 순서로 같은 단지를 찾는다
//     ① 단지명 일치(공백·괄호 무시)  ② 공급위치 일치(동·번지까지)  ③ 같은 지역에서 단지명 포함관계
//   후보가 여럿이면 무순위 주택형을 가장 많이 맞추는 공고(같으면 최근 공고)를 쓴다.
//   주택형은 원본(084.9100A) → 표시형(84A) 순으로 맞춘다. 끝까지 못 찾으면 0 → 화면에 '면적 미제공'

const normName = (v: string) => v.replace(/\s+/g, '').replace(/[()（）\[\]]/g, '').toLowerCase()
function normAddr(v: string): string {
  const t = (v || '').replace(/\(.*?\)/g, '').replace(/\s*일\s*[대원].*$/, '').replace(/\s*외\s*\d+\s*필지.*$/, '')
  const m = t.match(/^(.+?(?:동|읍|면|리|가|로|길)\s*\d+(?:-\d+)?)/)
  return (m ? m[1] : '').replace(/\s+/g, '')
}

type AptRef = { nameKey: string; addrKey: string; region: string; pblancDe: string; areas: Map<string, number> }
export type AptAreaIndex = { list: AptRef[]; byName: Map<string, AptRef[]>; byAddr: Map<string, AptRef[]> }

export async function aptAreaIndex(): Promise<AptAreaIndex> {
  const idx: AptAreaIndex = { list: [], byName: new Map(), byAddr: new Map() }
  const cache = await loadNoticeCache()
  for (const it of cache?.items || []) {
    const areas = new Map<string, number>()
    for (const d of it.typeDetails || []) if (d.supplyArea > 0) { areas.set(d.type.trim(), d.supplyArea); areas.set(d.typeLabel, d.supplyArea) }
    if (!areas.size) continue
    const ref: AptRef = { nameKey: normName(it.name || ''), addrKey: normAddr(it.address || ''), region: it.region || '', pblancDe: it.pblancDe || '', areas }
    idx.list.push(ref)
    const push = (m: Map<string, AptRef[]>, k: string) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k)!.push(ref) }
    push(idx.byName, ref.nameKey)
    push(idx.byAddr, ref.addrKey)
  }
  return idx
}

const areaOf = (ref: AptRef, ty: string) => ref.areas.get(ty) || ref.areas.get(aptTypeLabel(ty)) || 0

/** 무순위 공고 1건 → 원 분양공고 찾기. 반환: 매칭 방식과 주택형별 면적 조회 함수 */
function matchApt(idx: AptAreaIndex, name: string, address: string, region: string, types: string[]): { how: string; ref: AptRef } | null {
  const pick = (cands: AptRef[] | undefined, how: string) => {
    if (!cands?.length) return null
    let best: AptRef | null = null, bestHit = 0
    for (const c of cands) {
      const hit = types.filter((t) => areaOf(c, t) > 0).length
      if (hit > bestHit || (hit === bestHit && best && c.pblancDe > best.pblancDe)) { best = c; bestHit = hit }
    }
    return best && bestHit > 0 ? { how, ref: best } : null
  }
  const nk = normName(name), ak = normAddr(address)
  return pick(idx.byName.get(nk), '단지명')
    || pick(ak ? idx.byAddr.get(ak) : undefined, '주소')
    || (nk.length >= 4 ? pick(idx.list.filter((r) => r.region === region && r.nameKey.length >= 4 && (r.nameKey.includes(nk) || nk.includes(r.nameKey))), '단지명 포함') : null)
}

export type AreaFillStat = { filled: number; missing: number; byHow: Record<string, number> }

function detailsByNo(rows: Row[], category: ExtraCategory, infoOf: Map<string, { name: string; address: string; region: string }> = new Map(),
  aptIdx?: AptAreaIndex, stat?: AreaFillStat): Map<string, ExtraTypeDetail[]> {
  // 무순위: 공고별로 공급면적이 빈 주택형이 있으면 원 분양공고를 한 번만 찾아 둔다
  const matchCache = new Map<string, { how: string; ref: AptRef } | null>()
  const typesOf = new Map<string, string[]>()
  if (category === 'rem') for (const r of rows) { const no = s(r.PBLANC_NO); if (!typesOf.has(no)) typesOf.set(no, []); typesOf.get(no)!.push(s(r.HOUSE_TY)) }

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
      if (area <= 0 && aptIdx) {
        if (!matchCache.has(no)) {
          const info = infoOf.get(no)
          matchCache.set(no, info ? matchApt(aptIdx, info.name, info.address, info.region, typesOf.get(no) || []) : null)
        }
        const m = matchCache.get(no)
        area = m ? areaOf(m.ref, ty) : 0
        if (stat) {
          if (area > 0) { stat.filled++; stat.byHow[m!.how] = (stat.byHow[m!.how] || 0) + 1 } else stat.missing++
        }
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

export function buildExtraItems(category: ExtraCategory, detail: Row[], mdl: Row[], aptIdx?: AptAreaIndex, stat?: AreaFillStat): ExtraItem[] {
  const infoOf = new Map(detail.map((r) => [s(r.PBLANC_NO), {
    name: s(r.HOUSE_NM), address: s(r.HSSPLY_ADRES), region: extractRegion(s(r.SUBSCRPT_AREA_CODE_NM) || s(r.HSSPLY_ADRES)),
  }] as [string, { name: string; address: string; region: string }]))
  const types = detailsByNo(mdl, category, infoOf, aptIdx, stat)
  const out: ExtraItem[] = []
  for (const r of detail) {
    const id = s(r.PBLANC_NO)
    if (!id) continue
    const subType = category === 'ofc' ? s(r.HOUSE_DTL_SECD_NM) : s(r.HOUSE_SECD_NM)
    if (category === 'ofc' && !OFC_KINDS.includes(subType)) continue
    const pblancDe = s(r.RCRIT_PBLANC_DE)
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

// ===== DB (Neon) — 누적 보관 =====
let ready = false
async function sqlClient() {
  const url = process.env.DATABASE_URL
  if (!url) return null
  const sql = neon(url, { fetchOptions: { cache: 'no-store' } })
  if (!ready) {
    await sql`CREATE TABLE IF NOT EXISTS extra_notices (
      id text PRIMARY KEY,
      category text NOT NULL,
      sub_type text NOT NULL DEFAULT '',
      name text NOT NULL DEFAULT '',
      region text NOT NULL DEFAULT '',
      rcept_bgnde text NOT NULL DEFAULT '',
      rcept_endde text NOT NULL DEFAULT '',
      przwner_de text NOT NULL DEFAULT '',
      pblanc_de text NOT NULL DEFAULT '',
      data jsonb NOT NULL,
      first_seen timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`
    await sql`CREATE INDEX IF NOT EXISTS extra_notices_cat_rcept ON extra_notices (category, rcept_bgnde)`
    await sql`CREATE TABLE IF NOT EXISTS extra_competition (
      id text NOT NULL,
      kind text NOT NULL,
      rows jsonb NOT NULL,
      first_seen timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (id, kind)
    )`
    await sql`CREATE TABLE IF NOT EXISTS extra_sync (
      id int PRIMARY KEY,
      at timestamptz NOT NULL DEFAULT now(),
      result jsonb
    )`
    ready = true
    await migrateFromOldCache(sql).catch((e) => console.error('[extra] migrate fail', e))
  }
  return sql
}

/** 1회 이전: 예전 스냅샷 테이블(extra_cache)이 있고 새 테이블이 비어 있으면 옮겨 담는다 (배포 직후 빈 화면 방지) */
async function migrateFromOldCache(sql: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>) {
  const cnt = (await sql`SELECT count(*)::int AS c FROM extra_notices`) as Array<{ c: number }>
  if (cnt[0]?.c > 0) return
  const has = (await sql`SELECT to_regclass('extra_cache') IS NOT NULL AS ok`) as Array<{ ok: boolean }>
  if (!has[0]?.ok) return
  const old = (await sql`SELECT id, items FROM extra_cache`) as Array<{ id: string; items: unknown[] }>
  const notices = old.filter((r) => r.id === 'ofc' || r.id === 'rem').flatMap((r) => r.items as ExtraItem[])
  if (notices.length) await upsertNotices(notices)
  const epOf: Record<string, string> = { ofc_cmpet: EP.ofcCmpet, rem_cmpet: EP.remCmpet, canc_cmpet: EP.cancCmpet }
  for (const r of old) if (epOf[r.id]) await upsertCompetition(buildCompetitionRows(epOf[r.id], r.items as Row[]))
  console.log('[extra] migrated from extra_cache:', notices.length)
}

const kstYmd = (offsetDays = 0) => new Date(Date.now() + 9 * 3600_000 + offsetDays * 86400_000).toISOString().slice(0, 10)

/** 공고 upsert — 새로 받은 타입별 정보가 비어 있으면 기존 타입별 정보·분양가를 지키고 나머지만 갱신 */
async function upsertNotices(items: ExtraItem[]) {
  const sql = await sqlClient()
  if (!sql) throw new Error('DATABASE_URL 없음')
  const payload = items.map((it) => ({
    id: it.id, category: it.category, sub_type: it.subType, name: it.name, region: it.region,
    rcept_bgnde: it.rceptBgnde, rcept_endde: it.rceptEndde, przwner_de: it.przwnerPresnatnDe, pblanc_de: it.pblancDe, data: it,
  }))
  for (let i = 0; i < payload.length; i += 800) {
    const chunk = JSON.stringify(payload.slice(i, i + 800))
    await sql`INSERT INTO extra_notices (id, category, sub_type, name, region, rcept_bgnde, rcept_endde, przwner_de, pblanc_de, data, updated_at)
      SELECT x.id, x.category, x.sub_type, x.name, x.region, x.rcept_bgnde, x.rcept_endde, x.przwner_de, x.pblanc_de, x.data, now()
      FROM jsonb_to_recordset(${chunk}::jsonb) AS x(id text, category text, sub_type text, name text, region text,
        rcept_bgnde text, rcept_endde text, przwner_de text, pblanc_de text, data jsonb)
      ON CONFLICT (id) DO UPDATE SET
        category = EXCLUDED.category, sub_type = EXCLUDED.sub_type, name = EXCLUDED.name, region = EXCLUDED.region,
        rcept_bgnde = EXCLUDED.rcept_bgnde, rcept_endde = EXCLUDED.rcept_endde, przwner_de = EXCLUDED.przwner_de, pblanc_de = EXCLUDED.pblanc_de,
        data = CASE
          WHEN jsonb_array_length(COALESCE(EXCLUDED.data->'typeDetails', '[]'::jsonb)) = 0
           AND jsonb_array_length(COALESCE(extra_notices.data->'typeDetails', '[]'::jsonb)) > 0
          THEN EXCLUDED.data || jsonb_build_object('typeDetails', extra_notices.data->'typeDetails',
                 'minPrice', extra_notices.data->'minPrice', 'maxPrice', extra_notices.data->'maxPrice')
          ELSE EXCLUDED.data END,
        updated_at = now()`
  }
}

/** 경쟁률 upsert — 행 수가 기존보다 줄어드는 갱신(일부 페이지 수신 실패)은 무시 */
async function upsertCompetition(list: Array<{ id: string; kind: string; rows: unknown[] }>) {
  const sql = await sqlClient()
  if (!sql) throw new Error('DATABASE_URL 없음')
  const payload = list.filter((x) => x.rows.length > 0)
  for (let i = 0; i < payload.length; i += 800) {
    const chunk = JSON.stringify(payload.slice(i, i + 800))
    await sql`INSERT INTO extra_competition (id, kind, rows, updated_at)
      SELECT x.id, x.kind, x.rows, now() FROM jsonb_to_recordset(${chunk}::jsonb) AS x(id text, kind text, rows jsonb)
      ON CONFLICT (id, kind) DO UPDATE SET rows = EXCLUDED.rows, updated_at = now()
      WHERE jsonb_array_length(EXCLUDED.rows) >= jsonb_array_length(extra_competition.rows)`
  }
  return payload.length
}

type DbNotice = { data: ExtraItem }

/** 공고 목록 (홈·청약공고·스케줄용) — 기본은 최근 공고만: 신청 종료일이 sinceDays 전 이후이거나 아직 일정 미정 */
export async function loadRecentExtra(sinceDays = 45): Promise<{ ofc: ExtraItem[]; rem: ExtraItem[]; updatedAt: string | null }> {
  const empty = { ofc: [] as ExtraItem[], rem: [] as ExtraItem[], updatedAt: null as string | null }
  try {
    const sql = await sqlClient()
    if (!sql) return empty
    const since = kstYmd(-sinceDays)
    const [rows, meta] = await Promise.all([
      sql`SELECT data FROM extra_notices
          WHERE COALESCE(NULLIF(rcept_endde, ''), NULLIF(rcept_bgnde, ''), pblanc_de) >= ${since} OR rcept_bgnde = ''
          ORDER BY pblanc_de DESC`,
      sql`SELECT at FROM extra_sync WHERE id = 1`,
    ])
    const out = { ...empty }
    for (const r of rows as DbNotice[]) (r.data.category === 'ofc' ? out.ofc : out.rem).push(r.data)
    out.ofc = applyExtraStatus(out.ofc)
    out.rem = applyExtraStatus(out.rem)
    const at = (meta as Array<{ at: string }>)[0]?.at
    out.updatedAt = at ? new Date(at).toISOString() : null
    return out
  } catch (e) {
    console.error('[extra] notices read fail', e)
    return empty
  }
}

/** 마지막 동기화 후 경과 시간 (sync-notices 가 이어서 돌릴지 판단) */
export async function extraCacheAgeMs(): Promise<number> {
  try {
    const sql = await sqlClient()
    if (!sql) return Infinity
    const rows = (await sql`SELECT at FROM extra_sync WHERE id = 1`) as Array<{ at: string }>
    return rows[0] ? Date.now() - new Date(rows[0].at).getTime() : Infinity
  } catch { return Infinity }
}

export type ExtraSyncResult = {
  ok: boolean; ms: number
  ofc: number | string; rem: number | string
  cmpet?: Record<string, number | string>
  area?: AreaFillStat     // 무순위 공급면적 보완 결과 (APT 분양공고 연결)
  error?: string
}

/** 두 유형을 동시에 받아 누적 저장. 공고상세를 못 받은 유형은 건너뛰고(기존 행 유지), 경쟁률은 받은 만큼만 갱신 */
export async function syncExtraNotices(budgetMs = 25000): Promise<ExtraSyncResult> {
  const t0 = Date.now()
  const cmpet: Record<string, number | string> = {}
  const areaStat: AreaFillStat = { filled: 0, missing: 0, byHow: {} }
  const one = async (category: ExtraCategory): Promise<number | string> => {
    const [dEp, mEp] = category === 'ofc' ? [EP.ofcDetail, EP.ofcMdl] : [EP.remDetail, EP.remMdl]
    const cmpetEps = category === 'ofc' ? [EP.ofcCmpet] : [EP.remCmpet, EP.cancCmpet]
    const [detail, mdl, ...cmpets] = await Promise.all([
      fetchAllPagesParallel<Row>(dEp, 10),
      fetchAllPagesParallel<Row>(mEp, 20),
      ...cmpetEps.map((ep) => fetchAllPagesParallel<Row>(ep, 20, COMPETITION_BASE_URL)),
    ])
    if (detail.length === 0) return '공고상세 수신 실패 — 기존 데이터 유지'
    const aptIdx = category === 'rem' ? await aptAreaIndex().catch(() => undefined) : undefined
    const items = buildExtraItems(category, detail, mdl, aptIdx, category === 'rem' ? areaStat : undefined)
    await upsertNotices(items)
    for (let i = 0; i < cmpetEps.length; i++) {
      const ep = cmpetEps[i]
      const rows = cmpets[i]
      if (rows.length === 0) { cmpet[ep] = '수신 실패 — 기존 유지'; continue }
      cmpet[ep] = await upsertCompetition(buildCompetitionRows(ep, rows))
    }
    return items.length
  }
  const work = Promise.all([one('ofc'), one('rem')]).then(async ([ofc, rem]) => {
    const r: ExtraSyncResult = { ok: typeof ofc === 'number' && typeof rem === 'number', ms: Date.now() - t0, ofc, rem, cmpet, area: areaStat }
    try {
      const sql = await sqlClient()
      if (sql && (typeof ofc === 'number' || typeof rem === 'number'))
        await sql`INSERT INTO extra_sync (id, at, result) VALUES (1, now(), ${JSON.stringify(r)}::jsonb)
                  ON CONFLICT (id) DO UPDATE SET at = now(), result = EXCLUDED.result`
    } catch (e) { console.error('[extra] sync log fail', e) }
    return r
  })
  const guard = new Promise<ExtraSyncResult>((resolve) =>
    setTimeout(() => resolve({ ok: false, ms: Date.now() - t0, ofc: '시간 초과', rem: '시간 초과', cmpet, error: 'timeout' }), budgetMs))
  try { return await Promise.race([work, guard]) }
  catch (e) { return { ok: false, ms: Date.now() - t0, ofc: '-', rem: '-', cmpet, error: String(e) } }
}


// ===================== 경쟁률 =====================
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

/** 경쟁률 원본 행 → 공고별 화면용 행 (저장 단위) */
export function buildCompetitionRows(ep: string, rows: Row[]): Array<{ id: string; kind: 'ofc' | 'rem' | 'canc'; rows: unknown[] }> {
  const g = new Map<string, Row[]>()
  for (const r of rows) { const no = s(r.PBLANC_NO); if (!no) continue; if (!g.has(no)) g.set(no, []); g.get(no)!.push(r) }
  const out: Array<{ id: string; kind: 'ofc' | 'rem' | 'canc'; rows: unknown[] }> = []
  for (const [id, list] of Array.from(g.entries())) {
    if (ep === EP.ofcCmpet) {
      const byKey = new Map<string, OfcRateRow>()
      for (const r of list) {
        const key = s(r.MODEL_NO) || s(r.HOUSE_TY)
        const cur = byKey.get(key) || { type: s(r.HOUSE_TY), suply: n(r.SUPLY_HSHLDCO), priorReq: 0, priorRate: '', otherReq: 0, otherRate: '', totalReq: 0 }
        const prior = s(r.RESIDNT_PRIOR_AT) === 'Y' || s(r.RESIDNT_PRIOR_SENM).includes('거주자')
        if (prior) { cur.priorReq = n(r.REQ_CNT); cur.priorRate = s(r.CMPET_RATE) }
        else { cur.otherReq = n(r.REQ_CNT); cur.otherRate = s(r.CMPET_RATE) }
        cur.suply = Math.max(cur.suply, n(r.SUPLY_HSHLDCO))
        cur.totalReq = cur.priorReq + cur.otherReq
        byKey.set(key, cur)
      }
      out.push({ id, kind: 'ofc', rows: Array.from(byKey.values()).sort(byType) })
    } else if (ep === EP.cancCmpet) {
      out.push({ id, kind: 'canc', rows: list.map((r) => ({
        type: s(r.HOUSE_TY), typeLabel: aptTypeLabel(s(r.HOUSE_TY)), suply: n(r.SUPLY_HSHLDCO),
        cats: CANC_CATS.map(([k, name]) => ({ name, hshld: n(r[`${k}_HSHLDCO`]), req: n(r[`${k}_REQ_CNT`]), rate: s(r[`${k}_CMPET_RATE`]) }))
          .filter((c) => c.hshld > 0 || c.req > 0),
      } as CancRateRow)).sort(byType) })
    } else {
      out.push({ id, kind: 'rem', rows: list.map((r) => ({
        type: s(r.HOUSE_TY), typeLabel: aptTypeLabel(s(r.HOUSE_TY)), suply: n(r.SUPLY_HSHLDCO), req: n(r.REQ_CNT),
        rate: s(r.CMPET_RATE), tycd: s(r.REMNDR_HSHLD_PBLANC_TYCD),
      } as RemRateRow)).sort(byType) })
    }
  }
  return out
}

type CompetitionQuery = { from?: string; to?: string; ids?: string[] }

/**
 * 유형별 공고 + 경쟁률 (경쟁률이 아직 없는 공고는 kind='none')
 *   from/to: 신청 시작일(없으면 모집공고일) 기준 기간 'YYYY-MM-DD' — 서버에서 잘라 보낸다
 *   ids: 특정 공고만 (엑셀 다운로드)
 */
export async function loadExtraCompetition(category: ExtraCategory, q: CompetitionQuery = {}): Promise<{ items: ExtraCompetitionItem[]; updatedAt: string | null }> {
  try {
    const sql = await sqlClient()
    if (!sql) return { items: [], updatedAt: null }
    const from = q.from || '0000-00-00'
    const to = q.to || '9999-99-99'
    const ids = q.ids && q.ids.length ? q.ids : null
    const rows = (ids
      ? await sql`SELECT n.data, c.kind, c.rows FROM extra_notices n LEFT JOIN extra_competition c ON c.id = n.id
                  WHERE n.category = ${category} AND n.id = ANY(${ids}::text[])`
      : await sql`SELECT n.data, c.kind, c.rows FROM extra_notices n LEFT JOIN extra_competition c ON c.id = n.id
                  WHERE n.category = ${category}
                    AND COALESCE(NULLIF(n.rcept_bgnde, ''), n.pblanc_de) BETWEEN ${from} AND ${to}`
    ) as Array<{ data: ExtraItem; kind: string | null; rows: unknown[] | null }>
    const meta = (await sql`SELECT at FROM extra_sync WHERE id = 1`) as Array<{ at: string }>

    // 한 공고에 여러 형식이 있으면 재공급(canc) → 무순위(rem) → 오피스텔(ofc) 순으로 하나만
    const pref: Record<string, number> = { canc: 0, rem: 1, ofc: 2 }
    const best = new Map<string, { data: ExtraItem; kind: string | null; rows: unknown[] | null }>()
    for (const r of rows) {
      const cur = best.get(r.data.id)
      if (!cur || (r.kind && (!cur.kind || pref[r.kind] < pref[cur.kind]))) best.set(r.data.id, r)
    }
    const items: ExtraCompetitionItem[] = applyExtraStatus(Array.from(best.values()).map((r) => r.data)).map((it) => {
      const r = best.get(it.id)!
      if (!r.kind || !r.rows?.length) return { ...it, kind: 'none' as const }
      if (r.kind === 'ofc') return { ...it, kind: 'ofc' as const, ofcRows: r.rows as OfcRateRow[] }
      if (r.kind === 'canc') return { ...it, kind: 'canc' as const, cancRows: r.rows as CancRateRow[] }
      return { ...it, kind: 'rem' as const, remRows: r.rows as RemRateRow[] }
    })
    items.sort((a, b) => (b.rceptBgnde || b.pblancDe || '').localeCompare(a.rceptBgnde || a.pblancDe || ''))
    return { items, updatedAt: meta[0]?.at ? new Date(meta[0].at).toISOString() : null }
  } catch (e) {
    console.error('[extra] competition read fail', e)
    return { items: [], updatedAt: null }
  }
}
