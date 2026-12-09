'use client'

import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { isAnnounceWindow } from '@/lib/announceWindow'
import HomeHub from './HomeHub'
import { ExtraNoticeTab, ExtraCompetitionTab, DEFAULT_SUB } from './ExtraViews'

// ===================== TYPES =====================
type TypeDetail = {
  type: string
  typeLabel: string
  supplyArea: number
  pyeong: number
  topAmount: number
  pyeongPrice: number
  suplyHshldco: number
}

type ApartmentItem = {
  id: string
  name: string
  address: string
  region: string
  type: string
  totalUnits: string
  rceptBgnde: string
  rceptEndde: string
  spsplyRceptBgnde?: string
  spsplyRceptEndde?: string
  rank1RceptBgnde?: string
  rank1RceptEndde?: string
  rank2RceptBgnde?: string
  rank2RceptEndde?: string
  przwnerPresnatnDe: string
  pblancDe: string
  status: '접수예정' | '접수중' | '접수마감'
  hompageUrl: string
  constructor: string
  moveInDate: string
  pdfUrl: string
  minPrice: string
  maxPrice: string
  houseTypes: string
  cmpetRate: string
  typeDetails?: TypeDetail[]
}

type HouseTypeRate = {
  type: string
  rate: string
  reqCnt: string
  suply: string
  rank: string
  reside: string
  spsply?: Record<string, string>
}

type SpecialSupplyCategory = {
  name: string
  suply: number
  areaData?: { 해당: number; 기타경기: number; 기타지역: number }
  instData?: { 결정: number; 미결: number }
}

type SpecialSupplyHouseType = {
  type: string
  typeLabel: string
  spsplyHshldco: number
  categories: SpecialSupplyCategory[]
}

type SpecialSupplyItem = {
  pblancNo: string
  houseName: string
  region: string
  rceptBgnde: string
  rceptEndde: string
  subscrptResultNm: string
  houseTypes: SpecialSupplyHouseType[]
}

type CompetitionItem = {
  pblancNo: string
  houseName: string
  region: string
  rceptBgnde: string
  rceptEndde: string
  totalSupply?: number  // 총 공급세대수 (일반+특공, DB에서 전달 — 공고 원본값)
  houseTypes: HouseTypeRate[]
  // DB(competition API)가 함께 제공하는 특공 상세 (special-supply와 동일 구조)
  // 경쟁률 탭은 별도 special-supply 호출 대신 이 값을 사용한다.
  spsplyDetail?: SpecialSupplyItem
}

// 청약홈 사이트 직접 조회 결과 (공공 API 폴백용)
type ApplyhomeRank1Type = {
  type: string
  typeLabel: string
  suply: number
  local: number
  ggOther?: number     // 기타경기 (경기 단지만, etc에 포함된 값)
  etc: number
  total: number
  rate: number
}
type ApplyhomeRank2Type = {
  type: string
  typeLabel: string
  hasData: boolean
  local: number
  ggOther?: number
  etc: number
  total: number
  rate: number
}
type ApplyhomeCombinedType = {
  type: string
  typeLabel: string
  suply: number
  totalReq: number
  combinedRate: number
}
type ApplyhomeCompetitionData = {
  ok: boolean
  pblancNo: string
  source: 'applyhome'
  fetchedAt: string
  // 1순위
  rank1ByType: ApplyhomeRank1Type[]
  totalSuply: number
  totalLocal: number
  totalEtc: number
  totalAll: number
  // 2순위 (1순위 미달 주택형의 추가접수)
  rank2ByType?: ApplyhomeRank2Type[]
  rank2TotalLocal?: number
  rank2TotalEtc?: number
  rank2TotalAll?: number
  hasRank2?: boolean
  // 1+2순위 총계
  combinedByType?: ApplyhomeCombinedType[]
  combinedTotalReq?: number
  combinedRate?: number
  error?: string
}

// 청약홈 사이트 직접 조회 결과 - 특별공급 (공공 API 폴백용)
type ApplyhomeSpsplyGeneral = {
  name: '다자녀' | '신혼부부' | '생애최초' | '청년' | '노부모' | '신생아'
  suply: number
  local: number
  ggOther: number
  etc: number
  total: number
}
type ApplyhomeSpsplyInst = {
  name: '기관추천' | '이전기관'
  suply: number
  decided: number
  pending: number
  total: number
}
type ApplyhomeSpsplyHouseType = {
  type: string
  typeLabel: string
  spsplyHshldco: number
  general: ApplyhomeSpsplyGeneral[]
  inst: ApplyhomeSpsplyInst[]
  totalAssigned: number
  totalApplied: number
}
type ApplyhomeSpsplyData = {
  ok: boolean
  pblancNo: string
  source: 'applyhome-spsply'
  fetchedAt: string
  subscrptResultNm: string
  houseTypes: ApplyhomeSpsplyHouseType[]
  totalSuply: number
  totalApplied: number
  error?: string
}

