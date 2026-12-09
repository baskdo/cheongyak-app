import { NextResponse } from 'next/server'
import ExcelJS from 'exceljs'
import { loadExtraCompetition, type ExtraCompetitionItem } from '@/lib/extraNotices'

// 무순위·재공급 / 오피스텔·도시형 경쟁률 엑셀
//   POST /api/extra-excel  { cat: 'rem'|'ofc', ids: string[], label?: string, filter?: string }
//     - ids 1건: 단지별 보고서 시트(제목·2단 헤더·계) + 원본데이터 시트
//     - ids 여러 건: 유형별 일괄 시트(단지명 반복 + 단지별 합계 행) — 필터링·피벗용
//   데이터는 DB(extra_notices·extra_competition)에서 다시 읽는다 (화면 값과 동일, 공공데이터 추가 호출 없음)
//   경쟁률 결과는 청약홈 발표값 그대로: 미달은 "미달 N", 마감은 숫자(소수 2자리)

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 20

type Cell = string | number

const BORDER_THIN = { style: 'thin' as const, color: { argb: 'FFB0B0B0' } }
const BORDER_DARK = { style: 'thin' as const, color: { argb: 'FF000000' } }
const allBorder = (b: typeof BORDER_THIN) => ({ top: b, bottom: b, left: b, right: b })

/** 청약홈 경쟁률 문자열 → 셀 값. "(△18)" → "미달 18", "824.00" → 824 */
function rateCell(raw: string, suply?: number, req?: number): Cell {
  const r = (raw || '').trim()
  const m = r.match(/△\s*([\d,]+)/)
  if (m) return `미달 ${m[1]}`
  const x = parseFloat(r.replace(/[^\d.]/g, ''))
  if (r && Number.isFinite(x)) return x > 0 ? Math.round(x * 100) / 100 : '-'
  if (suply && suply > 0 && req !== undefined) return req < suply ? `미달 ${suply - req}` : Math.round((req / suply) * 100) / 100
  return '-'
}
const totalRate = (suply: number, req: number): Cell => rateCell('', suply, req)