// ===================== CONSTANTS =====================
const REGIONS = ['전체', '서울', '경기', '인천', '부산', '대구', '광주', '대전', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주']
const STATUSES = ['전체', '접수예정', '접수중']

const STATUS_STYLE: Record<string, string> = {
  '접수예정': 'bg-blue-100 text-blue-700',
  '접수중': 'bg-green-100 text-green-700',
  '접수마감': 'bg-gray-100 text-gray-500',
}
const STATUS_DOT: Record<string, string> = {
  '접수예정': 'bg-blue-500',
  '접수중': 'bg-green-500',
  '접수마감': 'bg-gray-400',
}

// ===================== UTILS =====================
function formatDate(dateStr: string): string {
  if (!dateStr) return '-'
  const s = dateStr.replace(/-/g, '')
  if (s.length !== 8) return dateStr
  const y = parseInt(s.slice(0, 4))
  const m = parseInt(s.slice(4, 6))
  const d = parseInt(s.slice(6, 8))
  const date = new Date(y, m - 1, d)
  const days = ['일', '월', '화', '수', '목', '금', '토']
  return `${m}월 ${d}일(${days[date.getDay()]})`
}

// 짧은 형식: 4/27(월)
function formatShortDate(dateStr: string): string {
  if (!dateStr) return '-'
  const s = dateStr.replace(/-/g, '')
  if (s.length !== 8) return dateStr
  const y = parseInt(s.slice(0, 4))
  const m = parseInt(s.slice(4, 6))
  const d = parseInt(s.slice(6, 8))
  const date = new Date(y, m - 1, d)
  const days = ['일', '월', '화', '수', '목', '금', '토']
  return `${m}/${d}(${days[date.getDay()]})`
}

// 'YYYY-MM-DD' 또는 'YYYYMMDD'를 Date(00:00)로 변환. 실패 시 null
function parseDateOnly(dateStr: string): Date | null {
  if (!dateStr) return null
  const s = dateStr.replace(/-/g, '')
  if (s.length !== 8) return null
  const y = parseInt(s.slice(0, 4))
  const m = parseInt(s.slice(4, 6))
  const d = parseInt(s.slice(6, 8))
  const date = new Date(y, m - 1, d)
  if (isNaN(date.getTime())) return null
  return date
}

// 오늘 자정 기준 target까지 남은 일수. 음수면 이미 지남.
function daysUntil(target: string): number | null {
  const t = parseDateOnly(target)
  if (!t) return null
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((t.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
}

// D-day 라벨: 미래는 'D-N일', 오늘은 'D-DAY', 과거는 '마감'
function formatDday(target: string): string {
  const d = daysUntil(target)
  if (d === null) return ''
  if (d > 0) return `D-${d}일`
  if (d === 0) return 'D-DAY'
  return '마감'
}

// 특별공급 접수일 결정.
// — 청약홈 공식 필드(SPSPLY_RCEPT_BGNDE)가 있을 때만 반환.
// — 없으면 빈 문자열 (LH 공공분양처럼 특공 자체가 없는 단지)
// 이전엔 RCEPT_BGNDE로 폴백했는데, 이러면 1순위 날짜가 특공일로 둔갑하는 문제가 있어 제거함.
function deriveSpsplyDate(item: { rceptBgnde: string; spsplyRceptBgnde?: string }): string {
  return item.spsplyRceptBgnde || ''
}

// 1순위 접수일 결정.
// 1) 서버가 GNRL_RNK1_*_RCPTDE를 줬으면 그대로 사용 (청약홈 공식 필드)
// 2) 없고 특공일이 있으면 특공일 + 1영업일(주말 건너뜀)로 폴백
//    한국 청약 관례: 특공이 금요일이면 1순위는 다음 월요일
// 3) 특공일도 없으면 rceptBgnde 그대로 (LH 공공분양처럼 특공 자체가 없는 단지)
function deriveRank1Date(item: {
  rceptBgnde: string
  spsplyRceptBgnde?: string
  rank1RceptBgnde?: string
}): string {
  if (item.rank1RceptBgnde) return item.rank1RceptBgnde
  // 특공일이 있을 때만 +1영업일 추정. 없으면 rceptBgnde 그대로 사용.
  if (!item.spsplyRceptBgnde) return item.rceptBgnde || ''
  const base = parseDateOnly(item.spsplyRceptBgnde)
  if (!base) return item.rceptBgnde || ''
  const next = new Date(base.getTime() + 24 * 60 * 60 * 1000)
  while (next.getDay() === 0 || next.getDay() === 6) {
    next.setDate(next.getDate() + 1)
  }
  const y = next.getFullYear()
  const m = String(next.getMonth() + 1).padStart(2, '0')
  const d = String(next.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatPrice(price: string): string {
  if (!price) return ''
  const num = parseInt(price)
  if (isNaN(num)) return price
  if (num >= 10000) return `${(num / 10000).toFixed(1)}억`
  return `${num.toLocaleString()}만원`
}

function extractAddressWithNumber(addr: string): string {
  // 번지가 있는 정확한 주소만 반환. 번지 없으면 빈 문자열.
  if (!addr) return ''
  // 괄호 이하 제거
  let s = addr.replace(/\(.*?\)/g, '').trim()
  // "일대", "일원", "외 N필지" 제거
  s = s.replace(/\s*일\s*[대원].*$/g, '').trim()
  s = s.replace(/\s*외\s*\d+\s*필지.*$/g, '').trim()
  // 동/읍/면/가/로/길 뒤에 번지(숫자 또는 숫자-숫자)가 있어야만 매치
  const m = s.match(/^(.+?(?:동|읍|면|리|가|로|길)\s*\d+(?:-\d+)?)/)
  if (m) return m[1].trim()
  return ''  // 번지 없으면 빈 문자열
}

function getMapSearchQuery(address: string, name: string): string {
  // 1순위: 번지가 있는 정확한 주소
  const withNumber = extractAddressWithNumber(address)
  if (withNumber) return withNumber
  // 2순위: 단지명
  return name
}

function formatMoveIn(ym: string): string {
  if (!ym || ym.length < 6) return '-'
  return `${ym.substring(0, 4)}년 ${parseInt(ym.substring(4, 6))}월`
}

function formatHouseType(typeStr: string): string {
  return typeStr.trim().replace(/^0*(\d+)\.?\d*([A-Za-z]*)$/, (_, _num, suffix) => {
    return Math.floor(parseFloat(typeStr.trim())) + suffix.toUpperCase()
  })
}

// 주택형 정렬 기준: 평형 숫자(정수) 오름차순 → 같은 숫자면 알파벳(A,B,C…) 오름차순
// 원본이 "051.9878D" / "051.5400C" / "051.9200B" 처럼 소수점이 달라도
// 문자열 비교가 아닌 (정수평형, 접미사) 기준으로 정렬 → 51B, 51C, 51D 순서 보장
function byHouseType(a: { type: string }, b: { type: string }): number {
  const na = Math.floor(parseFloat(a.type)) || 0
  const nb = Math.floor(parseFloat(b.type)) || 0
  if (na !== nb) return na - nb
  const sa = (a.type.match(/[A-Za-z]+$/)?.[0] || '').toUpperCase()
  const sb = (b.type.match(/[A-Za-z]+$/)?.[0] || '').toUpperCase()
  return sa.localeCompare(sb)
}

function formatRate(rate: string): { label: string; isDeficit: boolean } {
  if (!rate) return { label: '-', isDeficit: false }
  const isDeficit = rate.includes('△')
  if (rate === '-') return { label: '-', isDeficit: false }
  return {
    label: isDeficit ? `미달 ${rate}` : `${rate} : 1`,
    isDeficit,
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

// 최근 1개월 기간 (지난달 + 이번달 = 약 30~60일치)
// 데이터 부담을 줄여 첫 화면 로딩을 가볍게 만들기 위함 (이전: 최근 1년 = recent1y)
// 예: 오늘이 2026-05-01이면 from=2026-04, to=2026-05
function getRecent1MonthRange(baseDate = new Date()) {
  const year = baseDate.getFullYear()
  const month = baseDate.getMonth() + 1

  // 지난달 계산 (1월이면 작년 12월)
  const fromYear = month === 1 ? year - 1 : year
  const fromMonth = month === 1 ? 12 : month - 1

  return {
    from: `${fromYear}-${pad2(fromMonth)}`,
    to: `${year}-${pad2(month)}`,
    key: 'recent1m',
  }
}

function getYearRange(year: number) {
  return {
    from: `${year}-01`,
    to: `${year}-12`,
    key: String(year),
  }
}

function getFixedYearButtons() {
  // 최신 연도부터 표시 (2026 → 2021)
  // [1개월] [2026년] [2025년] [2024년] [2023년] [2022년] [2021년] 순으로 보여줌
  return [2026, 2025, 2024, 2023, 2022, 2021]
}

function formatYm(ym: string) {
  if (!ym) return '-'
  const [y, m] = ym.split('-')
  if (!y || !m) return ym
  return `${y}년 ${m}월`
}

// 순위별 공급 합계 계산 시,
// 같은 주택형이 해당지역/기타지역으로 나뉘어 있어도 공급은 1번만 합산
function getUniqueSupplyByRank(rows: HouseTypeRate[]) {
  const supplyMap = new Map<string, number>()

  rows.forEach((h) => {
    const typeKey = formatHouseType(h.type)
    const supply = parseInt(h.suply || '0', 10)

    if (!supplyMap.has(typeKey)) {
      supplyMap.set(typeKey, supply)
    }
  })

  return Array.from(supplyMap.values()).reduce((sum, value) => sum + value, 0)
}

// ===================== 청약공고 카드 =====================
function ApartmentCard({ item }: { item: ApartmentItem }) {
  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 card-hover flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded">{item.type}</span>
          <span className={`status-badge ${STATUS_STYLE[item.status]}`}>
            <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${STATUS_DOT[item.status]}`} />
            {item.status}
          </span>
        </div>
        <span className="text-xs text-gray-400">공고일: {formatDate(item.pblancDe)}</span>
      </div>

      <div>
        <h3 className="font-bold text-gray-900 text-base leading-snug">{item.name}</h3>
        <p className="text-xs text-gray-500 mt-1 flex items-center gap-1">
          <span className="text-red-400">📍</span>{item.address}
        </p>
        {item.constructor && (
          <p className="text-xs text-gray-400 mt-0.5 flex items-center gap-1">
            <span>🏗</span> {item.constructor}
          </p>
        )}
      </div>

      {item.houseTypes && (
        <div className="flex flex-wrap gap-1">
          {item.houseTypes.split(',').map((t, i) => (
            <span key={i} className="text-xs bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full font-medium">
              {formatHouseType(t)}㎡
            </span>
          ))}
        </div>
      )}

      <div className="border-t border-gray-50 pt-3 space-y-1.5">
        <div className="flex justify-between text-sm">
          <span className="text-gray-500">공급규모</span>
          <span className="font-semibold text-gray-800">{parseInt(item.totalUnits).toLocaleString()}세대</span>
        </div>
        {(item.minPrice || item.maxPrice) && (
          <div className="flex justify-between text-sm">
            <span className="text-gray-500">분양가</span>
            <span className="font-semibold text-orange-600">
              {item.minPrice && item.maxPrice
                ? `${formatPrice(item.minPrice)} ~ ${formatPrice(item.maxPrice)}`
                : formatPrice(item.minPrice || item.maxPrice)}
            </span>
          </div>
        )}
        {item.typeDetails && item.typeDetails.length > 0 && (
          <div className="bg-gray-50 rounded-lg px-3 py-2 mt-1">
            <p className="text-xs text-gray-500 mb-1.5">📐 주택형별 (청약홈 최고가 기준)</p>
            <div className="space-y-1">
              {[...item.typeDetails].sort(byHouseType).map((d, i) => (
                <div key={i} className="flex items-center justify-between gap-1 text-xs">
                  <span className="font-semibold text-blue-600 shrink-0">{d.typeLabel}㎡</span>
                  <span className="text-gray-600 shrink-0">{d.pyeong.toFixed(2)}평형</span>
                  <span className="text-orange-600 font-semibold shrink-0">
                    최고가 {formatPrice(String(d.topAmount))}
                  </span>
                  {d.pyeongPrice > 0 && (
                    <span className="text-gray-500 shrink-0">
                      ({d.pyeongPrice.toLocaleString()}만/평)
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {(() => {
          const spsplyDate = deriveSpsplyDate(item)
          const rank1Date = deriveRank1Date(item)
          const spsplyDday = formatDday(spsplyDate)
          const rank1Dday = formatDday(rank1Date)

          // D-day 배지 색상: D-DAY=빨강, 미래=파랑, 마감=회색
          const ddayClass = (label: string) => {
            if (!label) return ''
            if (label === 'D-DAY') return 'bg-red-100 text-red-600'
            if (label === '마감') return 'bg-gray-100 text-gray-500'
            return 'bg-blue-100 text-blue-700'
          }

          return (
            <>
              {spsplyDate && (
                <div className="flex justify-between items-center text-sm">
                  <span className="text-gray-500">특별공급 접수</span>
                  <span className="flex items-center gap-1.5">
                    <span className="font-semibold text-blue-600">{formatDate(spsplyDate)}</span>
                    {spsplyDday && (
                      <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${ddayClass(spsplyDday)}`}>
                        {spsplyDday}
                      </span>
                    )}
                  </span>
                </div>
              )}
              <div className="flex justify-between items-center text-sm">
                <span className="text-gray-500">1순위 접수</span>
                <span className="flex items-center gap-1.5">
                  <span className="font-semibold text-blue-600">{formatDate(rank1Date)}</span>
                  {rank1Dday && (
                    <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${ddayClass(rank1Dday)}`}>
                      {rank1Dday}
                    </span>
                  )}
                </span>
              </div>
            </>
          )
        })()}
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

      <div className="grid grid-cols-3 gap-2 pt-1">
        <a
          href={`https://map.naver.com/p/search/${encodeURIComponent(getMapSearchQuery(item.address, item.name))}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm"
          title={`네이버 지도 - ${getMapSearchQuery(item.address, item.name)}`}
        >
          <img
            src="/naver-map-logo.png"
            alt="네이버 지도"
            className="w-5 h-5 object-contain"
          />
          <span className="text-xs font-semibold text-gray-700">네이버지도</span>
        </a>

        <a
          href={item.pdfUrl || 'https://www.applyhome.co.kr'}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm"
          title="모집공고"
        >
          <img
            src="/applyhome-logo.png"
            alt="모집공고"
            className="w-5 h-5 object-contain"
          />
          <span className="text-xs font-semibold text-gray-700">모집공고</span>
        </a>

        <a
          href={item.hompageUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center text-xs font-semibold bg-gray-900 text-white rounded-xl py-2 hover:bg-gray-700 transition-colors"
        >
          공식홈페이지
        </a>
      </div>
    </div>
  )
}

// ===================== 경쟁률 카드 =====================
function CompetitionCard({ item, specialSupply }: { item: CompetitionItem; specialSupply: SpecialSupplyItem | null }) {

  // 1순위 전체 평균 경쟁률 = 총 1순위 신청건수 / 총 1순위 공급세대수
  // 공급세대수는 주택형별로 1개만 카운트 (해당/기타가 중복되므로)
  const rank1Items = item.houseTypes.filter((h) => h.rank === '1')
  const rank1TotalReqCnt = rank1Items.reduce(
    (sum, h) => sum + parseInt(h.reqCnt || '0', 10),
    0
  )
  // 주택형별 공급세대수 (중복 제거)
  const suplyByType: Record<string, number> = {}
  rank1Items.forEach((h) => {
    const key = h.type.trim()
    if (!(key in suplyByType)) {
      suplyByType[key] = parseInt(h.suply || '0', 10)
    }
  })
  const rank1TotalSuply = Object.values(suplyByType).reduce((sum, n) => sum + n, 0)
  const avgRate = rank1TotalSuply > 0
    ? Math.round((rank1TotalReqCnt / rank1TotalSuply) * 100) / 100
    : 0

  const rank1Rows = item.houseTypes.filter((h) => h.rank === '1')
  const rank1TotalReq = rank1Rows.reduce((sum, h) => sum + parseInt(h.reqCnt || '0', 10), 0)
  const rank1LocalReq = rank1Rows
    .filter((h) => h.reside === '해당지역')
    .reduce((sum, h) => sum + parseInt(h.reqCnt || '0', 10), 0)
  const rank1EtcReq = rank1Rows
    .filter((h) => h.reside !== '해당지역')
    .reduce((sum, h) => sum + parseInt(h.reqCnt || '0', 10), 0)
  const rank1Supply = getUniqueSupplyByRank(rank1Rows)

  const rank2Rows = item.houseTypes.filter((h) => h.rank === '2')
  const rank2TotalReq = rank2Rows.reduce((sum, h) => sum + parseInt(h.reqCnt || '0', 10), 0)
  const rank2LocalReq = rank2Rows
    .filter((h) => h.reside === '해당지역')
    .reduce((sum, h) => sum + parseInt(h.reqCnt || '0', 10), 0)
  const rank2EtcReq = rank2Rows
    .filter((h) => h.reside !== '해당지역')
    .reduce((sum, h) => sum + parseInt(h.reqCnt || '0', 10), 0)
  const rank2Supply = getUniqueSupplyByRank(rank2Rows)

  // ===== 특공 합계 (special-supply API 사용 - [금주 접수현황]과 100% 동일 로직) =====
  // 일반 6분류: 해당+기타경기+기타지역 합산
  // 기관추천/이전기관: 결정 건수만 합산 (미결 제외)
  let specialTotalReq = 0
  let specialTotalSupply = 0

  if (specialSupply && specialSupply.houseTypes.length > 0) {
    specialSupply.houseTypes.forEach((ht) => {
      ht.categories.forEach((cat) => {
        specialTotalSupply += cat.suply
        if (cat.areaData) {
          // 일반 6분류 (다자녀/신혼부부/생애최초/노부모/신생아/청년)
          specialTotalReq += cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
        } else if (cat.instData) {
          // 기관추천/이전기관 - 결정 + 예비대상자(=미결) 모두 유효 접수
          // 청약홈도 동일 방식으로 합산함
          specialTotalReq += cat.instData.결정 + cat.instData.미결
        }
      })
    })
  }

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 card-hover flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded">APT</span>
        {(item.rceptBgnde || item.rceptEndde) && (
          <span className="text-xs text-gray-400">
            {formatDate(item.rceptBgnde)} ~ {formatDate(item.rceptEndde)}
          </span>
        )}
      </div>

      <div>
        <h3 className="font-bold text-gray-900 text-base leading-snug">{item.houseName}</h3>
        {item.totalSupply != null && item.totalSupply > 0 && (
          <p className="text-[11px] text-gray-400 mt-1">
            총 공급 {item.totalSupply.toLocaleString()}세대
          </p>
        )}
      </div>

      <div className="bg-gray-50 rounded-xl p-3 text-sm text-gray-700 space-y-1.5 leading-relaxed">
        {/* 특공이 없는 단지(공급 0)는 줄 자체를 숨김 */}
        {specialTotalSupply > 0 && (
          <div>
            특공 (공급 {specialTotalSupply.toLocaleString()}){' '}
            <span className="font-bold text-blue-600">{specialTotalReq.toLocaleString()}건</span>
            <span className="ml-1">접수</span>
          </div>
        )}

        <div>
          1순위 (공급 {rank1Supply.toLocaleString()}){' '}
          <span className="font-bold text-red-500">{rank1TotalReq.toLocaleString()}건</span>
          <span className="ml-1">접수</span>
        </div>

        <div className="text-gray-500 text-xs">
          -해당: {rank1LocalReq.toLocaleString()}건 / 기타: {rank1EtcReq.toLocaleString()}건
        </div>

        <div>
          2순위 {' '}
          <span className="font-bold text-purple-600">{rank2TotalReq.toLocaleString()}건</span>
          <span className="ml-1">접수</span>
        </div>

        <div className="text-gray-500 text-xs">
          -해당: {rank2LocalReq.toLocaleString()}건 / 기타: {rank2EtcReq.toLocaleString()}건
        </div>
      </div>

      <p className="text-xs text-gray-400 mt-0.5 flex items-center gap-1">
        <span className="text-red-400">📍</span>
        {item.region}
      </p>

      {rank1TotalSuply > 0 && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-gray-500">1순위 평균경쟁률</span>
          <span
            className={`text-sm font-bold px-2 py-0.5 rounded-full ${
              avgRate >= 10
                ? 'bg-red-100 text-red-600'
                : avgRate >= 1
                  ? 'bg-orange-100 text-orange-600'
                  : avgRate > 0
                    ? 'bg-yellow-100 text-yellow-700'
                    : 'bg-gray-100 text-gray-500'
            }`}
          >
            {avgRate.toFixed(2)} : 1
          </span>
          {avgRate < 1 && avgRate > 0 && (
            <span className="text-xs text-gray-400">(미달)</span>
          )}
          {avgRate === 0 && (
            <span className="text-xs text-gray-400">(미달)</span>
          )}
        </div>
      )}


      {/* 하단 버튼: 네이버지도 + 청약홈 상세 */}
      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-100">
        <a
          href={`https://map.naver.com/p/search/${encodeURIComponent(item.houseName)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm"
          title={`네이버 지도 - ${item.houseName}`}
        >
          <img src="/naver-map-logo.png" alt="네이버 지도" className="w-5 h-5 object-contain" />
          <span className="text-xs font-semibold text-gray-700">네이버지도</span>
        </a>
        <a
          href={`https://www.applyhome.co.kr/ai/aia/selectAPTLttotPblancDetail.do?houseManageNo=${item.pblancNo}&pblancNo=${item.pblancNo}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 bg-white border border-gray-200 rounded-xl py-2 hover:bg-gray-50 transition-colors shadow-sm"
          title="청약홈 상세정보 (분양가, 공고문 확인)"
        >
          <img src="/applyhome-logo.png" alt="청약홈" className="w-5 h-5 object-contain" />
          <span className="text-xs font-semibold text-gray-700">청약홈 상세</span>
        </a>
      </div>

    </div>
  )
}

// ===================== 스켈레톤 =====================
// ===================== 금주 접수현황 헬퍼 =====================
function getThisWeekRange(): { start: Date; end: Date } {
  const now = new Date()
  const day = now.getDay()
  const diffToMonday = day === 0 ? -6 : 1 - day
  const monday = new Date(now)
  monday.setDate(now.getDate() + diffToMonday)
  monday.setHours(0, 0, 0, 0)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  sunday.setHours(23, 59, 59, 999)
  return { start: monday, end: sunday }
}

function isThisWeekRecept(rceptBgnde: string, rceptEndde: string): boolean {
  if (!rceptBgnde || !rceptEndde) return false
  const { start, end } = getThisWeekRange()
  const startDate = new Date(rceptBgnde)
  const endDate = new Date(rceptEndde)
  return startDate <= end && endDate >= start
}

// 🔧 (2026-04-30) LIVE 기능 비활성화 - 30초 인터벌이 응답 누적으로 페이지를 느리게 만드는 문제 해결
// 영향: (1) 30초 자동 새로고침 중지 (2) 탭 진입 시 강제 fresh 호출 중지 (3) "LIVE - 결과 발표 중" 배지 숨김
// 청약홈 폴백은 정상 동작 유지 (이건 isLiveTime과 무관하게 카드별로 독립 호출됨)
// 필요 시 아래 return false를 원래 로직으로 되돌리면 LIVE 기능 복구
function isLiveTime(): boolean {
  return false
  // 원래 로직 (참고용 - 평일 19:30~21:00):
  // const now = new Date()
  // const day = now.getDay()
  // if (day === 0 || day === 6) return false
  // const totalMin = now.getHours() * 60 + now.getMinutes()
  // return totalMin >= 19 * 60 + 30 && totalMin <= 21 * 60
}

// 🏛️ (2026-04-30) LH/SH 등 공공기관 청약 사이트로 연결되는 단지 식별
// - hompageUrl이 공공기관 청약 사이트면 청약홈 1순위 경쟁률 미공개 가능성 큼
// - 폴백 호출 자체를 안 하고 "사업주체 미제공" 표시
// - 단, 시행자가 민간인 공공분양은 청약홈에 데이터 있을 수도 있음
//   → 이 케이스는 URL 필터 외에 값 필터(totalAll > 0)로 별도 처리
function isPublicHousing(hompageUrl: string | undefined | null): boolean {
  const url = (hompageUrl || '').toLowerCase()
  if (!url) return false
  return (
    url.includes('apply.lh.or.kr') ||  // LH 청약센터
    url.includes('apply.sh.co.kr') ||  // SH 청약센터
    url.includes('i-sh.co.kr') ||      // 인천도시공사
    url.includes('gico.or.kr') ||      // 경기주택도시공사
    url.includes('mgcorp.co.kr')       // 대구도시공사
  )
}

// ===== 접수현황 탭 기간 필터 =====
type PeriodKey = 'thisweek' | '3m' | '2026' | '2025' | '2024' | '2023' | '2022' | '2021'

const PERIOD_BUTTONS: Array<{ key: PeriodKey; label: string }> = [
  { key: 'thisweek', label: '이번 주' },
  { key: '3m', label: '최근 3개월' },
  { key: '2026', label: '2026년' },
  { key: '2025', label: '2025년' },
  { key: '2024', label: '2024년' },
  { key: '2023', label: '2023년' },
  { key: '2022', label: '2022년' },
  { key: '2021', label: '2021년' },
]

function getPeriodRange(key: string): { start: Date; end: Date; label: string } {
  const now = new Date()

  if (key === 'thisweek') {
    const day = now.getDay()
    const diffToMonday = day === 0 ? -6 : 1 - day
    const monday = new Date(now)
    monday.setDate(now.getDate() + diffToMonday)
    monday.setHours(0, 0, 0, 0)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    sunday.setHours(23, 59, 59, 999)
    return { start: monday, end: sunday, label: '이번 주' }
  }

  if (key === '3m') {
    const start = new Date(now)
    start.setMonth(start.getMonth() - 3)
    start.setHours(0, 0, 0, 0)
    return { start, end: now, label: '최근 3개월' }
  }

  // 연도별 (2021~2026)
  const year = parseInt(key, 10)
  if (!isNaN(year) && year >= 2000) {
    const start = new Date(year, 0, 1, 0, 0, 0, 0)
    const end = new Date(year, 11, 31, 23, 59, 59, 999)
    return { start, end, label: `${year}년` }
  }

  // 기본값: 이번 주
  return getPeriodRange('thisweek')
}

function isInPeriod(rceptBgnde: string, rceptEndde: string, periodKey: string): boolean {
  if (!rceptBgnde && !rceptEndde) return false
  const { start, end } = getPeriodRange(periodKey)
  // 접수기간이 선택 범위와 겹치면 포함 (시작일 기준 매칭)
  const rs = rceptBgnde ? new Date(rceptBgnde) : null
  const re = rceptEndde ? new Date(rceptEndde) : rs
  if (!rs && !re) return false
  const startDate = rs || re!
  const endDate = re || rs!
  return startDate <= end && endDate >= start
}

// 기간 키 → fetchCompetition용 YYYY-MM 범위로 변환
// 1순위 경쟁률 API는 yearMonthFrom/yearMonthTo 파라미터를 받음
function getPeriodYmRange(periodKey: string): { from: string; to: string } {
  const { start, end } = getPeriodRange(periodKey)
  const fromY = start.getFullYear()
  const fromM = start.getMonth() + 1
  const toY = end.getFullYear()
  const toM = end.getMonth() + 1
  return {
    from: `${fromY}-${pad2(fromM)}`,
    to: `${toY}-${pad2(toM)}`,
  }
}

// 청약홈 특공 폴백 응답을 공공 API와 같은 SpecialSupplyItem 형식으로 변환
// — 이렇게 통일하면 ThisWeekCard 렌더 코드를 한 줄도 안 바꿔도 됨
function convertApplyhomeSpsplyToItem(
  notice: { id: string; name: string; region?: string; rceptBgnde: string; rceptEndde: string },
  data: ApplyhomeSpsplyData
): SpecialSupplyItem {
  const houseTypes: SpecialSupplyHouseType[] = data.houseTypes.map((ht) => {
    const categories: SpecialSupplyCategory[] = []
    for (const g of ht.general) {
      categories.push({
        name: g.name,
        suply: g.suply,
        areaData: { 해당: g.local, 기타경기: g.ggOther, 기타지역: g.etc },
      })
    }
    for (const i of ht.inst) {
      categories.push({
        name: i.name,
        suply: i.suply,
        instData: { 결정: i.decided, 미결: i.pending },
      })
    }
    return {
      type: ht.type,
      typeLabel: ht.typeLabel,
      spsplyHshldco: ht.spsplyHshldco,
      categories,
    }
  })
  return {
    pblancNo: notice.id,
    houseName: notice.name,
    region: notice.region || '',
    rceptBgnde: notice.rceptBgnde,
    rceptEndde: notice.rceptEndde,
    subscrptResultNm: data.subscrptResultNm || '청약홈 직접 조회',
    houseTypes,
  }
}

// ===================== 금주 접수현황 카드 =====================
function ThisWeekCard({
  notice,
  specialSupply,
  competition,
  reportMark,
  onToggleReport,
}: {
  notice: ApartmentItem
  specialSupply: SpecialSupplyItem | null
  competition: CompetitionItem | null
  reportMark?: ReportMark          // 보고서 구성 체크 상태 (세부/비교)
  onToggleReport?: (kind: ReportKind, notice: ApartmentItem) => void
}) {
  // === 청약홈 직접 조회 폴백 (공공 API에 1순위 데이터 없을 때만 자동 호출) ===
  const [applyhomeData, setApplyhomeData] = useState<ApplyhomeCompetitionData | null>(null)
  const [applyhomeLoading, setApplyhomeLoading] = useState(false)

  // === 청약홈 직접 조회 폴백 (특별공급) — 1순위 폴백과 동일 패턴 ===
  const [applyhomeSpsplyData, setApplyhomeSpsplyData] = useState<ApplyhomeSpsplyData | null>(null)
  const [applyhomeSpsplyLoading, setApplyhomeSpsplyLoading] = useState(false)

  // === 발표 시간대(19:20~20:45 KST) 자동 재조회 ===
  // 청약홈이 7:30 전후로 결과를 올리면 사용자가 새로고침하지 않아도 20초마다 다시 가져온다.
  // pollTick이 바뀌면 아래 두 폴백 useEffect가 다시 실행된다 (데이터가 이미 있으면 조건에서 걸러짐).
  const [pollTick, setPollTick] = useState(0)
  const [autoPolling, setAutoPolling] = useState(false)
  useEffect(() => {
    const tick = () => {
      const inWin = isAnnounceWindow()
      setAutoPolling(inWin)
      if (inWin) setPollTick((t) => t + 1)
    }
    const id = setInterval(tick, 20_000)
    setAutoPolling(isAnnounceWindow())
    return () => clearInterval(id)
  }, [])

  // 공공 API와 청약홈 폴백 중 "유효한 쪽"을 effective로 통일하여 렌더에 사용.
  // 우선순위: 공공 API > 청약홈 폴백 (공공 API에 데이터 차면 그쪽이 정답)
  const publicHasSpsply = !!(specialSupply && specialSupply.houseTypes.length > 0)
  const fallbackHasSpsply = !!(
    applyhomeSpsplyData &&
    applyhomeSpsplyData.ok &&
    applyhomeSpsplyData.houseTypes.length > 0
  )
  const effectiveSpecialSupply: SpecialSupplyItem | null = publicHasSpsply
    ? specialSupply
    : fallbackHasSpsply
      ? convertApplyhomeSpsplyToItem(
          {
            id: notice.id,
            name: notice.name,
            region: notice.region,
            rceptBgnde: notice.rceptBgnde,
            rceptEndde: notice.rceptEndde,
          },
          applyhomeSpsplyData!
        )
      : null
  const hasSpsplyData = !!(effectiveSpecialSupply && effectiveSpecialSupply.houseTypes.length > 0)
  const spsplyResultName = effectiveSpecialSupply?.subscrptResultNm || ''
  // 폴백 출처 표기용 (공공 API가 비어 있고 폴백이 채운 경우만 true)
  const isSpsplyFromApplyhome = !publicHasSpsply && fallbackHasSpsply

  // 캡처용 숨겨진 영역 ref
  const captureSpsplyRef = useRef<HTMLDivElement>(null)
  const captureRank1Ref = useRef<HTMLDivElement>(null)
  const [capturing, setCapturing] = useState<'spsply' | 'rank1' | null>(null)
  const [downloadingExcel, setDownloadingExcel] = useState(false)

  // 캡처 → 공유(Web Share API 우선) 또는 다운로드 fallback
  const downloadCapture = async (type: 'spsply' | 'rank1') => {
    const ref = type === 'spsply' ? captureSpsplyRef : captureRank1Ref
    if (!ref.current) return

    setCapturing(type)
    try {
      // html2canvas 동적 import (코드 분할 - 초기 로딩 영향 없음)
      const html2canvasModule = await import('html2canvas')
      const html2canvas = html2canvasModule.default

      // 캡처 대상 요소의 실제 크기 측정 (상단 잘림 방지)
      const target = ref.current
      const rect = target.getBoundingClientRect()
      const canvas = await html2canvas(target, {
        backgroundColor: '#ffffff',
        scale: 2, // 2배 해상도로 깔끔하게
        useCORS: true,
        logging: false,
        width: rect.width,
        height: rect.height,
        windowWidth: 800, // 캡처 영역(760px)보다 약간 크게 - 좌우 여유
        scrollX: 0,
        scrollY: 0,
      })

      // PNG Blob 생성
      const blob: Blob | null = await new Promise((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/png')
      })
      if (!blob) {
        throw new Error('이미지 변환 실패')
      }

      // 파일명 구성
      const today = new Date()
      const yyyy = today.getFullYear()
      const mm = String(today.getMonth() + 1).padStart(2, '0')
      const dd = String(today.getDate()).padStart(2, '0')
      const dateStr = `${yyyy}-${mm}-${dd}`
      const cleanName = (notice.name || '단지').replace(/[\\/:*?"<>|]/g, '_')
      const typeLabel = type === 'spsply' ? '특공' : '1순위'
      const filename = `${cleanName}_${typeLabel}_${dateStr}.png`

      // 1) Web Share API 시도 — 파일 공유 가능 시 OS 공유 시트 호출
      const file = new File([blob], filename, { type: 'image/png' })
      const shareData: ShareData = {
        files: [file],
        title: `${notice.name} ${typeLabel} 접수결과`,
        text: `${notice.name} - ${typeLabel} 청약접수 현황`,
      }

      // navigator.canShare가 있고 파일 공유가 가능하면 시도
      if (
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare(shareData)
      ) {
        try {
          await navigator.share(shareData)
          // 공유 성공 또는 사용자가 취소한 경우도 여기에 도달 (에러 안 던짐)
          return
        } catch (shareErr: unknown) {
          // 사용자가 명시적으로 취소(AbortError)면 조용히 종료
          if (shareErr instanceof Error && shareErr.name === 'AbortError') {
            return
          }
          // 그 외의 에러 (권한 거부 등)는 다운로드로 fallback
          console.warn('공유 실패, 다운로드로 전환:', shareErr)
        }
      }

      // 2) Fallback — 일반 다운로드 (브라우저 다운로드 폴더에 저장됨)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('캡처 실패:', e)
      alert('이미지 생성에 실패했습니다. 잠시 후 다시 시도해주세요.')
    } finally {
      setCapturing(null)
    }
  }

  // 1순위 데이터 가공: 주택형별로 해당지역/기타지역 신청건수 집계 + 경쟁률 계산
  const rank1ByType = (() => {
    if (!competition) return [] as Array<{
      type: string
      typeLabel: string
      suply: number
      local: number
      ggOther: number
      etc: number
      total: number
      rate: number
    }>
    const rank1 = competition.houseTypes.filter((h) => h.rank === '1')
    if (rank1.length === 0) return []

    const map = new Map<string, {
      type: string
      typeLabel: string
      suply: number
      local: number
      ggOther: number
      etc: number
    }>()

    rank1.forEach((h) => {
      const key = (h.type || '').trim()
      if (!key) return
      const typeLabel = key.replace(/^0*(\d+)\.?\d*([A-Za-z]*)$/, () => {
        const n = parseFloat(key)
        const suffix = key.match(/[A-Za-z]+$/)?.[0] || ''
        return Math.floor(n) + suffix.toUpperCase()
      })
      const reqCnt = parseInt(h.reqCnt || '0', 10)
      const suply = parseInt(h.suply || '0', 10)
      const isLocal = h.reside === '해당지역'

      if (!map.has(key)) {
        map.set(key, { type: key, typeLabel, suply, local: 0, ggOther: 0, etc: 0 })
      }
      const entry = map.get(key)!
      // 공급세대는 주택형당 1번만 (해당/기타로 행이 분리되므로 더 큰 값 유지)
      if (suply > entry.suply) entry.suply = suply
      if (isLocal) entry.local += reqCnt
      else {
        entry.etc += reqCnt
        if ((h.reside || '').includes('기타경기')) entry.ggOther += reqCnt
      }
    })

    return Array.from(map.values())
      .sort(byHouseType)
      .map((e) => {
        const total = e.local + e.etc
        const rate = e.suply > 0 ? Math.round((total / e.suply) * 100) / 100 : 0
        return { ...e, total, rate }
      })
  })()

  const hasRank1Data = rank1ByType.length > 0

  // 2순위 데이터 가공 (공공 API 기반): 1순위와 동일한 구조, 단 hasData 플래그로 1순위 마감 여부 표시
  // — 변수명에 "Public" 접미사 = 공공 API 원본. 폴백 머지 후 최종값은 아래 rank2ByType에 들어감.
  const rank2ByTypePublic = (() => {
    if (!competition || !hasRank1Data) return [] as Array<{
      type: string
      typeLabel: string
      hasData: boolean
      local: number
      ggOther: number
      etc: number
      total: number
      rate: number
      suply: number  // 1순위 공급세대 (참고용)
    }>
    const rank2 = competition.houseTypes.filter((h) => h.rank === '2')

    // 주택형별 2순위 집계
    const map = new Map<string, { local: number; ggOther: number; etc: number }>()
    rank2.forEach((h) => {
      const key = (h.type || '').trim()
      if (!key) return
      const reqCnt = parseInt(h.reqCnt || '0', 10)
      const isLocal = h.reside === '해당지역'
      if (!map.has(key)) map.set(key, { local: 0, ggOther: 0, etc: 0 })
      const e = map.get(key)!
      if (isLocal) e.local += reqCnt
      else {
        e.etc += reqCnt
        if ((h.reside || '').includes('기타경기')) e.ggOther += reqCnt
      }
    })

    // 1순위 주택형 순서를 따라가며 2순위 행 생성 (없으면 hasData=false)
    return rank1ByType.map((r1) => {
      const r2 = map.get(r1.type)
      if (r2 && (r2.local > 0 || r2.etc > 0)) {
        const total = r2.local + r2.etc
        const rate = r1.suply > 0 ? Math.round((total / r1.suply) * 100) / 100 : 0
        return {
          type: r1.type,
          typeLabel: r1.typeLabel,
          hasData: true,
          local: r2.local,
          ggOther: r2.ggOther,
          etc: r2.etc,
          total,
          rate,
          suply: r1.suply,
        }
      }
      return {
        type: r1.type,
        typeLabel: r1.typeLabel,
        hasData: false,
        local: 0,
        ggOther: 0,
        etc: 0,
        total: 0,
        rate: 0,
        suply: r1.suply,
      }
    })
  })()

  // 공공 API에서 2순위 데이터가 비어있으면 청약홈 폴백 데이터로 대체.
  // 발표 직후엔 청약홈만 갱신되고 공공 API는 시차로 비어있는 케이스 대응.
  // (1순위는 공공 API에 있는데 2순위만 비어있는 상황도 포함)
  const rank2ByType = (() => {
    const publicHasRank2 = rank2ByTypePublic.some((r) => r.hasData)
    if (publicHasRank2) return rank2ByTypePublic

    const fallback = applyhomeData?.ok ? (applyhomeData.rank2ByType || []) : []
    if (fallback.length === 0) return rank2ByTypePublic

    // 1순위 주택형 순서대로, 폴백에서 매칭되는 2순위 머지
    return rank1ByType.map((r1) => {
      const f = fallback.find((x) => x.type.trim() === r1.type.trim())
      if (f && f.hasData) {
        const total = f.total ?? (f.local + f.etc)
        const rate = r1.suply > 0 ? Math.round((total / r1.suply) * 100) / 100 : 0
        return {
          type: r1.type,
          typeLabel: r1.typeLabel,
          hasData: true,
          local: f.local || 0,
          ggOther: f.ggOther || 0,
          etc: f.etc || 0,
          total,
          rate,
          suply: r1.suply,
        }
      }
      return {
        type: r1.type,
        typeLabel: r1.typeLabel,
        hasData: false,
        local: 0,
        ggOther: 0,
        etc: 0,
        total: 0,
        rate: 0,
        suply: r1.suply,
      }
    })
  })()

  // 2순위 출처가 청약홈 폴백인지 판정 (라벨 표시용).
  //   - 공공 API에 2순위 행이 있었으면 false (공공 API가 정답)
  //   - 공공 API는 비어있고 폴백에서 hasData=true 가 채워졌으면 true
  const isRank2FromApplyhome = (() => {
    const publicHasRank2 = rank2ByTypePublic.some((r) => r.hasData)
    if (publicHasRank2) return false
    return rank2ByType.some((r) => r.hasData)
  })()

  // 1+2순위 총계 (분모는 1순위 공급세대 — 청약홈 방식)
  const combinedByType = rank1ByType.map((r1) => {
    const r2 = rank2ByType.find((x) => x.type === r1.type)
    const r2Total = r2?.hasData ? r2.total : 0
    const totalReq = r1.total + r2Total
    return {
      type: r1.type,
      typeLabel: r1.typeLabel,
      suply: r1.suply,
      totalReq,
      combinedRate: r1.suply > 0 ? Math.round((totalReq / r1.suply) * 100) / 100 : 0,
    }
  })

  // 1순위 합계 행
  const rank1TotalSuply = rank1ByType.reduce((s, r) => s + r.suply, 0)
  const rank1TotalLocal = rank1ByType.reduce((s, r) => s + r.local, 0)
  const rank1TotalEtc = rank1ByType.reduce((s, r) => s + r.etc, 0)
  const rank1GrandTotal = rank1TotalLocal + rank1TotalEtc
  const rank1AvgRate = rank1TotalSuply > 0
    ? Math.round((rank1GrandTotal / rank1TotalSuply) * 100) / 100
    : 0

  // 2순위 합계 행
  const rank2TotalLocal = rank2ByType.filter((r) => r.hasData).reduce((s, r) => s + r.local, 0)
  const rank2TotalEtc = rank2ByType.filter((r) => r.hasData).reduce((s, r) => s + r.etc, 0)
  const rank2GrandTotal = rank2TotalLocal + rank2TotalEtc
  const rank2AvgRate = rank1TotalSuply > 0
    ? Math.round((rank2GrandTotal / rank1TotalSuply) * 100) / 100
    : 0
  const hasRank2Data = rank2ByType.some((r) => r.hasData)

  // === 기타경기 분리 표시 (청약홈과 동일: 해당지역 / 기타경기 / 기타지역) ===
  // etc(기타)에는 기타경기가 이미 포함되어 있으므로, 열을 분리할 때는 기타지역 = etc - ggOther.
  // 경기 단지(또는 기타경기 접수가 1건이라도 있는 경우)에만 열을 표시한다.
  const rank1TotalGg = rank1ByType.reduce((s, r) => s + (r.ggOther || 0), 0)
  const rank2TotalGg = rank2ByType.filter((r) => r.hasData).reduce((s, r) => s + (r.ggOther || 0), 0)
  const applyhomeTotalGg = (applyhomeData?.rank1ByType || []).reduce((s, r) => s + (r.ggOther || 0), 0)
  const applyhomeRank2TotalGg = (applyhomeData?.rank2ByType || []).filter((r) => r.hasData).reduce((s, r) => s + (r.ggOther || 0), 0)
  const showGg = (notice.region || '').includes('경기')
    || rank1TotalGg > 0 || rank2TotalGg > 0 || applyhomeTotalGg > 0 || applyhomeRank2TotalGg > 0
  const etcOnlyOf = (r: { etc: number; ggOther?: number }) => showGg ? r.etc - (r.ggOther || 0) : r.etc
  const etcOnlyTotal = (etc: number, gg: number) => showGg ? etc - gg : etc

  // 1+2순위 컬럼/행 표시 여부 — 화면 표기 전용 플래그.
  // 청약홈과 동일하게: "2순위 접수일 도래" + "실제 2순위 접수 발생(hasRank2Data)"
  // 두 조건을 모두 만족할 때만 1+2순위로 표기한다.
  //   - 전 타입 1순위 마감(2순위 0건) → hasRank2Data=false → '1순위 청약접수 현황'으로 표기
  //   - 2순위 접수일이 됐어도 아직 0건이면 1순위로 표기, 1건이라도 들어오면 즉시 1+2순위 전환
  const _today = new Date()
  _today.setHours(0, 0, 0, 0)
  const _rank2Date = parseDateOnly(notice.rank2RceptBgnde || '')
  const _rank2DateArrived = _rank2Date
    ? _today.getTime() >= _rank2Date.getTime()
    : false
  const isRank2StartedToday = _rank2DateArrived && hasRank2Data

  // 1+2순위 총계
  const combinedGrandTotal = rank1GrandTotal + rank2GrandTotal
  const combinedAvgRate = rank1TotalSuply > 0
    ? Math.round((combinedGrandTotal / rank1TotalSuply) * 100) / 100
    : 0

  // 폴백 응답이 "의미 있는" 데이터인지 판단:
  //   - ok 응답
  //   - rank1ByType 배열에 항목이 있고
  //   - totalAll(접수 합계) > 0
  // 값이 모두 0이면 LH 단지나 데이터 미공개 단지이므로 표를 그리지 않음
  // (정의 위치를 effective 변수 앞으로 이동 — effective 계산에 필요)
  const hasApplyhomeData = applyhomeData?.ok
    && applyhomeData.rank1ByType.length > 0
    && applyhomeData.totalAll > 0

  // === 청약홈 1순위 폴백 데이터를 공공 API와 동일한 형태로 정규화 ===
  // 공공 API(rank1ByType)가 비어있고 청약홈 직접 조회만 성공한 경우,
  // 그 데이터로 캡처/엑셀에서 동일하게 사용할 수 있도록 통합 변수(effective*)를 만든다.
  // 우선순위: 공공 API → 청약홈 폴백
  const useApplyhomeFallback = !hasRank1Data && !!hasApplyhomeData && !!applyhomeData
  // 폴백 사용 시 정규화된 데이터 (applyhomeData → rank1ByType 형식)
  const fallbackRank1ByType = (() => {
    if (!useApplyhomeFallback || !applyhomeData) return [] as typeof rank1ByType
    return applyhomeData.rank1ByType.map((r) => ({
      type: r.type,
      typeLabel: r.typeLabel,
      suply: r.suply,
      local: r.local,
      ggOther: r.ggOther || 0,
      etc: r.etc,
      total: r.total,
      rate: r.rate,
    })).sort(byHouseType)
  })()
  const fallbackRank2ByType = (() => {
    if (!useApplyhomeFallback || !applyhomeData) return [] as typeof rank2ByType
    // 1순위 주택형 순서를 기준으로 매칭 (공공 API와 동일한 구조 유지)
    return fallbackRank1ByType.map((r1) => {
      const r2 = applyhomeData.rank2ByType?.find((x) => x.type === r1.type)
      if (r2 && r2.hasData) {
        return {
          type: r1.type,
          typeLabel: r1.typeLabel,
          hasData: true,
          local: r2.local,
          ggOther: r2.ggOther || 0,
          etc: r2.etc,
          total: r2.total,
          rate: r2.rate,
          suply: r1.suply,
        }
      }
      return {
        type: r1.type,
        typeLabel: r1.typeLabel,
        hasData: false,
        local: 0,
        ggOther: 0,
        etc: 0,
        total: 0,
        rate: 0,
        suply: r1.suply,
      }
    })
  })()
  const fallbackCombinedByType = (() => {
    if (!useApplyhomeFallback || !applyhomeData) return [] as typeof combinedByType
    return fallbackRank1ByType.map((r1) => {
      const r2 = fallbackRank2ByType.find((x) => x.type === r1.type)
      const r2Total = r2?.hasData ? r2.total : 0
      const totalReq = r1.total + r2Total
      return {
        type: r1.type,
        typeLabel: r1.typeLabel,
        suply: r1.suply,
        totalReq,
        combinedRate: r1.suply > 0 ? Math.round((totalReq / r1.suply) * 100) / 100 : 0,
      }
    })
  })()

  // === 통합 effective 변수 (캡처/엑셀이 공통으로 사용) ===
  // 공공 API가 있으면 그것을, 없으면 청약홈 폴백을 사용. 둘 다 없으면 빈 배열.
  const effectiveRank1ByType = hasRank1Data ? rank1ByType : fallbackRank1ByType
  const effectiveRank2ByType = hasRank1Data ? rank2ByType : fallbackRank2ByType
  const effectiveCombinedByType = hasRank1Data ? combinedByType : fallbackCombinedByType
  const effectiveHasRank1 = hasRank1Data || useApplyhomeFallback
  const effectiveHasRank2 = hasRank1Data
    ? hasRank2Data
    : (useApplyhomeFallback && !!applyhomeData?.hasRank2)

  // 합계 (effective 기준)
  const effectiveRank1TotalSuply = hasRank1Data
    ? rank1TotalSuply
    : (applyhomeData?.totalSuply ?? 0)
  const effectiveRank1TotalLocal = hasRank1Data
    ? rank1TotalLocal
    : (applyhomeData?.totalLocal ?? 0)
  const effectiveRank1TotalEtc = hasRank1Data
    ? rank1TotalEtc
    : (applyhomeData?.totalEtc ?? 0)
  const effectiveRank2TotalLocal = hasRank1Data
    ? rank2TotalLocal
    : (applyhomeData?.rank2TotalLocal ?? 0)
  const effectiveRank2TotalEtc = hasRank1Data
    ? rank2TotalEtc
    : (applyhomeData?.rank2TotalEtc ?? 0)
  const effectiveRank1TotalGg = hasRank1Data ? rank1TotalGg : applyhomeTotalGg
  const effectiveRank2TotalGg = hasRank1Data ? rank2TotalGg : applyhomeRank2TotalGg
  const effectiveRank1GrandTotal = effectiveRank1TotalLocal + effectiveRank1TotalEtc
  const effectiveRank2GrandTotal = effectiveRank2TotalLocal + effectiveRank2TotalEtc
  const effectiveCombinedGrandTotal = effectiveRank1GrandTotal + effectiveRank2GrandTotal
  const effectiveRank1AvgRate = effectiveRank1TotalSuply > 0
    ? Math.round((effectiveRank1GrandTotal / effectiveRank1TotalSuply) * 100) / 100
    : 0
  const effectiveCombinedAvgRate = effectiveRank1TotalSuply > 0
    ? Math.round((effectiveCombinedGrandTotal / effectiveRank1TotalSuply) * 100) / 100
    : 0

  // === 보고서 엑셀 다운로드 ===
  // 청약접수결과 보고서 양식의 .xlsx를 서버에서 생성해 받음
  // 활성화 조건: 특공 또는 1순위 중 하나라도 데이터 있으면 OK (둘 다 비어있을 때만 비활성)
  const downloadReportExcel = async () => {
    if (!hasSpsplyData && !effectiveHasRank1) {
      alert('특별공급/1순위 데이터가 아직 없어 보고서를 생성할 수 없습니다.')
      return
    }

    setDownloadingExcel(true)
    try {
      // 페이로드 구성 — 주택형별 행 데이터
      //   주택형 목록은 1순위 + 특공의 합집합으로 만든다.
      //   - 특공만 발표된 시점: rank1ByType 비어있어도 특공 주택형들이 행으로 나감 (1순위/2순위 컬럼은 0=대시)
      //   - 1순위 발표 후: 1순위 행 기준 + 특공 매칭
      //   - 두 데이터에 모두 등장하는 주택형은 한 번만 행으로 출력
      // 특공 배정/청약은 effectiveSpecialSupply에서 주택형별 매칭
      //   → 공공 API 데이터가 없으면 청약홈 폴백 데이터를 사용 (1순위와 동일 패턴)
      // 1순위/2순위는 effectiveRank1ByType/effectiveRank2ByType 사용 (공공 API ↔ 청약홈 폴백 통합)
      // 공고문상 공급세대수(announcedSuply)는 notice.typeDetails의 suplyHshldco

      // 주택형 합집합 만들기 (정렬 안정화 위해 typeDetails 순서 우선 → 1순위 → 특공)
      const typeKeys: string[] = []
      const seen = new Set<string>()
      const addType = (t: string) => {
        const k = t.trim()
        if (!k || seen.has(k)) return
        seen.add(k)
        typeKeys.push(k)
      }
      // typeDetails(공고문상 주택형)이 있으면 표시 순서 기준
      if (notice.typeDetails && notice.typeDetails.length > 0) {
        notice.typeDetails.forEach((td) => addType(td.type))
      }
      // 1순위 발표분 합치기 (공공 API + 청약홈 폴백 통합)
      effectiveRank1ByType.forEach((r1) => addType(r1.type))
      // 특공 데이터에만 있는 주택형도 합치기
      if (effectiveSpecialSupply) {
        effectiveSpecialSupply.houseTypes.forEach((ht) => addType(ht.type))
      }

      const rows = typeKeys.map((typeKey) => {
        // 1순위 매칭 (effective — 공공 API 우선, 없으면 청약홈 폴백)
        const r1 = effectiveRank1ByType.find((x) => x.type.trim() === typeKey)
        // 특공 매칭
        let spsplyAssigned = 0
        let spsplyApplied = 0
        let typeLabel = r1?.typeLabel || ''
        if (effectiveSpecialSupply && effectiveSpecialSupply.houseTypes.length > 0) {
          const ht = effectiveSpecialSupply.houseTypes.find((h) => h.type.trim() === typeKey)
          if (ht) {
            spsplyAssigned = ht.spsplyHshldco
            if (!typeLabel) typeLabel = ht.typeLabel
            // 카테고리별 접수 건수 합산
            //   - 일반 6분류: 해당 + 기타경기 + 기타지역
            //   - 기관추천/이전기관: 결정 + 예비대상자(미결) — 청약홈과 동일
            for (const cat of ht.categories) {
              if (cat.areaData) {
                spsplyApplied += cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
              } else if (cat.instData) {
                spsplyApplied += cat.instData.결정 + cat.instData.미결
              }
            }
          }
        }

        // 공고문상 공급세대수 매칭 (typeDetails의 suplyHshldco — 특공+1순위 합계)
        let announcedSuply = 0
        if (notice.typeDetails && notice.typeDetails.length > 0) {
          const td = notice.typeDetails.find((d) => d.type.trim() === typeKey)
          if (td) {
            announcedSuply = td.suplyHshldco
            if (!typeLabel) typeLabel = td.typeLabel
          }
        }

        // typeLabel 폴백 (공고문/특공/1순위 어디에도 없으면 raw 코드에서 직접 만듦)
        if (!typeLabel) {
          const m = typeKey.match(/^0*(\d+)\.?\d*([A-Za-z]*)$/)
          typeLabel = m ? `${parseInt(m[1], 10)}${(m[2] || '').toUpperCase()}` : typeKey
        }

        // 2순위 접수 건수 (effective)
        const r2 = effectiveRank2ByType.find((x) => x.type.trim() === typeKey)
        const rank2Applied = r2?.hasData ? r2.total : 0

        return {
          type: typeKey,
          typeLabel,
          announcedSuply,  // 공고문상 총 공급세대 (서버에서 0이면 spsplyAssigned+suply로 폴백)
          suply: r1?.suply || 0,  // 1순위 모집세대 (1순위 데이터 없으면 0)
          spsplyAssigned,
          spsplyApplied,
          rank1Applied: r1?.total || 0,
          rank2Applied,
        }
      }).sort(byHouseType)

      // 보고서 작성일 (오늘)
      const today = new Date()
      const yyyy = today.getFullYear()
      const mm = String(today.getMonth() + 1).padStart(2, '0')
      const dd = String(today.getDate()).padStart(2, '0')
      const reportDate = `${yyyy}-${mm}-${dd}`

      const payload = {
        houseName: notice.name,
        reportDate,
        rows,
      }

      // POST 요청 → .xlsx 바이너리 응답
      const res = await fetch('/api/report-excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        throw new Error(`서버 응답 실패: ${res.status}`)
      }

      // Content-Disposition에서 파일명 파싱 (UTF-8 인코딩 처리)
      let filename = `${notice.name.replace(/[\\/:*?"<>|]/g, '_')}_청약접수결과_${yyyy}${mm}${dd}.xlsx`
      const cd = res.headers.get('Content-Disposition')
      if (cd) {
        const match = cd.match(/filename\*=UTF-8''([^;]+)/)
        if (match) {
          try {
            filename = decodeURIComponent(match[1])
          } catch {
            // 파싱 실패 시 기본 파일명 사용
          }
        }
      }

      // Blob → 다운로드
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('엑셀 다운로드 실패:', e)
      alert('엑셀 생성에 실패했습니다. 잠시 후 다시 시도해주세요.')
    } finally {
      setDownloadingExcel(false)
    }
  }

  // === 청약홈 직접 조회 자동 폴백 ===
  // 호출 조건 (둘 중 하나라도 해당하면 폴백 호출):
  //   A) 공공 API에 1순위 데이터 없음 (hasRank1Data=false)
  //      + 1순위 접수일이 시작됐음 (사이트엔 데이터 있을 가능성)
  //   B) 1순위 데이터는 있지만 2순위 시작일이 도래했고 공공 API에 2순위 데이터가 없음
  //      → 발표 직후 청약홈은 갱신됐지만 공공 API는 시차로 비어있는 케이스
  //
  //   공통: notice.id가 유효한 공고번호 형식 + LH/SH 등 공공기관 청약 단지 제외
  //   캐시: 서버 측 5분 (Vercel revalidate=300)
  useEffect(() => {
    if (isPublicHousing(notice.hompageUrl)) return // LH/SH 단지는 청약홈에 1순위 미공개 가능성

    const pblancNo = String(notice.id || '').trim()
    if (!/^\d{6,12}$/.test(pblancNo)) return

    const today = new Date()
    today.setHours(0, 0, 0, 0)

    // 케이스 A: 1순위 데이터 자체가 비어있음
    const caseA = !hasRank1Data
    // 케이스 B: 1순위는 있지만 2순위 시작인데 2순위 데이터가 비어있음
    const rank2StartStr = notice.rank2RceptBgnde || ''
    const rank2Date = parseDateOnly(rank2StartStr)
    const rank2Started = rank2Date ? today.getTime() >= rank2Date.getTime() : false
    const caseB = hasRank1Data && rank2Started && !hasRank2Data

    if (!caseA && !caseB) return

    // 자동 재조회(pollTick) 중 이미 청약홈 데이터가 들어왔으면 다시 두드리지 않음
    //   - 1순위 데이터 있음 + (2순위 미도래 또는 2순위 데이터도 있음) → 완료
    if (pollTick > 0 && applyhomeData?.ok && applyhomeData.totalAll > 0) {
      if (!rank2Started || applyhomeData.hasRank2) return
    }

    // 시작일 도래 가드:
    //   케이스 A는 1순위 시작일 기준, 케이스 B는 이미 2순위 시작이 확인됨
    if (caseA) {
      const rank1Date = parseDateOnly(deriveRank1Date(notice))
      if (rank1Date && today.getTime() < rank1Date.getTime()) return
    }

    let cancelled = false
    const fetchApplyhome = async () => {
      setApplyhomeLoading(true)
      try {
        const res = await fetch(`/api/applyhome-competition?pblancNo=${pblancNo}&t=${pollTick}`, { cache: 'no-store' })
        const data: ApplyhomeCompetitionData = await res.json()
        if (!cancelled) {
          setApplyhomeData(data)
          setApplyhomeLoading(false)
        }
      } catch (e) {
        if (!cancelled) {
          setApplyhomeData({
            ok: false,
            pblancNo,
            source: 'applyhome',
            fetchedAt: new Date().toISOString(),
            rank1ByType: [],
            totalSuply: 0,
            totalLocal: 0,
            totalEtc: 0,
            totalAll: 0,
            error: String(e),
          })
          setApplyhomeLoading(false)
        }
      }
    }
    fetchApplyhome()
    return () => {
      cancelled = true
      // cleanup 시 로딩 상태 강제 해제 (재실행 시 새 fetch가 막히는 것 방지)
      setApplyhomeLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRank1Data, hasRank2Data, notice.id, notice.rank2RceptBgnde, pollTick])

  // === 청약홈 직접 조회 자동 폴백 (특별공급) ===
  // 조건: 공공 API에 특공 데이터 없음(publicHasSpsply=false)
  //   + 특공 접수일이 도래했음 (= 청약홈엔 발표 후 데이터 있음)
  //   + notice.id가 유효한 공고번호 형식
  //   + LH/SH 등 공공기관 청약 단지는 폴백 호출 안 함
  // 캐시: 서버 측 5분 (route.ts revalidate=300)
  useEffect(() => {
    if (publicHasSpsply) return // 공공 API에 데이터 있으면 폴백 불필요
    if (isPublicHousing(notice.hompageUrl)) return
    // 자동 재조회 중 이미 특공 데이터가 들어왔으면 다시 두드리지 않음
    if (pollTick > 0 && applyhomeSpsplyData?.ok && applyhomeSpsplyData.houseTypes.length > 0) return

    const pblancNo = String(notice.id || '').trim()
    if (!/^\d{6,12}$/.test(pblancNo)) return

    // 특공 접수일 도래 여부 확인 (특공 시작 전이면 청약홈도 비어있음)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const spsplyDate = parseDateOnly(deriveSpsplyDate(notice))
    if (spsplyDate && today.getTime() < spsplyDate.getTime()) return

    let cancelled = false
    const fetchApplyhomeSpsply = async () => {
      setApplyhomeSpsplyLoading(true)
      try {
        // houseNm은 빈 값이어도 응답 오지만, 청약홈이 거부할 가능성 대비해 같이 전송
        const params = new URLSearchParams()
        params.set('pblancNo', pblancNo)
        if (notice.name) params.set('houseNm', notice.name)
        if (pollTick > 0) params.set('t', String(pollTick))
        const res = await fetch(`/api/spsply-scrape?${params.toString()}`, { cache: 'no-store' })
        const data: ApplyhomeSpsplyData = await res.json()
        if (!cancelled) {
          setApplyhomeSpsplyData(data)
          setApplyhomeSpsplyLoading(false)
        }
      } catch (e) {
        if (!cancelled) {
          setApplyhomeSpsplyData({
            ok: false,
            pblancNo,
            source: 'applyhome-spsply',
            fetchedAt: new Date().toISOString(),
            subscrptResultNm: '',
            houseTypes: [],
            totalSuply: 0,
            totalApplied: 0,
            error: String(e),
          })
          setApplyhomeSpsplyLoading(false)
        }
      }
    }
    fetchApplyhomeSpsply()
    return () => {
      cancelled = true
      setApplyhomeSpsplyLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [publicHasSpsply, notice.id, pollTick])

  // hasApplyhomeData 정의는 effective 변수 계산을 위해 위쪽(합계 행 직후)으로 이동됨

  // 단지 자체가 공공기관 청약(LH/SH 등) 사이트로 연결되는지
  const isPublicHousingNotice = isPublicHousing(notice.hompageUrl)

  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 card-hover">
      {/* 상단 영역 - 단지 정보(위) + 상태 박스·표(아래) 세로 배치 */}
      <div className="flex flex-col gap-4 mb-4">
        {/* 위: 단지 기본정보 */}
        <div className="flex flex-col gap-2">
      {/* 헤더: 왼쪽 유형·상태 / 오른쪽 위 [세부][비교] */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-xs font-bold bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded">APT</span>
          <span className={`status-badge ${STATUS_STYLE[notice.status]}`}>
            <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1 ${STATUS_DOT[notice.status]}`} />
            {notice.status}
          </span>
        </div>
        {onToggleReport && (
          <span className="inline-flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => onToggleReport('detail', notice)}
              title="보고서 세부조회에 추가/제거"
              className={`text-[11px] font-bold px-2 py-0.5 rounded border transition-colors ${reportMark === 'detail' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-500 border-gray-300 hover:border-blue-400'}`}
            >
              {reportMark === 'detail' ? '✓ ' : ''}세부
            </button>
            <button
              type="button"
              onClick={() => onToggleReport('compare', notice)}
              title="보고서 비교조회에 추가/제거"
              className={`text-[11px] font-bold px-2 py-0.5 rounded border transition-colors ${reportMark === 'compare' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-gray-500 border-gray-300 hover:border-emerald-400'}`}
            >
              {reportMark === 'compare' ? '✓ ' : ''}비교
            </button>
          </span>
        )}
      </div>

      {/* 특공/1순위 일정: 단지명 바로 위 한 줄 */}
      {/* 특공일이 없는 단지(LH 공공분양 등)는 1순위만 표시 */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {(() => {
          const spsplyDateStr = deriveSpsplyDate(notice)
          const rank1DateStr = deriveRank1Date(notice)
          return (
            <>
              {spsplyDateStr && (
                <>
                  <span className="font-bold text-emerald-600">특공</span>
                  <span className="font-semibold text-gray-700 tabular-nums">
                    {formatShortDate(spsplyDateStr)}
                  </span>
                  <span className="text-gray-300">,</span>
                </>
              )}
              <span className="font-bold text-rose-600">1순위</span>
              <span className="font-semibold text-gray-700 tabular-nums">
                {formatShortDate(rank1DateStr)}
              </span>
            </>
          )
        })()}
      </div>

      {/* 단지명 */}
      <div>
        <h3 className="font-bold text-gray-900 text-base leading-snug">{notice.name}</h3>
        <p className="text-xs text-gray-500 mt-1 flex items-center gap-1">
          <span className="text-red-400">📍</span>{notice.region}
        </p>
      </div>
        </div>{/* 단지 기본정보 끝 */}

        {/* 아래: 상태 박스 + 특별공급 표 + 1·2순위 표 */}
        <div className="flex flex-col gap-3">

      {/* 상태 박스 */}
      <div>
        {!hasSpsplyData && (() => {
          // 접수 마감일이 지났는데 데이터가 없는 경우 = 데이터 미제공 (과거 단지)
          // 마감 전 = 발표 대기 중
          const today = new Date()
          today.setHours(0, 0, 0, 0)
          const endDate = notice.rceptEndde ? new Date(notice.rceptEndde) : null
          const isPast = endDate && endDate < today

          if (isPast) {
            // LH/SH 등 공공기관 청약 단지: "사업주체 미제공"으로 통일
            if (isPublicHousingNotice) {
              return (
                <div className="bg-gray-50 rounded-xl p-3 text-center">
                  <p className="text-sm font-semibold text-gray-700">사업주체 미제공</p>
                  <p className="text-xs text-gray-500 mt-1">청약홈에 결과 미공개</p>
                </div>
              )
            }
            // 일반 단지: 청약홈 API 보존 범위 벗어남 가능성 안내
            return (
              <div className="bg-gray-50 rounded-xl p-3 text-center">
                <p className="text-sm font-semibold text-gray-600">ℹ️ 특별공급 데이터 미제공</p>
                <p className="text-xs text-gray-500 mt-1">청약홈 API 보존 범위를 벗어난 단지일 수 있습니다</p>
              </div>
            )
          }
          return (
            <div className={isPublicHousingNotice ? "bg-gray-50 rounded-xl p-3 text-center" : "bg-blue-50 rounded-xl p-3 text-center"}>
              {isPublicHousingNotice ? (
                <>
                  <p className="text-sm font-semibold text-gray-700">사업주체 미제공</p>
                  <p className="text-xs text-gray-500 mt-1">청약홈에 결과 미공개</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-blue-700">⏳ 데이터 대기 중</p>
                  <p className="text-xs text-blue-600 mt-1">접수 후 결과 동기화</p>
                  {notice.przwnerPresnatnDe && (
                    <p className="text-xs text-gray-500 mt-2">
                      예정 발표일: {formatDate(notice.przwnerPresnatnDe)} (저녁 7:30)
                    </p>
                  )}
                </>
              )}
            </div>
          )
        })()}
        {hasSpsplyData && (
          <div className="bg-emerald-50 rounded-xl p-3">
            <div className="text-center">
              <p className="text-sm font-semibold text-emerald-700">✅ 특별공급 접수 결과</p>
              <p className="text-xs text-emerald-600 mt-1">{spsplyResultName || '데이터 수신됨'}</p>
            </div>
            {/* 보고용 스샷 버튼 - LH/SH 등 공공기관 청약 단지는 숨김 (특공/1순위 미공개) */}
            {!isPublicHousingNotice && (
              <>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <button
                    onClick={() => downloadCapture('spsply')}
                    disabled={capturing !== null || downloadingExcel}
                    className="flex items-center justify-center gap-1 bg-white border border-emerald-200 text-emerald-700 rounded-lg py-2 text-xs font-semibold hover:bg-emerald-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {capturing === 'spsply' ? '⏳ 생성 중...' : '📷 특공 스샷'}
                  </button>
                  <button
                    onClick={() => downloadCapture('rank1')}
                    disabled={capturing !== null || downloadingExcel || !effectiveHasRank1}
                    className="flex items-center justify-center gap-1 bg-white border border-rose-200 text-rose-700 rounded-lg py-2 text-xs font-semibold hover:bg-rose-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title={!effectiveHasRank1 ? '1순위 데이터 없음' : ''}
                  >
                    {capturing === 'rank1' ? '⏳ 생성 중...' : '📷 1·2순위 스샷'}
                  </button>
                  <button
                    onClick={() => downloadReportExcel()}
                    disabled={capturing !== null || downloadingExcel || (!hasSpsplyData && !effectiveHasRank1)}
                    className="flex items-center justify-center gap-1 bg-white border border-blue-200 text-blue-700 rounded-lg py-2 text-xs font-semibold hover:bg-blue-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    title={(!hasSpsplyData && !effectiveHasRank1) ? '특공/1순위 데이터 없음' : '보고서 양식 엑셀 다운로드'}
                  >
                    {downloadingExcel ? '⏳ 생성 중...' : '📊 보고서 엑셀'}
                  </button>
                </div>
                <p className="text-[10px] text-gray-500 text-center mt-2">
                  💡 스샷은 카톡 공유용 / 엑셀은 보고서 양식 다운로드
                </p>
              </>
            )}
          </div>
        )}
      </div>

      {/* 특별공급 신청현황 - 가로 풀폭 표 */}
      {hasSpsplyData && effectiveSpecialSupply && (
        <div>
          <p className="text-xs font-semibold text-blue-600 mb-2">
            🎯 특별공급 청약접수 현황 (청약홈 동일)
            {isSpsplyFromApplyhome && (
              <span className="ml-2 text-[10px] text-emerald-600 font-medium">청약홈 직접 조회</span>
            )}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[10px] sm:text-[11px] border-collapse">
              <thead>
                <tr className="bg-blue-50 text-gray-700">
                  <th className="border border-blue-100 px-1.5 py-1.5 font-semibold" rowSpan={2}>주택형</th>
                  <th className="border border-blue-100 px-1.5 py-1.5 font-semibold" rowSpan={2}>공급<br/>세대</th>
                  <th className="border border-blue-100 px-1.5 py-1.5 font-semibold" rowSpan={2}>구분</th>
                  <th className="border border-blue-100 px-1.5 py-1.5 font-semibold" colSpan={8}>특별공급 구분</th>
                  <th className="border border-blue-100 px-1.5 py-1.5 font-semibold sticky right-0 bg-blue-50 shadow-[-4px_0_4px_-2px_rgba(0,0,0,0.08)]" rowSpan={2}>총<br/>접수</th>
                </tr>
                <tr className="bg-blue-50 text-gray-600">
                  <th className="border border-blue-100 px-1 py-1 font-medium">다자녀</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">신혼<br/>부부</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">생애<br/>최초</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">노부모</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">신생아</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">청년</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">기관<br/>추천</th>
                  <th className="border border-blue-100 px-1 py-1 font-medium">이전<br/>기관</th>
                </tr>
              </thead>
              <tbody>
                {[...effectiveSpecialSupply.houseTypes].sort(byHouseType).flatMap((ht) => {
                  // 카테고리별 데이터를 8개 컬럼으로 매핑
                  const order = ['다자녀', '신혼부부', '생애최초', '노부모', '신생아', '청년', '기관추천', '이전기관']
                  const findCat = (name: string) => ht.categories.find(c => c.name === name)
                  // 배정세대수 행
                  const assignedRow = order.map(name => {
                    const cat = findCat(name)
                    return cat ? cat.suply : 0
                  })
                  // 접수건수 행
                  const receivedRow = order.map(name => {
                    const cat = findCat(name)
                    if (!cat) return 0
                    if (cat.areaData) {
                      return cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
                    }
                    if (cat.instData) {
                      // 기관추천/이전기관: 결정 + 예비대상자(미결) — 청약홈 동일
                      return cat.instData.결정 + cat.instData.미결
                    }
                    return 0
                  })
                  const totalReceived = receivedRow.reduce((s, n) => s + n, 0)

                  return [
                    <tr key={`${ht.type}-1`} className="hover:bg-gray-50">
                      <td className="border border-gray-200 px-1.5 py-1.5 text-center font-semibold text-blue-700" rowSpan={2}>
                          {ht.typeLabel}㎡
                        </td>
                        <td className="border border-gray-200 px-1.5 py-1.5 text-center text-gray-600" rowSpan={2}>
                          {ht.spsplyHshldco.toLocaleString()}
                        </td>
                        <td className="border border-gray-200 px-1 py-1 text-center text-gray-500 text-[9px]">배정</td>
                        {assignedRow.map((val, i) => (
                          <td key={i} className="border border-gray-200 px-0.5 py-1 text-center text-gray-600">{val ? val.toLocaleString() : '-'}</td>
                        ))}
                        <td className="border border-gray-200 px-1.5 py-1.5 text-center font-bold text-orange-600 sticky right-0 bg-white shadow-[-4px_0_4px_-2px_rgba(0,0,0,0.08)]" rowSpan={2}>
                          {totalReceived.toLocaleString()}
                        </td>
                      </tr>,
                    <tr key={`${ht.type}-2`} className="hover:bg-gray-50">
                      <td className="border border-gray-200 px-1 py-1 text-center text-gray-700 text-[9px] font-semibold bg-blue-50">접수</td>
                        {receivedRow.map((val, i) => (
                          <td key={i} className={`border border-gray-200 px-0.5 py-1 text-center font-semibold ${val > 0 ? 'text-blue-700' : 'text-gray-400'}`}>
                            {val ? val.toLocaleString() : '-'}
                          </td>
                        ))}
                      </tr>
                  ]
                })}
                {/* ===== 합계 행 (전체 주택형 카테고리별 접수건수 총합) ===== */}
                {(() => {
                  const order = ['다자녀', '신혼부부', '생애최초', '노부모', '신생아', '청년', '기관추천', '이전기관']
                  const totalSupply = effectiveSpecialSupply.houseTypes.reduce((sum, ht) => sum + ht.spsplyHshldco, 0)
                  const categoryTotals = order.map(name => {
                    return effectiveSpecialSupply.houseTypes.reduce((sum, ht) => {
                      const cat = ht.categories.find(c => c.name === name)
                      if (!cat) return sum
                      if (cat.areaData) {
                        return sum + cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
                      }
                      if (cat.instData) {
                        // 기관추천/이전기관: 결정 + 예비대상자(미결) — 청약홈 동일
                        return sum + cat.instData.결정 + cat.instData.미결
                      }
                      return sum
                    }, 0)
                  })
                  const grandTotal = categoryTotals.reduce((s, n) => s + n, 0)

                  return (
                    <tr className="bg-amber-50 border-t-2 border-amber-300">
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center font-bold text-amber-800">
                        합계
                      </td>
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center font-bold text-amber-800">
                        {totalSupply.toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1 py-1.5 text-center font-bold text-amber-800 text-[9px]">
                        접수
                      </td>
                      {categoryTotals.map((val, i) => (
                        <td
                          key={i}
                          className={`border border-amber-200 px-0.5 py-1.5 text-center font-bold ${val > 0 ? 'text-red-600' : 'text-gray-400'}`}
                        >
                          {val ? val.toLocaleString() : '-'}
                        </td>
                      ))}
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center bg-red-50 sticky right-0 shadow-[-4px_0_4px_-2px_rgba(0,0,0,0.12)]">
                        <div className="font-extrabold text-red-700 text-[12px] leading-tight">
                          {grandTotal.toLocaleString()}
                        </div>
                        {totalSupply > 0 && (
                          <div className="font-semibold text-red-500 text-[9px] leading-tight mt-0.5">
                            ({(Math.floor((grandTotal / totalSupply) * 100) / 100).toFixed(2)}:1)
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })()}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-gray-400 mt-1.5">
            ※ 접수 = 해당지역+기타경기+기타지역 합계 / 기관추천·이전기관: 결정수 기준
            <br />※ <span className="text-amber-700 font-semibold">합계 행</span>은 전체 주택형 카테고리별 접수건수의 총합입니다.
          </p>
        </div>
      )}

      {/* ===== 일반공급 1·2순위 청약접수 현황 ===== */}
      {/* isRank2StartedToday 가 false 면 1+2순위 컬럼과 2순위 행을 모두 숨김 */}
      {/* (2순위 0건 접수로 오해되는 것을 방지) */}
      {hasRank1Data && (
        <div className="mt-4">
          <p className="text-xs font-semibold text-rose-600 mb-2">
            {isRank2StartedToday ? '📊 일반공급 1·2순위 청약접수 현황' : '📊 일반공급 1순위 청약접수 현황'}
            {isRank2FromApplyhome && isRank2StartedToday && (
              <span className="ml-2 text-[10px] text-emerald-600 font-medium">2순위 청약홈 직접 조회</span>
            )}
            {!isRank2StartedToday && notice.rank2RceptBgnde && (
              <span className="ml-2 text-[10px] text-gray-500 font-medium">
                · 2순위 {formatShortDate(notice.rank2RceptBgnde)} 접수 예정
              </span>
            )}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[9px] sm:text-[10px] border-collapse">
              <thead>
                <tr className="bg-rose-50 text-gray-700">
                  <th className="border border-rose-100 px-1 py-1 font-semibold" rowSpan={isRank2StartedToday ? 2 : 1}>주택형</th>
                  <th className="border border-rose-100 px-1 py-1 font-semibold" rowSpan={isRank2StartedToday ? 2 : 1}>공급<br/>세대</th>
                  {isRank2StartedToday && (
                    <th className="border border-rose-100 px-1 py-1 font-semibold" rowSpan={2}>구분</th>
                  )}
                  <th className="border border-rose-100 px-1 py-1 font-semibold">해당<br/>지역</th>
                  {showGg && (<th className="border border-rose-100 px-1 py-1 font-semibold">기타<br/>경기</th>)}
                  <th className="border border-rose-100 px-1 py-1 font-semibold">기타<br/>지역</th>
                  <th className="border border-rose-100 px-1 py-1 font-semibold">소계</th>
                  <th className="border border-rose-100 px-1 py-1 font-semibold">평균경쟁률</th>
                  {isRank2StartedToday && (
                    <>
                      <th className="border border-rose-100 px-1 py-1 font-semibold bg-red-50" rowSpan={2}>일반공급<br/>총접수</th>
                      <th className="border border-rose-100 px-1 py-1 font-semibold bg-red-50" rowSpan={2}>전체<br/>경쟁률</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {rank1ByType.flatMap((r1) => {
                  const r2 = rank2ByType.find((x) => x.type === r1.type)
                  const combined = combinedByType.find((x) => x.type === r1.type)
                  const r2HasData = r2?.hasData ?? false
                  // 2순위 시작 전: 1순위 행만 출력 (rowSpan 없음, 1+2 컬럼 없음)
                  if (!isRank2StartedToday) {
                    return [
                      <tr key={`${r1.type}-r1`} className="hover:bg-gray-50">
                        <td className="border border-gray-200 px-1 py-1 text-center font-semibold text-rose-700">
                          {r1.typeLabel}
                        </td>
                        <td className="border border-gray-200 px-1 py-1 text-center text-gray-700">
                          {r1.suply.toLocaleString()}
                        </td>
                        <td className="border border-gray-200 px-1 py-0.5 text-center text-gray-700">
                          {r1.local.toLocaleString()}
                        </td>
                        {showGg && (<td className="border border-gray-200 px-1 py-0.5 text-center text-gray-700">
                          {(r1.ggOther || 0).toLocaleString()}
                        </td>)}
                        <td className="border border-gray-200 px-1 py-0.5 text-center text-gray-700">
                          {etcOnlyOf(r1).toLocaleString()}
                        </td>
                        <td className={`border border-gray-200 px-1 py-0.5 text-center font-bold ${r1.total > 0 ? 'text-red-600' : 'text-gray-400'}`}>
                          {r1.total.toLocaleString()}
                        </td>
                        <td className={`border border-gray-200 px-1 py-0.5 text-center font-semibold ${r1.rate >= 1 ? 'text-rose-700' : 'text-gray-500'}`}>
                          {r1.suply > 0
                            ? (r1.rate < 1
                                ? `미달(${r1.rate.toFixed(2)})`
                                : `${r1.rate.toFixed(2)} : 1`)
                            : '-'}
                        </td>
                      </tr>
                    ]
                  }
                  // 2순위 시작 후: 기존대로 1순위/2순위 두 행 출력
                  return [
                    /* 1순위 행 */
                    <tr key={`${r1.type}-r1`} className="hover:bg-gray-50">
                      <td className="border border-gray-200 px-1 py-1 text-center font-semibold text-rose-700" rowSpan={2}>
                        {r1.typeLabel}
                      </td>
                      <td className="border border-gray-200 px-1 py-1 text-center text-gray-700" rowSpan={2}>
                        {r1.suply.toLocaleString()}
                      </td>
                      <td className="border border-gray-200 px-1 py-0.5 text-center text-blue-700 text-[9px] font-semibold bg-blue-50">1순위</td>
                      <td className="border border-gray-200 px-1 py-0.5 text-center text-gray-700">
                        {r1.local.toLocaleString()}
                      </td>
                      {showGg && (<td className="border border-gray-200 px-1 py-0.5 text-center text-gray-700">
                        {(r1.ggOther || 0).toLocaleString()}
                      </td>)}
                      <td className="border border-gray-200 px-1 py-0.5 text-center text-gray-700">
                        {etcOnlyOf(r1).toLocaleString()}
                      </td>
                      <td className={`border border-gray-200 px-1 py-0.5 text-center font-bold ${r1.total > 0 ? 'text-red-600' : 'text-gray-400'}`}>
                        {r1.total.toLocaleString()}
                      </td>
                      <td className={`border border-gray-200 px-1 py-0.5 text-center font-semibold ${r1.rate >= 1 ? 'text-rose-700' : 'text-gray-500'}`}>
                        {r1.suply > 0
                          ? (r1.rate < 1
                              ? `미달(${r1.rate.toFixed(2)})`
                              : `${r1.rate.toFixed(2)} : 1`)
                          : '-'}
                      </td>
                      <td className={`border border-gray-200 px-1 py-1 text-center font-extrabold bg-red-50 ${combined && combined.totalReq > 0 ? 'text-red-700' : 'text-gray-400'}`} rowSpan={2}>
                        {combined ? combined.totalReq.toLocaleString() : '-'}
                      </td>
                      <td className={`border border-gray-200 px-1 py-1 text-center font-bold bg-red-50 ${combined && combined.combinedRate >= 1 ? 'text-red-700' : 'text-gray-500'}`} rowSpan={2}>
                        {combined && r1.suply > 0
                          ? (combined.combinedRate < 1
                              ? `미달(${combined.combinedRate.toFixed(2)})`
                              : `${combined.combinedRate.toFixed(2)} : 1`)
                          : '-'}
                      </td>
                    </tr>,
                    /* 2순위 행 (경쟁률은 표시하지 않음 — 항상 '-') */
                    <tr key={`${r1.type}-r2`} className="hover:bg-gray-50">
                      <td className="border border-gray-200 px-1 py-0.5 text-center text-orange-700 text-[9px] font-semibold bg-orange-50">2순위</td>
                      <td className={`border border-gray-200 px-1 py-0.5 text-center ${r2HasData ? 'text-gray-700' : 'text-gray-300'}`}>
                        {r2HasData ? r2!.local.toLocaleString() : '-'}
                      </td>
                      {showGg && (<td className={`border border-gray-200 px-1 py-0.5 text-center ${r2HasData ? 'text-gray-700' : 'text-gray-300'}`}>
                        {r2HasData ? (r2!.ggOther || 0).toLocaleString() : '-'}
                      </td>)}
                      <td className={`border border-gray-200 px-1 py-0.5 text-center ${r2HasData ? 'text-gray-700' : 'text-gray-300'}`}>
                        {r2HasData ? etcOnlyOf(r2!).toLocaleString() : '-'}
                      </td>
                      <td className={`border border-gray-200 px-1 py-0.5 text-center font-bold ${r2HasData && r2!.total > 0 ? 'text-orange-600' : 'text-gray-300'}`}>
                        {r2HasData ? r2!.total.toLocaleString() : '-'}
                      </td>
                      <td className="border border-gray-200 px-1 py-0.5 text-center text-gray-300">
                        -
                      </td>
                    </tr>
                  ]
                })}
                {/* === 합계 행 === */}
                {/* 2순위 시작 전: 1순위 합계만 단일 행 */}
                {!isRank2StartedToday && (
                  <tr className="bg-amber-50 border-t-2 border-amber-300">
                    <td className="border border-amber-200 px-1 py-1 text-center font-bold text-amber-800">합계</td>
                    <td className="border border-amber-200 px-1 py-1 text-center font-bold text-amber-800">
                      {rank1TotalSuply.toLocaleString()}
                    </td>
                    <td className="border border-amber-200 px-1 py-0.5 text-center font-bold text-amber-800">
                      {rank1TotalLocal.toLocaleString()}
                    </td>
                    {showGg && (<td className="border border-amber-200 px-1 py-0.5 text-center font-bold text-amber-800">
                      {rank1TotalGg.toLocaleString()}
                    </td>)}
                    <td className="border border-amber-200 px-1 py-0.5 text-center font-bold text-amber-800">
                      {etcOnlyTotal(rank1TotalEtc, rank1TotalGg).toLocaleString()}
                    </td>
                    <td className="border border-amber-200 px-1 py-0.5 text-center font-extrabold text-red-700">
                      {rank1GrandTotal.toLocaleString()}
                    </td>
                    <td className={`border border-amber-200 px-1 py-0.5 text-center font-bold ${rank1AvgRate >= 1 ? 'text-rose-700' : 'text-gray-500'}`}>
                      {rank1TotalSuply > 0
                        ? (rank1AvgRate < 1
                            ? `미달(${rank1AvgRate.toFixed(2)})`
                            : `${rank1AvgRate.toFixed(2)} : 1`)
                        : '-'}
                    </td>
                  </tr>
                )}
                {/* 2순위 시작 후: 기존대로 1순위/2순위 두 행 */}
                {isRank2StartedToday && (
                  <>
                    <tr className="bg-amber-50 border-t-2 border-amber-300">
                      <td className="border border-amber-200 px-1 py-1 text-center font-bold text-amber-800" rowSpan={2}>합계</td>
                      <td className="border border-amber-200 px-1 py-1 text-center font-bold text-amber-800" rowSpan={2}>
                        {rank1TotalSuply.toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1 py-0.5 text-center text-blue-700 text-[9px] font-semibold bg-blue-100">1순위</td>
                      <td className="border border-amber-200 px-1 py-0.5 text-center font-bold text-amber-800">
                        {rank1TotalLocal.toLocaleString()}
                      </td>
                      {showGg && (<td className="border border-amber-200 px-1 py-0.5 text-center font-bold text-amber-800">
                        {rank1TotalGg.toLocaleString()}
                      </td>)}
                      <td className="border border-amber-200 px-1 py-0.5 text-center font-bold text-amber-800">
                        {etcOnlyTotal(rank1TotalEtc, rank1TotalGg).toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1 py-0.5 text-center font-extrabold text-red-700">
                        {rank1GrandTotal.toLocaleString()}
                      </td>
                      <td className={`border border-amber-200 px-1 py-0.5 text-center font-bold ${rank1AvgRate >= 1 ? 'text-rose-700' : 'text-gray-500'}`}>
                        {rank1TotalSuply > 0
                          ? (rank1AvgRate < 1
                              ? `미달(${rank1AvgRate.toFixed(2)})`
                              : `${rank1AvgRate.toFixed(2)} : 1`)
                          : '-'}
                      </td>
                      <td className="border border-amber-200 px-1 py-1 text-center font-extrabold text-red-700 bg-red-100" rowSpan={2}>
                        {combinedGrandTotal.toLocaleString()}
                      </td>
                      <td className={`border border-amber-200 px-1 py-1 text-center font-extrabold bg-red-100 ${combinedAvgRate >= 1 ? 'text-red-700' : 'text-gray-500'}`} rowSpan={2}>
                        {rank1TotalSuply > 0
                          ? (combinedAvgRate < 1
                              ? `미달(${combinedAvgRate.toFixed(2)})`
                              : `${combinedAvgRate.toFixed(2)} : 1`)
                          : '-'}
                      </td>
                    </tr>
                    {/* 합계 행 (2순위) — 경쟁률은 표시하지 않음 */}
                    <tr className="bg-amber-50">
                      <td className="border border-amber-200 px-1 py-0.5 text-center text-orange-700 text-[9px] font-semibold bg-orange-100">2순위</td>
                      <td className={`border border-amber-200 px-1 py-0.5 text-center font-bold ${hasRank2Data ? 'text-amber-800' : 'text-gray-300'}`}>
                        {hasRank2Data ? rank2TotalLocal.toLocaleString() : '-'}
                      </td>
                      {showGg && (<td className={`border border-amber-200 px-1 py-0.5 text-center font-bold ${hasRank2Data ? 'text-amber-800' : 'text-gray-300'}`}>
                        {hasRank2Data ? rank2TotalGg.toLocaleString() : '-'}
                      </td>)}
                      <td className={`border border-amber-200 px-1 py-0.5 text-center font-bold ${hasRank2Data ? 'text-amber-800' : 'text-gray-300'}`}>
                        {hasRank2Data ? etcOnlyTotal(rank2TotalEtc, rank2TotalGg).toLocaleString() : '-'}
                      </td>
                      <td className={`border border-amber-200 px-1 py-0.5 text-center font-extrabold ${hasRank2Data ? 'text-orange-700' : 'text-gray-300'}`}>
                        {hasRank2Data ? rank2GrandTotal.toLocaleString() : '-'}
                      </td>
                      <td className="border border-amber-200 px-1 py-0.5 text-center text-gray-300">
                        -
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-gray-400 mt-1.5">
            {isRank2StartedToday
              ? '※ 전체 경쟁률 분모는 1순위 공급세대 기준 (청약홈 방식) / 2순위 미접수 주택형은 1순위 마감 의미'
              : '※ 평균 경쟁률 분모는 1순위 공급세대 기준 (청약홈 방식) · 2순위 접수 시작일 이후 1+2순위 합산이 표시됩니다' + (showGg ? ' · 기타경기=경기 거주, 기타지역=경기 외 수도권' : '')}
          </p>
        </div>
      )}

      {/* ===== 청약홈 직접 조회 결과 (공공 API 폴백) ===== */}
      {/* 공공 API에 1순위 데이터가 없을 때 자동 호출됨. 5분 캐시. */}
      {/* 단, 공공기관 청약(LH/SH) 단지는 폴백 호출 자체를 안 하고 표시 영역도 모두 숨김 */}
      {!hasRank1Data && !isPublicHousingNotice && applyhomeLoading && (
        <div className="mt-4 bg-purple-50 rounded-xl p-3 text-center">
          <p className="text-sm font-semibold text-purple-700">⏳ 청약홈에서 가져오는 중...</p>
          <p className="text-xs text-purple-600 mt-1">{autoPolling ? '발표 시간대 — 20초마다 자동으로 다시 확인합니다' : '잠시만 기다려주세요'}</p>
        </div>
      )}

      {!hasRank1Data && !isPublicHousingNotice && hasApplyhomeData && applyhomeData && (
        <div className="mt-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-purple-700">
              📌 {isRank2StartedToday ? '일반공급 1·2순위 청약접수 현황' : '일반공급 1순위 청약접수 현황'}
              {' '}<span className="text-[10px] text-purple-500">(청약홈 직접 조회)</span>
              {!isRank2StartedToday && notice.rank2RceptBgnde && (
                <span className="ml-2 text-[10px] text-gray-500 font-medium">
                  · 2순위 {formatShortDate(notice.rank2RceptBgnde)} 접수 예정
                </span>
              )}
            </p>
            <span className="text-[10px] text-gray-400">
              수집: {new Date(applyhomeData.fetchedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[10px] sm:text-[11px] border-collapse">
              <thead>
                <tr className="bg-purple-50 text-gray-700">
                  <th className="border border-purple-100 px-1.5 py-1.5 font-semibold" rowSpan={isRank2StartedToday ? 2 : 1}>주택형</th>
                  <th className="border border-purple-100 px-1.5 py-1.5 font-semibold" rowSpan={isRank2StartedToday ? 2 : 1}>공급<br/>세대</th>
                  {isRank2StartedToday && (
                    <th className="border border-purple-100 px-1.5 py-1.5 font-semibold" rowSpan={2}>구분</th>
                  )}
                  <th className="border border-purple-100 px-1.5 py-1.5 font-semibold">해당<br/>지역</th>
                  {showGg && (<th className="border border-purple-100 px-1.5 py-1.5 font-semibold">기타<br/>경기</th>)}
                  <th className="border border-purple-100 px-1.5 py-1.5 font-semibold">기타<br/>지역</th>
                  <th className="border border-purple-100 px-1.5 py-1.5 font-semibold">소계</th>
                  <th className="border border-purple-100 px-1.5 py-1.5 font-semibold">평균경쟁률</th>
                  {isRank2StartedToday && (
                    <>
                      <th className="border border-purple-100 px-1.5 py-1.5 font-semibold bg-red-50" rowSpan={2}>일반공급<br/>총접수</th>
                      <th className="border border-purple-100 px-1.5 py-1.5 font-semibold bg-red-50" rowSpan={2}>전체<br/>경쟁률</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {[...applyhomeData.rank1ByType].sort(byHouseType).flatMap((r1) => {
                  const r2 = applyhomeData.rank2ByType?.find((x) => x.type === r1.type)
                  const combined = applyhomeData.combinedByType?.find((x) => x.type === r1.type)
                  const r2HasData = r2?.hasData ?? false
                  // 2순위 시작 전: 1순위 단일 행만
                  if (!isRank2StartedToday) {
                    return [
                      <tr key={`${r1.type}-r1`} className="hover:bg-gray-50">
                        <td className="border border-gray-200 px-1.5 py-1.5 text-center font-semibold text-purple-700">
                          {r1.typeLabel}
                        </td>
                        <td className="border border-gray-200 px-1.5 py-1.5 text-center text-gray-700">
                          {r1.suply.toLocaleString()}
                        </td>
                        <td className="border border-gray-200 px-1.5 py-1 text-center text-gray-700">
                          {r1.local.toLocaleString()}
                        </td>
                        {showGg && (<td className="border border-gray-200 px-1.5 py-1 text-center text-gray-700">
                          {(r1.ggOther || 0).toLocaleString()}
                        </td>)}
                        <td className="border border-gray-200 px-1.5 py-1 text-center text-gray-700">
                          {etcOnlyOf(r1).toLocaleString()}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center font-bold ${r1.total > 0 ? 'text-red-600' : 'text-gray-400'}`}>
                          {r1.total.toLocaleString()}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center font-semibold ${r1.rate >= 1 ? 'text-purple-700' : 'text-gray-500'}`}>
                          {r1.rate > 0 ? `${r1.rate.toFixed(2)} : 1` : '-'}
                        </td>
                      </tr>
                    ]
                  }
                  return [
                      /* 1순위 행 */
                      <tr key={`${r1.type}-r1`} className="hover:bg-gray-50">
                        <td className="border border-gray-200 px-1.5 py-1.5 text-center font-semibold text-purple-700" rowSpan={2}>
                          {r1.typeLabel}
                        </td>
                        <td className="border border-gray-200 px-1.5 py-1.5 text-center text-gray-700" rowSpan={2}>
                          {r1.suply.toLocaleString()}
                        </td>
                        <td className="border border-gray-200 px-1.5 py-1 text-center text-blue-700 text-[10px] font-semibold bg-blue-50">1순위</td>
                        <td className="border border-gray-200 px-1.5 py-1 text-center text-gray-700">
                          {r1.local.toLocaleString()}
                        </td>
                        {showGg && (<td className="border border-gray-200 px-1.5 py-1 text-center text-gray-700">
                          {(r1.ggOther || 0).toLocaleString()}
                        </td>)}
                        <td className="border border-gray-200 px-1.5 py-1 text-center text-gray-700">
                          {etcOnlyOf(r1).toLocaleString()}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center font-bold ${r1.total > 0 ? 'text-red-600' : 'text-gray-400'}`}>
                          {r1.total.toLocaleString()}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center font-semibold ${r1.rate >= 1 ? 'text-purple-700' : 'text-gray-500'}`}>
                          {r1.rate > 0 ? `${r1.rate.toFixed(2)} : 1` : '-'}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1.5 text-center font-extrabold bg-red-50 ${combined && combined.totalReq > 0 ? 'text-red-700' : 'text-gray-400'}`} rowSpan={2}>
                          {combined ? combined.totalReq.toLocaleString() : '-'}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1.5 text-center font-bold bg-red-50 ${combined && combined.combinedRate >= 1 ? 'text-red-700' : 'text-gray-500'}`} rowSpan={2}>
                          {combined && combined.combinedRate > 0 ? `${combined.combinedRate.toFixed(2)} : 1` : '-'}
                        </td>
                      </tr>,
                      /* 2순위 행 */
                      <tr key={`${r1.type}-r2`} className="hover:bg-gray-50">
                        <td className="border border-gray-200 px-1.5 py-1 text-center text-orange-700 text-[10px] font-semibold bg-orange-50">2순위</td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center ${r2HasData ? 'text-gray-700' : 'text-gray-300'}`}>
                          {r2HasData ? r2!.local.toLocaleString() : '-'}
                        </td>
                        {showGg && (<td className={`border border-gray-200 px-1.5 py-1 text-center ${r2HasData ? 'text-gray-700' : 'text-gray-300'}`}>
                          {r2HasData ? (r2!.ggOther || 0).toLocaleString() : '-'}
                        </td>)}
                        <td className={`border border-gray-200 px-1.5 py-1 text-center ${r2HasData ? 'text-gray-700' : 'text-gray-300'}`}>
                          {r2HasData ? etcOnlyOf(r2!).toLocaleString() : '-'}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center font-bold ${r2HasData && r2!.total > 0 ? 'text-orange-600' : 'text-gray-300'}`}>
                          {r2HasData ? r2!.total.toLocaleString() : '-'}
                        </td>
                        <td className={`border border-gray-200 px-1.5 py-1 text-center font-semibold ${r2HasData && r2!.rate >= 1 ? 'text-orange-700' : 'text-gray-300'}`}>
                          {r2HasData && r2!.rate > 0 ? `${r2!.rate.toFixed(2)} : 1` : '-'}
                        </td>
                      </tr>
                  ]
                })}
                {/* === 합계 행 === */}
                {!isRank2StartedToday && (
                  <tr className="bg-amber-50 border-t-2 border-amber-300">
                    <td className="border border-amber-200 px-1.5 py-1.5 text-center font-bold text-amber-800">합계</td>
                    <td className="border border-amber-200 px-1.5 py-1.5 text-center font-bold text-amber-800">
                      {applyhomeData.totalSuply.toLocaleString()}
                    </td>
                    <td className="border border-amber-200 px-1.5 py-1 text-center font-bold text-amber-800">
                      {applyhomeData.totalLocal.toLocaleString()}
                    </td>
                    {showGg && (<td className="border border-amber-200 px-1.5 py-1 text-center font-bold text-amber-800">
                      {applyhomeTotalGg.toLocaleString()}
                    </td>)}
                    <td className="border border-amber-200 px-1.5 py-1 text-center font-bold text-amber-800">
                      {etcOnlyTotal(applyhomeData.totalEtc, applyhomeTotalGg).toLocaleString()}
                    </td>
                    <td className="border border-amber-200 px-1.5 py-1 text-center font-extrabold text-red-700">
                      {applyhomeData.totalAll.toLocaleString()}
                    </td>
                    <td className="border border-amber-200 px-1.5 py-1 text-center text-amber-800 font-bold">
                      {applyhomeData.totalSuply > 0
                        ? `${(applyhomeData.totalAll / applyhomeData.totalSuply).toFixed(2)} : 1`
                        : '-'}
                    </td>
                  </tr>
                )}
                {isRank2StartedToday && (
                  <>
                    <tr className="bg-amber-50 border-t-2 border-amber-300">
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center font-bold text-amber-800" rowSpan={2}>합계</td>
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center font-bold text-amber-800" rowSpan={2}>
                        {applyhomeData.totalSuply.toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1.5 py-1 text-center text-blue-700 text-[10px] font-semibold bg-blue-100">1순위</td>
                      <td className="border border-amber-200 px-1.5 py-1 text-center font-bold text-amber-800">
                        {applyhomeData.totalLocal.toLocaleString()}
                      </td>
                      {showGg && (<td className="border border-amber-200 px-1.5 py-1 text-center font-bold text-amber-800">
                        {applyhomeTotalGg.toLocaleString()}
                      </td>)}
                      <td className="border border-amber-200 px-1.5 py-1 text-center font-bold text-amber-800">
                        {etcOnlyTotal(applyhomeData.totalEtc, applyhomeTotalGg).toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1.5 py-1 text-center font-extrabold text-red-700">
                        {applyhomeData.totalAll.toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1.5 py-1 text-center text-amber-800 font-bold">
                        {applyhomeData.totalSuply > 0
                          ? `${(applyhomeData.totalAll / applyhomeData.totalSuply).toFixed(2)} : 1`
                          : '-'}
                      </td>
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center font-extrabold text-red-700 bg-red-100" rowSpan={2}>
                        {(applyhomeData.combinedTotalReq ?? applyhomeData.totalAll).toLocaleString()}
                      </td>
                      <td className="border border-amber-200 px-1.5 py-1.5 text-center font-extrabold text-red-700 bg-red-100" rowSpan={2}>
                        {applyhomeData.totalSuply > 0
                          ? `${((applyhomeData.combinedTotalReq ?? applyhomeData.totalAll) / applyhomeData.totalSuply).toFixed(2)} : 1`
                          : '-'}
                      </td>
                    </tr>
                    {/* 합계 행 (2순위) */}
                    <tr className="bg-amber-50">
                      <td className="border border-amber-200 px-1.5 py-1 text-center text-orange-700 text-[10px] font-semibold bg-orange-100">2순위</td>
                      <td className={`border border-amber-200 px-1.5 py-1 text-center font-bold ${applyhomeData.hasRank2 ? 'text-amber-800' : 'text-gray-300'}`}>
                        {applyhomeData.hasRank2 ? (applyhomeData.rank2TotalLocal ?? 0).toLocaleString() : '-'}
                      </td>
                      {showGg && (<td className={`border border-amber-200 px-1.5 py-1 text-center font-bold ${applyhomeData.hasRank2 ? 'text-amber-800' : 'text-gray-300'}`}>
                        {applyhomeData.hasRank2 ? (applyhomeRank2TotalGg ?? 0).toLocaleString() : '-'}
                      </td>)}
                      <td className={`border border-amber-200 px-1.5 py-1 text-center font-bold ${applyhomeData.hasRank2 ? 'text-amber-800' : 'text-gray-300'}`}>
                        {applyhomeData.hasRank2 ? (etcOnlyTotal(applyhomeData.rank2TotalEtc ?? 0, applyhomeRank2TotalGg)).toLocaleString() : '-'}
                      </td>
                      <td className={`border border-amber-200 px-1.5 py-1 text-center font-extrabold ${applyhomeData.hasRank2 ? 'text-orange-700' : 'text-gray-300'}`}>
                        {applyhomeData.hasRank2 ? (applyhomeData.rank2TotalAll ?? 0).toLocaleString() : '-'}
                      </td>
                      <td className={`border border-amber-200 px-1.5 py-1 text-center font-bold ${applyhomeData.hasRank2 ? 'text-amber-800' : 'text-gray-300'}`}>
                        {applyhomeData.hasRank2 && applyhomeData.totalSuply > 0
                          ? `${((applyhomeData.rank2TotalAll ?? 0) / applyhomeData.totalSuply).toFixed(2)} : 1`
                          : '-'}
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-gray-400 mt-1.5 leading-relaxed">
            {isRank2StartedToday
              ? '※ 출처: 청약홈 (applyhome.co.kr) / 전체 경쟁률 분모는 1순위 공급세대 기준 (청약홈 방식)'
              : '※ 출처: 청약홈 (applyhome.co.kr) / 평균 경쟁률 분모는 1순위 공급세대 기준 · 2순위 접수 시작일 이후 1+2순위 합산이 표시됩니다' + (showGg ? ' · 기타경기=경기 거주, 기타지역=경기 외 수도권' : '')}
          </p>
        </div>
      )}

      {/* 1순위 데이터 안내 - 청약홈 API 데이터 누락 가능성을 정직하게 표시 */}
      {/* 공공기관 청약(LH/SH) 단지는 1순위 미공개이므로 이 안내도 표시 안 함 */}
      {!hasRank1Data && !isPublicHousingNotice && !hasApplyhomeData && !applyhomeLoading && (() => {
        const today = new Date()
        today.setHours(0, 0, 0, 0)

        const endDate = notice.rceptEndde ? parseDateOnly(notice.rceptEndde) : null
        const rank1Date = parseDateOnly(deriveRank1Date(notice))

        // 청약홈 경쟁률 팝업 페이지 (selectAPTCompetitionPopup.do)
        // 모집공고 페이지(selectAPTLttotPblancDetail.do)와 다름 - 직접 경쟁률로 이동
        const applyhomeUrl = `https://www.applyhome.co.kr/ai/aia/selectAPTCompetitionPopup.do?houseManageNo=${notice.id}&pblancNo=${notice.id}`

        // [상황 1] 1순위 시작 전 → 단순 안내
        if (rank1Date && today.getTime() < rank1Date.getTime()) {
          return (
            <div className="mt-4 bg-blue-50 rounded-xl p-3 text-center">
              <p className="text-sm font-semibold text-blue-700">📅 1순위 접수 예정</p>
              <p className="text-xs text-blue-600 mt-1">
                {formatShortDate(deriveRank1Date(notice))} 접수 시작
              </p>
            </div>
          )
        }

        // [상황 2] 1순위가 시작되었거나 마감 → 청약홈 API 미제공 가능성 안내
        // (청약홈 사이트엔 있는데 공공데이터 API에서 누락되는 케이스가 있음)
        // 특공 데이터는 없는 1순위 단독 단지일 수 있으므로 hasSpsplyData 조건 무관하게 표시
        if (rank1Date) {
          return (
            <div className="mt-4 bg-amber-50 rounded-xl p-3 text-center">
              <p className="text-sm font-semibold text-amber-700">⚠️ 1순위 경쟁률 데이터 미제공</p>
              <p className="text-xs text-amber-700 mt-1 leading-relaxed">
                청약홈 공공 API에 아직 반영되지 않았습니다.
                <br />
                청약홈에서 직접 확인하세요.
              </p>
              <a
                href={applyhomeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 mt-2 px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs font-semibold text-amber-700 hover:bg-amber-100 transition-colors"
              >
                🔗 청약홈에서 경쟁률 보기
              </a>
            </div>
          )
        }

        // [상황 3] 폴백 (날짜 정보 자체가 없는 비정상 케이스)
        return (
          <div className="mt-4 bg-gray-50 rounded-xl p-3 text-center">
            <p className="text-sm font-semibold text-gray-600">ℹ️ 1순위 경쟁률 데이터 미제공</p>
            <p className="text-xs text-gray-500 mt-1">청약홈에서 직접 확인해주세요</p>
          </div>
        )
      })()}

        </div>{/* 결과 영역 끝 */}
      </div>{/* 상단 영역 끝 */}

      {/* ============================================================ */}
      {/* 숨겨진 캡처용 가로 레이아웃 (화면에는 안 보임, html2canvas로만 캡처) */}
      {/* ============================================================ */}
      <div
        style={{
          position: 'fixed', // absolute → fixed로 변경 (스크롤 영향 안 받음)
          left: '-99999px',
          top: '0px',
          width: '800px',
          pointerEvents: 'none',
          zIndex: -1,
        }}
        aria-hidden="true"
      >
        {/* === 특공 캡처용 === */}
        {hasSpsplyData && effectiveSpecialSupply && (
          <div ref={captureSpsplyRef} style={{ width: '760px', padding: '32px 24px 24px 24px', backgroundColor: '#ffffff', fontFamily: '"Noto Sans KR", sans-serif', boxSizing: 'border-box' }}>
            {/* 헤더: 단지명 + 지역/주소 */}
            <div style={{ borderBottom: '2px solid #2563eb', paddingBottom: '12px', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', color: '#6b7280', marginBottom: '4px' }}>
                📍 {notice.region} · {notice.address || ''}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#111827' }}>
                {notice.name}
              </div>
            </div>

            {/* 표 제목 */}
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#2563eb', marginBottom: '8px' }}>
              🎯 특별공급 청약접수 현황 (청약홈 동일)
            </div>

            {/* 표 (가로 폭 풀 활용) */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '64px' }} />
                <col style={{ width: '52px' }} />
                <col style={{ width: '44px' }} />
                <col style={{ width: '60px' }} />{/* 다자녀 */}
                <col style={{ width: '60px' }} />{/* 신혼부부 */}
                <col style={{ width: '60px' }} />{/* 생애최초 */}
                <col style={{ width: '60px' }} />{/* 노부모 */}
                <col style={{ width: '60px' }} />{/* 신생아 */}
                <col style={{ width: '60px' }} />{/* 청년 */}
                <col style={{ width: '60px' }} />{/* 기관추천 */}
                <col style={{ width: '60px' }} />{/* 이전기관 */}
                <col style={{ width: '70px' }} />{/* 총접수 */}
              </colgroup>
              <thead>
                {/* 단일 행 헤더 (rowSpan/colSpan 제거 - html2canvas 호환성) */}
                <tr style={{ backgroundColor: '#dbeafe', color: '#374151' }}>
                  <th style={{ border: '1px solid #93c5fd', padding: '10px 4px', fontWeight: 600, whiteSpace: 'nowrap' }}>주택형</th>
                  <th style={{ border: '1px solid #93c5fd', padding: '10px 4px', fontWeight: 600, whiteSpace: 'nowrap' }}>공급</th>
                  <th style={{ border: '1px solid #93c5fd', padding: '10px 4px', fontWeight: 600, whiteSpace: 'nowrap' }}>구분</th>
                  {['다자녀', '신혼부부', '생애최초', '노부모', '신생아', '청년', '기관추천', '이전기관'].map((label, i) => (
                    <th key={i} style={{ border: '1px solid #93c5fd', padding: '10px 2px', fontWeight: 600, whiteSpace: 'nowrap', fontSize: '11px' }}>{label}</th>
                  ))}
                  <th style={{ border: '1px solid #93c5fd', padding: '10px 4px', fontWeight: 600, whiteSpace: 'nowrap' }}>총접수</th>
                </tr>
              </thead>
              <tbody>
                {[...effectiveSpecialSupply.houseTypes].sort(byHouseType).flatMap((ht) => {
                  const order = ['다자녀', '신혼부부', '생애최초', '노부모', '신생아', '청년', '기관추천', '이전기관']
                  const findCat = (name: string) => ht.categories.find(c => c.name === name)
                  const assignedRow = order.map(name => {
                    const cat = findCat(name)
                    return cat ? cat.suply : 0
                  })
                  const receivedRow = order.map(name => {
                    const cat = findCat(name)
                    if (!cat) return 0
                    if (cat.areaData) return cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
                    if (cat.instData) return cat.instData.결정 + cat.instData.미결
                    return 0
                  })
                  const totalReceived = receivedRow.reduce((s, n) => s + n, 0)
                  return [
                    <tr key={`${ht.type}-1`}>
                      <td style={{ borderTop: '1px solid #e5e7eb', borderLeft: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb', padding: '8px 4px 2px 4px', textAlign: 'center', fontWeight: 600, color: '#1d4ed8', whiteSpace: 'nowrap' }}>
                        {ht.typeLabel}㎡
                      </td>
                      <td style={{ borderTop: '1px solid #e5e7eb', borderLeft: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb', padding: '8px 4px 2px 4px', textAlign: 'center', color: '#4b5563' }}>
                        {ht.spsplyHshldco.toLocaleString()}
                      </td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '4px', textAlign: 'center', color: '#6b7280', fontSize: '10px', whiteSpace: 'nowrap' }}>배정</td>
                      {assignedRow.map((val, i) => (
                        <td key={i} style={{ border: '1px solid #e5e7eb', padding: '4px 2px', textAlign: 'center', color: '#4b5563' }}>{val ? val.toLocaleString() : '-'}</td>
                      ))}
                      <td style={{ borderTop: '1px solid #e5e7eb', borderLeft: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb', padding: '8px 4px 2px 4px', textAlign: 'center', fontWeight: 700, color: '#ea580c' }}>
                        {totalReceived.toLocaleString()}
                      </td>
                    </tr>,
                    <tr key={`${ht.type}-2`}>
                      <td style={{ borderBottom: '1px solid #e5e7eb', borderLeft: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb', padding: '0' }}></td>
                      <td style={{ borderBottom: '1px solid #e5e7eb', borderLeft: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb', padding: '0' }}></td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '4px', textAlign: 'center', color: '#374151', fontSize: '10px', fontWeight: 600, backgroundColor: '#dbeafe', whiteSpace: 'nowrap' }}>접수</td>
                      {receivedRow.map((val, i) => (
                        <td key={i} style={{ border: '1px solid #e5e7eb', padding: '4px 2px', textAlign: 'center', fontWeight: 600, color: val > 0 ? '#1d4ed8' : '#9ca3af' }}>
                          {val ? val.toLocaleString() : '-'}
                        </td>
                      ))}
                      <td style={{ borderBottom: '1px solid #e5e7eb', borderLeft: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb', padding: '0' }}></td>
                    </tr>
                  ]
                })}
                {/* 합계 행 */}
                {(() => {
                  const order = ['다자녀', '신혼부부', '생애최초', '노부모', '신생아', '청년', '기관추천', '이전기관']
                  const totalSupply = effectiveSpecialSupply.houseTypes.reduce((sum, ht) => sum + ht.spsplyHshldco, 0)
                  const categoryTotals = order.map(name => {
                    return effectiveSpecialSupply.houseTypes.reduce((sum, ht) => {
                      const cat = ht.categories.find(c => c.name === name)
                      if (!cat) return sum
                      if (cat.areaData) return sum + cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
                      if (cat.instData) return sum + cat.instData.결정 + cat.instData.미결
                      return sum
                    }, 0)
                  })
                  const grandTotal = categoryTotals.reduce((s, n) => s + n, 0)
                  return (
                    <tr style={{ backgroundColor: '#fef3c7', borderTop: '2px solid #fbbf24' }}>
                      <td style={{ border: '1px solid #fcd34d', padding: '8px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>합계</td>
                      <td style={{ border: '1px solid #fcd34d', padding: '8px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{totalSupply.toLocaleString()}</td>
                      <td style={{ border: '1px solid #fcd34d', padding: '6px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', fontSize: '10px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>접수</td>
                      {categoryTotals.map((val, i) => (
                        <td key={i} style={{ border: '1px solid #fcd34d', padding: '6px 2px', textAlign: 'center', fontWeight: 700, color: val > 0 ? '#dc2626' : '#9ca3af', verticalAlign: 'middle' }}>
                          {val ? val.toLocaleString() : '-'}
                        </td>
                      ))}
                      <td style={{ border: '1px solid #fcd34d', padding: '6px 4px', textAlign: 'center', backgroundColor: '#fee2e2', verticalAlign: 'middle' }}>
                        <div style={{ fontWeight: 800, color: '#b91c1c', fontSize: '14px', lineHeight: 1.1 }}>
                          {grandTotal.toLocaleString()}
                        </div>
                        {totalSupply > 0 && (
                          <div style={{ fontWeight: 600, color: '#ef4444', fontSize: '10px', lineHeight: 1.1, marginTop: '2px' }}>
                            ({(Math.floor((grandTotal / totalSupply) * 100) / 100).toFixed(2)}:1)
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })()}
              </tbody>
            </table>

            <div style={{ marginTop: '8px', fontSize: '10px', color: '#9ca3af' }}>
              ※ 접수 = 해당지역+기타경기+기타지역 합계 / 기관추천·이전기관: 결정수 기준
              <br />출처: 청약홈 (한국부동산원)
            </div>
          </div>
        )}

        {/* === 1순위 캡처용 === */}
        {/* 공공 API(rank1ByType)가 있으면 그것을, 없고 청약홈 폴백이 있으면 폴백을 사용 */}
        {effectiveHasRank1 && (
          <div ref={captureRank1Ref} style={{ width: '760px', padding: '32px 24px 24px 24px', backgroundColor: '#ffffff', fontFamily: '"Noto Sans KR", sans-serif', boxSizing: 'border-box' }}>
            {/* 헤더: 단지명 + 지역/주소 */}
            <div style={{ borderBottom: '2px solid #e11d48', paddingBottom: '12px', marginBottom: '16px' }}>
              <div style={{ fontSize: '12px', color: '#6b7280', marginBottom: '4px' }}>
                📍 {notice.region} · {notice.address || ''}
              </div>
              <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#111827' }}>
                {notice.name}
              </div>
            </div>

            {/* 표 제목 */}
            <div style={{ fontSize: '14px', fontWeight: 'bold', color: '#e11d48', marginBottom: '8px' }}>
              📊 {isRank2StartedToday ? '일반공급 1·2순위 청약접수 현황' : '일반공급 1순위 청약접수 현황'}
            </div>

            {/* 1·2순위 통합 표 */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '60px' }} />{/* 주택형 */}
                <col style={{ width: '70px' }} />{/* 공급세대 */}
                {isRank2StartedToday && <col style={{ width: '52px' }} />}{/* 구분 */}
                <col style={{ width: '70px' }} />{/* 해당 */}
                <col style={{ width: '70px' }} />{/* 기타 */}
                <col style={{ width: '70px' }} />{/* 소계 */}
                <col style={{ width: '90px' }} />{/* 경쟁률 */}
                {isRank2StartedToday && <col style={{ width: '80px' }} />}{/* 총접수 */}
                {isRank2StartedToday && <col style={{ width: '' }} />}{/* 전체경쟁률 가변 */}
              </colgroup>
              <thead>
                <tr style={{ backgroundColor: '#ffe4e6', color: '#374151' }}>
                  <th rowSpan={isRank2StartedToday ? 2 : 1} style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>주택형</th>
                  <th rowSpan={isRank2StartedToday ? 2 : 1} style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>공급<br/>세대</th>
                  {isRank2StartedToday && (
                    <th rowSpan={2} style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>구분</th>
                  )}
                  <th style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>해당<br/>지역</th>
                  {showGg && (<th style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>기타<br/>경기</th>)}
                  <th style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>기타<br/>지역</th>
                  <th style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>소계</th>
                  <th style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle' }}>평균경쟁률</th>
                  {isRank2StartedToday && (
                    <>
                      <th rowSpan={2} style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle', backgroundColor: '#fee2e2' }}>일반공급<br/>총접수</th>
                      <th rowSpan={2} style={{ border: '1px solid #fda4af', padding: '8px 4px', fontWeight: 600, verticalAlign: 'middle', backgroundColor: '#fee2e2' }}>전체<br/>경쟁률</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {effectiveRank1ByType.flatMap((r1) => {
                  const r2 = effectiveRank2ByType.find((x) => x.type === r1.type)
                  const combined = effectiveCombinedByType.find((x) => x.type === r1.type)
                  const r2HasData = r2?.hasData ?? false
                  // 2순위 시작 전: 1순위 단일 행만
                  if (!isRank2StartedToday) {
                    return [
                      <tr key={`${r1.type}-r1`}>
                        <td style={{ border: '1px solid #e5e7eb', padding: '8px 4px', textAlign: 'center', fontWeight: 600, color: '#be123c', verticalAlign: 'middle' }}>{r1.typeLabel}</td>
                        <td style={{ border: '1px solid #e5e7eb', padding: '8px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{r1.suply.toLocaleString()}</td>
                        <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{r1.local.toLocaleString()}</td>
                        {showGg && (<td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{(r1.ggOther || 0).toLocaleString()}</td>)}
                        <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{etcOnlyOf(r1).toLocaleString()}</td>
                        <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', fontWeight: 700, color: r1.total > 0 ? '#dc2626' : '#9ca3af', verticalAlign: 'middle' }}>{r1.total.toLocaleString()}</td>
                        <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', fontWeight: 600, color: r1.rate >= 1 ? '#be123c' : '#6b7280', verticalAlign: 'middle' }}>
                          {r1.suply > 0
                            ? (r1.rate < 1 ? `미달(${r1.rate.toFixed(2)})` : `${r1.rate.toFixed(2)} : 1`)
                            : '-'}
                        </td>
                      </tr>
                    ]
                  }
                  // 2순위 시작 후: 기존대로
                  return [
                    /* 1순위 행 */
                    <tr key={`${r1.type}-r1`}>
                      <td rowSpan={2} style={{ border: '1px solid #e5e7eb', padding: '8px 4px', textAlign: 'center', fontWeight: 600, color: '#be123c', verticalAlign: 'middle' }}>{r1.typeLabel}</td>
                      <td rowSpan={2} style={{ border: '1px solid #e5e7eb', padding: '8px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{r1.suply.toLocaleString()}</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#1d4ed8', fontWeight: 600, fontSize: '11px', backgroundColor: '#eff6ff', verticalAlign: 'middle' }}>1순위</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{r1.local.toLocaleString()}</td>
                      {showGg && (<td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{(r1.ggOther || 0).toLocaleString()}</td>)}
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#4b5563', verticalAlign: 'middle' }}>{etcOnlyOf(r1).toLocaleString()}</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', fontWeight: 700, color: r1.total > 0 ? '#dc2626' : '#9ca3af', verticalAlign: 'middle' }}>{r1.total.toLocaleString()}</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', fontWeight: 600, color: r1.rate >= 1 ? '#be123c' : '#6b7280', verticalAlign: 'middle' }}>
                        {r1.suply > 0
                          ? (r1.rate < 1 ? `미달(${r1.rate.toFixed(2)})` : `${r1.rate.toFixed(2)} : 1`)
                          : '-'}
                      </td>
                      <td rowSpan={2} style={{ border: '1px solid #e5e7eb', padding: '8px 4px', textAlign: 'center', fontWeight: 800, color: combined && combined.totalReq > 0 ? '#b91c1c' : '#9ca3af', backgroundColor: '#fef2f2', verticalAlign: 'middle' }}>
                        {combined ? combined.totalReq.toLocaleString() : '-'}
                      </td>
                      <td rowSpan={2} style={{ border: '1px solid #e5e7eb', padding: '8px 4px', textAlign: 'center', fontWeight: 700, color: combined && combined.combinedRate >= 1 ? '#b91c1c' : '#6b7280', backgroundColor: '#fef2f2', verticalAlign: 'middle' }}>
                        {combined && r1.suply > 0
                          ? (combined.combinedRate < 1 ? `미달(${combined.combinedRate.toFixed(2)})` : `${combined.combinedRate.toFixed(2)} : 1`)
                          : '-'}
                      </td>
                    </tr>,
                    /* 2순위 행 (경쟁률은 항상 '-') */
                    <tr key={`${r1.type}-r2`}>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#c2410c', fontWeight: 600, fontSize: '11px', backgroundColor: '#fff7ed', verticalAlign: 'middle' }}>2순위</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: r2HasData ? '#4b5563' : '#d1d5db', verticalAlign: 'middle' }}>{r2HasData ? r2!.local.toLocaleString() : '-'}</td>
                      {showGg && (<td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: r2HasData ? '#4b5563' : '#d1d5db', verticalAlign: 'middle' }}>{r2HasData ? (r2!.ggOther || 0).toLocaleString() : '-'}</td>)}
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: r2HasData ? '#4b5563' : '#d1d5db', verticalAlign: 'middle' }}>{r2HasData ? etcOnlyOf(r2!).toLocaleString() : '-'}</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', fontWeight: 700, color: r2HasData && r2!.total > 0 ? '#ea580c' : '#d1d5db', verticalAlign: 'middle' }}>{r2HasData ? r2!.total.toLocaleString() : '-'}</td>
                      <td style={{ border: '1px solid #e5e7eb', padding: '6px 4px', textAlign: 'center', color: '#d1d5db', verticalAlign: 'middle' }}>-</td>
                    </tr>
                  ]
                })}
                {/* 합계 행 — 2순위 시작 여부에 따라 컬럼 구성 분기 */}
                {!isRank2StartedToday && (
                  <tr style={{ backgroundColor: '#fef3c7', borderTop: '2px solid #fbbf24' }}>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>합계</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{effectiveRank1TotalSuply.toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{effectiveRank1TotalLocal.toLocaleString()}</td>
                    {showGg && (<td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{effectiveRank1TotalGg.toLocaleString()}</td>)}
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{etcOnlyTotal(effectiveRank1TotalEtc, effectiveRank1TotalGg).toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 800, color: '#b91c1c', verticalAlign: 'middle' }}>{effectiveRank1GrandTotal.toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: effectiveRank1AvgRate >= 1 ? '#be123c' : '#6b7280', verticalAlign: 'middle' }}>
                      {effectiveRank1TotalSuply > 0
                        ? (effectiveRank1AvgRate < 1 ? `미달(${effectiveRank1AvgRate.toFixed(2)})` : `${effectiveRank1AvgRate.toFixed(2)} : 1`)
                        : '-'}
                    </td>
                  </tr>
                )}
                {isRank2StartedToday && (
                  <tr style={{ backgroundColor: '#fef3c7', borderTop: '2px solid #fbbf24' }}>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>합계</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{effectiveRank1TotalSuply.toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', color: '#374151', fontWeight: 600, fontSize: '11px', backgroundColor: '#fde68a', verticalAlign: 'middle' }}>일반공급</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{(effectiveRank1TotalLocal + (effectiveHasRank2 ? effectiveRank2TotalLocal : 0)).toLocaleString()}</td>
                    {showGg && (<td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{(effectiveRank1TotalGg + (effectiveHasRank2 ? effectiveRank2TotalGg : 0)).toLocaleString()}</td>)}
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: '#92400e', verticalAlign: 'middle' }}>{etcOnlyTotal(effectiveRank1TotalEtc + (effectiveHasRank2 ? effectiveRank2TotalEtc : 0), effectiveRank1TotalGg + (effectiveHasRank2 ? effectiveRank2TotalGg : 0)).toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 800, color: '#b91c1c', verticalAlign: 'middle' }}>{effectiveCombinedGrandTotal.toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 700, color: effectiveCombinedAvgRate >= 1 ? '#be123c' : '#6b7280', verticalAlign: 'middle' }}>
                      {effectiveRank1TotalSuply > 0
                        ? (effectiveCombinedAvgRate < 1 ? `미달(${effectiveCombinedAvgRate.toFixed(2)})` : `${effectiveCombinedAvgRate.toFixed(2)} : 1`)
                        : '-'}
                    </td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 800, color: '#b91c1c', backgroundColor: '#fee2e2', verticalAlign: 'middle' }}>{effectiveCombinedGrandTotal.toLocaleString()}</td>
                    <td style={{ border: '1px solid #fcd34d', padding: '10px 4px', textAlign: 'center', fontWeight: 800, color: effectiveCombinedAvgRate >= 1 ? '#b91c1c' : '#6b7280', backgroundColor: '#fee2e2', verticalAlign: 'middle' }}>
                      {effectiveRank1TotalSuply > 0
                        ? (effectiveCombinedAvgRate < 1 ? `미달(${effectiveCombinedAvgRate.toFixed(2)})` : `${effectiveCombinedAvgRate.toFixed(2)} : 1`)
                        : '-'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div style={{ marginTop: '8px', fontSize: '10px', color: '#9ca3af' }}>
              {isRank2StartedToday
                ? '※ 전체 경쟁률 분모는 1순위 공급세대 기준 (청약홈 방식) / 2순위 미접수 주택형은 1순위 마감 의미'
                : '※ 평균 경쟁률 분모는 1순위 공급세대 기준 (청약홈 방식) · 2순위 접수 시작일 이후 1+2순위 합산이 표시됩니다' + (showGg ? ' · 기타경기=경기 거주, 기타지역=경기 외 수도권' : '')}
              <br />출처: 청약홈 (한국부동산원){useApplyhomeFallback ? ' · 청약홈 사이트 직접 조회' : ''}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ===================== 보고서 구성 (세부조회 / 비교조회 선택) =====================
// 선택은 localStorage에 저장 → 특공 발표일·1순위·2순위 매일 같은 구성으로 /report 를 연다.
type ReportKind = 'detail' | 'compare'
type ReportMark = ReportKind | undefined
type ReportSelItem = { id: string; name: string; region: string }
type ReportSelection = { detail: ReportSelItem[]; compare: ReportSelItem[] }
const REPORT_SEL_KEY = 'cyhome_report_selection_v1'
const EMPTY_REPORT_SEL: ReportSelection = { detail: [], compare: [] }

function loadReportSelection(): ReportSelection {
  if (typeof window === 'undefined') return EMPTY_REPORT_SEL
  try {
    const raw = window.localStorage.getItem(REPORT_SEL_KEY)
    if (!raw) return EMPTY_REPORT_SEL
    const parsed = JSON.parse(raw) as Partial<ReportSelection>
    return {
      detail: Array.isArray(parsed.detail) ? parsed.detail : [],
      compare: Array.isArray(parsed.compare) ? parsed.compare : [],
    }
  } catch {
    return EMPTY_REPORT_SEL
  }
}
function saveReportSelection(sel: ReportSelection) {
  try { window.localStorage.setItem(REPORT_SEL_KEY, JSON.stringify(sel)) } catch { /* 무시 */ }
}
function reportUrl(sel: ReportSelection): string {
  const q = new URLSearchParams()
  if (sel.detail.length) q.set('detail', sel.detail.map((d) => d.id).join(','))
  if (sel.compare.length) q.set('compare', sel.compare.map((d) => d.id).join(','))
  return `/report?${q.toString()}`
}

function ReportBuilderPanel({
  selection,
  onToggle,
  onClear,
  allItems,
}: {
  selection: ReportSelection
  onToggle: (kind: ReportKind, item: ReportSelItem) => void
  onClear: () => void
  allItems: ApartmentItem[]
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const total = selection.detail.length + selection.compare.length

  // === 텔레그램 알림 예약 (서버 저장) ===
  type WatchItem = { id: number; title: string; detail: string[]; compare: string[] }
  const [watches, setWatches] = useState<WatchItem[]>([])
  const [watchBusy, setWatchBusy] = useState(false)
  const [watchMsg, setWatchMsg] = useState('')
  // 관리자 키: /?admin=키 로 한 번 열면 이 브라우저에 저장 → 이후 자동 사용. 키가 없으면 예약 섹션을 아예 표시하지 않음 (도배 방지)
  const [adminKey, setAdminKey] = useState('')
  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('admin')
      if (fromUrl) {
        window.localStorage.setItem('cyhome_admin_key', fromUrl)
        // 주소창에서 키 제거 (북마크·공유 시 노출 방지)
        const u = new URL(window.location.href); u.searchParams.delete('admin')
        window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash)
      }
      setAdminKey(window.localStorage.getItem('cyhome_admin_key') || '')
    } catch { /* 무시 */ }
    fetch('/api/notify-watch', { cache: 'no-store' }).then((r) => r.json()).then((j) => { if (j?.ok) setWatches(j.watches || (j.watch ? [j.watch] : [])) }).catch(() => {})
  }, [])
  const reserveWatch = async () => {
    if (selection.detail.length === 0) { setWatchMsg('세부조회 단지를 1개 이상 선택하세요'); return }
    setWatchBusy(true); setWatchMsg('')
    try {
      const res = await fetch('/api/notify-watch', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-key': adminKey },
        body: JSON.stringify({ detail: selection.detail.map((d) => d.id), compare: selection.compare.map((d) => d.id), title: selection.detail.map((d) => d.name).join(' / ') }),
      })
      const j = await res.json()
      if (j?.ok) {
        setWatches(j.watches || [])
        setWatchMsg(j.updated ? '같은 단지 예약이 있어 내용을 갱신했습니다' : '예약 추가됨 — 특공·1순위·2순위 발표 시각에 그룹방으로 보고서가 갑니다')
      }
      else setWatchMsg(j?.error || '예약 실패')
    } catch (e) { setWatchMsg(String(e)) } finally { setWatchBusy(false) }
  }
  const cancelWatch = async (id: number) => {
    setWatchBusy(true); setWatchMsg('')
    try {
      const res = await fetch(`/api/notify-watch?id=${id}`, { method: 'DELETE', headers: { 'x-admin-key': adminKey } })
      const j = await res.json()
      if (j?.ok) { setWatches(j.watches || []); setWatchMsg('예약 해제됨') } else setWatchMsg(j?.error || '해제 실패')
    } catch (e) { setWatchMsg(String(e)) } finally { setWatchBusy(false) }
  }
  const results = q.trim().length >= 2
    ? allItems.filter((i) => i.name.includes(q.trim())).slice(0, 8)
    : []
  const markOf = (id: string): ReportMark =>
    selection.detail.some((d) => d.id === id) ? 'detail'
    : selection.compare.some((d) => d.id === id) ? 'compare' : undefined

  const List = ({ kind, label, color }: { kind: ReportKind; label: string; color: string }) => (
    <div className="mb-3">
      <p className={`text-[11px] font-bold ${color} mb-1`}>{label} <span className="text-gray-400 font-normal">({selection[kind].length})</span></p>
      {selection[kind].length === 0 ? (
        <p className="text-[11px] text-gray-400">카드의 [{kind === 'detail' ? '세부' : '비교'}] 버튼 또는 아래 검색으로 추가</p>
      ) : (
        <ul className="space-y-1">
          {selection[kind].map((it) => (
            <li key={it.id} className="flex items-center justify-between gap-1 text-[11px] bg-gray-50 rounded px-2 py-1">
              <span className="truncate text-gray-800">{it.name}</span>
              <button type="button" onClick={() => onToggle(kind, it)} className="text-gray-400 hover:text-red-500 flex-shrink-0" title="제거">✕</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <aside className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-gray-700">📝 보고서 구성</p>
        <button type="button" onClick={() => setOpen((o) => !o)} className="lg:hidden text-xs text-blue-600">
          {open ? '접기' : `펼치기 (${total})`}
        </button>
      </div>
      <div className={`${open ? 'block' : 'hidden'} lg:block mt-3`}>
        <List kind="detail" label="세부조회 (타입별 표 + 멘트)" color="text-blue-700" />
        <List kind="compare" label="비교조회 (한 줄 요약)" color="text-emerald-700" />

        <div className="mb-3">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="단지명으로 추가 (2글자 이상)"
            className="w-full border border-gray-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:border-blue-400"
          />
          {results.length > 0 && (
            <ul className="mt-1 border border-gray-100 rounded-lg divide-y max-h-56 overflow-y-auto">
              {results.map((i) => {
                const m = markOf(i.id)
                const it: ReportSelItem = { id: i.id, name: i.name, region: i.region }
                return (
                  <li key={i.id} className="flex items-center gap-1 px-2 py-1 text-[11px]">
                    <span className="flex-1 truncate" title={`${i.name} (${i.rceptBgnde})`}>
                      {i.name} <span className="text-gray-400">{formatShortDate(i.rceptBgnde)}</span>
                    </span>
                    <button type="button" onClick={() => onToggle('detail', it)} className={`px-1.5 rounded border ${m === 'detail' ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 text-gray-500'}`}>세부</button>
                    <button type="button" onClick={() => onToggle('compare', it)} className={`px-1.5 rounded border ${m === 'compare' ? 'bg-emerald-600 text-white border-emerald-600' : 'border-gray-300 text-gray-500'}`}>비교</button>
                  </li>
                )
              })}
            </ul>
          )}
          {q.trim().length >= 2 && results.length === 0 && (
            <p className="text-[10px] text-gray-400 mt-1">검색 결과 없음 — 기간 필터를 넓히면 과거 단지도 검색됩니다</p>
          )}
        </div>

        <div className="flex gap-2">
          <a
            href={total > 0 ? reportUrl(selection) : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-disabled={total === 0}
            className={`flex-1 text-center text-xs font-bold py-2 rounded-lg ${total > 0 ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-200 text-gray-400 pointer-events-none'}`}
          >
            📄 보고서 보기
          </a>
          <button type="button" onClick={onClear} disabled={total === 0} className="text-xs px-3 py-2 rounded-lg border border-gray-200 text-gray-500 disabled:opacity-40">초기화</button>
        </div>
        <p className="text-[10px] text-gray-400 mt-2">선택은 이 브라우저에 저장되어 다음에 그대로 유지됩니다.</p>

        {/* 텔레그램 알림예약 — 관리자 링크(/?admin=키)로 연 브라우저에서만 표시 */}
        {adminKey && (
        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="text-[11px] font-bold text-gray-700 mb-1">🔔 텔레그램 알림예약</p>
          {watches.length > 0 ? (
            <ul className="space-y-1 mb-2">
              {watches.map((w, i) => (
                <li key={w.id} className="flex items-start gap-1.5 text-[11px] bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5">
                  <span className="shrink-0 font-bold text-emerald-700">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-emerald-800 truncate" title={w.title}>{w.title || `${w.detail.length}개 단지`}</p>
                    <p className="text-emerald-700">세부 {w.detail.length} · 비교 {w.compare.length}</p>
                  </div>
                  <button type="button" onClick={() => cancelWatch(w.id)} disabled={watchBusy}
                    className="shrink-0 text-[10px] px-2 py-0.5 rounded border border-gray-200 bg-white text-gray-500">해제</button>
                </li>
              ))}
              <li className="text-[10px] text-gray-400">같은 날 발표가 겹치면 위 순서(예약 순)대로 발송됩니다.</li>
            </ul>
          ) : (
            <p className="text-[11px] text-gray-400 mb-2">세부/비교 선택을 예약하면 특공·1순위·2순위 발표 시각(19:30 전후)에 텔레그램 그룹방으로 보고서가 갑니다.</p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={reserveWatch} disabled={watchBusy || selection.detail.length === 0}
              className="flex-1 text-xs font-bold py-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:bg-gray-200 disabled:text-gray-400">
              {watchBusy ? '처리 중…' : watches.length > 0 ? '현재 선택으로 예약 추가' : '알림예약'}
            </button>
          </div>
          {watchMsg && <p className="text-[10px] mt-1.5 text-gray-600">{watchMsg}</p>}
          <p className="text-[10px] text-gray-400 mt-1.5">예약 1건당 세부조회는 최대 3개 단지, 예약은 동시에 10건까지 유지됩니다. 2순위까지 보고되면(1순위 마감 시 2순위 접수일 다음 날) 자동 해제됩니다.</p>
        </div>
        )}
      </div>
    </aside>
  )
}

function SkeletonCard() {
  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 animate-pulse">
      <div className="flex justify-between mb-3">
        <div className="flex gap-2">
          <div className="w-10 h-5 bg-gray-100 rounded" />
          <div className="w-16 h-5 bg-gray-100 rounded" />
        </div>
        <div className="w-20 h-4 bg-gray-100 rounded" />
      </div>
      <div className="w-3/4 h-5 bg-gray-100 rounded mb-2" />
      <div className="w-full h-3 bg-gray-100 rounded mb-4" />
      <div className="space-y-2">
        {[1, 2, 3].map(i => (
          <div key={i} className="flex justify-between">
            <div className="w-16 h-3 bg-gray-100 rounded" />
            <div className="w-24 h-3 bg-gray-100 rounded" />
          </div>
        ))}
      </div>
    </div>
  )
}

// ===================== 메인 =====================
export default function Home() {
  const [activeTab, setActiveTab] = useState<'home' | 'notice' | 'competition' | 'thisweek'>('home')
  const [homeRefresh, setHomeRefresh] = useState(0)
  // 청약공고·경쟁률 조회·접수현황 조회 탭 안의 유형 (APT / 무순위·재공급 / 오피스텔·도시형)
  const [category, setCategory] = useState<'apt' | 'rem' | 'ofc'>('apt')
  // 무순위·재공급 / 오피스텔·도시형 안의 세부구분 (탭을 옮겨도 유지)
  const [extraSub, setExtraSub] = useState<Record<'rem' | 'ofc', string>>(DEFAULT_SUB)
  const onExtraSub = useCallback((s: string) => setExtraSub((p) => (category === 'apt' ? p : { ...p, [category]: s })), [category])

  const [items, setItems] = useState<ApartmentItem[]>([])
  // 청약공고 탭 전용 가벼운 state (최근 1페이지 = 1000건만)
  const [noticeItems, setNoticeItems] = useState<ApartmentItem[]>([])
  const [noticeLoading, setNoticeLoading] = useState(false)
  const [noticeLoaded, setNoticeLoaded] = useState(false)

  // 캐시-퍼스트 전략: 마지막 fetch 시각 추적 (TTL 5분)
  const lastFetchAt = useRef<{
    notice: number
    noticeRecent: number
    spsply: number
    cmpet: number
  }>({ notice: 0, noticeRecent: 0, spsply: 0, cmpet: 0 })
  const CACHE_TTL_MS = 5 * 60 * 1000 // 5분

  // 백그라운드 갱신 중 인디케이터 (스피너 대체)
  const [bgRefreshing, setBgRefreshing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [isDummy, setIsDummy] = useState(false)
  const [selectedRegion, setSelectedRegion] = useState('전체')
  const [selectedStatus, setSelectedStatus] = useState('전체')

  const [cmpetItems, setCmpetItems] = useState<CompetitionItem[]>([])
  const [spsplyItems, setSpsplyItems] = useState<SpecialSupplyItem[]>([])
  const [spsplyLoading, setSpsplyLoading] = useState(false)
  const [cmpetLoading, setCmpetLoading] = useState(false)
  const [cmpetLoaded, setCmpetLoaded] = useState(false)
  const [downloadingBulk, setDownloadingBulk] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [cmpetRegion, setCmpetRegion] = useState('전체')

  const [periodKey, setPeriodKey] = useState('recent1m')
  const [yearMonthFrom, setYearMonthFrom] = useState('')
  const [yearMonthTo, setYearMonthTo] = useState('')

  // 금주 접수현황 탭 전용 필터
  const [thisWeekRegion, setThisWeekRegion] = useState('전체')
  const [thisWeekKeyword, setThisWeekKeyword] = useState('')
  const [thisWeekSearchInput, setThisWeekSearchInput] = useState('')
  const [thisWeekPeriod, setThisWeekPeriod] = useState<string>('thisweek') // 'thisweek' | '3m' | '2026' | '2025' | ...

  // 보고서 구성 선택 (세부/비교) — localStorage 동기화
  const [reportSel, setReportSel] = useState<ReportSelection>(EMPTY_REPORT_SEL)
  useEffect(() => { setReportSel(loadReportSelection()) }, [])
  const toggleReportSel = useCallback((kind: ReportKind, item: ReportSelItem) => {
    setReportSel((prev) => {
      const other: ReportKind = kind === 'detail' ? 'compare' : 'detail'
      const inKind = prev[kind].some((d) => d.id === item.id)
      const next: ReportSelection = {
        ...prev,
        [kind]: inKind ? prev[kind].filter((d) => d.id !== item.id) : [...prev[kind], item],
        [other]: prev[other].filter((d) => d.id !== item.id), // 세부/비교 동시 선택 불가
      } as ReportSelection
      saveReportSelection(next)
      return next
    })
  }, [])
  const clearReportSel = useCallback(() => { setReportSel(EMPTY_REPORT_SEL); saveReportSelection(EMPTY_REPORT_SEL) }, [])
  const reportMarkOf = useCallback((id: string): ReportMark =>
    reportSel.detail.some((d) => d.id === id) ? 'detail'
    : reportSel.compare.some((d) => d.id === id) ? 'compare' : undefined, [reportSel])

  const yearButtons = getFixedYearButtons()

  // [접수현황 조회] 탭용: 풀로딩 (과거 데이터까지)
  // background=true → 스켈레톤 안 보여주고 백그라운드 갱신만
  // skipIfFresh=true → 5분 이내 데이터 있으면 fetch 스킵
  const fetchNotice = useCallback(async (fresh = false, background = false, skipIfFresh = false) => {
    if (skipIfFresh && Date.now() - lastFetchAt.current.notice < CACHE_TTL_MS) {
      return
    }
    if (!background) setLoading(true)
    else setBgRefreshing(true)
    try {
      const url = fresh ? '/api/apartments?fresh=1' : '/api/apartments'
      const res = await fetch(url, fresh ? { cache: 'no-store' } : undefined)
      const data = await res.json()
      setItems(data.items || [])
      setIsDummy(data.isDummy || false)
      lastFetchAt.current.notice = Date.now()
    } catch (e) {
      console.error(e)
    } finally {
      if (!background) setLoading(false)
      else setBgRefreshing(false)
    }
  }, [CACHE_TTL_MS])

  // [청약공고] 탭용: 가벼움 (limit=recent → 1페이지 = 1000건만)
  const fetchNoticeRecent = useCallback(async (fresh = false, background = false, skipIfFresh = false) => {
    if (skipIfFresh && Date.now() - lastFetchAt.current.noticeRecent < CACHE_TTL_MS) {
      return
    }
    if (!background) setNoticeLoading(true)
    else setBgRefreshing(true)
    try {
      const url = fresh
        ? '/api/apartments?limit=recent&fresh=1'
        : '/api/apartments?limit=recent'
      const res = await fetch(url, fresh ? { cache: 'no-store' } : undefined)
      const data = await res.json()
      setNoticeItems(data.items || [])
      setIsDummy(data.isDummy || false)
      setNoticeLoaded(true)
      lastFetchAt.current.noticeRecent = Date.now()
    } catch (e) {
      console.error(e)
    } finally {
      if (!background) setNoticeLoading(false)
      else setBgRefreshing(false)
    }
  }, [CACHE_TTL_MS])

  const fetchSpecialSupply = useCallback(async (fresh = true, background = false, skipIfFresh = false) => {
    if (skipIfFresh && Date.now() - lastFetchAt.current.spsply < CACHE_TTL_MS) {
      return
    }
    if (!background) setSpsplyLoading(true)
    else setBgRefreshing(true)
    try {
      const params = new URLSearchParams()
      if (fresh) params.set('fresh', '1')
      const res = await fetch(`/api/special-supply?${params.toString()}`, { cache: 'no-store' })
      const data = await res.json()
      setSpsplyItems(data.items || [])
      lastFetchAt.current.spsply = Date.now()
    } catch (e) {
      console.error('special-supply fetch error:', e)
    } finally {
      if (!background) setSpsplyLoading(false)
      else setBgRefreshing(false)
    }
  }, [CACHE_TTL_MS])

  const fetchCompetition = useCallback(async (kw = '', region = '전체', ymFrom = '', ymTo = '', background = false, skipIfFresh = false, fresh = false) => {
    if (skipIfFresh && Date.now() - lastFetchAt.current.cmpet < CACHE_TTL_MS) {
      return
    }
    if (!background) setCmpetLoading(true)
    else setBgRefreshing(true)
    try {
      const params = new URLSearchParams()
      if (kw) params.set('keyword', kw)
      if (region !== '전체') params.set('region', region)
      if (ymFrom) params.set('yearMonthFrom', ymFrom)
      if (ymTo) params.set('yearMonthTo', ymTo)
      if (fresh) params.set('fresh', '1') // 서버 캐시 무시

      const res = await fetch(
        `/api/competition?${params.toString()}`,
        { cache: 'no-store' }
      )
      const data = await res.json()
      setCmpetItems(data.items || [])
      setCmpetLoaded(true)
      lastFetchAt.current.cmpet = Date.now()
    } catch (e) {
      console.error(e)
    } finally {
      if (!background) setCmpetLoading(false)
      else setBgRefreshing(false)
    }
  }, [CACHE_TTL_MS])

  // === 경쟁률 조회 탭 일괄 엑셀 다운로드 ===
  // 현재 필터링된 결과(filteredCmpet)를 모두 엑셀로 다운로드
  // - 데이터 있는 단지만 (1순위 경쟁률 데이터 존재)
  // - 단지명 매 행 반복 + 단지별 합계 행
  const downloadBulkExcel = useCallback(async (
    filteredItems: CompetitionItem[],
    spsplyList: SpecialSupplyItem[],
    noticeList: ApartmentItem[],
    region: string,
    periodLabel: string
  ) => {
    setDownloadingBulk(true)
    try {
      // 공급세대수(청약홈 표시값) 보정용 — 공고번호별 Mdl 총공급(일반+특공) 조회.
      //   competition DB에는 1순위 모집세대(이월 포함)만 있어 특공 완전미달 주택형에서
      //   공급세대수가 부풀려짐 → Mdl 고정 공고값으로 정확히 맞춘다.
      let supplyTotalMap: Record<string, Record<string, number>> = {}
      try {
        const pblancNos = Array.from(
          new Set(
            filteredItems
              .map((i) => String(i.pblancNo || '').trim())
              .filter(Boolean)
          )
        )
        if (pblancNos.length > 0) {
          const stRes = await fetch('/api/supply-total', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pblancNos }),
          })
          if (stRes.ok) {
            const stJson = await stRes.json()
            supplyTotalMap = stJson.map || {}
          }
        }
      } catch (stErr) {
        console.error('[supply-total] 조회 실패, 기존 폴백 사용:', stErr)
      }

      // 데이터 있는 단지만 추출 + 페이로드 변환
      const houses = filteredItems
        .map((item) => {
          // 1순위 데이터 가공 (CompetitionCard와 동일 로직)
          const rank1 = item.houseTypes.filter((h) => h.rank === '1')
          if (rank1.length === 0) return null  // 1순위 데이터 없으면 제외

          // 주택형별 집계
          const typeMap = new Map<string, {
            type: string
            typeLabel: string
            suply: number
            rank1Applied: number
            rank1Local: number
            rank1Etc: number
            rank2Applied: number
          }>()

          rank1.forEach((h) => {
            const key = (h.type || '').trim()
            if (!key) return
            const typeLabel = key.replace(/^0*(\d+)\.?\d*([A-Za-z]*)$/, () => {
              const n = parseFloat(key)
              const suffix = key.match(/[A-Za-z]+$/)?.[0] || ''
              return Math.floor(n) + suffix.toUpperCase()
            })
            const reqCnt = parseInt(h.reqCnt || '0', 10)
            const suply = parseInt(h.suply || '0', 10)

            if (!typeMap.has(key)) {
              typeMap.set(key, { type: key, typeLabel, suply, rank1Applied: 0, rank1Local: 0, rank1Etc: 0, rank2Applied: 0 })
            }
            const entry = typeMap.get(key)!
            if (suply > entry.suply) entry.suply = suply
            entry.rank1Applied += reqCnt
            // 해당지역 / 기타지역(기타경기 포함) 분리 — 기존 화면 로직과 동일 기준
            if (h.reside === '해당지역') entry.rank1Local += reqCnt
            else entry.rank1Etc += reqCnt
          })

          // 2순위 누적
          item.houseTypes.filter((h) => h.rank === '2').forEach((h) => {
            const key = (h.type || '').trim()
            if (!key || !typeMap.has(key)) return
            typeMap.get(key)!.rank2Applied += parseInt(h.reqCnt || '0', 10)
          })

          if (typeMap.size === 0) return null

          // 특공 매칭 (공고번호 기준)
          // DB(competition API)가 함께 준 item.spsplyDetail 우선, 없으면 기존 special-supply 폴백.
          // 이후 계산 로직과 엑셀 출력 형식은 일절 변경 없음 (동일 구조라 그대로 동작).
          const matchedSpsply = item.spsplyDetail
            || spsplyList.find(s => String(s.pblancNo || '').trim() === String(item.pblancNo || '').trim())

          // 공고문 정보(typeDetails) 매칭 — 공고문상 공급세대수(announcedSuply) 추출용
          // ApartmentItem의 식별자는 'id' (= pblancNo와 동일 형식)
          const matchedNotice = noticeList.find(n => String(n.id || '').trim() === String(item.pblancNo || '').trim())

          const rows = Array.from(typeMap.values())
            .sort(byHouseType)
            .map((t) => {
              let spsplyAssigned = 0
              let spsplyApplied = 0
              if (matchedSpsply) {
                const ht = matchedSpsply.houseTypes.find(h => h.type.trim() === t.type.trim())
                if (ht) {
                  spsplyAssigned = ht.spsplyHshldco
                  for (const cat of ht.categories) {
                    if (cat.areaData) {
                      spsplyApplied += cat.areaData.해당 + cat.areaData.기타경기 + cat.areaData.기타지역
                    } else if (cat.instData) {
                      // 기관추천/이전기관: 결정 + 예비대상자(미결) — 청약홈 동일
                      spsplyApplied += cat.instData.결정 + cat.instData.미결
                    }
                  }
                }
              }
              // 공급세대수 = Mdl 총공급(일반+특공) 우선 — 청약홈 표시값과 정확히 일치(이월 무관).
              // 폴백 순서: supply-total(Mdl) → 현재공고 typeDetails → 0(엑셀 route에서 재폴백)
              let announcedSuply = 0
              const stType = supplyTotalMap[String(item.pblancNo || '').trim()]?.[t.type.trim()]
              if (typeof stType === 'number' && stType > 0) {
                announcedSuply = stType
              } else if (matchedNotice && matchedNotice.typeDetails) {
                const td = matchedNotice.typeDetails.find(d => d.type.trim() === t.type.trim())
                if (td) announcedSuply = td.suplyHshldco
              }
              return {
                type: t.type,
                typeLabel: t.typeLabel,
                announcedSuply,
                suply: t.suply,
                spsplyAssigned,
                spsplyApplied,
                rank1Applied: t.rank1Applied,
                rank1Local: t.rank1Local,
                rank1Etc: t.rank1Etc,
                rank2Applied: t.rank2Applied,
              }
            })

          return {
            houseName: item.houseName,
            region: item.region,
            rceptBgnde: item.rceptBgnde,
            rows,
          }
        })
        .filter((h): h is NonNullable<typeof h> => h !== null)

      if (houses.length === 0) {
        alert('경쟁률 데이터가 있는 단지가 없습니다.')
        setDownloadingBulk(false)
        return
      }

      const today = new Date()
      const yyyy = today.getFullYear()
      const mm = String(today.getMonth() + 1).padStart(2, '0')
      const dd = String(today.getDate()).padStart(2, '0')
      const reportDate = `${yyyy}-${mm}-${dd}`

      const payload = {
        reportDate,
        filterRegion: region,
        filterPeriod: periodLabel,
        houses,
      }

      const res = await fetch('/api/report-excel-bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })

      if (!res.ok) {
        throw new Error(`서버 응답 실패: ${res.status}`)
      }

      // 파일명 파싱
      let filename = `경쟁률조회_${yyyy}${mm}${dd}.xlsx`
      const cd = res.headers.get('Content-Disposition')
      if (cd) {
        const match = cd.match(/filename\*=UTF-8''([^;]+)/)
        if (match) {
          try { filename = decodeURIComponent(match[1]) } catch { /* 기본값 사용 */ }
        }
      }

      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } catch (e) {
      console.error('일괄 엑셀 다운로드 실패:', e)
      alert('엑셀 생성에 실패했습니다. 잠시 후 다시 시도해주세요.')
    } finally {
      setDownloadingBulk(false)
    }
  }, [])


  useEffect(() => {
    // 앱 진입 시 가벼운 청약공고 데이터만 로드 (최근 1000건)
    fetchNoticeRecent()
  }, [fetchNoticeRecent])

  useEffect(() => {
    const range = getRecent1MonthRange(new Date())
    setPeriodKey(range.key)
    setYearMonthFrom(range.from)
    setYearMonthTo(range.to)
    // 🚀 프리페치 지연: 첫 화면([청약공고])이 충분히 뜬 뒤 한 번만 조용히 당겨옴.
    //   - 경쟁률(8.7s)·특공(6.6s)은 무거우므로 첫 화면과 동시에 돌리지 않는다.
    //   - 9초 뒤 한 번만: 사용자가 [경쟁률 조회]/[접수현황 조회]를 누를 때쯤 캐시 준비.
    //   - 각 탭은 진입 시 자체 로딩 useEffect가 있으므로, 프리페치 실패해도 문제없음.
    const prefetchTimer = setTimeout(() => {
      fetchSpecialSupply(false, true)                       // 캐시 활용 + background
      fetchCompetition('', '전체', range.from, range.to, true) // background=true
      fetchNotice(false, true)                              // 풀 공고(연도별 탭용) background
    }, 9000)
    return () => clearTimeout(prefetchTimer)
  }, [])

  useEffect(() => {
    // 프리페치가 실패했거나 아직 안 됐을 때 보험용
    if (activeTab === 'competition' && !cmpetLoaded && yearMonthFrom && yearMonthTo) {
      fetchCompetition('', '전체', yearMonthFrom, yearMonthTo)
    }
    // 경쟁률 카드의 특공 데이터 통일을 위해 special-supply도 함께 로드
    if (activeTab === 'competition' && spsplyItems.length === 0) {
      fetchSpecialSupply(false)
    }
  }, [activeTab, cmpetLoaded, fetchCompetition, yearMonthFrom, yearMonthTo, fetchSpecialSupply, spsplyItems.length])

  // 접수현황 목록·보고서 단지 검색용 통합 목록:
  //   최근 1,000건(noticeItems, 2~3초)이 먼저 오고 전체(items, 60페이지)는 뒤에 오므로
  //   둘을 합쳐 "먼저 온 것부터 즉시" 보여준다. (이전엔 items만 써서 전체가 올 때까지 "0건"으로 보였음)
  const allNotices = useMemo(() => {
    if (items.length === 0) return noticeItems
    if (noticeItems.length === 0) return items
    const seen = new Set(items.map((i) => String(i.id || '').trim()))
    const extra = noticeItems.filter((n) => !seen.has(String(n.id || '').trim()))
    return extra.length ? [...items, ...extra] : items
  }, [items, noticeItems])
  const noticesLoading = (loading || noticeLoading || bgRefreshing) && allNotices.length === 0

  // 접수현황 탭 - 진입 시 캐시-퍼스트 (5분 이내 데이터면 fetch 스킵)
  // '이번 주' 선택일 때만 fresh, 그 외에는 캐시 활용
  useEffect(() => {
    if (activeTab !== 'thisweek') return
    const isThisWeekSelected = thisWeekPeriod === 'thisweek'
    // 전체 목록이 아직 없으면 9초 프리페치를 기다리지 않고 바로 백그라운드로 요청 (단지 검색·과거 단지용)
    if (items.length === 0) fetchNotice(false, true, true)

    // 기간에 따른 청약공고 데이터 로드 분기
    // (12m은 더 이상 없음, 연도 키만 풀 데이터 필요)
    const needsFullData = /^\d{4}$/.test(thisWeekPeriod) // '2021'~'2026' 등 연도 키

    // LIVE 시간대(평일 19:30~21:00) + 이번 주 선택 시에는 캐시 무시하고 강제 fresh
    const isLiveAndThisWeek = isThisWeekSelected && isLiveTime()

    if (isThisWeekSelected) {
      if (isLiveAndThisWeek) {
        // LIVE 시간대: 캐시 무시, 강제 fresh, 백그라운드
        fetchNoticeRecent(true, noticeItems.length > 0, false)
        fetchSpecialSupply(true, spsplyItems.length > 0, false)
        const range = getRecent1MonthRange(new Date())
        // fetchCompetition: background, skipIfFresh=false, fresh=true
        fetchCompetition('', '전체', range.from, range.to, cmpetItems.length > 0, false, true)
      } else {
        // 일반 시간대: 5분 이내 캐시면 스킵
        fetchNoticeRecent(false, noticeItems.length > 0, true)
        fetchSpecialSupply(false, spsplyItems.length > 0, true)
        const range = getRecent1MonthRange(new Date())
        fetchCompetition('', '전체', range.from, range.to, cmpetItems.length > 0, true)
      }
    } else {
      // 과거 기간: 데이터 있으면 백그라운드 갱신, 없으면 일반 로딩
      if (needsFullData) {
        fetchNotice(false, items.length > 0, true)
      } else {
        fetchNoticeRecent(false, noticeItems.length > 0, true)
      }
      fetchSpecialSupply(false, spsplyItems.length > 0, true)
      const ym = getPeriodYmRange(thisWeekPeriod)
      fetchCompetition('', '전체', ym.from, ym.to, cmpetItems.length > 0, true)
    }
  }, [activeTab, thisWeekPeriod])

  // 발표 시간대(평일 19:30~21:00)엔 30초마다 자동 새로고침 — '이번 주' 선택 시에만
  useEffect(() => {
    if (activeTab !== 'thisweek') return
    if (thisWeekPeriod !== 'thisweek') return
    if (!isLiveTime()) return

    const interval = setInterval(() => {
      // LIVE 갱신은 항상 fresh + 백그라운드 (서버/클라이언트 캐시 모두 무시)
      fetchNoticeRecent(true, true)
      fetchSpecialSupply(true, true)
      const range = getRecent1MonthRange(new Date())
      // fetchCompetition: background=true, skipIfFresh=false, fresh=true
      fetchCompetition('', '전체', range.from, range.to, true, false, true)
    }, 30000)

    return () => clearInterval(interval)
  }, [activeTab, thisWeekPeriod, fetchNoticeRecent, fetchSpecialSupply, fetchCompetition])

  // [청약공고] 탭: 가벼운 noticeItems 사용 + 접수마감 자동 제외 (진행/예정만)
  const filteredNotice = noticeItems
    .filter(item => item.status !== '접수마감')
    .filter(item => {
      const regionMatch = selectedRegion === '전체' || item.region === selectedRegion
      const statusMatch = selectedStatus === '전체' || item.status === selectedStatus
      return regionMatch && statusMatch
    })

  const filteredCmpet = cmpetItems.filter(item => {
    const regionMatch = cmpetRegion === '전체' || item.region === cmpetRegion
    const kwMatch = !keyword || item.houseName.includes(keyword)
    return regionMatch && kwMatch
  })

  return (
    <main className="min-h-screen pb-16" style={{ backgroundColor: "#03053E" }}>
      <header className="sticky top-0 z-10 shadow-lg" style={{ backgroundColor: "#03053E", borderBottom: "1px solid rgba(255,255,255,0.1)" }}>
        <div className="max-w-5xl mx-auto px-4 py-4 relative">
          <div className="flex items-center justify-center gap-3">
            <img src="/icon.ico" alt="청약홈" className="w-10 h-10 object-contain" />
            <span className="font-extrabold text-2xl md:text-3xl text-white">청약홈 요약</span>
          </div>

          <button
            onClick={() => {
              // 새로고침 버튼: 강제 fresh + 백그라운드 모드 (스켈레톤 안 깜빡임)
              if (activeTab !== 'home' && category !== 'apt') {
                setHomeRefresh((n) => n + 1)
              } else if (activeTab === 'home') {
                fetchNoticeRecent(true, noticeItems.length > 0)
                setHomeRefresh((n) => n + 1)
              } else if (activeTab === 'notice') {
                fetchNoticeRecent(true, noticeItems.length > 0)
              } else if (activeTab === 'competition') {
                fetchCompetition(keyword, cmpetRegion, yearMonthFrom, yearMonthTo, cmpetItems.length > 0)
              } else {
                // 접수현황 조회 탭
                const isThisWeekSelected = thisWeekPeriod === 'thisweek'
                const needsFullData = /^\d{4}$/.test(thisWeekPeriod) // 연도 키만 풀 데이터
                if (needsFullData) {
                  fetchNotice(true, items.length > 0)
                } else {
                  fetchNoticeRecent(true, noticeItems.length > 0)
                }
                fetchSpecialSupply(true, spsplyItems.length > 0)
                if (isThisWeekSelected) {
                  const range = getRecent1MonthRange(new Date())
                  fetchCompetition('', '전체', range.from, range.to, cmpetItems.length > 0)
                } else {
                  const ym = getPeriodYmRange(thisWeekPeriod)
                  fetchCompetition('', '전체', ym.from, ym.to, cmpetItems.length > 0)
                }
              }
            }}
            className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-blue-300 hover:text-white font-medium flex items-center gap-1"
          >
            🔄 새로고침
          </button>
        </div>

        <div className="max-w-5xl mx-auto px-4 flex gap-0 border-t border-gray-100">
          <button
            onClick={() => setActiveTab('home')}
            className={`flex-1 sm:flex-none px-2 sm:px-6 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${activeTab === 'home' ? 'border-blue-400 text-blue-300' : 'border-transparent text-gray-400 hover:text-white'}`}
          >
            🏠 홈
          </button>
          <button
            onClick={() => setActiveTab('notice')}
            className={`flex-1 sm:flex-none px-2 sm:px-6 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${activeTab === 'notice' ? 'border-blue-400 text-blue-300' : 'border-transparent text-gray-400 hover:text-white'}`}
          >
            📋 청약공고
          </button>
          <button
            onClick={() => setActiveTab('competition')}
            className={`flex-1 sm:flex-none px-2 sm:px-6 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${activeTab === 'competition' ? 'border-blue-400 text-blue-300' : 'border-transparent text-gray-400 hover:text-white'}`}
          >
            📊 경쟁률 조회
          </button>
          <button
            onClick={() => setActiveTab('thisweek')}
            className={`flex-1 sm:flex-none px-2 sm:px-6 py-3 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap ${activeTab === 'thisweek' ? 'border-blue-400 text-blue-300' : 'border-transparent text-gray-400 hover:text-white'}`}
          >
            📅 접수현황 조회
          </button>
        </div>
        {activeTab !== 'home' && (
          <div className="max-w-5xl mx-auto px-4 py-2.5 flex gap-2 overflow-x-auto">
            {([
              ['apt', 'APT 분양', '#2F6BFF'],
              ['rem', '무순위·재공급', '#FFC531'],
              ['ofc', '오피스텔·도시형', '#19D3BE'],
            ] as Array<['apt' | 'rem' | 'ofc', string, string]>).map(([c, label, color]) => (
              <button key={c} type="button" onClick={() => setCategory(c)}
                className="shrink-0 rounded-full px-4 py-1.5 text-xs sm:text-sm font-bold transition-colors"
                style={category === c
                  ? { background: color, color: c === 'apt' ? '#FFFFFF' : '#03053E', border: `1px solid ${color}` }
                  : { background: 'transparent', color: '#C9D3FF', border: '1px solid rgba(201,211,255,0.35)' }}>
                {label}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* 홈은 청약 스케줄 달력 폭 확보를 위해 1,280px, 나머지 탭은 기존 폭 */}
      <div className={`${activeTab === 'home' ? 'max-w-7xl' : 'max-w-5xl'} mx-auto px-4 pt-6`}>
        {activeTab === 'home' && (
          <HomeHub
            aptItems={noticeItems}
            aptLoading={noticeLoading && noticeItems.length === 0}
            onOpenCategory={(c) => { setCategory(c); setActiveTab('notice') }}
            refreshKey={homeRefresh}
          />
        )}

        <div className={`text-center mb-6 ${activeTab === 'home' ? 'hidden' : ''}`}>
          <p className="text-blue-100 text-sm">복잡한 아파트 청약 공고, 요약된 정보로 쉽고 빠르게 확인하세요.</p>
          {isDummy && activeTab === 'notice' && (
            <div className="mt-2 inline-block bg-amber-50 border border-amber-200 text-amber-700 text-xs px-3 py-1.5 rounded-full">
              ⚠️ 현재 샘플 데이터입니다. Vercel 환경변수에 API_KEY를 설정하면 실시간 데이터가 표시됩니다.
            </div>
          )}
        </div>

        {activeTab === 'notice' && category !== 'apt' && <ExtraNoticeTab cat={category} sub={extraSub[category]} onSub={onExtraSub} refreshKey={homeRefresh} />}
        {activeTab === 'competition' && category !== 'apt' && <ExtraCompetitionTab cat={category} sub={extraSub[category]} onSub={onExtraSub} mode="competition" refreshKey={homeRefresh} />}
        {activeTab === 'thisweek' && category !== 'apt' && <ExtraCompetitionTab cat={category} sub={extraSub[category]} onSub={onExtraSub} mode="thisweek" refreshKey={homeRefresh} />}

        {activeTab === 'notice' && category === 'apt' && (
          <>
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-6 space-y-3">
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-2">📍 지역 필터</p>
                <div className="grid grid-cols-5 sm:flex sm:flex-wrap gap-1.5 sm:gap-2">
                  {REGIONS.map(r => (
                    <button key={r} onClick={() => setSelectedRegion(r)} className={`filter-btn text-xs sm:text-sm px-2 sm:px-3 py-1.5 ${selectedRegion === r ? 'filter-btn-active' : 'filter-btn-inactive'}`}>
                      {r}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-2">📋 진행 상태</p>
                <div className="grid grid-cols-4 sm:flex sm:flex-wrap gap-1.5 sm:gap-2">
                  {STATUSES.map(s => (
                    <button key={s} onClick={() => setSelectedStatus(s)} className={`filter-btn text-xs sm:text-sm px-2 sm:px-3 py-1.5 ${selectedStatus === s ? 'filter-btn-active' : 'filter-btn-inactive'}`}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <p className="text-sm text-blue-100 mb-4">
              총 <span className="font-bold text-blue-600">{filteredNotice.length}건</span>의 청약 공고
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {noticeLoading && noticeItems.length === 0
                ? Array(6).fill(0).map((_, i) => <SkeletonCard key={i} />)
                : filteredNotice.length > 0
                  ? filteredNotice.map(item => <ApartmentCard key={item.id} item={item} />)
                  : (
                    <div className="col-span-3 text-center py-16 text-gray-400">
                      <div className="text-4xl mb-3">🔍</div>
                      <p>해당 조건의 청약 공고가 없습니다.</p>
                    </div>
                  )}
            </div>
          </>
        )}

        {activeTab === 'competition' && category === 'apt' && (
          <>
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-6 space-y-4">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={searchInput}
                  onChange={e => setSearchInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      setKeyword(searchInput)
                      fetchCompetition(searchInput, cmpetRegion, yearMonthFrom, yearMonthTo)
                    }
                  }}
                  placeholder="단지명 검색 (예: 래미안, 힐스테이트...)"
                  className="flex-1 border border-gray-200 rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-blue-400"
                />
                <button
                  onClick={() => {
                    setKeyword(searchInput)
                    fetchCompetition(searchInput, cmpetRegion, yearMonthFrom, yearMonthTo)
                  }}
                  className="bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-blue-700 transition-colors"
                >
                  검색
                </button>
              </div>

              <div>
                <p className="text-xs font-semibold text-gray-500 mb-2">📍 지역 필터</p>
                <div className="grid grid-cols-5 sm:flex sm:flex-wrap gap-1.5 sm:gap-2">
                  {REGIONS.map(r => (
                    <button
                      key={r}
                      onClick={() => {
                        setCmpetRegion(r)
                        fetchCompetition(keyword, r, yearMonthFrom, yearMonthTo)
                      }}
                      className={`filter-btn text-xs sm:text-sm px-2 sm:px-3 py-1.5 ${cmpetRegion === r ? 'filter-btn-active' : 'filter-btn-inactive'}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold text-gray-500 mb-2">🗓 기간 필터</p>
                <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  <button
                    onClick={() => {
                      const range = getRecent1MonthRange(new Date())
                      setPeriodKey(range.key)
                      setYearMonthFrom(range.from)
                      setYearMonthTo(range.to)
                      fetchCompetition(keyword, cmpetRegion, range.from, range.to)
                    }}
                    className={`filter-btn text-sm px-3 py-1.5 ${periodKey === 'recent1m' ? 'filter-btn-active' : 'filter-btn-inactive'}`}
                  >
                    1개월
                  </button>

                  {yearButtons.map(year => {
                    const range = getYearRange(year)
                    return (
                      <button
                        key={year}
                        onClick={() => {
                          setPeriodKey(range.key)
                          setYearMonthFrom(range.from)
                          setYearMonthTo(range.to)
                          fetchCompetition(keyword, cmpetRegion, range.from, range.to)
                        }}
                        className={`filter-btn text-sm px-3 py-1.5 ${periodKey === range.key ? 'filter-btn-active' : 'filter-btn-inactive'}`}
                      >
                        {year}년
                      </button>
                    )
                  })}
                </div>

                <p className="text-xs text-gray-400 mt-2">
                  조회 범위: <span className="font-semibold text-gray-600">{formatYm(yearMonthFrom)}</span>
                  {' '}~{' '}
                  <span className="font-semibold text-gray-600">{formatYm(yearMonthTo)}</span>
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              <p className="text-sm text-blue-100">
                총 <span className="font-bold text-blue-600">{filteredCmpet.length}건</span>의 경쟁률 데이터
                <span className="text-xs text-gray-400 ml-2">(1순위 해당지역 기준 / {formatYm(yearMonthFrom)} ~ {formatYm(yearMonthTo)})</span>
              </p>
              <button
                onClick={() => {
                  // 기간 라벨 만들기 (예: "2025년" / "최근1년")
                  const periodLabel = (() => {
                    if (periodKey === 'recent1m') return '최근1개월'
                    if (periodKey === 'recent1y') return '최근1년'
                    if (/^\d{4}$/.test(periodKey)) return `${periodKey}년`
                    return periodKey
                  })()
                  downloadBulkExcel(filteredCmpet, spsplyItems, noticeItems, cmpetRegion, periodLabel)
                }}
                disabled={downloadingBulk || cmpetLoading || filteredCmpet.length === 0}
                className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white px-3 py-2 rounded-lg text-xs font-semibold transition-colors shadow"
                title={filteredCmpet.length === 0 ? '다운로드할 데이터가 없습니다' : '필터 결과를 엑셀로 일괄 다운로드'}
              >
                {downloadingBulk ? '⏳ 생성 중...' : '📊 엑셀 다운로드'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {cmpetLoading
                ? Array(6).fill(0).map((_, i) => <SkeletonCard key={i} />)
                : filteredCmpet.length > 0
                  ? filteredCmpet.map(item => {
                      // 특공: DB(competition API)가 함께 준 spsplyDetail 우선 사용.
                      // (과거 special-supply 별도 호출 결과는 폴백으로만)
                      const matchedSpsply = item.spsplyDetail
                        || spsplyItems.find(s => String(s.pblancNo || '').trim() === String(item.pblancNo || '').trim())
                        || null
                      return <CompetitionCard key={item.pblancNo} item={item} specialSupply={matchedSpsply} />
                    })
                  : (
                    <div className="col-span-3 text-center py-16 text-gray-400">
                      <div className="text-4xl mb-3">📊</div>
                      <p>검색 결과가 없습니다.</p>
                    </div>
                  )}
            </div>
          </>
        )}

        {/* ===== 금주 접수현황 탭 ===== */}
        {activeTab === 'thisweek' && category === 'apt' && (
          <div className="lg:flex lg:gap-4 lg:items-start">
          <div className="lg:w-72 lg:flex-shrink-0 lg:sticky lg:top-4 lg:order-last mb-4 lg:mb-0">
            <ReportBuilderPanel selection={reportSel} onToggle={toggleReportSel} onClear={clearReportSel} allItems={allNotices} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="bg-white rounded-2xl p-4 shadow-sm border border-gray-100 mb-6 space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-gray-700 mb-1">📅 접수현황 조회</p>
                  {bgRefreshing && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-gray-400">
                      <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse"></span>
                      갱신 중
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500">
                  {(() => {
                    const { start, end, label } = getPeriodRange(thisWeekPeriod)
                    return `${label} · ${formatDate(start.toISOString().slice(0, 10))} ~ ${formatDate(end.toISOString().slice(0, 10))}`
                  })()}
                </p>
                {thisWeekPeriod === 'thisweek' && isLiveTime() && (
                  <div className="mt-2 inline-flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-3 py-1 rounded-full">
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                    </span>
                    <span className="text-xs font-bold text-rose-700">LIVE - 결과 발표 중</span>
                  </div>
                )}
              </div>

              {/* 단지명 검색 */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={thisWeekSearchInput}
                  onChange={e => setThisWeekSearchInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') {
                      setThisWeekKeyword(thisWeekSearchInput)
                    }
                  }}
                  placeholder="단지명 검색 (예: 래미안, 힐스테이트...)"
                  className="flex-1 border border-gray-200 rounded-xl px-4 py-2 text-sm focus:outline-none focus:border-blue-400"
                />
                <button
                  onClick={() => setThisWeekKeyword(thisWeekSearchInput)}
                  className="bg-blue-600 text-white px-4 py-2 rounded-xl text-sm font-semibold hover:bg-blue-700 transition-colors"
                >
                  검색
                </button>
                {thisWeekKeyword && (
                  <button
                    onClick={() => {
                      setThisWeekKeyword('')
                      setThisWeekSearchInput('')
                    }}
                    className="bg-gray-100 text-gray-600 px-3 py-2 rounded-xl text-sm font-medium hover:bg-gray-200 transition-colors"
                    title="검색어 초기화"
                  >
                    ✕
                  </button>
                )}
              </div>

              {/* 지역 필터 */}
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-2">📍 지역 필터</p>
                <div className="grid grid-cols-5 sm:flex sm:flex-wrap gap-1.5 sm:gap-2">
                  {REGIONS.map(r => (
                    <button
                      key={r}
                      onClick={() => setThisWeekRegion(r)}
                      className={`filter-btn text-xs sm:text-sm px-2 sm:px-3 py-1.5 ${thisWeekRegion === r ? 'filter-btn-active' : 'filter-btn-inactive'}`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              {/* 기간 필터 */}
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-2">🗓 기간 필터</p>
                <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  {PERIOD_BUTTONS.map(p => (
                    <button
                      key={p.key}
                      onClick={() => setThisWeekPeriod(p.key)}
                      className={`filter-btn text-xs sm:text-sm px-2 sm:px-3 py-1.5 ${thisWeekPeriod === p.key ? 'filter-btn-active' : 'filter-btn-inactive'}`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {thisWeekPeriod !== 'thisweek' && (
                  <p className="text-[10px] text-gray-400 mt-2">
                    ※ 과거 기간은 데이터 제공 범위에 따라 일부 단지의 특별공급/경쟁률 정보가 누락될 수 있습니다.
                  </p>
                )}
              </div>
            </div>

            {(() => {
              const thisWeekItems = allNotices
                .filter(i => isInPeriod(i.rceptBgnde, i.rceptEndde, thisWeekPeriod))
                .filter(i => thisWeekRegion === '전체' || i.region === thisWeekRegion)
                .filter(i => !thisWeekKeyword || i.name.includes(thisWeekKeyword))
              const periodLabel = getPeriodRange(thisWeekPeriod).label
              return (
                <>
                  <p className="text-sm text-blue-100 mb-4">
                    {noticesLoading
                      ? <span className="font-bold text-white">공고 목록 불러오는 중…</span>
                      : <>총 <span className="font-bold text-white">{thisWeekItems.length}건</span>의 단지</>}
                    <span className="text-xs text-blue-200/80 ml-2">
                      (기간: {periodLabel}
                      {thisWeekRegion !== '전체' && ` / 지역: ${thisWeekRegion}`}
                      {thisWeekKeyword && ` / 검색: ${thisWeekKeyword}`}
                      )
                    </span>
                  </p>
                  <div className="flex flex-col gap-4">
                    {/* 첫 진입(데이터 없음) + 로딩 중일 때만 스켈레톤 */}
                    {noticesLoading || (spsplyLoading && allNotices.length === 0) ? (
                      Array(3).fill(0).map((_, i) => <SkeletonCard key={i} />)
                    ) : thisWeekItems.length > 0 ? (
                      thisWeekItems.map(notice => {
                        const noticeKey = String(notice.id || '').trim()
                        const matched = spsplyItems.find(s => String(s.pblancNo || '').trim() === noticeKey) || null
                        const matchedCmpet = cmpetItems.find(c => String(c.pblancNo || '').trim() === noticeKey) || null
                        return (
                          <ThisWeekCard
                            key={notice.id}
                            notice={notice}
                            specialSupply={matched}
                            competition={matchedCmpet}
                            reportMark={reportMarkOf(noticeKey)}
                            onToggleReport={(kind, n) => toggleReportSel(kind, { id: String(n.id || '').trim(), name: n.name, region: n.region })}
                          />
                        )
                      })
                    ) : (
                      <div className="col-span-3 text-center py-16 text-gray-300">
                        <div className="text-4xl mb-3">📅</div>
                        <p>{periodLabel} 접수 단지가 없습니다.</p>
                        {(thisWeekKeyword || thisWeekRegion !== '전체') && (
                          <p className="text-xs mt-2 text-gray-400">필터를 초기화해보세요.</p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )
            })()}
          </div>
          </div>
        )}
      </div>

      <footer className="mt-12 text-center text-xs text-blue-200/60">
        <p>데이터 출처: 공공데이터포털 청약홈 API</p>
        <p className="mt-1">
          <a href="https://www.applyhome.co.kr" target="_blank" rel="noopener noreferrer" className="hover:text-white">
            청약홈 바로가기 →
          </a>
        </p>
      </footer>
    </main>
  )
}