function fmtDate(v: string): string {
  const s = (v || '').replace(/-/g, '')
  if (s.length !== 8) return v || ''
  const d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)))
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일(${'일월화수목금토'[d.getUTCDay()]})`
}
function kstYmd(): string { return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10) }

// ===== 유형별 표 정의: 헤더 + 단지 하나의 행들 + 계 =====
type Table = {
  head1: Array<{ text: string; span?: number }>   // 대분류 (span 없으면 2행 병합)
  head2: string[]                                  // 소분류 (span 있는 대분류 아래)
  rows: (it: ExtraCompetitionItem) => Cell[][]
  total: (it: ExtraCompetitionItem) => Cell[] | null
  rateCols: number[]                               // 강조할 열 (0부터)
  flatHeader: string[]                             // 일괄 시트 헤더 (단지 정보 열 뒤에 붙음)
}

const TABLES: Record<'ofc' | 'rem' | 'canc', Table> = {
  ofc: {
    head1: [{ text: '타입' }, { text: '공급' }, { text: '거주자우선', span: 2 }, { text: '기타', span: 2 }, { text: '전체 신청' }, { text: '전체 경쟁률' }],
    head2: ['신청', '결과', '신청', '결과'],
    rows: (it) => (it.ofcRows || []).map((r) => [r.type, r.suply, r.priorReq, rateCell(r.priorRate), r.otherReq, rateCell(r.otherRate), r.totalReq, totalRate(r.suply, r.totalReq)]),
    total: (it) => {
      const rs = it.ofcRows || []
      if (rs.length < 2) return null
      const s = rs.reduce((a, r) => ({ su: a.su + r.suply, p: a.p + r.priorReq, o: a.o + r.otherReq }), { su: 0, p: 0, o: 0 })
      return ['계', s.su, s.p, '', s.o, '', s.p + s.o, totalRate(s.su, s.p + s.o)]
    },
    rateCols: [3, 5, 7],
    flatHeader: ['타입', '공급', '거주자우선_신청', '거주자우선_결과', '기타_신청', '기타_결과', '전체_신청', '전체_경쟁률'],
  },
  rem: {
    head1: [{ text: '주택형' }, { text: '공급' }, { text: '신청' }, { text: '경쟁률' }],
    head2: [],
    rows: (it) => (it.remRows || []).map((r) => [r.typeLabel, r.suply, r.req, rateCell(r.rate, r.suply, r.req)]),
    total: (it) => {
      const rs = it.remRows || []
      if (rs.length < 2) return null
      const s = rs.reduce((a, r) => ({ su: a.su + r.suply, q: a.q + r.req }), { su: 0, q: 0 })
      return ['계', s.su, s.q, totalRate(s.su, s.q)]
    },
    rateCols: [3],
    flatHeader: ['주택형', '공급', '신청', '경쟁률'],
  },
  canc: {
    head1: [{ text: '주택형' }, { text: '공급' }, { text: '유형' }, { text: '배정' }, { text: '신청' }, { text: '경쟁률' }],
    head2: [],
    rows: (it) => (it.cancRows || []).flatMap((r) => (r.cats.length ? r.cats : [{ name: '-', hshld: 0, req: 0, rate: '' }])
      .map((c, i) => [i === 0 ? `${r.typeLabel}` : '', i === 0 ? r.suply : '', c.name, c.hshld, c.req, c.name === '-' ? '-' : rateCell(c.rate, c.hshld, c.req)])),
    total: (it) => {
      const cats = (it.cancRows || []).flatMap((r) => r.cats)
      if ((it.cancRows || []).length < 2) return null
      const su = (it.cancRows || []).reduce((a, r) => a + r.suply, 0)
      const h = cats.reduce((a, c) => a + c.hshld, 0), q = cats.reduce((a, c) => a + c.req, 0)
      return ['계', su, '', h, q, totalRate(h, q)]
    },
    rateCols: [5],
    flatHeader: ['주택형', '공급', '유형', '배정', '신청', '경쟁률'],
  },
}

const KIND_NAME: Record<'ofc' | 'rem' | 'canc', string> = { ofc: '오피스텔·도시형', rem: '무순위', canc: '재공급' }

function styleRateCell(cell: ExcelJS.Cell, highlight: boolean) {
  if (typeof cell.value === 'number') cell.numFmt = '0.00'
  if (highlight) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } }
  if (typeof cell.value === 'string' && cell.value.startsWith('미달')) cell.font = { ...(cell.font || {}), color: { argb: 'FFDC2626' } }
}

/** 단지 1건 보고서 시트 */
function buildReport(ws: ExcelJS.Worksheet, it: ExtraCompetitionItem, kind: 'ofc' | 'rem' | 'canc') {
  const t = TABLES[kind]
  const ncol = t.head1.reduce((a, h) => a + (h.span || 1), 0)
  ws.columns = Array.from({ length: ncol }, (_, i) => ({ width: i === 0 ? 14 : 12 }))
  const last = ws.getColumn(ncol).letter

  ws.mergeCells(`A1:${last}1`)
  const title = ws.getCell('A1')
  title.value = it.name
  title.font = { bold: true, size: 16 }
  title.alignment = { vertical: 'middle', horizontal: 'center' }
  title.border = allBorder({ style: 'medium', color: { argb: 'FF000000' } } as never)
  ws.getRow(1).height = 30

  ws.mergeCells(`A2:${last}2`)
  const sub = ws.getCell('A2')
  sub.value = `${it.subType || KIND_NAME[kind]} · 청약 접수 ${fmtDate(it.rceptBgnde)}${it.rceptEndde && it.rceptEndde !== it.rceptBgnde ? ` ~ ${fmtDate(it.rceptEndde)}` : ''} · 당첨자발표 ${fmtDate(it.przwnerPresnatnDe)}`
  sub.font = { size: 10, color: { argb: 'FF606060' } }
  sub.alignment = { horizontal: 'center' }

  // 헤더 (3~4행)
  const twoRow = t.head2.length > 0
  let col = 1, sub2 = 0
  for (const h of t.head1) {
    const span = h.span || 1
    const c0 = ws.getColumn(col).letter, c1 = ws.getColumn(col + span - 1).letter
    if (twoRow) {
      if (span > 1) {
        ws.mergeCells(`${c0}3:${c1}3`)
        for (let k = 0; k < span; k++) ws.getRow(4).getCell(col + k).value = t.head2[sub2++]
      } else ws.mergeCells(`${c0}3:${c0}4`)
    }
    ws.getCell(`${c0}3`).value = h.text
    col += span
  }
  const headRows = twoRow ? [3, 4] : [3]
  for (const r of headRows) {
    for (let c = 1; c <= ncol; c++) {
      const cell = ws.getRow(r).getCell(c)
      cell.font = { bold: true, size: 11 }
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } }
      cell.border = allBorder(BORDER_DARK)
    }
    ws.getRow(r).height = 22
  }

  let rn = (twoRow ? 4 : 3) + 1
  for (const row of t.rows(it)) {
    const r = ws.getRow(rn++)
    row.forEach((v, i) => {
      const cell = r.getCell(i + 1)
      cell.value = v
      cell.alignment = { vertical: 'middle', horizontal: 'center' }
      cell.border = allBorder(BORDER_THIN)
      styleRateCell(cell, t.rateCols.includes(i))
    })
    r.height = 22
  }
  const tot = t.total(it)
  if (tot) {
    const r = ws.getRow(rn++)
    tot.forEach((v, i) => {
      const cell = r.getCell(i + 1)
      cell.value = v
      cell.font = { bold: true, size: 11 }
      cell.alignment = { vertical: 'middle', horizontal: 'center' }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: t.rateCols.includes(i) ? 'FFFFE699' : 'FFFFF2CC' } }
      cell.border = { ...allBorder(BORDER_THIN), top: { style: 'medium', color: { argb: 'FF000000' } } }
      if (typeof cell.value === 'number' && t.rateCols.includes(i)) cell.numFmt = '0.00'
    })
    r.height = 24
  }
  rn++
  ws.mergeCells(`A${rn}:${last}${rn}`)
  const note = ws.getCell(`A${rn}`)
  note.value = kind === 'ofc'
    ? `※ 결과는 청약홈 발표값 그대로(미달 N = N실 부족). 거주자우선 배정 수는 공공데이터에 없음 · 작성일 ${kstYmd()}`
    : `※ 경쟁률은 청약홈 발표값 그대로(미달 N = N세대 부족) · 작성일 ${kstYmd()}`
  note.font = { italic: true, size: 10, color: { argb: 'FF606060' } }
  note.alignment = { horizontal: 'right' }
}

/** 여러 단지 일괄 시트 — 단지명 반복 + 단지별 합계 행 */
function buildFlat(ws: ExcelJS.Worksheet, items: ExtraCompetitionItem[], kind: 'ofc' | 'rem' | 'canc') {
  const t = TABLES[kind]
  const head = ['단지명', '구분', '지역', '접수일', '당첨자발표', ...t.flatHeader]
  ws.columns = head.map((h, i) => ({ header: h, width: i === 0 ? 32 : i <= 2 ? 10 : 14 }))
  const hr = ws.getRow(1)
  hr.font = { bold: true }
  hr.alignment = { vertical: 'middle', horizontal: 'center' }
  hr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } }
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  const info = (it: ExtraCompetitionItem): Cell[] => [it.name, it.subType || KIND_NAME[kind], it.region, it.rceptBgnde, it.przwnerPresnatnDe]
  for (const it of items) {
    for (const row of t.rows(it)) {
      const r = ws.addRow([...info(it), ...row])
      t.rateCols.forEach((ci) => styleRateCell(r.getCell(6 + ci), false))
    }
    const tot = t.total(it)
    if (tot) {
      const r = ws.addRow([...info(it), ...tot.map((v, i) => (i === 0 ? '합계' : v))])
      r.font = { bold: true }
      t.rateCols.forEach((ci) => styleRateCell(r.getCell(6 + ci), false))
    }
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { cat?: string; ids?: string[]; label?: string; filter?: string }
    const cat = body.cat === 'ofc' ? 'ofc' : 'rem'
    const ids = new Set((body.ids || []).map(String))
    if (ids.size === 0) return NextResponse.json({ error: '다운로드할 단지가 없습니다.' }, { status: 400 })

    const { items } = await loadExtraCompetition(cat, { ids: Array.from(ids) })
    const picked = items.filter((i) => ids.has(i.id) && i.kind !== 'none')
    if (picked.length === 0) return NextResponse.json({ error: '경쟁률이 발표된 단지가 없습니다.' }, { status: 404 })

    const wb = new ExcelJS.Workbook()
    wb.creator = '청약홈 요약'
    wb.created = new Date()
    const kinds = (['rem', 'canc', 'ofc'] as const).filter((k) => picked.some((i) => i.kind === k))

    let filename: string
    if (picked.length === 1) {
      const it = picked[0]
      const kind = it.kind as 'ofc' | 'rem' | 'canc'
      buildReport(wb.addWorksheet('청약접수결과'), it, kind)
      buildFlat(wb.addWorksheet('원본데이터'), [it], kind)
      filename = `${it.name.replace(/[\\/:*?"<>|]/g, '_')}_청약접수결과_${kstYmd().replace(/-/g, '')}.xlsx`
    } else {
      for (const k of kinds) buildFlat(wb.addWorksheet(KIND_NAME[k].replace('·', '_')), picked.filter((i) => i.kind === k), k)
      const label = (body.label || (cat === 'ofc' ? '오피스텔' : '무순위')).replace(/[\\/:*?"<>|]/g, '_')
      filename = `${label}_경쟁률${body.filter ? '_' + body.filter.replace(/[\\/:*?"<>|\s]/g, '') : ''}_${kstYmd().replace(/-/g, '')}.xlsx`
    }

    const buffer = await wb.xlsx.writeBuffer()
    return new NextResponse(buffer as ArrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    })
  } catch (e) {
    console.error('[extra-excel] error:', e)
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
