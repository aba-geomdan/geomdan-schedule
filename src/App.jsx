import React, { useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react'
import ReactDOM from 'react-dom/client'
import { createPortal } from 'react-dom'
import { createClient } from '@supabase/supabase-js'


/* ═════════════════ db.js ═════════════════ */

const SUPABASE_URL = 'https://vdubgrxwijydwfabwpnk.supabase.co'
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || ''

const hasKey = !!ANON

// 키가 없으면 createClient 가 예외를 던져 앱이 통째로 죽습니다.
// 빈 화면 대신 안내를 띄우려고 더미 키로 만들어 둡니다.
// 로그인은 그 창(탭)에서만 유지 — 창을 닫으면 풀립니다 (통합본과 같은 방식).
//   공용 컴퓨터에서 원장님 로그인이 남아 다음 사람에게 원장님 화면이 열리는 일을 막습니다.
const _tabStorage = (() => {
  try {
    const s = window.sessionStorage
    const k = '__t'
    s.setItem(k, '1')
    s.removeItem(k)
    return s
  } catch (e) {
    return undefined // sessionStorage를 못 쓰는 브라우저면 기본값(메모리) 사용
  }
})()
// 예전 방식(창을 닫아도 유지)으로 남아 있던 로그인 기록은 이 브라우저에서 한 번만 지웁니다
//   (매번 지우면 같은 주소의 다른 검단ABA 앱 로그인까지 풀려서, 처음 한 번만 정리하고 표시를 남김)
try {
  const LS_DONE = 'sched-ls-auth-cleared'
  if (!window.localStorage.getItem(LS_DONE)) {
    window.localStorage.removeItem('sb-vdubgrxwijydwfabwpnk-auth-token')
    window.localStorage.setItem(LS_DONE, '1')
  }
} catch (e) {}
// 통합본이 방금 넘겨준 로그인이 있으면, 이 창에 남은 예전 로그인은 시작 전에 지웁니다
//   (다른 사람 로그인이 잠깐이라도 살아나지 않게)
try {
  if (window.sessionStorage.getItem('sched-handoff')) window.sessionStorage.removeItem('sb-vdubgrxwijydwfabwpnk-auth-token')
} catch (e) {}
const supabase = createClient(SUPABASE_URL, ANON || 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, storage: _tabStorage },
})

// ---- 도메인 가드 ----
function domainGuard() {
  const h = location.hostname
  const ok =
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === 'aba-geomdan.github.io'
  if (!ok) {
    document.body.innerHTML =
      '<div style="padding:40px;text-align:center;font-size:15px">허용되지 않은 도메인입니다.</div>'
    throw new Error('domain not allowed')
  }
}

// ---- 공통 ----
const ok = ({ data, error }) => {
  if (error) throw error
  return data
}

// 월 이동 (+1, -1)
const shiftYm = (ym, n) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

// 청구 기준월: 매달 20일부터는 다음 달을 기본으로 보여줍니다 (월초 결제 대비)
const defaultBillingYm = () => {
  const t = new Date()
  const cur = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`
  return t.getDate() >= 20 ? shiftYm(cur, 1) : cur
}

// 마감 기준월: 매달 10일까지는 지난달을 기본으로 (지난달 마감을 처리하는 시기)
const defaultClosingYm = () => {
  const t = new Date()
  const cur = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`
  return t.getDate() <= 10 ? shiftYm(cur, -1) : cur
}

const daysSince = (iso) =>
  Math.floor((Date.now() - new Date(iso + 'T00:00:00').getTime()) / 86400000)

const ymOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

const isoOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const hhmm = (t) => (t || '').slice(0, 5)   // 입력칸 · 내부 비교용 (24시간 그대로)

// 화면 · 인쇄용 12시간 표기 (새벽 수업이 없어 오전/오후는 안 붙입니다)
//   13 → 1시,  14:30 → 2:30
const h12 = (h) => ((Math.floor(Number(h)) + 11) % 12) + 1
const hourLabel = (h) => `${h12(h)}시`
const clock = (t) => {
  if (!t) return ''
  const [H, M] = String(t).slice(0, 5).split(':')
  return `${h12(H)}:${M}`
}

const minutesBetween = (a, b) => {
  const [h1, m1] = a.split(':').map(Number)
  const [h2, m2] = b.split(':').map(Number)
  return h2 * 60 + m2 - (h1 * 60 + m1)
}

const won = (n) => (n || 0).toLocaleString('ko-KR')

// 브라우저·서버가 돌려주는 영어 오류 문구를 한국어로 (모르는 문구는 그대로)
const koError = (raw) => {
  const m = String(raw || '')
  if (/failed to fetch|networkerror|network request failed|load failed|fetch failed|err_internet|err_network/i.test(m))
    return '인터넷 연결이 잠깐 끊겼습니다. 연결을 확인한 뒤 다시 해 주세요'
  if (/timeout|timed out/i.test(m)) return '서버 응답이 늦습니다. 잠시 뒤 다시 해 주세요'
  if (/invalid login credentials/i.test(m)) return '이메일 또는 비밀번호가 맞지 않습니다'
  if (/email not confirmed/i.test(m)) return '이메일 인증이 아직 안 된 계정입니다'
  if (/jwt expired|invalid jwt|refresh token|session (not found|expired)|auth session missing/i.test(m))
    return '로그인이 만료됐습니다. 다시 로그인해 주세요'
  if (/too many requests|rate limit/i.test(m)) return '요청이 너무 많습니다. 잠시 뒤 다시 해 주세요'
  if (/permission denied|row-level security|not allowed|forbidden/i.test(m)) return '이 작업을 할 권한이 없습니다'
  if (/^internal server error|status of 5\d\d/i.test(m)) return '서버에 문제가 생겼습니다. 잠시 뒤 다시 해 주세요'
  // 일부 수업 기능은 partial_lesson.sql 을 Supabase에서 먼저 실행해야 합니다
  if (/(mark_partial|report_partial)/i.test(m) && /could not find|does not exist|schema cache/i.test(m))
    return '원장님께 알려 주세요 — 일부 수업 기능이 DB에 아직 없습니다. Supabase SQL Editor에서 partial_lesson.sql을 먼저 실행해 주세요' // ★ [4차 시간표 33]
  if (/move_lesson_oneday/i.test(m) && /could not find|does not exist|schema cache/i.test(m))
    return '원장님께 알려 주세요 — 이 날만 시간 바꾸기 기능이 DB에 아직 없습니다. Supabase SQL Editor에서 이 날만 시간 바꾸기 SQL을 먼저 실행해 주세요' // ★ [4차 시간표 33]
  if (/refund_with_cancel/i.test(m) && /could not find|does not exist|schema cache/i.test(m))
    return '원장님께 알려 주세요 — 환불 + 수업 취소 기능이 DB에 아직 없습니다. Supabase SQL Editor에서 refund_cancel.sql을 먼저 실행해 주세요' // ★ [4차 시간표 33]
  return m
}

// ---- 인증 ----
async function signIn(email, password) {
  setHandoffUser(null) // 직접 로그인하면 통합본에서 넘겨받은 로그인이 아님
  handoffNote = ''
  return ok(await supabase.auth.signInWithPassword({ email, password }))
}
// ---- 통합본 [시간표 앱 열기]로 넘겨받는 로그인 ----
//   통합본은 로그인할 때 같은 계정으로 '시간표 앱 전용' 로그인을 하나 더 받아 자기 창에 두고,
//   [시간표 앱 열기]를 누르면 그것을 이 창에 넘겨 줍니다 (비밀번호는 어디에도 저장하지 않음).
const HANDOFF_KEY = 'sched-handoff'
const TONG_KEY = 'sb-aba-auth-session' // 통합본 로그인 칸 (창을 열 때 브라우저가 복사해 오는 수가 있어 지움)
const SB_KEY = 'sb-vdubgrxwijydwfabwpnk-auth-token' // 이 앱의 로그인 칸 (supabase 기본 이름)
// 이 창의 로그인이 통합본에서 넘겨받은 것이면 그 사람 id (새로고침해도 남도록 창 저장소에)
const HANDOFF_USER_KEY = 'sched-handoff-user'
const getHandoffUser = () => {
  try {
    return window.sessionStorage.getItem(HANDOFF_USER_KEY) || null
  } catch (e) {
    return null
  }
}
const setHandoffUser = (id) => {
  try {
    if (id) window.sessionStorage.setItem(HANDOFF_USER_KEY, id)
    else window.sessionStorage.removeItem(HANDOFF_USER_KEY)
  } catch (e) {}
}
const readJSON = (st, k) => {
  try {
    return JSON.parse(st.getItem(k) || 'null')
  } catch (e) {
    return null
  }
}
const ownSession = () => readJSON(window.sessionStorage, SB_KEY)
// 설문 메뉴(틀 안 설문 화면)가 이 창에 남긴 로그인도 같이 지움 — 로그아웃 뒤 다른 사람이 설문을 열지 못하게
function clearSurveyLogin() {
  try {
    ;['sb-rein-auth-session', 'rein-handoff', 'rein-handoff-used', 'rein-bad-pass'].forEach((k) => window.sessionStorage.removeItem(k))
  } catch (e) {}
}

async function signOut() {
  if (getHandoffUser()) {
    // 통합본에서 넘겨받은 로그인: 이 창에서만 지웁니다. 통합본은 그대로 로그인돼 있으므로
    //   통합본에서 다시 [시간표 앱 열기]를 누르면 바로 열립니다 (통합본에서 로그아웃하면 그때 모두 끊김)
    try {
      window.sessionStorage.removeItem(SB_KEY)
      clearSurveyLogin()
    } catch (e) {}
    setHandoffUser(null)
    window.location.reload()
    return
  }
  // 직접 로그인한 경우: 이 창의 로그인만 끝냅니다 (통합본에 로그인된 것까지 끊지 않게)
  await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  try {
    window.sessionStorage.removeItem(SB_KEY)
    clearSurveyLogin()
  } catch (e) {}
  // 앞 사람 화면(불러온 명단·급여 등)이 다음 로그인에 남지 않도록 새로고침
  window.location.reload()
}

// 로그인 화면 아래에 띄우는 '통합본에서 넘겨받기' 상태 (문제 찾기용)
let handoffNote = ''
async function takeHandoff() {
  let h = null
  try {
    h = readJSON(window.sessionStorage, HANDOFF_KEY)
    window.sessionStorage.removeItem(HANDOFF_KEY)
    window.sessionStorage.removeItem(TONG_KEY)
  } catch (e) {
    h = null
  }
  if (!h || !h.access_token || !h.refresh_token) {
    handoffNote = '통합본에서 넘겨받기: 받은 열쇠가 비어 있음'
    return null
  }
  // 넘겨받은 것이 있으면 그것이 우선입니다 (이 창에 다른 사람 로그인이 남아 있어도 바꿔 씀)
  const { data, error } = await supabase.auth.setSession({ access_token: h.access_token, refresh_token: h.refresh_token })
  if (error || !data?.session) {
    handoffNote = `통합본에서 넘겨받기: 열쇠는 받았지만 로그인 실패 (${error?.status || ''} ${error?.message || '세션 없음'})`
    return null
  }
  setHandoffUser(data.session.user?.id || null)
  giveBackHandoff(data.session) // 넘겨받으며 열쇠가 바뀌었을 수 있어 바로 한 번 돌려줌
  return data.session
}
// 이 창의 열쇠가 갱신되면 통합본 창에도 새 열쇠를 돌려줍니다 (이 창을 닫았다 다시 열어도 바로 열리게).
//   통합본 창에 지금 로그인된 사람이 이 창 사람과 같을 때만.
function giveBackHandoff(session) {
  try {
    const handoffUser = getHandoffUser()
    if (!session || !handoffUser || session.user?.id !== handoffUser) return
    const op = window.opener
    if (!op || op.closed) return
    const tong = readJSON(op.sessionStorage, TONG_KEY)
    if (!tong || tong.user?.id !== handoffUser) return
    op.sessionStorage.setItem(
      HANDOFF_KEY,
      JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, user_id: handoffUser })
    )
  } catch (e) {}
}
async function getSession() {
  // 통합본이 방금 넘겨준 로그인이 있으면 그것부터
  let hasHandoff = false
  try {
    hasHandoff = !!window.sessionStorage.getItem(HANDOFF_KEY)
  } catch (e) {}
  if (hasHandoff) {
    // 넘겨받기에 실패하면 로그인 화면 (이 창에 남아 있던 다른 로그인으로 돌아가지 않음)
    return await takeHandoff().catch((e) => {
      handoffNote = `통합본에서 넘겨받기: 오류 (${e?.message || e})`
      return null
    })
  }
  const { data } = await supabase.auth.getSession()
  if (!data.session) {
    let opened = false
    try {
      opened = !!window.opener
    } catch (e) {}
    // 통합본에서 연 창일 때만 안내 (직접 연 사람에게는 띄우지 않음)
    handoffNote = opened ? '통합본에서 넘겨받기: 창은 통합본에서 열렸지만 열쇠가 전달되지 않음' : ''
  }
  return data.session || null
}
// 통합본에서 로그아웃하면 통합본이 알려 줍니다 → 같은 사람이 로그인된 시간표 창은 로그인을 지움
//   (통합본을 새로고침했거나 다른 탭에서 연 시간표 창도 받도록 같은 주소 전체에 알림)
try {
  const ch = new BroadcastChannel('aba-logout')
  ch.onmessage = (ev) => {
    const uid = ev?.data?.uid
    const mine = ownSession()?.user?.id
    if (uid && mine && uid === mine) {
      try {
        window.sessionStorage.removeItem(SB_KEY)
        clearSurveyLogin()
        window.sessionStorage.removeItem(HANDOFF_USER_KEY)
      } catch (e) {}
      window.location.reload()
    }
  }
} catch (e) {}
// 창을 다시 볼 때 서버에서 로그인이 끊겼는지 확인 (통합본 로그아웃 알림을 못 받은 경우 대비)
let _lastCheck = 0
try {
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || Date.now() - _lastCheck < 60000) return
    _lastCheck = Date.now()
    if (!ownSession()) return
    const { error } = await supabase.auth.getUser()
    if (error && (error.status === 401 || error.status === 403 || /session/i.test(error.message || ''))) {
      try {
        window.sessionStorage.removeItem(SB_KEY)
        clearSurveyLogin()
        window.sessionStorage.removeItem(HANDOFF_USER_KEY)
      } catch (e) {}
      window.location.reload()
    }
  })
} catch (e) {}

// 급여 비율(pay_rate)은 여기서 읽지 않습니다 — 원장님 전용 staff_pay_rates로만
const STAFF_COLS = 'id, auth_user_id, name, role, active, sort_order, created_at, color_idx'

async function loadMe() {
  const isAdmin = ok(await supabase.rpc('is_admin'))
  let staff = ok(
    await supabase.from('staff').select(STAFF_COLS).order('sort_order')
  )
  // 원장님은 선생님 관리 화면용 급여 비율을 함께 (못 불러오면 비율 칸만 잠금)
  if (isAdmin) staff = await withPayRates(staff).catch(() => staff)
  // 서버에 묻지 않고 이 창의 로그인에서 내 번호를 읽습니다 (인터넷이 잠깐 끊겨도 '명단에 없는 계정'으로 보이지 않게)
  const { data: sd } = await supabase.auth.getSession()
  const uid = sd?.session?.user?.id
  if (!uid) throw new Error('로그인이 만료됐습니다. 다시 로그인해 주세요')
  const mine = staff.find((s) => s.auth_user_id === uid) || null
  return { isAdmin: !!isAdmin, staff, me: mine }
}

// ---- 조회 ----
// 수업 몇 개를 번호로 (지난달 이전 결강 칸을 찾을 때)
async function loadSessionsByIds(ids) {
  if (!ids.length) return []
  return ok(await supabase.from('v_sessions').select('*').in('id', ids))
}
// 보강 칸의 급여 가격 (원래 결강 수업 가격 — 서버 급여 계산과 같은 값)
async function loadPayPrice(id) {
  return ok(await supabase.rpc('pay_price', { p_id: id }))
}
async function loadSessions(from, to) {
  return ok(
    await supabase
      .from('v_sessions')
      .select('*')
      .gte('d', from)
      .lte('d', to)
      .order('d')
      .order('start_time')
  )
}

async function loadToday() {
  return ok(await supabase.from('v_my_today').select('*'))
}

async function loadUnmadeUp() {
  return ok(await supabase.from('v_unmade_up').select('*'))
}

async function loadStudents() {
  return ok(
    await supabase.from('students').select('*').order('sort_order')
  )
}

async function loadPrograms() {
  return ok(await supabase.from('programs').select('*').eq('active', true).order('sort_order'))
}

async function loadBilling(ym) {
  return ok(await supabase.rpc('billing_lines', { p_ym: ym }))
}

async function loadBillingByStaff(ym) {
  return ok(await supabase.rpc('billing_by_staff', { p_ym: ym }))
}

async function loadPayments(ym) {
  return ok(await supabase.rpc('payment_status', { p_ym: ym }))
}

async function loadRevenue() {
  return ok(await supabase.rpc('monthly_revenue'))
}

async function addDeposit(studentId, { amount, date, method, memo, voucherKind, forYm }) {
  return ok(
    await supabase.rpc('add_deposit', {
      p_student: studentId, p_amount: amount,
      p_date: date, p_method: method ?? null, p_memo: memo ?? null,
      p_voucher_kind: method === '바우처' ? voucherKind ?? null : null,
      p_for_ym: method === '바우처' ? forYm ?? null : null,
    })
  )
}

// 입금 내역 한 장 인쇄용: 그 달 받은 입금 + 그 달분 바우처
async function loadDepositsInMonth(ym) {
  return ok(await supabase.rpc('deposits_in_month', { p_ym: ym }))
}

// 본인부담금 (연말정산 서류) · 달별 매출
async function loadCopayYear(year) {
  return ok(await supabase.rpc('copay_year', { p_year: year }))
}
async function loadRevenueByMonth() {
  return ok(await supabase.rpc('revenue_by_month'))
}

async function addRefund(studentId, { amount, date, method, memo }) {
  return ok(
    await supabase.rpc('add_refund', {
      p_student: studentId, p_amount: amount,
      p_date: date, p_method: method ?? null, p_memo: memo ?? null,
    })
  )
}

// 환불할 때 빠지는 수업 같이 취소 — refund_cancel.sql 을 실행해야 동작합니다
//   SQL 실행 전이면 null (환불 창은 예전처럼 돈만 환불)
async function loadRefundLessons(studentId, ym) {
  const { data, error } = await supabase.rpc('refund_lessons', { p_student: studentId, p_ym: ym })
  // SQL을 아직 안 넣어 함수가 없을 때만 null — 인터넷이 끊긴 것 같은 다른 오류는 그대로 알림
  if (error && /could not find|does not exist|schema cache/i.test(error.message || '')) return null
  return ok({ data, error })
}
async function refundWithCancel(studentId, ym, sessionIds, { amount, date, method, memo }) {
  return ok(
    await supabase.rpc('refund_with_cancel', {
      p_student: studentId, p_ym: ym, p_sessions: sessionIds, p_amount: amount,
      p_date: date, p_method: method ?? null, p_memo: memo ?? null,
    })
  )
}

// 방 배정표 (관리 화면) — room_board.sql 을 실행해야 동작합니다. 실행 전이면 null
async function loadRoomBoard() {
  const { data, error } = await supabase.rpc('room_board_list')
  if (error && /could not find|does not exist|schema cache/i.test(error.message || '')) return null
  return ok({ data, error }) || []
}
async function setRoomCell(room, weekday, half, staffId) {
  return ok(await supabase.rpc('set_room_cell', { p_room: room, p_weekday: weekday, p_half: half, p_staff: staffId ?? null }))
}

async function removeDeposit(id) {
  return ok(await supabase.rpc('remove_deposit', { p_id: id }))
}
// 환불+수업취소 기록이 취소했던 수업 (지우면 되살아나는 수업 — 선생님께 알릴 때 씀)
async function loadDepositCancelSessions(id) {
  return ok(await supabase.rpc('deposit_cancel_sessions', { p_id: id })) || []
}

async function depositHistory(studentId) {
  return ok(await supabase.rpc('deposit_history', { p_student: studentId }))
}

async function loadPayroll(ym) {
  return ok(await supabase.rpc('payroll', { p_ym: ym }))
}

async function loadPayrollDetail(ym, staffId) {
  return ok(await supabase.rpc('payroll_detail', { p_ym: ym, p_staff: staffId }))
}

// 선생님 관리
async function staffAdd(name) {
  return ok(await supabase.rpc('staff_add', { p_name: name }))
}
async function staffRename(id, name) {
  return ok(await supabase.rpc('staff_rename', { p_id: id, p_name: name }))
}
async function staffSetActive(id, active) {
  return ok(await supabase.rpc('staff_set_active', { p_id: id, p_active: active }))
}
async function staffMove(id, dir) {
  return ok(await supabase.rpc('staff_move', { p_id: id, p_dir: dir }))
}
async function staffLinkLogin(id, email) {
  return ok(await supabase.rpc('staff_link_login', { p_id: id, p_email: email }))
}
async function loadStaffLogins() {
  return ok(await supabase.rpc('staff_logins'))
}
async function withPayRates(rows) {
  const rates = ok(await supabase.rpc('staff_pay_rates'))
  const byId = new Map((rates || []).map((r) => [String(r.staff_id), r]))
  // pay_rate: 이번 달 비율 / next_from · next_rate: 뒤 달로 미리 정해 둔 비율 (없으면 null)
  return (rows || []).map((x) => {
    const r = byId.get(String(x.id))
    return {
      ...x, pay_rate: r ? r.pay_rate : null, next_from: r?.next_from || null, next_rate: r ? r.next_rate ?? null : null,
      // 시급 선생님 (비어 있으면 비율 방식) — hourly_pay.sql 실행 전이면 늘 비어 있음
      hourly: r?.hourly ?? null, next_hourly: r?.next_hourly ?? null,
    }
  })
}
async function loadStaffList() {
  const rows = ok(await supabase.from('staff').select(STAFF_COLS).order('sort_order'))
  return withPayRates(rows)
}

async function setPayRate(staffId, rate, fromYm) {
  return ok(await supabase.rpc('set_pay_rate', { p_staff: staffId, p_rate: rate, p_from: fromYm || null }))
}
// 시급 선생님: 급여 = 회기 × 시급
async function setPayHourly(staffId, hourly, fromYm) {
  return ok(await supabase.rpc('set_pay_hourly', { p_staff: staffId, p_hourly: hourly, p_from: fromYm || null }))
}
// 급여 방식 글자: '60%' · '시급 25,000원' · null
const payLabel = (rate, hourly) => (hourly != null ? `시급 ${won(hourly)}원` : rate != null ? `${Math.round(rate * 1000) / 10}%` : null)
// 지난달이 아직 마감 전이면 그 달('YYYY-MM'), 아니면 null — 비율을 바꿀 때 언제부터인지 물어보려고
async function unclosedPrevMonth(staffId) {
  return ok(await supabase.rpc('unclosed_prev_month', { p_staff: staffId }))
}
// 앞날짜로 저장해 둔 퇴소·휴원을 그날이 되면 반영
async function applyPendingStatus() {
  const { error } = await supabase.rpc('apply_pending_status')
  return !error
}
// 수강료 가격표
async function loadPriceTable() {
  return ok(await supabase.rpc('price_table'))
}
async function setPrice(program, tier, fromYm, price) {
  return ok(await supabase.rpc('set_price', { p_program: program, p_tier: tier, p_from: fromYm, p_price: price }))
}
async function loadPriceOverrides() {
  return ok(await supabase.rpc('price_overrides'))
}

async function loadClosings(ym) {
  return ok(await supabase.from('v_closing_status').select('*').eq('ym', ym))
}

// 선생님 본인 마감 현황 (마감 요청 전에도 실적이 보입니다)
async function loadMyClosing(ym) {
  const rows = ok(await supabase.rpc('my_closing', { p_ym: ym }))
  return rows?.[0] || null
}

// 영수증 취소 차감 · 선입금 (발행된 건 적어 둔 값, 아니면 지금 기준 계산)
async function loadReceiptExtras(ym) {
  return ok(await supabase.rpc('receipt_extras', { p_ym: ym }))
}

// 영수증 발행 뒤 취소 → 다음 영수증에서 차감
async function cancelWithCarry(sessionId, reason) {
  return ok(await supabase.rpc('cancel_with_carry', { p_session: sessionId, p_reason: reason ?? null }))
}
async function undoCancelCarry(sessionId) {
  return ok(await supabase.rpc('undo_cancel_carry', { p_session: sessionId }))
}

// 영수증 금액 계산 (화면용) — 조정 금액을 바꿔 보는 중에도 같은 규칙으로
function receiptShow(subtotal, adjustment, x) {
  const carry = x?.carry_amount || 0
  const net = subtotal + (adjustment || 0) + carry
  const credit = (x?.prepaid_used || 0) + (x?.prepaid_left || 0)   // 쓸 수 있는 선입금
  const used = Math.min(credit, Math.max(net, 0))
  const left = credit - used
  const due = net - used
  const full = used > 0 && used === net                             // 선입금으로 전부 결제
  const months = full && net > 0 ? Math.floor(left / net) : 0
  return { carry, note: x?.carry_note || '', net, used, left, due, full, months }
}

async function loadReceipts(ym) {
  return ok(await supabase.from('receipts').select('*').eq('ym', ym))
}

async function loadHolidays(from, to) {
  return ok(await supabase.from('holidays').select('*').gte('d', from).lte('d', to))
}

// ---- 쓰기 ----
async function markAttendance(id, status, note) {
  return ok(
    await supabase.rpc('mark_attendance', {
      p_session: id,
      p_status: status,
      p_note: note ?? null,
    })
  )
}

// 원장님: 상태 직접 변경 (보강 포함)
// 수업 한 회차 직접 추가 (지난 결강 기록 / 보강 등록)
async function addSession(v) {
  return ok(
    await supabase.rpc('add_session', {
      p_student: v.student_id,
      p_staff: v.staff_id,
      p_program: v.program_code,
      p_date: v.d,
      p_start: v.start_time,
      p_end: v.end_time,
      p_status: v.status,
      p_makeup_for: v.makeup_for ?? null,
      p_note: v.note ?? null,
      p_no_charge: !!v.no_charge,
    })
  )
}

async function generateMonth(ym) {
  return ok(await supabase.rpc('generate_sessions', { p_ym: ym }))
}

// 그 달에 시간표로 만들어진 수업이 하나라도 있는지
async function hasRegularSessions(ym) {
  const [y, m] = ym.split('-').map(Number)
  const last = String(new Date(y, m, 0).getDate()).padStart(2, '0')
  const rows = ok(
    await supabase.from('v_sessions').select('id').eq('from_template', true).gte('d', `${ym}-01`).lte('d', `${ym}-${last}`).limit(1)
  )
  return rows.length > 0
}

async function requestClosing(ym, staffId) {
  return ok(await supabase.rpc('request_closing', { p_ym: ym, p_staff: staffId ?? null }))
}

async function submitClosing(ym) {
  return ok(await supabase.rpc('submit_closing', { p_ym: ym }))
}

async function reviewClosing(ym, staffId, approve, reason) {
  return ok(
    await supabase.rpc('review_closing', {
      p_ym: ym,
      p_staff: staffId,
      p_approve: approve,
      p_reason: reason ?? null,
    })
  )
}

async function issueReceipt(ym, studentId) {
  return ok(await supabase.rpc('issue_receipt', { p_ym: ym, p_student: studentId }))
}

async function unlockReceipt(ym, studentId) {
  return ok(await supabase.rpc('unlock_receipt', { p_ym: ym, p_student: studentId }))
}

async function saveAdjust(ym, studentId, amount, reason) {
  // 서버 함수(set_receipt_adjust)로 저장 — 영수증 줄이 아직 없어도 만들어서 감액을 적어 둡니다
  //   (그래야 처음 발행하는 영수증도 감액이 선입금 계산에 들어감)
  const { error } = await supabase.rpc('set_receipt_adjust', { p_ym: ym, p_student: studentId, p_amount: amount, p_reason: reason })
  if (!error) return null
  // 서버에 함수를 아직 안 넣었으면 예전 방식으로 (영수증 줄이 있을 때만 저장됨)
  //   (함수가 없다는 오류일 때만 — 다른 오류는 그대로 알림)
  if (/set_receipt_adjust/i.test(error.message || '') && /could not find|schema cache|does not exist/i.test(error.message || '')) {
    const rows = ok(
      await supabase
        .from('receipts')
        .update({ adjustment: amount, adjust_reason: reason })
        .eq('ym', ym)
        .eq('student_id', studentId)
        .select('student_id')
    )
    // 영수증 줄이 없어 아무것도 저장 안 됐는데 감액이 있으면 실패로 (감액 없이 발행되지 않게)
    if ((!rows || !rows.length) && Number(amount)) throw new Error('감액을 저장하지 못했습니다. 원장님께 알려 주세요 — 서버에 set_receipt_adjust 함수를 먼저 넣어 주세요') // ★ [4차 시간표 33] 글만 바꿈
    return rows
  }
  throw error
}

async function loadTemplates() {
  return ok(
    await supabase
      .from('schedule_templates')
      .select('*')
      .order('weekday')
      .order('start_time')
  )
}

// 보강 기록 (어느 결강을 언제 보강했는지)
async function loadMakeupLog(ym) {
  return ok(await supabase.rpc('makeup_log', { p_ym: ym ?? null }))
}

// 직접 추가한 수업 · 보강 지우기
// 직접 추가한 회차를 청구에 넣을지 말지
async function setSessionCharge(id, charge) {
  return ok(await supabase.rpc('set_session_charge', { p_session: id, p_charge: charge }))
}

// 한 결강에 잡힌 보강 회차들 (나눠 보강이면 여러 개) · 회차 하나 — 보강 화면의 '고치기'에서 씀
async function loadMakeupsOf(absentId) {
  return ok(await supabase.from('v_sessions').select('*').eq('makeup_for', absentId).order('d').order('start_time'))
}
async function loadSessionById(id) {
  const rows = ok(await supabase.from('v_sessions').select('*').eq('id', id).limit(1))
  return rows?.[0] || null
}

async function removeSession(id) {
  return ok(await supabase.rpc('remove_session', { p_session: id }))
}

// 그 달 그 선생님 마감 (한 번에) · 취소
async function closeMonth(ym, staffId, undo) {
  return ok(await supabase.rpc('close_month', { p_ym: ym, p_staff: staffId, p_undo: !!undo }))
}

// 급여 기록 (마감할 때 저장된 것)
async function loadPayrollHistory(from, to) {
  return ok(await supabase.rpc('payroll_history', { p_from: from || null, p_to: to || null }))
}
async function markPayrollPaid(ym, staffId, on, memo) {
  return ok(await supabase.rpc('mark_payroll_paid', { p_ym: ym, p_staff: staffId, p_on: on ?? null, p_memo: memo ?? null }))
}
// 급여 추가지급 · 공제 (그 달 그 선생님)
async function setPayrollExtras(ym, staffId, items) {
  return ok(await supabase.rpc('set_payroll_extras', { p_ym: ym, p_staff: staffId, p_items: items }))
}
// 급여 직접 입력 · 지우기 (수업 없는 분 · 앱 쓰기 전 달)
async function savePayrollManual(ym, staffId, pay, items, memo) {
  return ok(await supabase.rpc('save_payroll_manual', { p_ym: ym, p_staff: staffId, p_pay: pay, p_items: items, p_memo: memo || null }))
}
async function deletePayrollManual(ym, staffId) {
  return ok(await supabase.rpc('delete_payroll_manual', { p_ym: ym, p_staff: staffId }))
}

// 아동 상태 바꾸기 (퇴소·휴원은 '언제부터'를 같이 보냅니다)
async function setStudentStatus(id, status, from) {
  return ok(await supabase.rpc('set_student_status', { p_student: id, p_status: status, p_from: from || null }))
}

async function saveStudent(id, v) {
  if (id) return ok(await supabase.from('students').update(v).eq('id', id))
  return ok(await supabase.from('students').insert(v))
}

// 시간표 변경 — 언제부터 바뀌는지 지정 (지난 기록은 그대로)
// 다음 달 시간표 짜기
async function loadMonthPlan(ym) {
  return ok(await supabase.rpc('month_plan', { p_ym: ym }))
}

async function loadPlanLocked(ym) {
  return ok(await supabase.rpc('month_plan_locked', { p_ym: ym }))
}

async function checkMonthPlan(rows) {
  return ok(await supabase.rpc('check_month_plan', { p_rows: rows }))
}

async function applyMonthPlan(ym, rows) {
  return ok(await supabase.rpc('apply_month_plan', { p_ym: ym, p_rows: rows }))
}

async function loadPlanBackups() {
  return ok(await supabase.rpc('plan_backup_list'))
}

async function restorePlanBackup(id) {
  return ok(await supabase.rpc('restore_plan_backup', { p_id: id }))
}

async function removeStudent(id) {
  return ok(await supabase.rpc('remove_student', { p_id: id }))
}

// 외부 일정 (수업 아님 — 학교 자문·슈퍼비전 등)
// 홈 화면 요약
async function loadHome(ym) {
  const r = ok(await supabase.rpc('home_summary', { p_ym: ym }))
  return Array.isArray(r) ? r[0] || null : r
}

// ---- 확인 문구 (원장님 ↔ 선생님) — notices.sql 을 실행해야 동작합니다 ----
async function loadNotices() {
  // 아직 notices.sql 을 실행하기 전이면 표가 없어서 오류 → 빈 목록으로 (앱은 그대로 돌아감)
  //   확인 안 한 문구는 오래돼도 모두, 확인한 것은 최근 2주만 (쌓여도 미확인 문구가 밀려나지 않게)
  const since = new Date(Date.now() - 14 * 86400000).toISOString()
  // 마감 확인 요청 · 답은 지난달 것도 보여야 해서 최근 13개월치는 늘 (그보다 오래된 것까지 쌓여 미확인 문구를 밀어내지 않게)
  const closeSince = new Date(Date.now() - 400 * 86400000).toISOString()
  const { data, error } = await supabase
    .from('notices')
    .select('*')
    .or(`confirmed_at.is.null,created_at.gte.${since},and(kind.in.(close_req,close_ans),created_at.gte.${closeSince})`)
    .order('created_at', { ascending: false })
    .limit(1000)
  // 인터넷이 잠깐 끊긴 경우에는 빈 목록으로 바꾸지 않고 오류로 넘깁니다
  //   (빈 목록이 되면 선생님 마감 화면이 '요청 없음'으로 바뀌며 적던 '달라요' 사유가 지워짐)
  //   빈 목록으로 바꾸는 건 표가 아직 없을 때(notices.sql 실행 전)만 — 로그인 만료 · 권한 오류 등은 오류로 넘김
  if (error) {
    if (/does not exist|schema cache|could not find|42P01/i.test(`${error.message || ''} ${error.code || ''}`)) return []
    throw error
  }
  return data || []
}
async function notifyStaff(to, kind, message, sessionRef, payload) {
  return ok(await supabase.rpc('notify_staff', {
    p_to: String(to), p_kind: kind, p_message: message,
    p_session: sessionRef == null ? null : String(sessionRef), p_payload: payload ?? null,
  }))
}
// 일부 수업 (100분 중 80분만 한 날 등) — partial_lesson.sql 을 실행해야 동작합니다
async function markPartial(sessionId, doneMin, noticeId, note) {
  return ok(await supabase.rpc('mark_partial', { p_session: sessionId, p_done: doneMin, p_notice: noticeId ?? null, p_note: note || null }))
}
// 이 날만 시간 바꾸기: 원래 수업은 결강, 같은 날 새 시간은 보강 (서버에서 한 번에)
async function moveLessonOneDay(sessionId, start, minutes, note) {
  return ok(await supabase.rpc('move_lesson_oneday', { p_session: sessionId, p_start: start, p_minutes: minutes, p_note: note || null }))
}
async function reportPartial(sessionRef, doneMin, message, payload) {
  return ok(await supabase.rpc('report_partial', { p_session: String(sessionRef), p_done: doneMin, p_message: message, p_payload: payload ?? null }))
}
async function reportMakeup(sessionRef, message, payload) {
  return ok(await supabase.rpc('report_makeup', { p_session: String(sessionRef), p_message: message, p_payload: payload ?? null }))
}
// 선생님 본인 수업의 급여 회기 (서버의 급여 계산 함수를 그대로 씀) — SQL 실행 전이면 null
async function myMonthUnits(ym) {
  const { data, error } = await supabase.rpc('my_month_units', { p_ym: ym })
  return error ? null : data || []
}
async function answerClosing(ym, agree, reason, snap) {
  return ok(await supabase.rpc('answer_closing', { p_ym: ym, p_agree: agree, p_reason: reason ?? null, p_snap: snap ?? null }))
}
async function confirmNotice(id) {
  return ok(await supabase.rpc('confirm_notice', { p_id: id }))
}
async function withdrawNotice(id) {
  return ok(await supabase.rpc('withdraw_notice', { p_id: id }))
}

async function loadRecentSessions(days = 7) {
  return ok(await supabase.rpc('recent_sessions', { p_days: days }))
}

// 네이버 캘린더 연결 주소 (관리자만)
async function loadCalendarFeeds() {
  return ok(await supabase.rpc('calendar_feed_list'))
}
async function resetCalendarFeeds() {
  return ok(await supabase.rpc('calendar_feed_reset'))
}

async function loadOutside() {
  return ok(await supabase.from('v_outside').select('*').order('d'))
}

async function addOutside(v) {
  return ok(
    await supabase.rpc('add_outside_event', {
      p_d: v.d, p_start: v.start_time, p_end: v.end_time,
      p_label: v.label, p_memo: v.memo ?? null,
    })
  )
}

async function removeOutside(id) {
  return ok(await supabase.rpc('remove_outside_event', { p_id: id }))
}

async function loadLeaves() {
  return ok(await supabase.from('v_leaves').select('*'))
}

async function addLeave({ d, label, staffId, mode }) {
  return ok(
    await supabase.rpc('add_leave', {
      p_date: d,
      p_label: label || null,
      p_staff: staffId || null,
      p_mode: mode || '취소',
    })
  )
}

async function seedHolidays(list) {
  return ok(await supabase.rpc('seed_holidays', { p_list: list }))
}

async function removeLeave(id, restore = false) {
  return ok(await supabase.rpc('remove_leave', { p_id: id, p_restore: !!restore }))
}
// 이 휴무 때문에 취소·결강으로 바뀐 수업 수 (지울 때 되살릴지 물어보려고)
async function leaveAffected(id) {
  const { data, error } = await supabase.rpc('leave_affected', { p_id: id })
  // SQL을 아직 안 넣어 함수가 없을 때만 0 — 인터넷이 끊긴 것 같은 다른 오류는 알림 (되살리기를 묻지 않고 지워지지 않게)
  if (error && /could not find|does not exist|schema cache/i.test(error.message || '')) return 0
  if (error) throw error
  return Number(data) || 0
}


/* ═════════════════ ui.jsx ═════════════════ */

const C = {
  pk: '#F5A0B1',
  pkd: '#D4728A',
  pkl: '#FFF0F3',
  ink: '#1F2328',
  sub: '#71757C',
  mut: '#9AA0A6',
  line: '#E9EAEC',
  line2: '#F5F6F7',
  bg: '#FAFAFB',
  danger: '#AE2340',
  ok: '#2E9E8F',
}

const STATUS = {
  진행: { bg: '#EDF7F1', bd: '#BFE3CE', fg: '#1F5B3A' },
  결강완: { bg: '#FEF6E7', bd: '#F0D49B', fg: '#8A5A00' },
  미보강: { bg: '#FDECEF', bd: '#F3AFBD', fg: '#AE2340' },
  보강: { bg: '#EEF3FD', bd: '#C3D4F2', fg: '#254B8C' },
  취소: { bg: '#F4F4F5', bd: '#E4E4E7', fg: '#A1A1AA' },
}

// 선생님 색 8가지 — 앞의 4가지는 지금 선생님들 색 그대로.
// 주황(보강)·노랑(빈 시간)·빨강(휴무)·진회색(외부 일정)은 선생님에게 쓰지 않습니다.
const TEACHER_COLORS = [
  '#D4728A', // 0 분홍
  '#4A7FD4', // 1 파랑
  '#2E9E8F', // 2 초록
  '#9B72C4', // 3 보라
  '#6E9A2C', // 4 올리브
  '#9A6B4B', // 5 갈색
  '#4E56C4', // 6 남색
  '#5E7C93', // 7 청회색
]

// 시간표 칸 배경용 — 위 순서와 짝
const TEACHER_TONES = [
  { bg: '#FBEAF0', bd: '#ED93B1', fg: '#72243E' },
  { bg: '#E6F1FB', bd: '#85B7EB', fg: '#0C447C' },
  { bg: '#E1F5EE', bd: '#5DCAA5', fg: '#085041' },
  { bg: '#F0EAFA', bd: '#B59BE0', fg: '#3F2570' },
  { bg: '#EFF5E3', bd: '#A9C97A', fg: '#3B5512' },
  { bg: '#F4ECE6', bd: '#CFAE95', fg: '#5A3A22' },
  { bg: '#ECEDFB', bd: '#A3A8E8', fg: '#262C80' },
  { bg: '#EAF0F4', bd: '#A9BCCB', fg: '#2C4252' },
]

function styleOf(s) {
  if (s.status === '결강') return s.needs_makeup ? STATUS.미보강 : STATUS.결강완
  return STATUS[s.status] || STATUS.진행
}

function Card({ children, style, ...p }) {
  return (
    <div
      style={{
        background: '#fff',
        border: `1px solid ${C.line}`,
        borderRadius: 12,
        ...style,
      }}
      {...p}
    >
      {children}
    </div>
  )
}

function Btn({ children, variant = 'default', style, ...p }) {
  const v = {
    default: { bg: '#fff', fg: '#4B5057', bd: '#DEE0E3' },
    primary: { bg: C.ink, fg: '#fff', bd: C.ink },
    danger: { bg: '#FDECEF', fg: C.danger, bd: '#F3AFBD' },
    ok: { bg: '#EDF7F1', fg: '#1F5B3A', bd: '#BFE3CE' },
    ghost: { bg: 'transparent', fg: C.sub, bd: 'transparent' },
  }[variant]
  return (
    <button
      style={{
        padding: '9px 14px',
        borderRadius: 8,
        border: `1px solid ${v.bd}`,
        background: v.bg,
        color: v.fg,
        fontSize: 13.5,
        fontWeight: 600,
        cursor: p.disabled ? 'not-allowed' : 'pointer',
        opacity: p.disabled ? 0.5 : 1,
        ...style,
      }}
      {...p}
    >
      {children}
    </button>
  )
}

function Pill({ children, tone = 'gray' }) {
  const t = {
    gray: ['#F2F3F5', C.sub],
    blue: ['#EEF3FD', '#254B8C'],
    green: ['#EDF7F1', '#1F5B3A'],
    amber: ['#FEF6E7', '#8A5A00'],
    pink: ['#FDECEF', C.danger],
  }[tone]
  return (
    <span
      style={{
        fontSize: 11.5,
        fontWeight: 700,
        padding: '3px 9px',
        borderRadius: 99,
        background: t[0],
        color: t[1],
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  )
}

function Stat({ label, value, tone }) {
  return (
    <div style={{ background: '#FAFAFB', borderRadius: 9, padding: '10px 12px', flex: 1 }}>
      <div style={{ fontSize: 11.5, color: C.sub }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, marginTop: 1, color: tone || C.ink }}>{value}</div>
    </div>
  )
}

function Empty({ children }) {
  return (
    <div style={{ padding: 40, textAlign: 'center', color: C.mut, fontSize: 13 }}>{children}</div>
  )
}

// 원장님이 마지막에 보던 메뉴 (localStorage · 계정별). 화면 위치만 담고 데이터는 담지 않습니다
const LAST_VIEW_TABS = ['home', 'month', 'plan', 'payment', 'billing', 'staff', 'mark', 'survey']
function loadLastView(uid) {
  try {
    const v = JSON.parse(window.localStorage.getItem('sched-last-view:' + (uid || '')) || 'null')
    if (!v || !LAST_VIEW_TABS.includes(v.tab)) return null
    return v
  } catch (e) {
    return null
  }
}
function saveLastView(uid, v) {
  try {
    window.localStorage.setItem('sched-last-view:' + (uid || ''), JSON.stringify(v))
  } catch (e) {}
}

function Loading() {
  return <div style={{ padding: 40, textAlign: 'center', color: C.mut, fontSize: 13 }}>불러오는 중…</div>
}

function Modal({ children, onClose, max = 400 }) {
  // 바깥(어두운 곳)을 '눌러서 뗐을 때'만 닫습니다 — 입력칸에서 글자를 끌어 선택하다 바깥에서 손을 떼도 닫히지 않게
  const downOnBg = useRef(false)
  return (
    <div
      onMouseDown={(e) => {
        downOnBg.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (downOnBg.current && e.target === e.currentTarget) onClose && onClose()
        downOnBg.current = false
      }}
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(20,22,25,.45)',
        display: 'flex',
        // 창이 화면보다 길어도 위쪽까지 스크롤되게 (가운데 정렬은 안쪽 margin: auto 로)
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: 16,
        zIndex: 60,
        overflow: 'auto',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ background: '#fff', borderRadius: 14, width: '100%', maxWidth: max, overflow: 'hidden', margin: 'auto' }}
      >
        {children}
      </div>
    </div>
  )
}

/* 버튼 몇 개 중 하나를 고르게 하는 창 — askChoice({ title, body, buttons: [{ label, value, primary }] }) → 고른 value (닫으면 null)
   App 맨 아래 <ChoiceHost /> 가 실제 창을 띄웁니다 */
let choiceOpen = null
function askChoice(opts) {
  return new Promise((resolve) => {
    if (!choiceOpen) return resolve(null)
    choiceOpen({ ...opts, resolve })
  })
}
function ChoiceHost() {
  const [ask, setAsk] = useState(null)
  useEffect(() => {
    choiceOpen = (o) => setAsk(o)
    return () => { choiceOpen = null }
  }, [])
  if (!ask) return null
  const done = (v) => { const r = ask.resolve; setAsk(null); r(v) }
  return (
    <Modal onClose={() => done(null)} max={400}>
      <div style={{ padding: '18px 18px 6px' }}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>{ask.title}</div>
        <div style={{ fontSize: 13.5, color: C.sub, lineHeight: 1.6, whiteSpace: 'pre-line' }}>{ask.body}</div>
        {ask.warn && (
          <div style={{ fontSize: 13, color: '#854F0B', background: '#FAEEDA', borderRadius: 8, padding: '7px 10px', marginTop: 10, lineHeight: 1.55 }}>
            {ask.warn}
          </div>
        )}
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: 16 }}>
        {(ask.buttons || []).map((b) => (
          <Btn key={String(b.value)} variant={b.primary ? 'primary' : undefined} onClick={() => done(b.value)} style={{ flex: 1, padding: '10px 0', minWidth: 90 }}>
            {b.label}
          </Btn>
        ))}
        <Btn onClick={() => done(null)} style={{ flex: 1, padding: '10px 0', minWidth: 70 }}>취소</Btn>
      </div>
    </Modal>
  )
}
// 급여 비율을 바꿀 때 '몇 월부터'인지 — 늘 물어봄
//   고를 수 있는 달: (마감 전인 지난달 또는 보고 있는 앞 달) · 이번 달 · 다음 달
//   viewYm: 급여 화면에서 보고 있는 달 (그 달이 이번 달보다 앞이고 그 뒤로 마감한 달이 없으면 그 달부터도 고를 수 있게)
//   돌려주는 값: 'YYYY-MM' (그 달부터) · null (취소)
async function askRateFrom(staffId, name, fromPct, toPct, viewYm) {
  const cur = ymOf(new Date())
  const next = shiftYm(cur, 1)
  let older = viewYm && viewYm < cur ? viewYm : null
  // 보고 있는 달이나 그 뒤에 이미 마감한 달이 있으면 그 달부터는 바꿀 수 없으니 고르지 않게
  if (older) {
    const { data, error } = await supabase.rpc('last_closed_from', { p_staff: staffId, p_ym: older })
    if (!error && data) older = null
  }
  if (!older) older = await unclosedPrevMonth(staffId).catch(() => null)
  if (older && older >= cur) older = null
  const m = (y) => `${Number(y.slice(5, 7))}월`
  // 숫자면 비율(%), 글자면 그대로 (예: '시급 25,000원')
  const pct = (v) => (v == null ? '없음' : typeof v === 'string' ? v : `${v}%`)
  const what = typeof fromPct === 'string' || typeof toPct === 'string' ? '급여' : '비율'
  // 뒤 달로 미리 정해 둔 비율이 있으면 알려 줌 (이번에 바꾸면 그것은 지워짐)
  let warn = null
  try {
    const rows = ok(await supabase.rpc('staff_pay_rates'))
    const r = (rows || []).find((x) => String(x.staff_id) === String(staffId))
    if (r?.next_from)
      warn = `${m(r.next_from)}부터 ${payLabel(r.next_rate, r.next_hourly) || '비율 없음'}으로 미리 정해 둔 것이 있습니다. 이번에 바꾸면 그것은 지워지고, 고른 달부터 계속 ${pct(toPct)}가 됩니다.`
  } catch {
    warn = null
  }
  return askChoice({
    title: `${name} 선생님 ${what} ${pct(fromPct)} → ${pct(toPct)}`,
    body: `언제부터 ${pct(toPct)}로 할까요? 그 전 달 급여는 ${pct(fromPct)} 그대로입니다.`,
    warn,
    buttons: [
      ...(older ? [{ label: `${m(older)}부터`, value: older }] : []),
      { label: `${m(cur)}부터 (이번 달)`, value: cur, primary: true },
      { label: `${m(next)}부터`, value: next },
    ],
  })
}

function Toast({ msg, tone = 'ok' }) {
  if (!msg) return null
  return (
    <div
      style={{
        position: 'fixed',
        left: '50%',
        transform: 'translateX(-50%)',
        bottom: 26,
        background: tone === 'err' ? C.danger : C.ink,
        color: '#fff',
        padding: '11px 18px',
        borderRadius: 10,
        fontSize: 13.5,
        fontWeight: 600,
        zIndex: 90,
        maxWidth: '90vw',
        textAlign: 'center',
        whiteSpace: 'pre-line', // 서버가 보내는 '※ …' 안내 줄도 줄을 바꿔 보이게
      }}
    >
      {msg}
    </div>
  )
}


/* ═════════════════ WeekGrid.jsx ═════════════════ */

const DAY_START = 540 // 09:00
// 휴무일 색 — 다른 달·빈 칸의 회색과 헷갈리지 않게 분홍 계열로
const HOLIDAY = {
  bg: 'repeating-linear-gradient(135deg, #F6C9D3 0px, #F6C9D3 4px, #FFFFFF 4px, #FFFFFF 10px)',
  fg: '#AE2340',
  pill: '#C8324F',
}
// 보강 — 어느 선생님이든 같은 표시 (흰 바탕 · 점선 · 주황 이름표)
const MAKEUP = '#E07B00'
// ★ [4차 검토] 지울까요 확인 글의 조사: 마지막 한글 글자에 받침이 있으면 '을', 없으면 '를'. 한글이 없으면 '을(를)' (화면 글자만)
const eulReul = (w) => {
  const ch = [...String(w || '')].reverse().find((c) => c >= '\uAC00' && c <= '\uD7A3')
  if (!ch) return '을(를)'
  return (ch.charCodeAt(0) - 0xac00) % 28 ? '을' : '를'
}
// 결강 딱지 · 테두리 색 (보강 주황과 짝이 되게 빨강)
const ABSENT = '#D6455F'
// 일부 수업 (아이가 아파서 100분 중 80분만 한 날 등) — 상태는 '결강' 그대로 + 실제로 한 분(done_min)
//   칸을 둘로 나눠 그림: 수업한 앞부분은 '수업함' 초록, 못 한 뒷부분은 결강 빨간 빗금
const isPartial = (s) => !!s && s.status === '결강' && Number(s.done_min) > 0
const partialPct = (s) => {
  const o = (s && s._orig) || s
  const tot = toMin(o.end_time) - toMin(o.start_time)
  return tot > 0 ? Math.min(100, Math.max(0, Math.round((Number(s.done_min) / tot) * 100))) : 0
}
const PARTIAL_DONE = '#EDF7F1'
const ABSENT_HATCH = 'repeating-linear-gradient(135deg, #FDE3E0 0, #FDE3E0 5px, #fff 5px, #fff 10px)'
// dir: 'down' = 시간이 위→아래로 흐르는 칸, 'right' = 왼쪽→오른쪽
const partialBg = (s, dir = 'down', done = PARTIAL_DONE) =>
  `linear-gradient(${dir === 'right' ? '90deg' : '180deg'}, ${done} 0, ${done} ${partialPct(s)}%, ${ABSENT} ${partialPct(s)}%, ${ABSENT} calc(${partialPct(s)}% + 1px), transparent calc(${partialPct(s)}% + 1px)), ${ABSENT_HATCH}`
// '일부' 딱지 — 흰 바탕 · 빨간 테두리 (결강 딱지는 빨간 바탕)
const PARTIAL_TAG = { background: '#fff', color: ABSENT, boxShadow: `inset 0 0 0 1px ${ABSENT}` }
const partialText = (s) => `일부 ${Number(s.done_min)}분`
// '이 날만 시간 바꾸기'로 옮긴 수업: 서버가 새 보강에 이 글을 적어 둠 (진짜 결강 · 보강과 다르게 그리기 위해)
const MOVE_NOTE = '이 날만 시간 변경'
const MOVED_BLUE = '#185FA5'
// 수강료 인상 달 — 이 달 이후 급여에 이보다 앞선 결강분 보강(예전 금액)이 있으면 급여 확정 알림에 한 줄 붙임
const PRICE_UP_YM = '2027-01'
const isMoveMakeup = (m) => !!m && m.status === '보강' && !!m.makeup_for && String(m.note || '').startsWith(MOVE_NOTE)
// '이 날만 시간 바꾸기' 짝 찾기 — 새 칸(mk: 서버에는 '보강'으로 저장)과 원래 칸(orig: '결강'으로 저장)의 id
//   진짜 보강이 아니라 시간만 바꾼 수업이라, 보강 숫자에서 빼고 '수업'으로 셉니다
//   (markMoves와 같은 기준: 같은 날 · 원래 칸이 결강 · 일부 수업 아님)
function movePairs(list) {
  const byId = new Map((list || []).map((x) => [String(x.id), x]))
  const mk = new Set()
  const orig = new Set()
  ;(list || []).forEach((m) => {
    if (!isMoveMakeup(m)) return
    const o = byId.get(String(m.makeup_for))
    if (o && o.d === m.d && o.status === '결강' && !isPartial(o)) {
      mk.add(String(m.id))
      orig.add(String(o.id))
    }
  })
  return { mk, orig }
}
// 그 목록에서 '시간만 바꾼' 새 칸의 회기 합 (급여가 보강으로 센 만큼)
function movedUnits(list, all, pick = () => true) {
  const { mk } = movePairs(all || list)
  return (list || []).filter((x) => mk.has(String(x.id)) && pick(x)).reduce((a, x) => a + makeupUnits(x, all || list), 0)
}
// 옮긴 수업 묶기: 원래 칸(결강)에는 _movedTo(새 칸), 새 칸(보강)에는 _movedFrom(원래 칸)
//   원래 시간에 같은 선생님의 다른 수업(다른 아이 보강 등)이 들어오면 원래 칸(회색)은 그리지 않음
function markMoves(list) {
  const byId = new Map(list.map((x) => [String(x.id), x]))
  const to = new Map()
  list.forEach((m) => {
    if (!isMoveMakeup(m)) return
    const o = byId.get(String(m.makeup_for))
    if (o && o.d === m.d && o.status === '결강' && !isPartial(o)) to.set(String(o.id), m)
  })
  if (!to.size) return list
  const from = new Map([...to].map(([oid, m]) => [String(m.id), byId.get(oid)]))
  return list
    .filter((x) => {
      if (!to.has(String(x.id))) return true
      const a = toMin(x.start_time), b = toMin(x.end_time)
      return !list.some((y) => y !== x && y.staff_name === x.staff_name && y.d === x.d &&
        y.status !== '취소' && y.status !== '결강' && toMin(y.start_time) < b && toMin(y.end_time) > a)
    })
    .map((x) => (to.has(String(x.id)) ? { ...x, _movedTo: to.get(String(x.id)) } : from.has(String(x.id)) ? { ...x, _movedFrom: from.get(String(x.id)) } : x))
}
// 원장 외부 일정 — 수업(연한 색)과 확실히 다르게 진한 회색
// 외부 일정: 눈에 덜 띄게 연한 회색 (수업 · 결강 · 보강이 먼저 보이도록)
const OUTSIDE = { bg: '#F3F4F6', bd: '#D1D5DB', fg: '#111827', tag: '#4B5563', bar: '#374151' } // 연한 칸 + 왼쪽 진한 띠 · 진한 글씨
const DAY_END = 1200 // 20:00
const PX = 1.02

const toMin = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

// 시간이 겹치는 수업을 가로로 나눠 배치
// 선생님마다 고정된 세로 열을 줍니다.
//   같은 선생님이 같은 시간에 두 수업을 할 수 없으므로 열이 겹치지 않고,
//   하루 안에서 한 선생님 수업이 같은 줄에 쭉 이어집니다.
// 단, 같은 선생님 줄 안에서 시간이 겹치면(결강한 수업 자리에 보강을 잡은 경우 등)
//   그 줄을 다시 반으로 나눠 나란히 놓습니다 — 결강·취소가 왼쪽, 보강이 오른쪽.
function layout(items, names) {
  if (!items.length || !names.length) return []
  const cols = names.length
  const rank = (s) => (s.status === '결강' || s.status === '취소' ? 0 : 1)
  const byLane = {}
  items.forEach((s) => {
    const i = names.indexOf(s.staff_name)
    const col = i < 0 ? 0 : i
    ;(byLane[col] = byLane[col] || []).push(s)
  })
  const out = []
  let gid = 0
  Object.entries(byLane).forEach(([col, list]) => {
    list.sort((a, b) => toMin(a.start_time) - toMin(b.start_time) || rank(a) - rank(b))
    // 겹치는 수업끼리 한 묶음으로
    let group = []
    let groupEnd = -1
    const flush = () => {
      const ends = [] // 나눈 칸마다 마지막으로 끝나는 시각
      const placed = group.map((s) => {
        const st = toMin(s.start_time)
        let sub = ends.findIndex((e) => e <= st)
        if (sub < 0) { sub = ends.length; ends.push(0) }
        ends[sub] = toMin(s.end_time)
        return { s, sub }
      })
      // 결강은 늘 맨 왼쪽 칸으로 (결강 칸과 0번 칸을 통째로 맞바꿈 — 칸끼리 겹치지 않음)
      const abSub = placed.find((x) => x.s.status === '결강')?.sub
      if (abSub > 0) placed.forEach((x) => (x.sub = x.sub === abSub ? 0 : x.sub === 0 ? abSub : x.sub))
      // g · ga · gb: 함께 나눈 묶음 번호와 그 묶음의 시작 · 끝 (옆 빈 줄로 넓힐 때 씀)
      const ga = Math.min(...group.map((x) => toMin(x.start_time)))
      gid += 1
      placed.forEach(({ s, sub }) => out.push({ s, col: Number(col), cols, sub, subs: ends.length, g: gid, ga, gb: groupEnd }))
      group = []
      groupEnd = -1
    }
    list.forEach((s) => {
      if (group.length && toMin(s.start_time) >= groupEnd) flush()
      group.push(s)
      groupEnd = Math.max(groupEnd, toMin(s.end_time))
    })
    if (group.length) flush()
  })
  return out
}


// 휴대폰처럼 좁은 화면인지 (화면 폭이 바뀌면 다시 계산)
function useNarrow(px = 640) {
  const get = () => (typeof window !== 'undefined' ? window.innerWidth < px : false)
  const [n, setN] = useState(get)
  useEffect(() => {
    const on = () => setN(get())
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [px])
  return n
}

// 휴대폰용 주간 시간표 — 6일을 가로로 나누면 칸이 너무 좁아서, 날짜별로 위에서 아래로 목록으로 보여 줍니다
function WeekAgenda({ days, sessions, holidayMap, outByDay, showTeacher, colorOf, onPick, today, onConsult = null }) {
  // onPick 이 없으면(선생님 시간표) 줄을 눌러도 아무 일이 없으니 버튼 모양을 빼고 보기 전용으로 그립니다
  const chip = (bg, fg, text) => (
    <span style={{ fontSize: 11.5, fontWeight: 700, color: fg, background: bg, borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap', flexShrink: 0 }}>
      {text}
    </span>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {days.map((d) => {
        const ds = isoOf(d)
        const hol = holidayMap[ds]
        const isToday = ds === today
        const rows = [
          ...(outByDay[ds] || []).map((e) => ({ out: true, e, a: e.start_time })),
          ...sessions.filter((s) => s.d === ds).map((s) => ({ out: false, s, a: s.start_time })),
        ].sort((x, y) => x.a.localeCompare(y.a))
        return (
          <Card key={ds} style={{ overflow: 'hidden', padding: 0, border: isToday ? '1.5px solid #85B7EB' : undefined }}>
            <div
              style={{
                display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px',
                background: hol ? '#FDECEF' : isToday ? '#E6F1FB' : '#FBFBFC',
                borderBottom: rows.length ? `1px solid ${C.line}` : 'none',
              }}
            >
              <span style={{ fontSize: 15, fontWeight: 800, color: hol ? HOLIDAY.fg : isToday ? '#0C447C' : C.ink }}>
                {d.getMonth() + 1}/{d.getDate()} ({'일월화수목금토'[d.getDay()]})
              </span>
              {isToday && chip('#0C447C', '#fff', '오늘')}
              {hol && chip(HOLIDAY.pill, '#fff', hol)}
              {!rows.length && <span style={{ marginLeft: 'auto', fontSize: 12.5, color: C.mut }}>수업 없음</span>}
            </div>
            {rows.map((r) => {
              if (r.out) {
                const e = r.e
                // ★ 상담 줄 — 연한 분홍 바탕 + 왼쪽 분홍 점선, 줄 어디를 눌러도 그 상담 신청서가 열림
                if (e.consultId != null) {
                  const K = e.cancelled ? CONSULT_X : CONSULT
                  return (
                    <div
                      key={'o' + e.id}
                      role={onConsult ? 'button' : undefined}
                      onClick={onConsult ? () => onConsult(e.consultId) : undefined}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px 10px 11px',
                        borderTop: `1px solid #F2F3F5`, borderLeft: `3px dashed ${K.bd}`, background: e.cancelled ? CONSULT_X.bg : '#FFF8FA',
                        cursor: onConsult ? 'pointer' : 'default',
                      }}
                    >
                      <span style={{ width: 82, flexShrink: 0, fontSize: 13, color: C.sub, fontVariantNumeric: 'tabular-nums' }}>
                        {clock(e.start_time)}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 700, color: K.fg, textDecoration: e.cancelled ? 'line-through' : undefined }}>{e.cancelled ? e.who : e.label}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: K.tag, border: `1px dashed ${K.bd}`, borderRadius: 99, padding: '2px 8px', flex: 'none' }}>
                        {e.cancelled ? '상담 취소' : '상담'}{onConsult ? ' ›' : ''}
                      </span>
                    </div>
                  )
                }
                return (
                  <div key={'o' + e.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: `1px solid #F2F3F5` }}>
                    <span style={{ width: 82, flexShrink: 0, fontSize: 13, color: C.sub, fontVariantNumeric: 'tabular-nums' }}>
                      {clock(e.start_time)}~{clock(e.end_time)}
                    </span>
                    <span style={{ flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: 700, color: C.ink }}>{e.label}</span>
                    {chip(OUTSIDE.bg, OUTSIDE.fg, '외부')}
                  </div>
                )
              }
              const s = r.s
              const pt = isPartial(s)
              const off = (s.status === '결강' && !pt) || s.status === '취소'
              return (
                <button
                  key={s.id}
                  onClick={onPick ? () => onPick(s) : undefined}
                  disabled={!onPick}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '10px 14px',
                    border: 'none', borderTop: `1px solid #F2F3F5`, textAlign: 'left', cursor: onPick ? 'pointer' : 'default', color: 'inherit', font: 'inherit',
                    background: s.status === '보강' ? '#FFF8EE' : '#fff',
                  }}
                >
                  <span style={{ width: 82, flexShrink: 0, fontSize: 13, color: C.sub, fontVariantNumeric: 'tabular-nums' }}>
                    {clock(s.start_time)}~{clock(s.end_time)}
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                    {showTeacher && (
                      <span style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, background: colorOf(s.staff_name), flexShrink: 0 }} />
                    )}
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: off ? C.mut : C.ink, textDecoration: off ? 'line-through' : 'none' }}>
                        {s.student_name}
                      </span>
                      {showTeacher && <span style={{ display: 'block', fontSize: 11.5, color: C.mut }}>{s.staff_name}</span>}
                    </span>
                  </span>
                  {s.status === '보강' && chip(MAKEUP, '#fff', '보강')}
                  {s.status === '결강' && !pt && chip('#FDECEF', '#AE2340', s.needs_makeup ? '결강 · 미보강' : '결강 · 보강 완료' /* ★ [4차 시간표 38] */)}
                  {pt && (
                    <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap', ...PARTIAL_TAG }}>
                      {partialText(s)}{s.needs_makeup ? ' · 미보강' : ' · 보강 완료' /* ★ [4차 시간표 38] */}
                    </span>
                  )}
                  {s.status === '취소' && chip('#F2F3F5', C.mut, '취소')}
                </button>
              )
            })}
          </Card>
        )
      })}
    </div>
  )
}

/* ================= 확인 문구 (원장님 ↔ 선생님) ================= */
// 10/21(수)
const mdw = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}(${'일월화수목금토'[new Date(d + 'T00:00:00').getDay()]})` : '')
const NOTICE_KIND = {
  absent: { label: '결강', bg: '#FDECEF', fg: '#AE2340' },
  makeup: { label: '보강', bg: MAKEUP, fg: '#fff' },
  unmakeup: { label: '보강 지움', bg: '#F2F3F5', fg: '#4B5057' }, // ★ [4차 시간표 23] 문구('지웠습니다')와 맞춤
  undo: { label: '되돌림', bg: '#F2F3F5', fg: '#4B5057' },
  uncancel: { label: '되돌림', bg: '#F2F3F5', fg: '#4B5057' },
  cancel: { label: '취소', bg: '#F2F3F5', fg: '#4B5057' },
  report: { label: '보강 체크', bg: MAKEUP, fg: '#fff' },
  partial: { label: '일부 수업', bg: '#fff', fg: ABSENT, bd: ABSENT }, // 선생님 체크 → 원장님
  partial_set: { label: '일부 수업', bg: '#fff', fg: ABSENT, bd: ABSENT }, // 원장님이 기록 → 선생님
  moved: { label: '시간 변경', bg: '#E6F1FB', fg: '#0C447C' }, // 원장님이 이 날만 시간 바꿈 → 선생님
  close_req: { label: '마감 확인', bg: '#E6F1FB', fg: '#0C447C' },
  close_ans: { label: '마감 답', bg: '#E6F1FB', fg: '#0C447C' },
  close_done: { label: '급여 확정', bg: '#EDF7F1', fg: '#1F5B3A' }, // 원장님이 마감 → 선생님께 급여 금액 · 세금 · 실지급
  closing_ok: { label: '마감 승인', bg: '#EDF7F1', fg: '#1F5B3A' },
  closing_back: { label: '마감 반려', bg: '#FDECEF', fg: '#AE2340' },
}
function NoticeChip({ kind }) {
  const k = NOTICE_KIND[kind] || { label: '알림', bg: '#F2F3F5', fg: '#4B5057' }
  return (
    <span style={{ fontSize: 11.5, fontWeight: 700, color: k.fg, background: k.bg, borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap', flexShrink: 0, boxShadow: k.bd ? `inset 0 0 0 1px ${k.bd}` : undefined }}>
      {k.label}
    </span>
  )
}
const ago = (ts) => {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000)
  if (m < 1) return '방금'
  if (m < 60) return `${m}분 전`
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`
  return `${Math.round(m / 1440)}일 전`
}

// 마감 확인 상태 — 그 선생님 · 그 달의 마지막 요청과, 그 뒤에 온 답
const byNew = (a, b) => (a.created_at < b.created_at ? 1 : -1)
function closeStateOf(notices, staffId, ym, row) {
  const sid = String(staffId)
  const req = notices.filter((n) => n.kind === 'close_req' && String(n.to_staff) === sid && n.payload?.ym === ym).sort(byNew)[0] || null
  if (!req) return { st: 'none' }
  const ans = notices.filter((n) => n.kind === 'close_ans' && String(n.from_staff) === sid && n.payload?.ym === ym && n.created_at >= req.created_at).sort(byNew)[0] || null
  // 요청을 보낸 뒤 급여 숫자(회기 · 보강)가 바뀌었는지
  //   미보강은 지난달 것까지 합친 참고 숫자라 비교하지 않습니다 (급여 금액과 무관)
  const num = (x) => Number(x) || 0
  const snap = req.payload || {}
  const changed =
    !!row && (num(snap.units) !== num(row.units) || num(snap.makeups) !== num(row.makeup_units))
  // 답을 기다리는 중이든 '맞아요' 뒤든, 숫자가 바뀌었으면 다시 요청해야 함
  if (!ans) return { st: changed ? 'changed' : 'wait', req }
  const agree = !!ans.payload?.agree
  return { st: agree ? (changed ? 'changed' : 'agree') : 'disagree', req, ans }
}
function CloseCheckPill({ s }) {
  const sty = (bg, fg) => ({ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 9px', background: bg, color: fg, whiteSpace: 'nowrap' })
  if (s.st === 'wait') return <span style={sty('#F2F3F5', C.sub)}>확인 요청함 · 답 기다리는 중</span>
  if (s.st === 'agree') return <span style={sty('#EDF7F1', '#1F5B3A')}>✓ 선생님 확인: 같음</span>
  if (s.st === 'changed') return <span style={sty('#FEF6E7', '#8A5A00')}>{s.ans ? '같다고 한 뒤 숫자가 바뀜' : '요청 뒤 숫자가 바뀜'} · 다시 요청</span>
  if (s.st === 'disagree')
    return (
      <span style={{ ...sty('#FDECEF', '#AE2340'), whiteSpace: 'normal' }} title={s.ans?.payload?.reason || ''}>
        ✕ 선생님 확인: 다름 — {s.ans?.payload?.reason}
      </span>
    )
  return null
}

// 선생님 마감 탭 아래: 아이별 날짜와 급여 회기 (급여와 같은 규칙으로 서버가 센 값)
function TeacherCloseList({ ym, rows, snap }) {
  const md = (d) => `${Number(String(d).slice(5, 7))}/${Number(String(d).slice(8, 10))}`
  const kids = useMemo(() => {
    const m = new Map()
    // 아이 id로 묶습니다 (이름이 같은 아이가 있어도 따로)
    rows.forEach((r) => {
      const key = String(r.student_id ?? r.student_name)
      if (!m.has(key)) m.set(key, [])
      m.get(key).push(r)
    })
    return [...m.values()]
      .map((list) => {
        const sumU = (f) => list.filter(f).reduce((a, x) => a + (Number(x.units) || 0), 0)
        // '이 날만 시간 바꾸기' 칸(서버에는 보강으로 저장)은 보강이 아니라 수업으로 셈 — 급여 화면 · 확인 요청 숫자와 같은 기준
        //   원래 칸(결강으로 저장)은 결강으로 세지 않고 날짜 칸에서도 뺌 → 새 칸 하나만 '옮김'으로 보임
        const origOf = (r) =>
          r.status === '보강' && !!r.makeup_for && (r.note == null || String(r.note).startsWith(MOVE_NOTE))
            ? list.find((o) => o.status === '결강' && o.d === r.d && !(Number(o.done_min) > 0) && (o.id == null || String(o.id) === String(r.makeup_for))) || null
            : null
        const movedNew = new Set(list.filter((r) => origOf(r)))
        const movedOrig = new Set(list.map(origOf).filter(Boolean))
        const moved = (r) => movedNew.has(r)
        const absents = list.filter((x) => x.status === '결강' && !movedOrig.has(x))
        const makeup = sumU((x) => x.status === '보강' && !moved(x))
        return {
          key: String(list[0].student_id ?? list[0].student_name),
          name: list[0].student_name,
          list: list
            .filter((x) => !movedOrig.has(x))
            .map((x) => (moved(x) ? { ...x, _moved: true } : x))
            .sort((a, b) => String(a.d).localeCompare(String(b.d)) || String(a.start_time).localeCompare(String(b.start_time))),
          // 급여와 같은 방식: 합계 = 모든 수업의 회기, 수업 = 합계 − 보강
          lesson: sumU(() => true) - makeup,
          makeup,
          absent: absents.length,
          unmade: absents.filter((x) => Number(x.left_min) > 0).length,
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  }, [rows])
  const tot = kids.reduce((a, k) => ({ lesson: a.lesson + k.lesson, makeup: a.makeup + k.makeup, unmade: a.unmade + k.unmade }), { lesson: 0, makeup: 0, unmade: 0 })
  const total = tot.lesson + tot.makeup
  const same =
    snap &&
    Math.abs(total - (Number(snap.units) || 0)) < 0.001 &&
    Math.abs(tot.makeup - (Number(snap.makeups) || 0)) < 0.001
  const partial = rows.some((r) => r.status === '보강' && r.makeup_for && Number(r.units) === 0)
  const chip = (bg, fg, text, key) => (
    <span key={key} style={{ fontSize: 12.5, fontWeight: 600, borderRadius: 7, padding: '3px 8px', background: bg, color: fg, whiteSpace: 'nowrap' }}>
      {text}
    </span>
  )
  const pill = (bg, fg, text) => (
    <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 8px', background: bg, color: fg, whiteSpace: 'nowrap' }}>{text}</span>
  )
  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: C.ink, margin: '4px 0 8px' }}>{Number(ym.slice(5))}월 아이별 수업 날짜</div>
      <Card style={{ overflow: 'hidden', padding: 0 }}>
        {!kids.length && <Empty>이 달 수업이 없습니다.</Empty>}
        {kids.map((k) => (
          <div key={k.key} style={{ padding: '11px 14px', borderBottom: `1px solid ${C.line2}` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 7 }}>
              <span style={{ fontSize: 15, fontWeight: 800, color: C.ink, marginRight: 4 }}>{k.name}</span>
              {pill(DOT.진행.bg, DOT.진행.fg, `수업 ${fmtUnits(k.lesson)}회기`)}
              {k.makeup > 0 && pill(DOT.보강.bg, DOT.보강.fg, `보강 ${fmtUnits(k.makeup)}회기`)}
              {k.absent > 0 &&
                pill(
                  k.unmade ? DOT.미보강.bg : '#F2F3F5',
                  k.unmade ? DOT.미보강.fg : C.sub,
                  `결강 ${k.absent}건 · ${k.unmade ? `미보강 ${k.unmade}` : '보강 완료'}`
                )}
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {k.list.map((r, i) => {
                const ck = r.id ?? `${r.d}|${r.start_time}|${i}` // 줄 번호가 없어도 겹치지 않는 key
                // '이 날만 시간 바꾸기' — 원장님 [내역] 창과 같은 모양 (회색 칸 + 파란 테두리)
                if (r._moved)
                  return (
                    <span key={ck} style={{ fontSize: 12.5, fontWeight: 600, borderRadius: 7, padding: '3px 8px', background: '#F6F7F8', color: C.ink, whiteSpace: 'nowrap', boxShadow: 'inset 0 0 0 1px #378ADD' }}>
                      {md(r.d)} 옮김
                    </span>
                  )
                if (r.status === '결강')
                  return chip(
                    '#FDECEF', '#AE2340',
                    `${md(r.d)} ${Number(r.done_min) > 0 ? `일부 ${r.done_min}분` : '결강'}${Number(r.left_min) > 0 ? ` · 남은 보강 ${r.left_min}분` : ' · 보강함'}`,
                    ck
                  )
                if (r.status === '보강')
                  return chip(
                    '#EEF3FD', '#254B8C',
                    `${md(r.d)} 보강${r.makeup_for && Number(r.minutes) < 50 ? ` ${r.minutes}분` : ''}${r.makeup_for && Number(r.units) === 0 ? ' (회기 0)' : ''}`,
                    ck
                  )
                return chip('#F6F7F8', C.ink, md(r.d), ck)
              })}
            </div>
          </div>
        ))}
        {kids.length > 0 && (
          <div style={{ padding: '11px 14px', background: '#FBFBFC', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13.5, fontWeight: 800 }}>
              합계 — 수업 {fmtUnits(tot.lesson)} · 보강 {fmtUnits(tot.makeup)} · 합계 {fmtUnits(total)}회기
            </span>
            {snap &&
              (same
                ? pill('#EDF7F1', '#1F5B3A', '✓ 위 숫자와 같습니다')
                : pill('#FEF6E7', '#8A5A00', '위 숫자와 다릅니다 · 원장님이 요청 뒤 출결을 고쳤을 수 있어요'))}
          </div>
        )}
      </Card>
      {partial && (
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 8, lineHeight: 1.55 }}>
          {/* ★ [4차 시간표 19] */}'(회기 0)'은 이 보강까지 합쳐도 아직 한 회기 분량이 차지 않아 회기로 잡히지 않은 것입니다. 그날 한 시간과 앞선 보강을 합쳐 한 회기 분량이 찰 때마다 1회기로 들어갑니다.
        </div>
      )}
    </div>
  )
}

// 선생님 마감 탭: 원장님 요청에 '맞아요 / 달라요'
//   적던 '달라요' 사유는 화면이 잠깐 다시 그려져도 남도록 따로 기억해 둡니다 (같은 달 · 같은 요청 기준)
const closeDrafts = {}
// 수업 종류별 기본 길이(분) — 원장 화면은 불러온 수업 종류에서, 선생님 화면은 이름(예: 'ABA 개별 50분')에서 읽음
const PROG_MIN = {}
const progMinOfSession = (s) => PROG_MIN[s.program_code] || Number((String(s.program_label || '').match(/(\d+)\s*분/) || [])[1]) || null
// 시간표 짜기에서 길이를 조정한 수업 표시 방식: 'border' = 칸 테두리 회색 점선 / 'none' = 표시 없음 (칸을 누르면 창에서 안내)
const ADJ_MODE = 'border'
function TeacherCloseCheck({ ym, state, onAnswer: onAnswerRaw, busy, unmadeNow = null, closed = false }) {
  const draftKey = ym + ':' + (state.req?.id ?? '')
  const [mode, setMode] = useState(() => (closeDrafts[draftKey] != null ? 'no' : null)) // null | 'no'
  const [why, setWhyRaw] = useState(() => closeDrafts[draftKey] || '')
  const setWhy = (v) => {
    closeDrafts[draftKey] = v
    setWhyRaw(v)
  }
  // 빠르게 두 번 눌러도 한 번만 보냅니다
  const sending = useRef(false)
  const onAnswer = async (agree, reason) => {
    if (sending.current) return
    sending.current = true
    try {
      await onAnswerRaw(agree, reason)
    } finally {
      sending.current = false
    }
  }
  const mm = Number(ym.slice(5))
  const box = { maxWidth: 560, margin: '0 auto 14px' }
  if (state.st === 'none')
    return (
      <Card style={{ ...box, padding: '14px 16px' }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>{mm}월 마감</div>
        <div style={{ fontSize: 13, color: C.sub, marginTop: 4 }}>원장님이 아직 마감 확인을 요청하지 않았습니다. 요청이 오면 여기에 숫자가 뜹니다.</div>
      </Card>
    )
  const sn = state.req.payload || {}
  const cell = (label, v, color) => (
    <div style={{ flex: 1, background: '#FAFAFB', borderRadius: 9, padding: '10px 12px' }}>
      <div style={{ fontSize: 12, color: C.sub }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: color || C.ink }}>{v}</div>
    </div>
  )
  return (
    <Card style={{ ...box, padding: '14px 16px', border: state.st === 'wait' ? '1.5px solid #85B7EB' : undefined }}>
      <div style={{ fontSize: 15, fontWeight: 800 }}>{mm}월 마감 확인</div>
      <div style={{ fontSize: 13, color: C.sub, margin: '4px 0 10px', lineHeight: 1.5 }}>
        {closed && state.st !== 'wait' ? '원장님이 마감한 숫자입니다.' : '원장님 급여 화면의 숫자입니다. 아래 아이별 날짜를 보고 맞는지 확인해 주세요.'}
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        {cell('수업', fmtUnits((Number(sn.units) || 0) - (Number(sn.makeups) || 0)) + '회기')}
        {cell('보강', fmtUnits(sn.makeups ?? 0) + '회기', '#254B8C')}
        {cell('합계', fmtUnits(sn.units ?? 0) + '회기')}
      </div>
      {unmadeNow != null && (
        <div style={{ fontSize: 12.5, marginTop: 7, color: unmadeNow ? C.danger : C.sub }}>
          {unmadeNow ? `아직 보강 안 된 결강 ${unmadeNow}건` : '아직 보강 안 된 결강 없음'}
        </div>
      )}
      {state.st === 'wait' ? (
        mode === 'no' ? (
          <div style={{ marginTop: 12 }}>
            <textarea
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              placeholder="무엇이 다른지 적어 주세요 (예: 10/14 김우빈 보강이 빠졌어요)"
              rows={2}
              style={{ width: '100%', boxSizing: 'border-box', padding: '9px 10px', border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 13.5, fontFamily: 'inherit', resize: 'vertical' }}
            />
            <div style={{ display: 'flex', gap: 7, marginTop: 7 }}>
              <Btn variant="danger" disabled={busy || !why.trim()} onClick={() => onAnswer(false, why.trim())} style={{ flex: 1, padding: '10px 0' }}>
                원장님께 보내기
              </Btn>
              <Btn onClick={() => { delete closeDrafts[draftKey]; setMode(null) }} style={{ flex: 1, padding: '10px 0' }}>취소</Btn>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', gap: 7, marginTop: 12 }}>
            <Btn variant="primary" disabled={busy} onClick={() => onAnswer(true, null)} style={{ flex: 1, padding: '11px 0' }}>
              맞아요
            </Btn>
            <Btn variant="danger" disabled={busy} onClick={() => setMode('no')} style={{ flex: 1, padding: '11px 0' }}>
              달라요
            </Btn>
          </div>
        )
      ) : (
        <div style={{ marginTop: 12, fontSize: 13.5, padding: '9px 12px', borderRadius: 8, background: state.st === 'disagree' && !closed ? '#FDECEF' : '#EDF7F1', color: state.st === 'disagree' && !closed ? '#AE2340' : '#1F5B3A' }}>
          {/* 원장님이 이미 마감한 달이면 '마감하면 끝납니다' 대신 '마감했습니다' */}
          {closed ? (
            <>
              {mm}월 마감이 끝났습니다.
              {state.st === 'disagree' && state.ans.payload?.reason && (
                <div style={{ fontSize: 12, marginTop: 3, opacity: 0.85 }}>보냈던 내용: {state.ans.payload.reason}</div>
              )}
            </>
          ) : state.st === 'disagree'
              ? `'다르다'고 보냈습니다 — ${state.ans.payload?.reason || ''} · 원장님이 고친 뒤 다시 요청하면 여기서 다시 확인합니다`
              : '맞다고 보냈습니다. 원장님이 마감하면 끝납니다.'}
        </div>
      )}
    </Card>
  )
}

// 선생님 마감 탭: 원장님이 마감한 달의 급여 (금액 · 소득세 · 지방세 · 공제 · 실지급)
function TeacherPayCard({ ym, rec }) {
  const mm = Number(ym.slice(5))
  // 원장님이 마감을 취소한 달 — 금액은 다시 마감되면 보임
  if (rec.voided)
    return (
      <Card style={{ maxWidth: 560, margin: '0 auto 14px', padding: '14px 16px', border: '1.5px solid #FAC775' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{mm}월 급여</div>
          <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 9px', background: '#FAEEDA', color: '#854F0B' }}>원장님이 다시 확인 중입니다</span>
        </div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 8 }}>금액은 다시 마감되면 보입니다.</div>
      </Card>
    )
  const n = recNums(rec)
  const rows = [
    ['금액', n.gross],
    ...(rec.tax_method === '3.3%' ? [['세금 3.3%', -n.tax]] : [['소득세 3%', -n.it], ['지방세 0.3%', -n.lt]]),
    ...(n.ded > 0 ? [['공제', -n.ded]] : []),
  ]
  return (
    <Card style={{ maxWidth: 560, margin: '0 auto 14px', padding: '14px 16px', border: '1.5px solid #9FD3B5' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>{mm}월 급여</div>
        <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 9px', background: '#EDF7F1', color: '#1F5B3A' }}>마감됨</span>
      </div>
      <div style={{ marginTop: 8, background: '#FAFAFB', borderRadius: 9, padding: '10px 12px' }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, padding: '2px 0' }}>
            <span style={{ color: C.sub }}>{k}</span>
            <span>{v < 0 ? '−' + won(-v) : won(v)}원</span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: `1px solid ${C.line}`, marginTop: 6, paddingTop: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 800 }}>실지급액</span>
          <span style={{ fontSize: 20, fontWeight: 800, color: C.pkd }}>{won(n.net)}원</span>
        </div>
        {(rec.extra_items || []).length > 0 && <div style={{ fontSize: 12, color: C.sub, marginTop: 5 }}>추가 · 공제: {itemsText(rec.extra_items)}</div>}
      </div>
    </Card>
  )
}

// 선생님 화면 맨 위: 원장님이 바꾼 일정 (확인할 때까지 떠 있음)
function TeacherNotices({ items, onConfirm, busy, title: titleIn }) {
  if (!items.length) return null
  // 급여 확정 알림만 있으면 제목도 그에 맞게
  const title = titleIn || (items.every((n) => n.kind === 'close_done') ? '급여가 확정됐습니다 · 확인해 주세요' : '원장님 알림 · 확인해 주세요') // ★ [4차 결정 마] 확인 문구도 같이 떠서 '일정을 바꿨습니다' → '원장님 알림'
  return (
    <Card className="no-print" style={{ padding: '12px 14px', marginBottom: 14, border: '1.5px solid #F0C27A', background: '#FFFBF2' }}>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: '#8A4B00', marginBottom: 8 }}>
        {title} ({items.length}건)
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {items.map((n) => (
          <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: '#fff', borderRadius: 8, padding: '8px 10px', border: `1px solid ${C.line}` }}>
            <NoticeChip kind={n.kind} />
            <span style={{ flex: '1 1 180px', minWidth: 0, fontSize: 13.5, color: C.ink, lineHeight: 1.45 }}>
              {n.message}
              {/* 급여 확정: 예전 금액으로 계산한 보강 안내 (그런 보강이 있는 달만) */}
              {n.kind === 'close_done' && n.payload?.old_note && (
                <span style={{ display: 'block', marginTop: 6, padding: '6px 9px', borderRadius: 7, background: '#FAEEDA', color: '#633806', fontSize: 12.5 }}>
                  {n.payload.old_note}
                </span>
              )}
            </span>
            <span style={{ fontSize: 11.5, color: C.mut }}>{ago(n.created_at)}</span>
            <Btn variant="primary" disabled={busy} onClick={() => onConfirm(n.id)} style={{ padding: '6px 12px', fontSize: 13 }}>
              확인했어요
            </Btn>
          </div>
        ))}
      </div>
    </Card>
  )
}

// 원장님 화면 맨 위: 선생님이 체크한 보강 + 선생님이 아직 확인 안 한 문구
function AdminNotices({ reports, partials = [], closings = [], waiting, nameOf, onBook, onPartialOk, onOpenClosing, onConfirm, onDrop, busy }) {
  const [openWait, setOpenWait] = useState(false)
  if (!reports.length && !partials.length && !closings.length && !waiting.length) return null
  return (
    <div className="no-print" style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
      {closings.length > 0 && (
        <Card style={{ padding: '12px 14px', border: '1.5px solid #85B7EB', background: '#F3F8FD' }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: '#0C447C', marginBottom: 8 }}>
            선생님이 마감 숫자를 확인했습니다 ({closings.length}건)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {closings.map((n) => (
              <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: '#fff', borderRadius: 8, padding: '8px 10px', border: `1px solid ${C.line}` }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap', background: n.payload?.agree ? '#EDF7F1' : '#FDECEF', color: n.payload?.agree ? '#1F5B3A' : '#AE2340' }}>
                  {n.payload?.agree ? '같음' : '다름'}
                </span>
                <span style={{ fontSize: 13, fontWeight: 700, color: C.ink, whiteSpace: 'nowrap' }}>{nameOf(n.from_staff)} 선생님</span>
                <span style={{ flex: '1 1 220px', minWidth: 0, fontSize: 13.5, color: C.ink, lineHeight: 1.45 }}>{n.message}</span>
                <span style={{ fontSize: 11.5, color: C.mut }}>{ago(n.created_at)}</span>
                <Btn variant="primary" disabled={busy} onClick={() => onOpenClosing(n)} style={{ padding: '6px 12px', fontSize: 13 }}>
                  급여 화면 보기
                </Btn>
                <Btn disabled={busy} onClick={() => onConfirm(n.id)} style={{ padding: '6px 12px', fontSize: 13 }}>
                  확인만
                </Btn>
              </div>
            ))}
          </div>
        </Card>
      )}
      {partials.length > 0 && (
        <Card style={{ padding: '12px 14px', border: `1.5px solid ${ABSENT}`, background: '#FFF7F8' }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: '#AE2340', marginBottom: 8 }}>
            선생님이 일부 수업을 체크했습니다 · 확인해 주세요 ({partials.length}건)
          </div>
          <div style={{ fontSize: 12, color: C.sub, margin: '-4px 0 8px' }}>[맞아요, 반영]을 누르기 전에는 보강 목록 · 급여에 들어가지 않습니다.{/* ★ [4차 시간표 6] */}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {partials.map((n) => (
              <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: '#fff', borderRadius: 8, padding: '8px 10px', border: `1px solid ${C.line}` }}>
                <NoticeChip kind="partial" />
                <span style={{ fontSize: 13, fontWeight: 700, color: C.ink, whiteSpace: 'nowrap' }}>{nameOf(n.from_staff)} 선생님</span>
                <span style={{ flex: '1 1 220px', minWidth: 0, fontSize: 13.5, color: C.ink, lineHeight: 1.45 }}>{n.message}</span>
                <span style={{ fontSize: 11.5, color: C.mut }}>{ago(n.created_at)}</span>
                <Btn variant="primary" disabled={busy} onClick={() => onPartialOk(n)} style={{ padding: '6px 12px', fontSize: 13 }}>
                  맞아요, 반영
                </Btn>
                <Btn variant="ghost" disabled={busy} onClick={() => onDrop(n)} style={{ padding: '6px 8px', fontSize: 12.5 }} title="잘못 체크한 것 — 지웁니다">
                  지우기
                </Btn>
              </div>
            ))}
          </div>
        </Card>
      )}
      {reports.length > 0 && (
        <Card style={{ padding: '12px 14px', border: '1.5px solid #F0C27A', background: '#FFFBF2' }}>
          <div style={{ fontSize: 14.5, fontWeight: 800, color: '#8A4B00', marginBottom: 8 }}>
            선생님이 보강을 체크했습니다 · 확인해 주세요 ({reports.length}건)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {reports.map((n) => (
              <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', background: '#fff', borderRadius: 8, padding: '8px 10px', border: `1px solid ${C.line}` }}>
                <NoticeChip kind="report" />
                <span style={{ fontSize: 13, fontWeight: 700, color: C.ink, whiteSpace: 'nowrap' }}>{nameOf(n.from_staff)} 선생님</span>
                <span style={{ flex: '1 1 220px', minWidth: 0, fontSize: 13.5, color: C.ink, lineHeight: 1.45 }}>{n.message}</span>
                <span style={{ fontSize: 11.5, color: C.mut }}>{ago(n.created_at)}</span>
                <Btn variant="primary" disabled={busy} onClick={() => onBook(n)} style={{ padding: '6px 12px', fontSize: 13 }}>
                  보강 등록
                </Btn>
                <Btn disabled={busy} onClick={() => onConfirm(n.id)} style={{ padding: '6px 12px', fontSize: 13 }} title="등록 없이 확인만 (이미 등록한 경우 등)">
                  확인만
                </Btn>
                <Btn variant="ghost" disabled={busy} onClick={() => onDrop(n)} style={{ padding: '6px 8px', fontSize: 12.5 }} title="잘못 체크한 것 — 지웁니다">
                  지우기
                </Btn>
              </div>
            ))}
          </div>
        </Card>
      )}
      {waiting.length > 0 && (
        <div style={{ fontSize: 12.5, color: C.sub }}>
          <button
            onClick={() => setOpenWait(!openWait)}
            style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: C.sub, fontSize: 12.5 }}
          >
            {openWait ? '▾' : '▸'} 선생님이 아직 확인 안 한 알림 {waiting.length}건{/* ★ [4차 시간표 16] */}
          </button>
          {openWait && (
            <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {waiting.map((n) => (
                <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                  <NoticeChip kind={n.kind} />
                  <b style={{ color: C.ink }}>{nameOf(n.to_staff)}</b>
                  <span>{n.message}</span>
                  <span style={{ color: C.mut }}>· {ago(n.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// 이유 칸: 자주 쓰는 이유는 눌러서 고르고, 직접 써도 됨 (안 써도 저장됨)
const PARTIAL_REASONS = ['아파서', '일찍 데리러 옴', '늦게 옴', '센터 사정']
function ReasonPicker({ value, onChange, chips, color = ABSENT, placeholder }) {
  return (
    <div style={{ marginTop: 9 }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color, marginBottom: 5 }}>이유 (안 써도 됨)</div>
      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
        {chips.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(value === c ? '' : c)}
            style={{
              border: `1px solid ${color}`, borderRadius: 99, padding: '3px 10px', fontSize: 12.5, cursor: 'pointer',
              background: value === c ? color : '#fff', color: value === c ? '#fff' : color, fontWeight: value === c ? 700 : 500,
            }}
          >
            {c}
          </button>
        ))}
      </div>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 80))}
        placeholder={placeholder}
        style={{ width: '100%', boxSizing: 'border-box', padding: '7px 9px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 13.5 }}
      />
    </div>
  )
}
// 수업 메모에서 '이 날만 시간 변경' 표시를 뺀 이유만
const reasonOf = (s) => String((s && s.note) || '').replace(/^이 날만 시간 변경( · )?/, '').trim()

// 원장님 수업 창의 '일부 수업' — 몇 분 했는지 고르면 남은 보강 · 그날 급여 타임을 미리 보여 줌
function PartialBox({ s, busy, onSave }) {
  const tot = minutesBetween(hhmm(s.start_time), hhmm(s.end_time))
  const now = isPartial(s) ? Number(s.done_min) : null
  const [open, setOpen] = useState(false)
  const [min, setMin] = useState(now || Math.max(5, tot - 20))
  const [why, setWhy] = useState(now ? reasonOf(s) : '')
  const units = Math.max(1, Math.round(tot / 50))
  const dayUnits = Math.min(units, Math.floor((min * units) / tot + 0.000001))
  const opts = []
  for (let m = 5; m < tot; m += 5) opts.push(m)
  if (tot < 10) return null
  return (
    <div style={{ marginTop: 8 }}>
      {!open ? (
        <Btn
          disabled={busy}
          onClick={() => setOpen(true)}
          style={{ width: '100%', padding: '10px 0', fontSize: 13.5, color: ABSENT, borderColor: ABSENT }}
        >
          {now ? `일부 수업 시간 바꾸기 (지금 ${now}분)` : '일부 수업 (아파서 일찍 가는 등)'}
        </Btn>
      ) : (
        <div style={{ border: `1px solid ${ABSENT}`, borderRadius: 9, padding: 11, background: '#FFF7F8' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#AE2340', marginBottom: 7 }}>몇 분 수업했나요?</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              value={min}
              onChange={(e) => setMin(Number(e.target.value))}
              style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 14 }}
            >
              {opts.map((m) => (
                <option key={m} value={m}>{m}분</option>
              ))}
            </select>
            <span style={{ fontSize: 13, color: C.ink }}>
              {tot}분 중 → 보강 <b>{tot - min}분</b> 남음
            </span>
          </div>
          <div style={{ fontSize: 12, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
            {/* ★ [4차 시간표 13] '타임' → '회기' */}수강료는 그대로 · 선생님 급여는 이날 {dayUnits}회기
            {dayUnits < units ? `, 남은 ${tot - min}분을 보강으로 채우면 나머지 ${units - dayUnits}회기` : ''}
          </div>
          <ReasonPicker value={why} onChange={setWhy} chips={PARTIAL_REASONS} placeholder="예: 열이 나서 40분만 하고 귀가" />
          <div style={{ display: 'flex', gap: 6, marginTop: 9 }}>
            <Btn variant="primary" disabled={busy || (min === now && why === reasonOf(s))} onClick={() => onSave(min, why.trim())} style={{ flex: 1, padding: '9px 0' }}>
              저장
            </Btn>
            <Btn disabled={busy} onClick={() => setOpen(false)} style={{ padding: '9px 14px' }}>
              닫기
            </Btn>
          </div>
        </div>
      )}
    </div>
  )
}

// 원장님 수업 창의 '이 날만 시간 바꾸기' — 그날만 다른 시간(·더 짧게) 수업할 때
//   저장하면 원래 수업은 결강, 같은 날 새 시간은 보강으로 한 번에 들어감 (다른 주는 그대로)
function MoveTimeBox({ s, busy, onSave }) {
  const tot = minutesBetween(hhmm(s.start_time), hhmm(s.end_time))
  const orig = hhmm(s.start_time)
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState(orig)
  const [min, setMin] = useState(tot)
  if (tot < 10) return null
  const toM = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5))
  const toHm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  const starts = []
  for (let m = 9 * 60; m <= 20 * 60; m += 10) starts.push(toHm(m))
  if (!starts.includes(orig)) starts.push(orig)
  starts.sort()
  const mins = []
  for (let m = 5; m <= tot; m += 5) mins.push(m)
  if (!mins.includes(tot)) mins.push(tot)
  const end = toHm(toM(start) + min)
  const same = start === orig && min === tot
  const sameStart = start === orig
  const BLUE = '#185FA5'
  return (
    <div style={{ marginTop: 8 }}>
      {!open ? (
        <Btn
          disabled={busy}
          onClick={() => setOpen(true)}
          style={{ width: '100%', padding: '10px 0', fontSize: 13.5, color: BLUE, borderColor: '#85B7EB' }}
        >
          이 날만 시간 바꾸기
        </Btn>
      ) : (
        <div style={{ border: '1px solid #85B7EB', borderRadius: 9, padding: 11, background: '#F2F7FD' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0C447C', marginBottom: 7 }}>
            {mdw(s.d)} 하루만 몇 시에 할까요?
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <select
              value={start}
              onChange={(e) => setStart(e.target.value)}
              style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 14 }}
            >
              {starts.map((x) => (
                <option key={x} value={x}>{clock(x)}</option>
              ))}
            </select>
            <span style={{ fontSize: 13, color: C.ink }}>부터</span>
            <select
              value={min}
              onChange={(e) => setMin(Number(e.target.value))}
              style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 14 }}
            >
              {mins.map((m) => (
                <option key={m} value={m}>{m}분</option>
              ))}
            </select>
            <span style={{ fontSize: 13, color: C.ink }}>→ {clock(start)}~{clock(end)}</span>
          </div>
          {same && <div style={{ fontSize: 12, color: C.danger, marginTop: 6 }}>원래 시간과 같아요. 시간이나 분을 바꿔 주세요.</div>}
          <div style={{ display: 'flex', gap: 6, marginTop: 9 }}>
            <Btn variant="primary" disabled={busy || same} onClick={() => onSave(start, min, end, sameStart)} style={{ flex: 1, padding: '9px 0' }}>
              저장
            </Btn>
            <Btn disabled={busy} onClick={() => setOpen(false)} style={{ padding: '9px 14px' }}>
              닫기
            </Btn>
          </div>
        </div>
      )}
    </div>
  )
}

// 선생님: 10분씩 나눠 한 보강 체크 → 원장님 화면에 문구
function TeacherMakeupCheck({ unmade, reports, onReport, onWithdraw, busy }) {
  const [openId, setOpenId] = useState(null)
  const [d, setD] = useState(isoOf(new Date()))
  const [start, setStart] = useState('')
  const [mins, setMins] = useState(10)
  const [typing, setTyping] = useState(false) // 보강한 시간 '직접 입력' (10 · 20 · 30분이 아닐 때)
  const lab = { fontSize: 12, color: C.sub, marginBottom: 4 }
  const durOf = (u) => minutesBetween(u.start_time, u.end_time)
  const rows = [...unmade].sort((a, b) => a.d.localeCompare(b.d) || a.start_time.localeCompare(b.start_time))
  return (
    <Card style={{ padding: '12px 14px', marginBottom: 14 }}>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: C.ink }}>보강 했어요 체크</div>
      <div style={{ fontSize: 12.5, color: C.sub, margin: '3px 0 9px', lineHeight: 1.5 }}>
        {/* ★ [4차 시간표 18] */}보강을 했다면(수업을 10분씩 늘려 한 보강 포함) 여기서 체크해 주세요. 원장님이 확인하면 보강으로 기록됩니다.
      </div>
      {!rows.length && <div style={{ fontSize: 13, color: C.mut, padding: '6px 0' }}>보강할 결강이 없습니다.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {rows.map((u) => {
          const left = Math.max(durOf(u) - (Number(u.made_min) || 0), 0)
          const mine = reports.filter((n) => n.session_ref === String(u.id))
          const pend = mine.filter((n) => !n.confirmed_at)
          const pendMin = pend.reduce((a, n) => a + (Number(n.payload?.minutes) || 0), 0)
          const open = openId === u.id
          const canMin = left - pendMin // 지금 더 체크할 수 있는 분
          const minsOk = Number.isInteger(Number(mins)) && Number(mins) >= 1 && Number(mins) <= canMin
          return (
            <div key={u.id} style={{ border: `1px solid ${C.line}`, borderRadius: 9, padding: '9px 11px', background: open ? '#FFFBF2' : '#fff' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 14.5, fontWeight: 700, color: C.ink }}>{u.student_name}</span>
                <span style={{ fontSize: 12.5, color: C.sub }}>{mdw(u.d)} {Number(u.done_min) > 0 ? `일부 수업(${u.done_min}분)` : '결강'} · 남은 보강 {left}분</span>
                <span style={{ flex: 1 }} />
                {!open && (
                  <Btn
                    disabled={busy || left - pendMin <= 0}
                    onClick={() => {
                      setOpenId(u.id)
                      setD(isoOf(new Date()))
                      setStart('')
                      setMins(Math.min(10, canMin))
                      setTyping(canMin < 10)
                    }}
                    style={{ padding: '6px 12px', fontSize: 13 }}
                  >
                    보강 했어요
                  </Btn>
                )}
              </div>
              {pend.map((n) => (
                <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 6, fontSize: 12.5, color: '#8A4B00' }}>
                  <span>
                    {mdw(n.payload?.d)} {n.payload?.start ? `${clock(n.payload.start)}부터 ` : ''}
                    {n.payload?.minutes}분 체크함 · 원장님 확인 기다리는 중
                  </span>
                  <Btn variant="ghost" disabled={busy} onClick={() => onWithdraw(n.id)} style={{ padding: '2px 6px', fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>
                    취소
                  </Btn>
                </div>
              ))}
              {open && (
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginTop: 9 }}>
                  <div>
                    <div style={lab}>보강한 날</div>
                    <input type="date" value={d} max={isoOf(new Date())} onChange={(e) => setD(e.target.value)}
                      style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 13.5 }} />
                  </div>
                  {/* 몇 시에 했는지 원장님이 알 수 있게 시작 시각은 꼭 넣습니다 */}
                  <div>
                    <div style={lab}>시작한 시각</div>
                    <TimePick value={start} onChange={setStart} directLabel="시작 시각 직접 입력" style={{ padding: '6px 8px', fontSize: 13.5, borderColor: start ? C.line : '#E39AAB' }} />
                  </div>
                  <div>
                    <div style={lab}>보강한 시간</div>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <select aria-label="보강한 시간" value={typing ? 'direct' : String(mins)}
                        onChange={(e) => {
                          const v = e.target.value
                          setTyping(v === 'direct')
                          setMins(v === 'direct' ? '' : Number(v))
                        }}
                        style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 13.5 }}>
                        {[10, 20, 30].filter((m) => m <= canMin).map((m) => (
                          <option key={m} value={m}>{m}분</option>
                        ))}
                        <option value="direct">직접 입력</option>
                      </select>
                      {typing && (
                        <>
                          <input type="number" inputMode="numeric" min="1" max={canMin} step="1" value={mins} aria-label="보강한 시간 직접 입력 (분)"
                            onChange={(e) => setMins(e.target.value)}
                            style={{ width: 64, padding: '6px 8px', border: `1px solid ${minsOk ? C.line : '#E39AAB'}`, borderRadius: 7, fontSize: 13.5, textAlign: 'right' }} />
                          <span style={{ fontSize: 13, color: C.sub }}>분</span>
                        </>
                      )}
                    </span>
                  </div>
                  <Btn
                    variant="primary"
                    disabled={busy || !d || !start || !minsOk /* 미리 보강하는 경우가 많아 결강일보다 앞선 날짜도 보냄 */}
                    onClick={async () => {
                      // 창을 연 뒤 다른 체크가 생겼으면 남은 분을 넘지 않게 맞춤
                      const mm = Math.min(Number(mins), canMin)
                      if (!(mm > 0)) return
                      const msg = `${mdw(d)} ${start ? clock(start) + '부터 ' : ''}${mm}분 보강 — ${u.student_name} ${mdw(u.d)} ${Number(u.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'}` // ★ [4차 시간표 17·결정 사]
                      const ok2 = await onReport(u, msg, { d, start: start || null, minutes: mm, student_name: u.student_name, absent_d: u.d })
                      if (ok2) setOpenId(null)
                    }}
                    style={{ padding: '6px 12px', fontSize: 13 }}
                  >
                    원장님께 보내기
                  </Btn>
                  <Btn variant="ghost" onClick={() => setOpenId(null)} style={{ padding: '6px 8px', fontSize: 13 }}>닫기</Btn>
                  {!start && (
                    <div style={{ width: '100%', fontSize: 12, color: C.danger }}>보강을 시작한 시각을 넣어 주세요 (예: 오후 4:50)</div>
                  )}
                  {!minsOk && (
                    <div style={{ width: '100%', fontSize: 12, color: C.danger }}>보강한 시간을 1분부터 {canMin}분까지 넣어 주세요</div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// 선생님: 아이가 아파서 일찍 가는 등 수업을 일부만 한 날 체크 → 원장님이 확인하면 반영
function TeacherPartialCheck({ ym, lessons, reports, onReport, onWithdraw, busy }) {
  const today = isoOf(new Date())
  // 이 달의 내 수업 중 오늘까지 한 수업 · 결강(일부 수업이 아닌 것), 최근 날짜부터
  const rows = lessons
    .filter((x) => x.d <= today && (x.status === '진행' || (x.status === '결강' && !isPartial(x))))
    .sort((a, b) => b.d.localeCompare(a.d) || b.start_time.localeCompare(a.start_time))
  const pend = reports.filter((n) => !n.confirmed_at)
  const [sid, setSid] = useState('')
  const [min, setMin] = useState(0)
  const [why, setWhy] = useState('')
  const pick = rows.find((x) => String(x.id) === String(sid)) || null
  const tot = pick ? minutesBetween(hhmm(pick.start_time), hhmm(pick.end_time)) : 0
  const opts = []
  for (let m = 5; m < tot; m += 5) opts.push(m)
  const waiting = (x) => pend.some((n) => String(n.session_ref) === String(x.id))
  return (
    <Card style={{ padding: '12px 14px', marginBottom: 14 }}>
      <div style={{ fontSize: 14.5, fontWeight: 800, color: C.ink }}>일부만 수업했어요 체크</div>
      <div style={{ fontSize: 12.5, color: C.sub, margin: '3px 0 9px', lineHeight: 1.5 }}>
        아이가 아파서 일찍 가는 등 수업을 다 못 한 날이 있으면 여기서 체크해 주세요. 원장님이 확인하면 남은 시간이 '보강 잡아야 함'에 올라갑니다. 원장님이 보강 날짜를 잡거나, 수업을 늘려 채웠다면 아래 '보강 했어요 체크'로 알려 주세요.{/* ★ [4차 시간표 4] 확인해도 보강 날짜는 생기지 않음 */}
      </div>
      {pend.map((n) => (
        <div key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 6, fontSize: 12.5, color: '#AE2340' }}>
          <span>{n.message} · 원장님 확인 기다리는 중</span>
          <Btn variant="ghost" disabled={busy} onClick={() => onWithdraw(n.id)} style={{ padding: '2px 6px', fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>
            취소
          </Btn>
        </div>
      ))}
      {!rows.length ? (
        <div style={{ fontSize: 13, color: C.mut, padding: '4px 0' }}>{Number(ym.slice(5))}월에 체크할 수업이 없습니다.</div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <select
            value={sid}
            onChange={(e) => {
              setSid(e.target.value)
              const x = rows.find((r) => String(r.id) === e.target.value)
              const t = x ? minutesBetween(hhmm(x.start_time), hhmm(x.end_time)) : 0
              setMin(t >= 10 ? Math.max(5, t - 20) : 0)
            }}
            style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 13.5, maxWidth: '100%' }}
          >
            <option value="">수업 고르기</option>
            {rows.map((x) => (
              <option key={x.id} value={x.id} disabled={waiting(x)}>
                {mdw(x.d)} {x.student_name} {clock(x.start_time)}~{clock(x.end_time)}{waiting(x) ? ' (확인 대기 중)' : ''}
              </option>
            ))}
          </select>
          {pick && tot >= 10 && (
            <>
              <select value={min} onChange={(e) => setMin(Number(e.target.value))}
                style={{ padding: '6px 8px', border: `1px solid ${C.line}`, borderRadius: 7, fontSize: 13.5 }}>
                {opts.map((m) => (
                  <option key={m} value={m}>{m}분 했음</option>
                ))}
              </select>
              <span style={{ fontSize: 12.5, color: C.sub }}>{tot}분 중 · 보강 {tot - min}분 남음</span>
              <div style={{ flexBasis: '100%' }}>
                <ReasonPicker value={why} onChange={setWhy} chips={PARTIAL_REASONS} placeholder="예: 열이 나서 40분만 하고 귀가" />
              </div>
              <Btn
                variant="primary"
                disabled={busy || !(min > 0 && min < tot)}
                onClick={async () => {
                  const w = why.trim()
                  const msg = `${mdw(pick.d)} ${pick.student_name} ${tot}분 수업 중 ${min}분 함${w ? ` · 이유: ${w}` : ''}`
                  const ok2 = await onReport(pick, min, msg, {
                    d: pick.d, start: pick.start_time, end: pick.end_time, student_name: pick.student_name, reason: w,
                  })
                  if (ok2) { setSid(''); setWhy('') }
                }}
                style={{ padding: '6px 12px', fontSize: 13 }}
              >
                원장님께 보내기
              </Btn>
            </>
          )}
        </div>
      )}
    </Card>
  )
}

// 선생님 '시간표' — 컴퓨터는 한 달 시간표 표, 휴대폰은 날짜별 목록
function TeacherMonth({ ym, me, staff, sessions, unmade, loadHolidays, toneOf, colorOf, onPrevYm, onNextYm }) {
  const phone = useNarrow()
  const [y, m] = ym.split('-').map(Number)
  const days = useMemo(() => {
    const last = new Date(y, m, 0).getDate()
    // 일요일은 수업이 잡힌 날만 (보강 등)
    return Array.from({ length: last }, (_, i) => new Date(y, m - 1, i + 1)).filter(
      (d) => d.getDay() !== 0 || sessions.some((s) => s.d === isoOf(d))
    )
  }, [y, m, sessions])
  const [hols, setHols] = useState([])
  useEffect(() => {
    if (!phone) return
    let on = true // 달을 빨리 넘기면 늦게 온 이전 달 휴무일이 덮지 않게
    const last = new Date(y, m, 0).getDate()
    loadHolidays(`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`).then((h) => on && setHols(h || [])).catch(() => {})
    return () => {
      on = false
    }
  }, [phone, ym])
  const holidayMap = useMemo(() => {
    const o = {}
    // 센터 전체 휴무 + 이 선생님 개인 휴무 (컴퓨터 화면의 한 달 시간표와 같게)
    hols.forEach((h) => { if (!h.staff_id || String(h.staff_id) === String(me?.id)) o[h.d] = h.label || '휴무' })
    return o
  }, [hols, me])
  // 휴대폰 목록: 이번 달이면 이번 주부터 보여 주고, 지난 날짜는 눌러야 펼침 (선생님은 앞으로 있을 수업이 중요)
  const [showPast, setShowPast] = useState(false)
  const weekStartIso = isoOf(mondayOf(new Date()))
  const withClass = days.filter((d) => sessions.some((s) => s.d === isoOf(d)) || holidayMap[isoOf(d)])
  const isCur = ym === ymOf(new Date())
  const pastCount = isCur ? withClass.filter((d) => isoOf(d) < weekStartIso).length : 0
  const shownDays = !isCur || showPast ? withClass : withClass.filter((d) => isoOf(d) >= weekStartIso)
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <Btn onClick={onPrevYm} style={{ padding: '6px 11px' }}>←</Btn>
        <div style={{ fontSize: 15, fontWeight: 700, minWidth: 96, textAlign: 'center' }}>{y}년 {m}월</div>
        <Btn onClick={onNextYm} style={{ padding: '6px 11px' }}>→</Btn>
      </div>
      {phone && pastCount > 0 && (
        <button
          onClick={() => setShowPast(!showPast)}
          style={{ width: '100%', marginBottom: 10, padding: '9px 0', border: `1px dashed ${C.line}`, borderRadius: 9, background: '#fff', color: C.sub, fontSize: 13, cursor: 'pointer' }}
        >
          {showPast ? '지난 날짜 접기' : `지난 날짜 ${pastCount}일 보기`}
        </button>
      )}
      {phone ? (
        shownDays.length ? (
          <WeekAgenda
            days={shownDays}
            sessions={sessions}
            holidayMap={holidayMap}
            outByDay={{}}
            showTeacher={false}
            colorOf={colorOf}
            onPick={null}
            today={isoOf(new Date())}
          />
        ) : (
          <Empty>이 달 수업이 없습니다.</Empty>
        )
      ) : (
        <TimetablePrint
          key={ym + me.name}
          inline
          ym={ym}
          staff={staff}
          sessions={sessions}
          outside={[]}
          ownerName={null}
          loadHolidays={loadHolidays}
          toneOf={toneOf}
          colorOf={colorOf}
          onlyTeacher={me.name}
          unmade={unmade}
          say={() => {}}
          onClose={() => {}}
        />
      )}
    </div>
  )
}

// 주 · 하루 보기 화면 시간 밖의 수업을 화면 안쪽 끝으로 옮긴 복사본 (원래 수업은 _orig, 이름 앞에 ⚠)
function clampToView(s) {
  const a = toMin(s.start_time)
  const b = toMin(s.end_time)
  if (a >= DAY_START && b <= DAY_END) return s
  const na = Math.min(Math.max(a, DAY_START), DAY_END - 20)
  const nb = Math.min(Math.max(b, na + 20), DAY_END)
  const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`
  return { ...s, start_time: hm(na), end_time: hm(nb), _orig: s, student_name: '⚠' + s.student_name }
}

// 같은 날 · 같은 선생님 · 같은 아이 수업 바로 앞이나 뒤에 붙은 40분 이하 보강은 따로 칸을 만들지 않고
//   그 수업 칸에 '+보강 ○분'으로 붙입니다 (수업 칸은 보강 시간까지 늘려 그림, 원래 수업은 _orig, 붙은 보강은 _plus)
//   그 보강 시간에 같은 선생님의 결강이 겹쳐 있으면 붙이지 않습니다 (결강 표시가 가려지지 않게)
function attachShortMakeups(list) {
  const isLesson = (x) => x.status !== '보강' && x.status !== '결강' && x.status !== '취소'
  const plus = new Map()
  const gone = new Set()
  list.forEach((m) => {
    if (m.status !== '보강' || m._movedFrom) return
    const a = toMin(m.start_time)
    const b = toMin(m.end_time)
    if (!(b > a) || b - a > 40) return
    if (list.some((x) => x.status === '결강' && x.staff_name === m.staff_name && x.d === m.d && toMin(x.start_time) < b && toMin(x.end_time) > a)) return
    const host = list.find(
      (x) =>
        x !== m && isLesson(x) && x.d === m.d && x.staff_name === m.staff_name &&
        (x._orig || x).student_name === (m._orig || m).student_name &&
        (toMin(x.end_time) === a || toMin(x.start_time) === b)
    )
    if (!host) return
    gone.add(m)
    plus.set(host, [...(plus.get(host) || []), m])
  })
  if (!gone.size) return list
  return list
    .filter((x) => !gone.has(x))
    .map((x) => {
      const ms = plus.get(x)
      if (!ms) return x
      const all = [x, ...ms]
      const first = all.reduce((p, q) => (toMin(q.start_time) < toMin(p.start_time) ? q : p))
      const last = all.reduce((p, q) => (toMin(q.end_time) > toMin(p.end_time) ? q : p))
      return { ...x, start_time: first.start_time, end_time: last.end_time, _orig: x._orig || x, _plus: ms }
    })
}
// 붙은 보강들의 분 합계
const plusMinOf = (s) => (s._plus || []).reduce((t, m) => t + toMin((m._orig || m).end_time) - toMin((m._orig || m).start_time), 0)

function WeekGrid({ weekStart, sessions: rawSessions, holidays, outside = [], ownerName, colorOf, toneOf, staffOrder = [], onPick, today, dayOnly = null, onConsult }) {
  const sessions = useMemo(() => markMoves(rawSessions), [rawSessions])
  const dayKey = dayOnly ? isoOf(dayOnly) : ''
  // 그 주 일요일에 수업 · 외부 일정이 잡혀 있을 때만 일요일 칸을 붙입니다 (평소 모양은 그대로 월~토)
  const sunIso = (() => {
    const x = new Date(weekStart)
    x.setDate(x.getDate() + 6)
    return isoOf(x)
  })()
  const hasSun = !dayOnly && (sessions.some((s) => s.d === sunIso) || outside.some((e) => e.d === sunIso))
  const days = useMemo(
    () =>
      dayOnly
        ? [new Date(dayOnly)]
        : [...Array(hasSun ? 7 : 6)].map((_, i) => {
            const d = new Date(weekStart)
            d.setDate(d.getDate() + i)
            return d
          }),
    [weekStart, dayKey, hasSun]
  )
  const nDays = days.length
  // 하루 보기는 칸이 6배 넓으므로, 글씨 크기 등을 정할 때 그만큼 넓게 칩니다
  const WIDE = nDays === 1 ? 6 : 1

  const holidayMap = useMemo(() => {
    const m = {}
    holidays.forEach((h) => {
      if (!h.staff_id) m[h.d] = h.label || '휴무'
    })
    return m
  }, [holidays])

  const outByDay = useMemo(() => {
    const m = {}
    outside.forEach((e) => {
      if (!m[e.d]) m[e.d] = []
      m[e.d].push(e)
    })
    return m
  }, [outside])

  // 주 전체에서 수업이 있는 선생님을 순서대로 — 모든 날이 같은 폭, 같은 줄을 씁니다
  const weekNames = useMemo(() => {
    const seen = new Set((dayOnly ? sessions.filter((s) => s.d === dayKey) : sessions).map((s) => s.staff_name))
    const weekIso = new Set(Array.from({ length: 7 }, (_, i) => {
      const x = new Date(weekStart); x.setDate(x.getDate() + i); return isoOf(x)
    }))
    if (ownerName && outside.some((e) => (dayOnly ? e.d === dayKey : weekIso.has(e.d)))) seen.add(ownerName)
    const ordered = staffOrder.filter((n) => seen.has(n))
    const rest = [...seen].filter((n) => !staffOrder.includes(n)).sort((a, b) => a.localeCompare(b, 'ko'))
    return [...ordered, ...rest]
  }, [sessions, staffOrder, outside, ownerName, weekStart, dayKey])
  const height = (DAY_END - DAY_START) * PX
  const phone = useNarrow()
  // 주 보기: 그 주 토요일에 수업 · 외부 일정이 하나도 없으면 토요일 칸을 얇게 접어 나머지 요일을 넓게 씁니다
  //   (토요일에 일정이 생기면 저절로 다시 펼쳐짐)
  const satIso = nDays >= 6 ? isoOf(days.find((d) => d.getDay() === 6) || days[5]) : ''
  const satFold = nDays >= 6 && !sessions.some((s) => s.d === satIso) && !outside.some((e) => e.d === satIso)
  const colsT = `48px ${days.map((d) => (satFold && d.getDay() === 6 ? '44px' : 'minmax(0, 1fr)')).join(' ')}`

  if (phone)
    return (
      <WeekAgenda
        days={days}
        sessions={sessions}
        holidayMap={holidayMap}
        outByDay={outByDay}
        showTeacher={weekNames.length > 1}
        colorOf={colorOf}
        onPick={onPick}
        today={today}
        onConsult={onConsult}
      />
    )

  return (
    <Card style={{ overflow: 'hidden' }}>
      <div style={{ display: 'grid', gridTemplateColumns: colsT }}>
        <div style={{ borderBottom: `1px solid ${C.line}`, background: '#FBFBFC' }} />
        {days.map((d, i) => {
          const isToday = isoOf(d) === today
          const hol = holidayMap[isoOf(d)]
          return (
            <div
              key={i}
              style={{
                padding: '8px 0',
                textAlign: 'center',
                borderLeft: `2px solid ${C.line}`,
                borderBottom: `1px solid ${C.line}`,
                background: hol
                  ? HOLIDAY.bg
                  : isToday
                    ? '#E6F1FB'
                    : d.getDay() === 6
                      ? '#F7F5EF'
                      : i % 2 === 1
                        ? '#F4F5F6'
                        : '#FBFBFC',
              }}
            >
              <div style={{ fontSize: 10.5, color: hol ? HOLIDAY.fg : C.mut }}>{'일월화수목금토'[d.getDay()]}</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: hol ? HOLIDAY.fg : isToday ? '#0C447C' : C.ink }}>
                {d.getDate()}
                {isToday && !hol && <span style={{ fontSize: 10, fontWeight: 700, marginLeft: 4 }}>오늘</span>}
              </div>
            </div>
          )
        })}
      </div>

      {/* 하루 보기: 선생님 이름을 줄마다 위에 */}
      {nDays === 1 && weekNames.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '48px 1fr', borderBottom: `1px solid ${C.line}` }}>
          <div style={{ background: '#FBFBFC' }} />
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${weekNames.length}, 1fr)`, borderLeft: `2px solid ${C.line}` }}>
            {weekNames.map((n) => (
              <div key={n} style={{ textAlign: 'center', padding: '7px 0', fontSize: 13.5, fontWeight: 800, color: colorOf(n) }}>{n}</div>
            ))}
          </div>
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: colsT }}>
        {/* 맨 아래 시각(8시) 글씨가 잘리지 않게 아래로 조금 여유 */}
        <div style={{ position: 'relative', height: height + 8, background: '#FBFBFC' }}>
          {Array.from(
            { length: Math.floor((DAY_END - DAY_START) / 60) + 1 },
            (_, i) => DAY_START + i * 60
          ).map((m) => (
            <div
              key={m}
              style={{
                position: 'absolute',
                top: (m - DAY_START) * PX - 6,
                right: 6,
                fontSize: 10,
                color: '#B4B8BD',
              }}
            >
              {hourLabel(Math.floor(m / 60))}
            </div>
          ))}
        </div>

        {days.map((d, i) => {
          const ds = isoOf(d)
          const hol = holidayMap[ds]
          const isHoliday = !!hol
          // 화면 시간(오전 9시~저녁 8시) 밖으로 잘못 들어간 수업(예: 오후 12:10을 새벽 0:10으로)도
          //   맨 위나 맨 아래에 붙여 보여 줍니다 — 눌러서 고치거나 지울 수 있게 (이름 앞에 ⚠)
          //   주 보기에서는 같은 아이 수업 앞뒤에 붙은 40분 이하 보강을 그 수업 칸에 '+보강 ○분'으로 붙입니다
          const dayItems = sessions.filter((s) => s.d === ds).map(clampToView)
          const items = nDays > 1 ? attachShortMakeups(dayItems) : dayItems
          const dayNames = weekNames
          const laid = layout(items, dayNames)
          // 보강 · 결강은 자기 선생님 줄 안에만 그립니다 (옆 선생님 줄로 넓히지 않음)
          const ownerLane = ownerName ? dayNames.indexOf(ownerName) : -1
          const dayOut = outByDay[ds] || []
          // 외부 일정끼리 시간이 겹치면(같은 날 학교 두 곳 등) 원장 줄에 한 칸으로 모아 줄마다 적습니다 (반으로 쪼개면 글씨가 세로로 잘려서)
          const outGroups = []
          // 화면 시간(9시~20시) 밖의 외부 일정은 안쪽 끝에 붙여 그립니다 (날짜 머리줄을 덮거나 잘리지 않게, 글씨는 실제 시각)
          //   붙인 뒤의 시각으로 묶어서, 같은 자리로 옮겨진 일정끼리 겹쳐 가리지 않고 한 칸에 함께 적히게
          const oa = (e) => Math.min(Math.max(toMin(e.start_time), DAY_START), DAY_END - 20)
          const ob = (e) => Math.min(Math.max(toMin(e.end_time), oa(e) + 20), DAY_END)
          ;[...dayOut]
            .sort((p, q) => oa(p) - oa(q))
            .forEach((e) => {
              const last = outGroups[outGroups.length - 1]
              if (last && oa(e) < last.b) {
                last.list.push(e)
                last.b = Math.max(last.b, ob(e))
              } else outGroups.push({ a: oa(e), b: ob(e), list: [e] })
            })
          // 외부 일정은 원장 줄에 놓되, 주 보기에서는 그 시간에 수업이 없는 옆 선생님 줄까지 넓혀 이름이 읽히게 합니다
          //   (l0 ~ l1: 차지하는 줄 범위 — 다른 칸을 아래로 늘릴 때도 이 범위를 피함)
          outGroups.forEach((o) => {
            o.l0 = Math.max(ownerLane, 0)
            o.l1 = o.l0
            // 그 시간에 원장님 수업(결강 · 보강 포함)이 있으면 원장 줄을 반씩 나눠 둘 다 보이고 눌리게 (외부 일정이 수업을 덮지 않게)
            o.clash = ownerLane >= 0 && laid.some((x) => x.col === ownerLane && x.s.status !== '취소' && toMin(x.s.start_time) < o.b && toMin(x.s.end_time) > o.a)
            if (nDays > 1 && ownerLane >= 0 && !o.clash) {
              const free = (l) => !laid.some((x) => x.col === l && toMin(x.s.start_time) < o.b && toMin(x.s.end_time) > o.a)
              while (o.l1 + 1 < dayNames.length && free(o.l1 + 1)) o.l1++
              while (o.l0 - 1 >= 0 && free(o.l0 - 1)) o.l0--
            }
          })
          const outIn = (col) => outGroups.filter((o) => ownerLane >= 0 && col >= o.l0 && col <= o.l1)
          // 원장 줄에서 외부 일정과 시간이 겹치는 수업 → 줄의 오른쪽 반에 그림
          const halfOf = (col, a, b) => col === ownerLane && outGroups.some((o) => o.clash && a < o.b && b > o.a)
          // 주 보기: 한 선생님 줄 안에서 시간이 겹친 묶음은 모두 한 칸에 모아 그림 (아래 묶음 그리기 참고)
          const combined = new Set(nDays > 1 ? laid.filter((x) => x.subs > 1).map((x) => x.g) : [])
          return (
            <div
              key={i}
              style={{
                position: 'relative',
                height,
                // 요일 경계를 뚜렷하게, 홀짝으로 배경을 살짝 다르게
                borderLeft: `2px solid ${C.line}`,
                background: isHoliday
                  ? HOLIDAY.bg
                  : d.getDay() === 6
                    ? '#FCFBF8'
                    : i % 2 === 1
                      ? '#FAFAFB'
                      : '#fff',
              }}
            >
              {Array.from({ length: Math.floor((DAY_END - DAY_START) / 60) }, (_, k) => (
                <div
                  key={k}
                  style={{
                    position: 'absolute',
                    top: (k + 1) * 60 * PX,
                    left: 0,
                    right: 0,
                    borderTop: '1px solid #F5F6F7',
                  }}
                />
              ))}
              {isHoliday && (
                <div
                  style={{
                    position: 'absolute', top: 10, left: 0, right: 0,
                    display: 'flex', justifyContent: 'center', pointerEvents: 'none',
                  }}
                >
                  <span
                    style={{
                      fontSize: 12.5, fontWeight: 700, color: '#fff', background: HOLIDAY.pill,
                      borderRadius: 99, padding: '3px 11px',
                    }}
                  >
                    {hol}
                  </span>
                </div>
              )}
              {outGroups.map(({ a: ga, b: gb, list, l0, l1, clash }) => {
                const top = (ga - DAY_START) * PX
                const eh = (gb - ga) * PX
                // 원장 줄(과 그 시간에 비어 있는 옆 줄)에 놓습니다 — 원장 줄이 없으면 그날 칸 전체 폭
                const nAll = ownerLane >= 0 ? Math.max(dayNames.length, 1) : 1
                const w = 100 / nAll
                const span = l1 - l0 + 1
                const n = nAll / span / WIDE // 줄이 좁을수록 글씨를 작게
                const one = list.length === 1
                const wk = nDays > 1
                // ★ 상담(설문 앱에 적은 상담 날짜) — 분홍 점선 칸, 누르면 그 상담 신청서가 열림
                const isC = list.every((e) => e.consultId != null)
                const cOne = list.find((e) => e.consultId != null && !e.cancelled) || list.find((e) => e.consultId != null)
                const isX = isC && list.every((e) => e.cancelled) // 취소된 상담만 있는 칸 → 회색
                const T = isX ? CONSULT_X : isC ? CONSULT : OUTSIDE
                const tagT = isX ? '상담 취소' : isC ? '상담' : '외부'
                // 취소된 상담은 이름에 줄 — 다른 일정과 한 칸에 있으면 앞에 '취소'도 적음
                const lab = (e) =>
                  e.cancelled ? (
                    <span style={{ color: CONSULT_X.fg }}>
                      {isX ? '' : isC ? '취소 · ' : '상담 취소 · '}
                      <span style={{ textDecoration: 'line-through' }}>{e.who}</span>
                    </span>
                  ) : isC ? e.who : e.label
                // 주 보기: 좁은 줄이라 이름이 여러 줄로 접히고 시간도 두 줄("9:00" / "~10:00")로 적으므로,
                //   다 들어갈 높이가 모자라면 바로 아래가 비어 있는 만큼 칸을 늘립니다 (시작 위치는 그대로)
                let boxH = Math.max(eh - 3, 18)
                let need = 0
                // (옆 줄까지 넓힌 칸은 이름이 한두 줄에 들어가므로 늘리지 않음)
                if (wk && span === 1) {
                  const perLine = n >= 3 ? 2.5 : 7 // 한 줄에 들어가는 글자 수(대략, 넉넉하게)
                  need = 12 + list.reduce((t, e) => t + Math.ceil(String(e.label || '').length / perLine) * 13 + (n >= 3 ? 21 : 11) + 2, 0) + 4
                  if (boxH < need) {
                    const nextA = Math.min(
                      DAY_END,
                      ...laid.filter((o) => o.col >= l0 && o.col <= l1 && toMin(o.s.start_time) >= gb).map((o) => toMin(o.s.start_time)),
                      ...outGroups.filter((o) => o.a >= gb && !(o.l1 < l0 || o.l0 > l1)).map((o) => o.a)
                    )
                    boxH = Math.max(boxH, Math.min(need, (nextA - ga) * PX - 4))
                  }
                }
                // 옆으로 넓힐 수도, 아래로 늘릴 수도 없어 다 안 들어갈 때(tight): '외부' 글자를 빼고(회색 칸으로 구분)
                //   글씨를 한 단계 작게, 그래도 넘치면 끝을 '…'로 (마우스를 올리면 전체 이름 · 시간)
                const tight = wk && span === 1 && boxH < need
                const lines = Math.max(1, Math.floor((boxH - 4) / 11)) // 작은 글씨(줄 높이 11px)로 들어가는 줄 수
                const clampOf = (k) => ({ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: Math.max(1, k), overflow: 'hidden' })
                return (
                  <div
                    key={'og' + list[0].id}
                    title={list.map((e) => `${e.label} ${clock(e.start_time)}${e.consultId != null ? '' : '~' + clock(e.end_time)}${e.memo ? ' · ' + e.memo : ''}`).join('\n') + (cOne ? '\n누르면 상담 신청서가 열립니다' : '')}
                    onClick={cOne && onConsult ? () => onConsult(cOne.consultId) : undefined}
                    style={{
                      position: 'absolute',
                      top: top + 1,
                      height: boxH,
                      left: `calc(${l0 * w}% + 2px)`,
                      width: clash ? `calc(${w / 2}% - 3px)` : `calc(${span * w}% - 4px)`,
                      boxSizing: 'border-box', // 안쪽 여백까지 폭 · 높이 안에 (옆 칸 · 다음 수업을 덮지 않게)
                      borderRadius: 7,
                      background: isX ? CONSULT_X.bg : isC ? '#fff' : OUTSIDE.bg,
                      border: isC ? `1.5px dashed ${T.bd}` : `1px solid ${OUTSIDE.bd}`,
                      borderLeft: isC ? `1.5px dashed ${T.bd}` : `4px solid ${OUTSIDE.bar}`,
                      cursor: cOne && onConsult ? 'pointer' : undefined,
                      padding: n >= 3 ? '2px 3px' : '3px 6px',
                      overflow: 'hidden',
                      zIndex: 2,
                    }}
                  >
                    {one && (!wk ? boxH < 30 : span > 1 && boxH < 44) ? (
                      // 하루 보기 · 주 보기에서 옆으로 넓힌 짧은 일정(40분 이하 등 세 줄이 안 들어가는 높이): '외부 · 이름 · 시간'을 한 줄로 (이름이 길면 끝을 …)
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, height: '100%', whiteSpace: 'nowrap', overflow: 'hidden', marginTop: -2 }}>
                        <span style={{ fontSize: 9, fontWeight: 700, color: T.tag, flex: 'none' }}>{tagT}</span>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: T.fg, overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>{lab(list[0])}</span>
                        <span style={{ fontSize: 9.5, color: T.tag, flex: 'none' }}>{clock(list[0].start_time)}{list[0].consultId != null ? '' : '~' + clock(list[0].end_time)}</span>
                      </div>
                    ) : tight ? (
                      list.map((e) => {
                        // 한 건이면: 줄이 남을 때만 시간 한 줄 / 여러 건이면 이름만 한 줄씩
                        const showT = one && lines >= Math.ceil(String(e.label || '').length / 3) + 1
                        return (
                          <div key={e.id}>
                            <div style={{ fontSize: 9.5, fontWeight: 700, color: T.fg, lineHeight: '11px', wordBreak: 'keep-all', overflowWrap: 'anywhere', ...clampOf(one ? lines - (showT ? 1 : 0) : 1) }}>
                              {lab(e)}
                            </div>
                            {showT && (
                              <div style={{ fontSize: 8.5, color: T.tag, lineHeight: '11px', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                                {clock(e.start_time)}{e.consultId != null ? '' : '~' + clock(e.end_time)}
                              </div>
                            )}
                          </div>
                        )
                      })
                    ) : (
                    <>
                    <div style={{ fontSize: 9, fontWeight: 700, color: T.tag, letterSpacing: '0.02em' }}>{tagT}</div>
                    {list.map((e) => (
                      <div key={e.id} style={{ marginBottom: one ? 0 : 2 }}>
                        {/* 띄어쓰기에서 줄을 바꾸고, 한 단어가 줄보다 길면 그 단어 안에서도 바꿈 (잘리지 않게) */}
                        <div style={{ fontSize: n >= 3 ? 10 : 11.5, fontWeight: 700, color: T.fg, lineHeight: '13px', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{lab(e)}</div>
                        {wk ? (
                          <div style={{ fontSize: 9, color: T.tag, marginTop: 1, lineHeight: '10px' }}>
                            {clock(e.start_time)}
                            {e.consultId != null ? null : <><wbr />~{clock(e.end_time)}</>}
                          </div>
                        ) : (one ? eh > 44 && n < 3 : eh > 30 + list.length * 38) && (
                          <div style={{ fontSize: 9.5, color: T.tag, marginTop: 1 }}>
                            {clock(e.start_time)}{e.consultId != null ? '' : '~' + clock(e.end_time)}
                          </div>
                        )}
                      </div>
                    ))}
                    </>
                    )}
                  </div>
                )
              })}

              {/* 주 보기: 한 선생님 줄에서 시간이 겹친 묶음(결강 자리 보강, 짝수업 등)은 줄을 반으로 쪼개면 글자가 1~2자만 보여서,
                  줄 폭 그대로 한 칸에 모아 위에서부터 적습니다 — 결강 먼저(빨간 빗금 띠), 그다음 보강 · 수업
                  칸마다 (딱지) / 이름 / 시간 — 칸이 낮으면 아래가 빈 만큼 늘리고, 그래도 모자라면 시간만 뺌 (칸 위치가 곧 시간) */}
              {[...combined].map((g) => {
                const members = laid.filter((x) => x.g === g)
                const { col, cols: laneCols, ga, gb } = members[0]
                const order = (x) => (x.status === '결강' ? 0 : x.status === '보강' ? 1 : x.status === '취소' ? 3 : 2)
                const rows = members.map((x) => x.s).sort((p, q) => order(p) - order(q) || toMin(p.start_time) - toMin(q.start_time))
                const tc = colorOf(members[0].s.staff_name)
                const tn = toneOf ? toneOf(members[0].s.staff_name) : styleOf(members[0].s)
                const hasMk = rows.some((x) => x.status === '보강')
                const hasAb = rows.some((x) => x.status === '결강')
                const tagged = (x) => x.status === '결강' || x.status === '보강'
                // 줄 높이(px 고정, 글꼴이 달라도 겹치지 않게 넉넉히): 딱지 12 · 이름 13 · 시간 한 줄 11 · 결강 띠 테두리 5 · 사이 2
                //   tm: 0 시간 없음 · 1 한 줄 · 2 두 줄 (결강 띠는 시간 두 줄일 때만 시간을 적음)
                const rowH = (x, tm) => (tagged(x) ? 12 : 0) + 13 + (x.status === '결강' ? (tm === 2 ? 22 : 0) : tm * 11) + (x.status === '결강' ? 5 : 0) + (x._plus ? 11 : 0) + 2
                const need = (tm) => rows.reduce((t, x) => t + rowH(x, tm), 0) + 6
                const needT = need(2)
                const need1 = need(1)
                const baseH = Math.max((gb - ga) * PX - 2, 20)
                // 모자라면 먼저 아래 빈자리만큼, 그래도 모자라면 위 빈자리만큼 칸을 늘림
                const nextA = Math.min(
                  DAY_END,
                  ...laid.filter((o) => o.col === col && o.g !== g && toMin(o.s.start_time) >= gb).map((o) => toMin(o.s.start_time)),
                  ...outIn(col).filter((o) => o.a >= gb).map((o) => o.a)
                )
                const prevB = Math.max(
                  DAY_START,
                  ...laid.filter((o) => o.col === col && o.g !== g && toMin(o.s.end_time) <= ga).map((o) => toMin(o.s.end_time)),
                  ...outIn(col).filter((o) => o.b <= ga).map((o) => o.b)
                )
                const downH = Math.max(baseH, Math.min(needT, (nextA - ga) * PX - 3))
                const upH = downH < needT ? Math.max(0, Math.min(needT - downH, (ga - prevB) * PX - 3)) : 0
                const boxH = downH + upH
                const withT = boxH >= needT
                // 그래도 모자라면(위아래 다 막힌 낮은 칸) 결강 띠의 '결강' 딱지를 빼고 줄 사이를 붙임 — 빨간 빗금 · 취소선으로 결강임이 보임
                // 결강 딱지만 빼면 들어가는 경우(noAbTag)는 줄 높이는 그대로, 그래도 안 되면 줄 사이를 붙임(compact)
                const noAbTag = !withT && boxH < need1
                const compact = noAbTag && boxH < need1 - rows.filter((x) => x.status === '결강').length * 12
                // 시간 두 줄이 안 들어가도, 결강이 아닌 칸(보강 · 수업)은 시간을 작은 글씨 한 줄로 꼭 적음
                //   (낮은 칸이면 줄 사이를 붙이고 줄 높이를 줄여서: 결강 띠 12 · 딱지 10 · 이름 11 · 시간 10)
                const pill = (txt, bg, extra) => (
                  <div style={{ height: compact ? 10 : 12, lineHeight: '10px' }}>
                    <span style={{ display: 'inline-block', fontSize: 8.5, fontWeight: 800, color: '#fff', background: bg, borderRadius: 99, padding: '0 3px', lineHeight: '10px', whiteSpace: 'nowrap', ...extra }}>{txt}</span>
                  </div>
                )
                return (
                  <div
                    key={'grp' + g}
                    style={{
                      position: 'absolute', top: (ga - DAY_START) * PX - upH, height: boxH,
                      left: halfOf(col, ga, gb) ? `calc(${((col + 0.5) * 100) / laneCols}% + 1px)` : `calc(${(col * 100) / laneCols}% + 2px)`,
                      width: halfOf(col, ga, gb) ? `calc(${50 / laneCols}% - 3px)` : `calc(${100 / laneCols}% - 4px)`,
                      boxSizing: 'border-box', borderRadius: 5,
                      background: hasMk ? '#FFF4E5' : hasAb ? '#FFF0F3' : tn.bg,
                      border: hasMk ? `2px solid ${MAKEUP}` : hasAb ? `1.5px dashed ${ABSENT}` : `1px solid ${tn.bd}`,
                      borderLeft: `3px solid ${tc}`,
                      overflow: 'hidden', padding: '1px 2px', display: 'flex', flexDirection: 'column', gap: compact ? 0 : 2,
                      zIndex: boxH > baseH ? 1 : undefined,
                    }}
                  >
                    {rows.map((x) => {
                      const ab = x.status === '결강'
                      const pt = isPartial(x) // 일부 수업: 띠를 왼쪽(수업함)·오른쪽(못 한 시간)으로 나눔
                      const mk = x.status === '보강'
                      const cx = x.status === '취소'
                      const o = x._orig || x
                      return (
                        <button
                          key={x.id}
                          onClick={() => onPick(o)}
                          title={`${mk ? '[보강] ' : pt ? `[일부 수업 ${x.done_min}분] ` : ab ? '[결강] ' : ''}${x.student_name} · ${x.staff_name} · ${clock(o.start_time)}-${clock(o.end_time)}`}
                          style={{
                            cursor: 'pointer', textAlign: 'left', display: 'block', width: '100%', minWidth: 0, flexShrink: 0,
                            borderRadius: 3, padding: ab ? (compact ? '0 1px' : '1px 1px') : 0,
                            border: ab ? `1px dashed ${ABSENT}` : 'none',
                            background: pt ? partialBg(x, 'right') : ab ? 'repeating-linear-gradient(135deg, #FDE3E0 0, #FDE3E0 5px, #fff 5px, #fff 10px)' : 'transparent',
                          }}
                        >
                          {ab && !noAbTag && (pt ? pill('일부', ABSENT, PARTIAL_TAG) : pill('결강', ABSENT))}
                          {mk && pill('보강', MAKEUP)}
                          <div
                            style={{
                              fontSize: compact && ab ? 9.5 : 10.5, fontWeight: 800, lineHeight: compact ? (ab ? '10px' : '11px') : '13px',
                              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                              color: ab ? '#B04A60' : mk ? '#5C3200' : cx ? C.mut : tn.fg,
                              textDecoration: (ab && !pt) || cx ? 'line-through' : 'none',
                            }}
                          >
                            {x.student_name}
                          </div>
                          {withT ? (
                            <div style={{ fontSize: 9, lineHeight: '11px', color: ab ? '#B04A60' : C.sub, textDecoration: (ab && !pt) || cx ? 'line-through' : 'none' }}>
                              {clock(o.start_time)}
                              <wbr />~{clock(o.end_time)}
                            </div>
                          ) : (
                            !ab && (
                              <div style={{ fontSize: 8, letterSpacing: '-0.4px', lineHeight: compact ? '10px' : '11px', color: C.sub, whiteSpace: 'nowrap', overflow: 'hidden', textDecoration: cx ? 'line-through' : 'none' }}>
                                {clock(o.start_time)}~{clock(o.end_time)}
                              </div>
                            )
                          )}
                          {x._plus && (
                            <div style={{ lineHeight: '11px' }}>
                              {x._plus.map((m) => (
                                <span
                                  key={m.id}
                                  role="button"
                                  onClick={(e) => { e.stopPropagation(); onPick(m._orig || m) }}
                                  style={{ display: 'inline-block', fontSize: 8.5, fontWeight: 800, color: '#fff', background: MAKEUP, borderRadius: 99, padding: '0 3px', lineHeight: '10px' }}
                                >
                                  +{toMin((m._orig || m).end_time) - toMin((m._orig || m).start_time)}분
                                </span>
                              ))}
                            </div>
                          )}
                        </button>
                      )
                    })}
                  </div>
                )
              })}

              {laid.map(({ s, col, cols: laneCols, sub, subs, g }) => {
                // 모아 그린 묶음(위)은 따로 그리지 않음
                if (combined.has(g)) return null
                // 위치 · 폭(%): 보통은 선생님 줄(겹치면 그 안을 나눈 칸), 넓힌 보강은 넓힌 줄 전체,
                //   넓힌 묶음은 넓힌 줄 전체를 묶음 칸 수로 나눔
                // 위치 · 폭(%): 선생님 줄 안 (겹치면 그 안을 나눈 칸) — 옆 선생님 줄로 넓히지 않습니다
                const half = halfOf(col, toMin(s.start_time), toMin(s.end_time))
                const leftPct = half ? ((col + 0.5) * 100) / laneCols + (sub * 50) / (laneCols * subs) : ((col * subs + sub) * 100) / (laneCols * subs)
                const widthPct = half ? 50 / (laneCols * subs) : 100 / (laneCols * subs)
                // 칸 폭에 맞춰 글씨 크기 등을 정합니다 (줄 1개 폭 = 1, 나눈 칸 = 2 …)
                const cols = 100 / widthPct / WIDE
                // 배경은 선생님 색, 결강·취소는 빗금과 취소선으로 구분합니다
                const tone = toneOf ? toneOf(s.staff_name) : styleOf(s)
                const tc = colorOf(s.staff_name)
                // 옮긴 수업: 원래 칸(mvTo)은 회색 점선 '→ 새 시간', 새 칸(mvFrom)은 평소 색 + 파란 '옮김'
                const mvTo = s._movedTo
                const mvFrom = s._movedFrom
                const off = (s.status === '결강' && !mvTo) || s.status === '취소'
                const isMakeup = s.status === '보강' && !mvFrom
                const isAbsent = s.status === '결강' && !mvTo
                const part = isPartial(s) // 일부 수업: 칸을 위(수업함)·아래(못 한 시간)로 나눠 그림
                const h = (toMin(s.end_time) - toMin(s.start_time)) * PX
                const narrow = cols > 1.01
                // 30분 남짓한 짧은 수업(나눠 보강 등)은 칸이 낮아서 두 줄이 안 들어갑니다 → 딱지 · 이름 · 시간을 한 줄로
                const short = h < 36
                // 주 보기의 좁은 줄: 모든 칸에 (보강 딱지) / 이름 / 시작~끝(두 줄)을 다 적어야 하는데, 수업 시간이 짧아
                //   칸이 낮으면 안 들어갑니다 → 바로 아래가 비어 있는 만큼 칸을 늘려 그립니다 (시작 위치는 그대로)
                let dispH = Math.max(h - 2, short ? 20 : 18)
                let full = !short
                if (nDays > 1 && narrow) {
                  const need = (isMakeup || isAbsent ? 11 : 0) + 12 + 20 + (s._plus ? 12 : 0) + 6
                  if (dispH < need) {
                    const end = toMin(s.end_time)
                    const nextA = Math.min(
                      DAY_END,
                      ...laid.filter((o) => o.col === col && o.s !== s && toMin(o.s.start_time) >= end).map((o) => toMin(o.s.start_time)),
                      ...outIn(col).filter((o) => o.a >= end).map((o) => o.a)
                    )
                    dispH = Math.max(dispH, Math.min(need, (nextA - toMin(s.start_time)) * PX - 3))
                  }
                  full = dispH >= 28
                }
                const grown = dispH > Math.max(h - 2, 18)
                const dayView = nDays === 1
                const orig = s._orig || s
                const timeTxt = mvTo ? `→ ${clock(mvTo.start_time)}` : `${clock(orig.start_time)}~${clock(orig.end_time)}`
                // 좁은 줄에서는 '시작' / '~끝' 두 줄로 (첫 줄이 짧아 말줄임 없이 다 보이게)
                const timeWrap = mvTo ? (
                  <>→ {clock(mvTo.start_time)}</>
                ) : (
                  <>
                    {clock(orig.start_time)}
                    <wbr />~{clock(orig.end_time)}
                  </>
                )
                // 주 보기 좁은 줄은 글꼴과 상관없이 줄 높이를 px로 고정 (컴퓨터마다 글자가 겹치거나 잘리지 않게)
                const fixLH = narrow && !dayView
                // '보강'(주황) · '결강'(빨강) 딱지 — 칸이 좁아도 늘 보입니다
                const tag = (isMakeup || isAbsent || mvFrom) && (
                  <span
                    style={{
                      display: 'inline-block', fontSize: narrow ? 8.5 : 9.5, fontWeight: 700, color: '#fff',
                      background: mvFrom ? MOVED_BLUE : isAbsent ? ABSENT : MAKEUP, borderRadius: 99, padding: narrow ? '0 3px' : '0 6px',
                      flexShrink: 0, lineHeight: fixLH ? '10px' : 1.35, whiteSpace: 'nowrap',
                    }}
                  >
                    {mvFrom ? '옮김' : part ? partialText(s) : isAbsent ? '결강' : '보강'}
                  </span>
                )
                const nameEl = (
                  <div
                    style={{
                      fontSize: cols >= 3 ? 9.5 : narrow ? 10.5 : 12,
                      fontWeight: isMakeup || isAbsent ? 800 : 600,
                      color: mvTo ? '#6B7280' : part ? tone.fg : isAbsent ? '#B04A60' : isMakeup ? '#5C3200' : tone.fg,
                      textDecoration: off && !part ? 'line-through' : 'none',
                      lineHeight: fixLH ? '12px' : dayView ? 1.2 : 1.15,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      minWidth: 0,
                    }}
                  >
                    {s.student_name}
                  </div>
                )
                // 같은 아이 수업 앞뒤에 붙은 짧은 보강 — 눌러서 그 보강을 열 수 있게
                const plusEls = (s._plus || []).map((m) => (
                  <span
                    key={m.id}
                    role="button"
                    title={`[보강] ${m.student_name} · ${clock((m._orig || m).start_time)}-${clock((m._orig || m).end_time)}`}
                    onClick={(e) => { e.stopPropagation(); onPick(m._orig || m) }}
                    style={{
                      display: 'inline-block', fontSize: narrow ? 8.5 : 9.5, fontWeight: 800, color: '#fff',
                      background: MAKEUP, borderRadius: 99, padding: narrow ? '0 3px' : '0 6px',
                      lineHeight: 1.35, whiteSpace: 'nowrap', flexShrink: 0, marginTop: short ? 0 : 1, marginRight: 2,
                    }}
                  >
                    {narrow ? '+' : '+보강 '}{toMin((m._orig || m).end_time) - toMin((m._orig || m).start_time)}분
                  </span>
                ))
                const timeStyle = {
                  fontSize: narrow ? 9 : 10, color: mvTo ? '#6B7280' : isAbsent && !part ? '#B04A60' : tone.fg, opacity: 0.8, whiteSpace: 'nowrap',
                  overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: 1.2,
                  textDecoration: off && !part ? 'line-through' : 'none',
                }
                return (
                  <button
                    key={s.id}
                    onClick={() => onPick(orig)}
                    title={`${isMakeup ? '[보강] ' : part ? `[일부 수업 ${s.done_min}분] ` : ''}${s.student_name} · ${s.staff_name} · ${clock(orig.start_time)}-${clock(orig.end_time)}${s._plus ? ` · +보강 ${plusMinOf(s)}분` : ''}`}
                    style={{
                      position: 'absolute',
                      top: (toMin(s.start_time) - DAY_START) * PX,
                      left: `calc(${leftPct}% + ${subs > 1 && sub > 0 ? 1 : 2}px)`,
                      width: `calc(${widthPct}% - ${subs > 1 ? 3 : 4}px)`,
                      height: dispH,
                      // 정상 수업은 연하게, 결강 · 보강만 눈에 띄게
                      background: mvTo
                        ? '#F3F4F6'
                        : isAbsent
                        ? part
                          ? partialBg(s, 'down', tone.bg) // 일부 수업: 한 만큼 아이(선생님) 색 · 못 한 만큼 빗금
                          : '#FFF0F3'
                        : off
                          ? `repeating-linear-gradient(135deg, ${tone.bg}, ${tone.bg} 5px, #FFFFFF 5px, #FFFFFF 10px)`
                          : isMakeup
                            ? '#FFF4E5'
                            : tone.bg,
                      border: mvTo ? '1px dashed #9CA3AF' : mvFrom ? `1.5px solid ${MOVED_BLUE}` : part ? `1px solid ${ABSENT}` : isAbsent ? `1.5px dashed ${ABSENT}` : isMakeup ? `2px solid ${MAKEUP}` : `1px solid ${tone.bd}`,
                      borderLeft: `3px solid ${tc}`, // 어느 선생님 수업인지 왼쪽 색 띠는 늘 그대로
                      opacity: off && !isAbsent ? 0.75 : 1,
                      borderRadius: 5,
                      // (주 보기 좁은 보강 칸은 테두리가 두꺼워서 위아래 여백을 1px로 — 딱지 · 이름 · 시간 두 줄이 다 들어가게)
                      padding: !full ? (narrow ? '0 3px' : '0 5px') : cols >= 3 ? '2px 1px' : narrow ? ((isMakeup || isAbsent) && !dayView ? '1px 3px' : '2px 3px') : '3px 5px',
                      textAlign: 'left',
                      cursor: 'pointer',
                      overflow: 'hidden',
                      display: !full ? 'flex' : 'block',
                      alignItems: 'center',
                      gap: narrow ? 2 : 4,
                      zIndex: short || grown ? 1 : undefined,
                    }}
                  >
                    {!full ? (
                      // 낮은 칸: 한 줄에 딱지 · 이름 (· 시간 — 자리 있을 때) · +보강
                      <>
                        {tag}
                        {nameEl}
                        {!narrow && <span style={{ ...timeStyle, flexShrink: 0, overflow: 'visible' }}>{timeTxt}</span>}
                        {plusEls}
                      </>
                    ) : dayView && !short ? (
                      // 하루 보기: 지금 모양 그대로, 시간만 시작~끝으로
                      <>
                        {/* 하루 보기는 칸이 넓어서 '보강' · '결강' 딱지를 늘 이름 옆에 (칸 높이와 상관없이 같은 모양) */}
                        {tag ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>{tag}{nameEl}</div>
                        ) : (
                          nameEl
                        )}
                        <div style={timeStyle}>{timeTxt}</div>
                        {plusEls.length > 0 && <div>{plusEls}</div>}
                        {s.status === '취소' && h > 40 && <div style={{ fontSize: 9.5, fontWeight: 700, color: C.mut }}>취소</div>}
                      </>
                    ) : (
                      // 주 보기: 모든 칸을 같은 모양으로 — 1줄 (보강 딱지) 이름 / 2줄 시작~끝 / (+보강 ○분)
                      <>
                        {/* 좁은 줄에서 딱지와 이름을 한 줄에 쓰면 이름이 잘리므로, 딱지는 이름 위에 따로 */}
                        {tag && <div style={{ lineHeight: fixLH ? '10px' : 1, marginBottom: 1 }}>{tag}</div>}
                        {nameEl}
                        <div style={{ ...timeStyle, whiteSpace: 'normal', overflowWrap: 'normal', textOverflow: 'clip', lineHeight: fixLH ? '10px' : 1.1 }}>{timeWrap}</div>
                        {plusEls.length > 0 && <div style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>{plusEls}</div>}
                      </>
                    )}
                  </button>
                )
              })}
            </div>
          )
        })}
      </div>
    </Card>
  )
}


/* ═════════════════ MonthView.jsx ═════════════════ */

const DOT = {
  진행: { bg: '#E1F5EE', bd: '#5DCAA5', fg: '#085041' },
  결강완: { bg: '#FAEEDA', bd: '#EF9F27', fg: '#633806' },
  미보강: { bg: '#FBEAF0', bd: '#ED93B1', fg: '#72243E' },
  보강: { bg: '#E6F1FB', bd: '#85B7EB', fg: '#0C447C' },
  취소: { bg: '#F1EFE8', bd: '#D3D1C7', fg: '#5F5E5A' },
}

const toneOf = (s) => {
  if (s.status === '결강') return s.needs_makeup ? DOT.미보강 : DOT.결강완
  if (s.status === '보강') return DOT.보강
  if (s.status === '취소') return DOT.취소
  return DOT.진행
}

// 달력 기준 주차 (그 달 1일이 속한 주가 1주차, 일요일 시작)
function weekIndex(iso) {
  const d = new Date(iso + 'T00:00:00')
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  return Math.floor((d.getDate() + first.getDay() - 1) / 7)
}

function weekCount(ym) {
  const [y, m] = ym.split('-').map(Number)
  const first = new Date(y, m - 1, 1)
  const days = new Date(y, m, 0).getDate()
  return Math.ceil((days + first.getDay()) / 7)
}

// 급여 계산(서버)과 같은 회기 세기 — 출결 화면 숫자가 급여 숫자와 같게
const unitsOf = (x) => Math.max(1, Math.round(minutesBetween(x.start_time, x.end_time) / 50))
// 일부 수업: 한 시간으로 다 채운 회기만 (100분 중 80분 = 1, 50분 중 45분 = 0)
const partialUnits = (a) => {
  const tot = minutesBetween(a.start_time, a.end_time)
  const u = unitsOf(a)
  return tot > 0 ? Math.min(u, Math.floor((Number(a.done_min) || 0) * u / tot + 0.000001)) : 0
}
// 보강: 그 결강의 앞선 보강·일부 수업과 합쳐 50분이 찰 때마다 1회기 (서버 makeup_pay_fraction 과 같은 순서)
function makeupUnits(m, all) {
  if (!m.makeup_for) return unitsOf(m)
  const a = (all || []).find((y) => String(y.id) === String(m.makeup_for))
  if (!a) return Math.floor(minutesBetween(m.start_time, m.end_time) / 50) // 결강이 다른 달이라 못 찾으면 50분 단위로만
  const tot = minutesBetween(a.start_time, a.end_time)
  const u = unitsOf(a)
  if (!(tot > 0)) return 0
  const parts = (all || [])
    .filter((y) => y.status === '보강' && String(y.makeup_for) === String(a.id))
    .sort((p, q) => p.d.localeCompare(q.d) || String(p.start_time).localeCompare(String(q.start_time)) || String(p.id).localeCompare(String(q.id)))
  let cum = Number(a.done_min) || 0
  for (const p of parts) {
    const before = Math.min(u, Math.floor(cum * u / tot + 0.000001))
    cum += minutesBetween(p.start_time, p.end_time)
    const after = Math.min(u, Math.floor(cum * u / tot + 0.000001))
    if (String(p.id) === String(m.id)) return after - before
  }
  return 0
}

function MonthView({
  ym, sessions, allSessions = null, onPrevYm, onNextYm, onMark, busy, isAdmin, staff, filter, onFilter, colorOf, hideTotals = false,
}) {
  const [open, setOpen] = useState(null)
  const weeks = weekCount(ym)

  const rows = useMemo(() => {
    const m = {}
    // '이 날만 시간 바꾸기' 짝 — 원래 칸(결강)은 결강으로 안 세고, 새 칸(보강)은 수업으로 셈
    const mp = movePairs(allSessions || sessions)
    const isMvOrig = (x) => mp.orig.has(String(x.id))
    const isMvNew = (x) => mp.mk.has(String(x.id))
    // 아이 번호로 묶습니다 (이름이 같은 아이 둘이 한 줄로 합쳐지지 않게)
    sessions.forEach((s) => {
      const gk = String(s.student_id ?? s.student_name)
      if (!m[gk])
        m[gk] = {
          key: gk,
          name: s.student_name,
          program: s.program_label,
          staffName: s.staff_name,
          list: [],
        }
      m[gk].list.push(s)
    })
    return Object.values(m)
      .map((g) => {
        const list = g.list.slice().sort((a, b) => a.d.localeCompare(b.d))
        const byWeek = Array.from({ length: weeks }, () => [])
        list.forEach((s) => {
          const i = weekIndex(s.d)
          if (byWeek[i]) byWeek[i].push(s)
        })
        const days = [...new Set(list.map((s) => s.weekday))]
        // 이 달에 가르친 선생님 전부 (요일과 함께)
        const DOW = '일월화수목금토'
        const byTeacher = {}
        list
          .filter((x) => x.status !== '취소')
          .forEach((x) => {
            const w = DOW[new Date(x.d + 'T00:00:00').getDay()]
            if (!byTeacher[x.staff_name]) byTeacher[x.staff_name] = new Set()
            byTeacher[x.staff_name].add(w)
          })
        const order = '월화수목금토일'
        const teachers = Object.entries(byTeacher)
          .map(([n, ws]) => ({ name: n, days: [...ws].sort((a, b) => order.indexOf(a) - order.indexOf(b)).join('') }))
          .sort((a, b) => order.indexOf(a.days[0]) - order.indexOf(b.days[0]))
        return {
          ...g,
          teachers,
          list,
          byWeek,
          mvNew: mp.mk,
          mvOrig: mp.orig,
          days: days.join('·'),
          done: list.filter((x) => x.status === '진행' || x.status === '보강').length,
          absent: list.filter((x) => x.status === '결강' && !isMvOrig(x)).length,
          unmade: list.filter((x) => x.status === '결강' && x.needs_makeup && !isMvOrig(x)).length,
          minutes: list
            .filter((x) => x.status === '진행' || x.status === '보강')
            .reduce((a, b) => a + minutesBetween(b.start_time, b.end_time), 0),
          total: list.filter((x) => x.status !== '취소').length,
          // 실제로 한 수업 · 결강 · 보강을 따로 셉니다
          lessons: list.filter((x) => x.status === '진행').length,
          absents: list.filter((x) => x.status === '결강' && !isMvOrig(x)).length,
          // 오른쪽 칸은 급여 계산과 같은 회기(50분 = 1회기)로: 100분 = 2, 150분 = 3
          //   일부 수업·나눠 보강은 50분이 다 차야 1회기 (예: 50분 중 45분 = 수업 0 · 결강 1, 40분 보강 = 0 → 10분 더 하면 1)
          //   '이 날만 시간 바꾸기' 칸(서버에는 보강으로 저장)은 보강이 아니라 수업으로 셈
          lessonU: list.filter((x) => x.status === '진행').reduce((a, x) => a + unitsOf(x), 0)
            + list.filter(isPartial).reduce((a, x) => a + partialUnits(x), 0)
            + movedUnits(list, allSessions || sessions),
          absentU: list.filter((x) => x.status === '결강' && !isMvOrig(x)).reduce((a, x) => a + unitsOf(x), 0)
            - list.filter(isPartial).reduce((a, x) => a + partialUnits(x), 0),
          makeupU: list.filter((x) => x.status === '보강' && !isMvNew(x)).reduce((a, x) => a + makeupUnits(x, allSessions || sessions), 0),
          makeups: list.filter((x) => x.status === '보강' && !isMvNew(x)).length,
          // 어느 결강의 보강인지 연결이 안 된 보강 (급여에 한 회로 들어가서 확인이 필요)
          loose: list.filter((x) => x.status === '보강' && !x.makeup_for).length,
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  }, [sessions, weeks])

  const sum = useMemo(
    () => ({
      done: rows.reduce((a, b) => a + b.done, 0),
      absent: rows.reduce((a, b) => a + b.absent, 0),
      // 위쪽 합계도 오른쪽 칸과 같은 회기로 (50분 = 1회기)
      // 일부 수업이 있으면 소수(0.4회기 등)가 생겨서 합계도 0.1 단위로 맞춤
      lessonU: Math.round(rows.reduce((a, b) => a + b.lessonU, 0) * 10) / 10,
      absentU: Math.round(rows.reduce((a, b) => a + b.absentU, 0) * 10) / 10,
      makeupU: Math.round(rows.reduce((a, b) => a + b.makeupU, 0) * 10) / 10,
      minutes: rows.reduce((a, b) => a + b.minutes, 0),
    }),
    [rows]
  )

  const colW = 32
  // 휴대폰: 오른쪽 '수업 · 결강 · 보강' 딱지를 옆으로 늘어놓으면 화면 밖으로 밀려나서 세로로 쌓습니다
  const phone = useNarrow()
  const badgeBox = phone
    ? { width: 100, marginLeft: 6, flexShrink: 0, display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }
    : { width: 230, display: 'inline-flex', justifyContent: 'flex-end', gap: 4 }

  return (
    <div style={{ maxWidth: 560, margin: '0 auto' }}>
      {/* 월 이동이 없으면(선생님 마감 화면 아래) 이동 줄을 감춥니다 — 위 마감 화면의 달을 따라감 */}
      {onPrevYm && (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Btn onClick={onPrevYm} style={{ padding: '6px 12px' }}>←</Btn>
        <div style={{ flex: 1, textAlign: 'center', fontSize: 15, fontWeight: 700 }}>
          {ym.replace('-', '년 ')}월
        </div>
        <Btn onClick={onNextYm} style={{ padding: '6px 12px' }}>→</Btn>
      </div>
      )}

      {isAdmin && staff && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 12, flexWrap: 'wrap' }}>
          <Btn
            variant={!filter ? 'primary' : 'default'}
            onClick={() => onFilter(null)}
            style={{ padding: '5px 11px', fontSize: 12.5, borderRadius: 99 }}
          >
            전체
          </Btn>
          {staff.filter((x) => x.active).map((x) => (
            <Btn
              key={x.id}
              onClick={() => onFilter(filter === x.name ? null : x.name)}
              style={{
                padding: '5px 11px', fontSize: 12.5, borderRadius: 99,
                background: filter === x.name ? colorOf(x.name) : '#fff',
                color: filter === x.name ? '#fff' : C.sub,
                borderColor: filter === x.name ? colorOf(x.name) : '#E3E5E8',
              }}
            >
              {x.name}
            </Btn>
          ))}
        </div>
      )}

      <Card style={{ overflow: 'hidden' }}>
        {/* hideTotals: 선생님 마감 탭 — 급여 회기와 기준이 달라 헷갈리지 않게 맨 위 합계를 감춤 */}
        {!hideTotals && (
        <div style={{ padding: '11px 14px', borderBottom: `1px solid ${C.line2}`, display: 'flex', gap: 18 }}>
          <div>
            <div style={{ fontSize: 11.5, color: C.sub }}>수업</div>
            <div style={{ fontSize: 19, fontWeight: 700 }}>{sum.lessonU}회기</div>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: C.sub }}>결강</div>
            <div style={{ fontSize: 19, fontWeight: 700, color: sum.absentU ? C.danger : C.ink }}>
              {sum.absentU}회기
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11.5, color: C.sub }}>보강</div>
            <div style={{ fontSize: 19, fontWeight: 700, color: sum.makeupU ? '#0C447C' : C.ink }}>
              {sum.makeupU}회기
            </div>
          </div>
        </div>
        )}

        <div
          style={{
            display: 'flex', padding: '7px 14px', background: '#FBFBFC',
            borderBottom: `1px solid ${C.line}`, fontSize: 11, color: C.sub,
          }}
        >
          <span style={{ flex: 1, minWidth: 60 }}>아동</span>
          {Array.from({ length: weeks }, (_, i) => (
            <span key={i} style={{ width: colW, textAlign: 'center' }}>{i + 1}주</span>
          ))}
          <span style={{ width: phone ? 100 : 230, marginLeft: phone ? 6 : 0, flexShrink: 0, textAlign: 'right' }}>{phone ? '회기' : '수업 · 결강 · 보강 (회기)'}</span>
        </div>

        {rows.length === 0 ? (
          <Empty>이 달 수업이 없습니다.</Empty>
        ) : (
          rows.map((g) => {
            const isOpen = open === g.key
            return (
              <div
                key={g.key}
                style={{ borderBottom: `1px solid ${C.line2}`, background: isOpen ? '#FDF6F8' : '#fff' }}
              >
                <button
                  onClick={() => setOpen(isOpen ? null : g.key)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', gap: 0,
                    padding: '10px 14px', border: 'none', background: 'none',
                    cursor: 'pointer', fontSize: 13, textAlign: 'left', color: C.sub,
                  }}
                >
                  <span style={{ flex: 1, minWidth: 60, color: C.ink, fontWeight: 700 }}>
                    <span style={{ color: C.mut, marginRight: 5, fontSize: 11 }}>
                      {isOpen ? '▾' : '▸'}
                    </span>
                    {g.name}
                    {isAdmin && (
                      <span style={{ color: C.mut, fontWeight: 400, fontSize: 11, marginLeft: 5 }}>
                        {g.teachers.length > 1
                          ? g.teachers.map((t) => `${t.days} ${t.name}`).join(' · ')
                          : g.teachers[0]?.name || g.staffName}
                      </span>
                    )}
                  </span>
                  {g.byWeek.map((w, i) => {
                    // '이 날만 시간 바꾸기'는 그 주 수업 1번으로 (빨간 칸 아님)
                    const n = w.filter((x) => x.status === '진행' || g.mvNew.has(String(x.id))).length
                    const bad = w.some((x) => x.status === '결강' && !g.mvOrig.has(String(x.id)))
                    if (!n && !bad) return <span key={i} style={{ width: colW, textAlign: 'center', color: '#C9CCD1' }}>—</span>
                    return (
                      <span key={i} style={{ width: colW, textAlign: 'center' }}>
                        <span
                          style={{
                            display: 'inline-block', width: 22, height: 22, lineHeight: '22px',
                            borderRadius: 6, fontSize: 12,
                            background: bad ? DOT.미보강.bg : 'transparent',
                            color: bad ? DOT.미보강.fg : C.sub,
                            fontWeight: bad ? 700 : 400,
                          }}
                        >
                          {n}
                        </span>
                      </span>
                    )
                  })}
                  <span style={badgeBox}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 8px', background: DOT.진행.bg, color: DOT.진행.fg, whiteSpace: 'nowrap' }}>
                      수업 {g.lessonU}회기
                    </span>
                    {g.absents > 0 && (
                      <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 8px', background: DOT.미보강.bg, color: DOT.미보강.fg, whiteSpace: 'nowrap' }}>
                        결강 {g.absentU}회기
                      </span>
                    )}
                    {g.makeups > 0 && (
                      <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 8px', background: g.loose ? '#FDE3E0' : DOT.보강.bg, color: g.loose ? '#B3261E' : DOT.보강.fg, whiteSpace: 'nowrap' }}>
                        보강 {g.makeupU}회기{g.loose ? ' !' : ''}
                      </span>
                    )}
                  </span>
                </button>

                {isOpen && (
                  <div style={{ padding: '0 14px 12px' }}>
                    <div style={{ fontSize: 11.5, color: C.sub, marginBottom: 7 }}>
                      <span>{g.days} · {g.program}</span>
                      {g.unmade > 0 && (
                        <span style={{ color: '#8A5A00', marginLeft: 7 }}>· 미보강 {g.unmade}</span>
                      )}
                      {g.loose > 0 && (
                        <span style={{ color: '#B3261E', marginLeft: 7, fontWeight: 700 }}>
                          · 결강과 연결 안 된 보강 {g.loose} (빨간 ! 칸 — 시간표 화면에서 그 칸을 눌러 [이 수업 지우기]를 한 뒤, 결강의 보강이면 '보강' 메뉴에서 [보강 잡기]로 다시 넣으세요){/* ★ [4차 시간표 10] 출결 화면은 보기 전용 */}
                        </span>
                      )}
                      {onMark && <span style={{ marginLeft: 7 }}>· 날짜를 눌러 결강 처리</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {g.list.filter((s) => !g.mvOrig.has(String(s.id))).map((s) => {
                        // '이 날만 시간 바꾸기' 새 칸: 수업 색 + 파란 테두리 + '옮김' 딱지 (원래 칸은 위에서 뺌)
                        const mv = g.mvNew.has(String(s.id))
                        const mvO = mv ? (allSessions || sessions).find((x) => String(x.id) === String(s.makeup_for)) : null
                        const c = mv ? toneOf({ ...s, status: '진행' }) : toneOf(s)
                        // 진행·결강 칸만 눌러서 바꿀 수 있음 (보강·취소 칸은 눌러도 결강으로 바뀌지 않게)
                        //   일부 수업은 한 번 눌러 '진행'으로 되돌아가지 않게 막음 (시간표에서 칸을 눌러 바꿈)
                        const pt = isPartial(s)
                        const canMark = !!onMark && (s.status === '진행' || s.status === '결강') && !pt
                        return (
                          <button
                            key={s.id}
                            disabled={busy || !canMark}
                            title={mv ? `${s.d.slice(5)} (${s.weekday}) 이 날만 시간 바꿈 (${mvO ? clock(mvO.start_time) : '?'} → ${clock(s.start_time)})` : `${s.d.slice(5)} (${s.weekday}) ${clock(s.start_time)}~${clock(s.end_time)} · ${pt ? `일부 수업 ${s.done_min}분 (바꾸려면 시간표에서 칸을 누르세요)` : s.status}${
                              s.status === '보강'
                                ? s.makeup_for
                                  ? (() => {
                                      // 선생님 필터 전 목록에서 찾음 (다른 선생님 수업의 결강분도 날짜가 나오게)
                                      const a = (allSessions || sessions).find((x) => x.id === s.makeup_for)
                                      return a ? ` (${Number(a.d.slice(5, 7))}/${Number(a.d.slice(8))} ${Number(a.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'})` : ' (지난달 결강분)' // ★ [4차 검토] 일부 수업이면 '일부 수업 남은 시간'
                                    })()
                                  : ' (결강과 연결 안 됨)'
                                : ''
                            }`}
                            onClick={() => canMark && onMark(s.id, s.status === '결강' ? '진행' : '결강')}
                            style={{
                              width: 34, height: 34, borderRadius: 8,
                              border: mv ? '1.5px solid #378ADD' : `1px solid ${pt ? ABSENT : c.bd}`, background: pt ? partialBg(s, 'right', DOT.진행.bg) : c.bg, color: c.fg,
                              fontSize: 12.5, fontWeight: 700, padding: 0,
                              cursor: busy || !canMark ? 'default' : 'pointer', position: 'relative',
                            }}
                          >
                            {Number(s.d.slice(-2))}
                            {mv && (
                              <span style={{ position: 'absolute', top: -8, right: -9, background: MOVED_BLUE, color: '#fff', borderRadius: 99, padding: '0 4px', fontSize: 9, lineHeight: '13px', fontWeight: 700, whiteSpace: 'nowrap' }}>옮김</span>
                            )}
                            {s.status === '보강' && s.makeup_for && !mv && (
                              <span style={{ position: 'absolute', top: -2, right: -2, fontSize: 9 }}>↻</span>
                            )}
                            {s.status === '보강' && !s.makeup_for && (
                              <span style={{ position: 'absolute', top: -6, right: -5, width: 14, height: 14, lineHeight: '14px', borderRadius: 99,
                                background: '#D93025', color: '#fff', fontSize: 10, fontWeight: 800 }}>!</span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })
        )}
      </Card>

      <div style={{ display: 'flex', gap: 12, marginTop: 11, flexWrap: 'wrap', fontSize: 11, color: C.sub }}>
        {[['수업함', DOT.진행], ['결강', DOT.미보강], ['보강 완료', DOT.결강완], ['보강 수업', DOT.보강], ['취소', DOT.취소]].map(
          ([l, c]) => (
            <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 12, height: 12, borderRadius: 4, background: c.bg, border: `1px solid ${c.bd}` }} />
              {l}
            </span>
          )
        )}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 12, height: 12, borderRadius: 4, border: `1px solid ${ABSENT}`, background: `linear-gradient(90deg, ${DOT.진행.bg} 0 60%, transparent 60%), ${ABSENT_HATCH}` }} />
          일부 수업
        </span>
      </div>
    </div>
  )
}


/* ═════════════════ TeacherViews.jsx ═════════════════ */

function TodayView({ today, weekMinutes, onMark, busy }) {
  return (
    <div style={{ maxWidth: 460, margin: '0 auto' }}>
      <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
        <Card style={{ flex: 1, padding: '12px 14px' }}>
          <div style={{ fontSize: 11.5, color: C.sub }}>오늘 수업</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{today.length}건</div>
        </Card>
      </div>

      <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 6 }}>오늘 수업</div>
      <div style={{ fontSize: 12.5, color: C.sub, marginBottom: 9, lineHeight: 1.6 }}>
        <b style={{ color: C.danger }}>아이가 안 온 수업만</b> 눌러주세요. 정상 진행한 수업은 따로 누르지
        않아도 됩니다.
      </div>

      <Card style={{ overflow: 'hidden' }}>
        {today.length === 0 ? (
          <Empty>오늘 수업이 없습니다.</Empty>
        ) : (
          today.map((s) => {
            const st = STATUS[s.status] || STATUS.진행
            return (
              <div key={s.id} style={{ padding: '13px 15px', borderBottom: `1px solid ${C.line2}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ fontSize: 12.5, color: C.sub, minWidth: 44, fontWeight: 600 }}>
                    {clock(s.start_time)}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 700 }}>{s.student_name}</div>
                    <div style={{ fontSize: 11.5, color: C.mut }}>
                      {s.program_label} · {minutesBetween(s.start_time, s.end_time)}분
                    </div>
                  </div>
                  {s.status !== '진행' && (
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        padding: '4px 9px',
                        borderRadius: 99,
                        background: st.bg,
                        color: st.fg,
                        border: `1px solid ${st.bd}`,
                        ...(isPartial(s) ? PARTIAL_TAG : null),
                      }}
                    >
                      {isPartial(s) ? partialText(s) : s.status}
                    </span>
                  )}
                </div>
                <div style={{ marginTop: 10 }}>
                  {isPartial(s) ? (
                    <div style={{ fontSize: 12, color: C.sub, textAlign: 'center' }}>
                      일부 수업({s.done_min}분)으로 기록된 수업입니다. 바꾸려면 원장님께 말씀해주세요.
                    </div>
                  ) : s.status === '진행' || s.status === '결강' ? (
                    <Btn
                      disabled={busy}
                      variant={s.status === '결강' ? 'default' : 'danger'}
                      onClick={() => onMark(s.id, s.status === '결강' ? '진행' : '결강')}
                      style={{ width: '100%', padding: '10px 0' }}
                    >
                      {s.status === '결강' ? '되돌리기' : '결강'}
                    </Btn>
                  ) : (
                    <div style={{ fontSize: 12, color: C.sub, textAlign: 'center' }}>
                      {s.status === '취소' ? '원장님이 취소한 수업입니다' : '보강 수업입니다'}
                    </div>
                  )}
                </div>
              </div>
            )
          })
        )}
      </Card>
    </div>
  )
}

function MyClosingView({ ym, summary, closing, onSubmit, onPrevYm, onNextYm, busy }) {
  const st = closing?.status
  const done = st === '제출' || st === '승인'

  return (
    <div style={{ maxWidth: 460, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <Btn onClick={onPrevYm} style={{ padding: '6px 12px' }}>←</Btn>
        <div style={{ flex: 1, textAlign: 'center', fontSize: 15, fontWeight: 700 }}>
          {ym.replace('-', '년 ')}월
        </div>
        <Btn onClick={onNextYm} style={{ padding: '6px 12px' }}>→</Btn>
      </div>

      <Card style={{ padding: 18 }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>{ym.replace('-', '년 ')}월 마감</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 4 }}>
          {st === '요청'
            ? '원장님이 이 달 마감을 요청하셨습니다.'
            : st === '진행중'
              ? '이 달 실적입니다. 아직 마감 요청 전이에요.'
              : '한 달 수업을 확인하고 제출하세요.'}
        </div>

        <div style={{ display: 'flex', gap: 10, margin: '16px 0', flexWrap: 'wrap' }}>
          <Stat label="총 회차" value={`${summary?.total_count ?? 0}건`} />
          <Stat label="결강" value={`${summary?.absent_count ?? 0}건`} />
        </div>
        <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
          <Stat label="보강" value={`${summary?.makeup_count ?? 0}건`} />
        </div>

        {st === '제출' && (
          <div
            style={{
              padding: '11px 13px',
              background: '#EDF7F1',
              borderRadius: 9,
              fontSize: 12.5,
              color: '#1F5B3A',
              fontWeight: 600,
              marginBottom: 12,
            }}
          >
            제출했습니다. 원장님 확인을 기다리는 중입니다.
          </div>
        )}
        {st === '반려' && (
          <div
            style={{
              padding: '11px 13px',
              background: '#FEF6E7',
              borderRadius: 9,
              fontSize: 12.5,
              color: '#8A5A00',
              marginBottom: 12,
              lineHeight: 1.6,
            }}
          >
            <b>반려됨</b>
            {closing?.reject_reason ? ` — ${closing.reject_reason}` : ''}
          </div>
        )}
        {st === '승인' && (
          <div
            style={{
              padding: '11px 13px',
              background: '#EDF7F1',
              borderRadius: 9,
              fontSize: 12.5,
              color: '#1F5B3A',
              fontWeight: 600,
              marginBottom: 12,
            }}
          >
            승인 완료. 이 달 출결은 더 이상 수정할 수 없습니다.
          </div>
        )}

        {(summary?.unmade_up ?? 0) > 0 && (
          <div
            style={{
              padding: '11px 13px',
              background: '#FEF6E7',
              borderRadius: 9,
              fontSize: 12.5,
              color: '#8A5A00',
              marginBottom: 12,
              lineHeight: 1.6,
            }}
          >
            보강이 아직 안 잡힌 결강이 {summary.unmade_up}건 있습니다.
          </div>
        )}

        <Btn
          variant="primary"
          disabled={done || busy}
          onClick={onSubmit}
          style={{ width: '100%', padding: '13px 0', fontSize: 15 }}
        >
          {st === '승인' ? '마감 완료' : st === '제출' ? '제출 완료' : '마감 제출하기'}
        </Btn>
      </Card>
    </div>
  )
}


/* ═════════════════ AdminViews.jsx ═════════════════ */

/* ---------------- 정산 ---------------- */
// 타임 수 표시: 정수면 그대로, 나눠 보강으로 소수가 생기면 소수 첫째 자리까지
const fmtUnits = (u) => {
  const n = Number(u) || 0
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10)
}

/* ================= 급여 세금 계산 (DB의 pay_tax 와 같은 규칙) =================
   소득세 = 과세금액 × 3%  (10원 미만 버림)
   지방세 = 소득세 × 10%   (10원 미만 버림)
   실지급 = 수업분 + 추가지급 − 소득세 − 지방세 − 공제
   추가지급은 항목마다 '세금 포함' 여부, 공제(주차료 등)는 세금과 무관 */
function payTax(pay, items = []) {
  const list = Array.isArray(items) ? items : []
  const amt = (x) => Math.max(0, Math.round(Number(x.amount) || 0))
  const adds = list.filter((x) => x.kind === 'add').reduce((a, x) => a + amt(x), 0)
  const addsTaxed = list.filter((x) => x.kind === 'add' && x.taxed !== false).reduce((a, x) => a + amt(x), 0)
  const deducts = list.filter((x) => x.kind === 'deduct').reduce((a, x) => a + amt(x), 0)
  const p = Math.round(Number(pay) || 0)
  const gross = p + adds
  const base = p + addsTaxed
  const incomeTax = Math.floor((base * 3) / 1000) * 10
  const localTax = Math.floor(incomeTax / 100) * 10
  return { gross, base, incomeTax, localTax, deducts, net: gross - incomeTax - localTax - deducts }
}

// 항목 한 줄 요약: "주차료 −60,000 · 추가지급 +100,000(세금 없이)"
const itemsText = (items) =>
  (Array.isArray(items) ? items : [])
    .map((x) =>
      x.kind === 'deduct'
        ? `${x.label} −${won(x.amount)}`
        : `${x.label} +${won(x.amount)}${x.taxed === false ? '(세금 없이)' : ''}`
    )
    .join(' · ')

/* 추가지급 · 공제 입력칸 (이 달 화면 · 직접 입력 둘 다 씀) */
function ExtrasEditor({ items, setItems }) {
  const inp = { fontSize: 13, padding: '7px 9px', border: '1px solid #DEE0E3', borderRadius: 7, minWidth: 0 }
  const upd = (i, patch) => setItems(items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
  return (
    <div>
      {items.length === 0 && (
        <div style={{ fontSize: 12.5, color: C.mut, padding: '4px 0 8px' }}>추가지급 · 공제가 없습니다.</div>
      )}
      {items.map((x, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 7, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '3px 8px', whiteSpace: 'nowrap',
              background: x.kind === 'deduct' ? '#F2F3F5' : '#EEF3FD',
              color: x.kind === 'deduct' ? C.sub : '#254B8C',
            }}
          >
            {x.kind === 'deduct' ? '− 공제' : '+ 추가'}
          </span>
          <input
            value={x.label}
            onChange={(e) => upd(i, { label: e.target.value })}
            placeholder={x.kind === 'deduct' ? '주차료' : '추가지급'}
            style={{ ...inp, flex: '1 1 90px' }}
          />
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            value={x.amount}
            onChange={(e) => upd(i, { amount: e.target.value })}
            placeholder="금액"
            style={{ ...inp, width: 110, textAlign: 'right' }}
          />
          {x.kind === 'add' ? (
            <label style={{ fontSize: 12, color: C.sub, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
              <input type="checkbox" checked={x.taxed !== false} onChange={(e) => upd(i, { taxed: e.target.checked })} />
              세금 포함
            </label>
          ) : (
            <span style={{ fontSize: 12, color: C.mut, whiteSpace: 'nowrap' }}>세금 무관</span>
          )}
          <Btn variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))} style={{ padding: '4px 8px', fontSize: 12 }}>
            빼기
          </Btn>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6 }}>
        <Btn onClick={() => setItems([...items, { kind: 'add', label: '추가지급', amount: '', taxed: true }])} style={{ padding: '5px 11px', fontSize: 12 }}>
          + 추가지급
        </Btn>
        <Btn onClick={() => setItems([...items, { kind: 'deduct', label: '주차료', amount: '' }])} style={{ padding: '5px 11px', fontSize: 12 }}>
          − 공제
        </Btn>
      </div>
    </div>
  )
}

// 저장 전에 항목 정리 · 확인 (문제 있으면 문구를 돌려줌)
function cleanItems(items) {
  const out = []
  for (const x of items) {
    const label = String(x.label || '').trim()
    const amount = Math.round(Number(x.amount))
    if (!label && !x.amount) continue
    if (!label) return { error: '항목 이름을 적어 주세요.' } /* ★ [4차 시간표 36] */
    if (!(amount > 0)) return { error: `${label} — 금액을 넣어 주세요.` } /* ★ [4차 시간표 36] */
    out.push(x.kind === 'deduct' ? { kind: 'deduct', label, amount } : { kind: 'add', label, amount, taxed: x.taxed !== false })
  }
  return { items: out }
}

// 금액 · 소득세 · 지방세 · 실지급 네 칸
function TaxLine({ gross, incomeTax, localTax, taxTotal, net, method, deducts }) {
  const cell = (label, v, strong) => (label === '' ? <div /> :
    <div style={{ textAlign: 'right', minWidth: 0 }}>
      <div style={{ fontSize: 11, color: C.sub }}>{label}</div>
      <div style={{ fontSize: strong ? 14.5 : 13, fontWeight: strong ? 700 : 500, color: strong ? C.pkd : C.ink }}>{won(v)}</div>
    </div>
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
      {cell('금액', gross)}
      {method === '3.3%' ? (
        <>
          {cell('세금 3.3% (일괄)', taxTotal)}
          {cell(deducts ? '공제' : '', deducts ? -deducts : '')}
        </>
      ) : (
        <>
          {cell('소득세 3%', incomeTax)}
          {cell('지방세 0.3%', localTax)}
        </>
      )}
      {cell('실지급액', net, true)}
    </div>
  )
}

/* 이 달 추가지급 · 공제 넣기 */
function ExtrasModal({ ym, row, busy, onClose, onSave }) {
  const [items, setItems] = useState(() => (row.extra_items || []).map((x) => ({ ...x })))
  const [err, setErr] = useState('')
  const t = payTax(row.pay || 0, items)
  return (
    <Modal onClose={onClose} max={520}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{row.staff_name} 추가지급 · 공제</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>
          {ym.replace('-', '년 ')}월 · 수업분 {won(row.pay || 0)}원
        </div>
      </div>
      <div style={{ padding: 18 }}>
        <ExtrasEditor items={items} setItems={(v) => { setItems(v); setErr('') }} />
        <div style={{ marginTop: 16, padding: 12, background: '#FAFAFB', borderRadius: 10 }}>
          <TaxLine gross={t.gross} incomeTax={t.incomeTax} localTax={t.localTax} net={t.net} />
          {t.deducts > 0 && (
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, textAlign: 'right' }}>공제 {won(t.deducts)}원 뺀 금액</div>
          )}
        </div>
        {err && <div style={{ color: C.danger, fontSize: 12.5, marginTop: 10 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <Btn onClick={onClose} style={{ flex: 1 }}>닫기</Btn>
          <Btn
            variant="primary"
            disabled={busy}
            style={{ flex: 2 }}
            onClick={async () => {
              const c = cleanItems(items)
              if (c.error) return setErr(c.error)
              if (await onSave(c.items)) onClose()
            }}
          >
            저장
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

/* 급여 직접 입력 (수업이 없는 분 · 앱 쓰기 전 달) */
function ManualPayModal({ staff, rec, busy, onClose, onSave, onDelete }) {
  const inp = { width: '100%', fontSize: 14, padding: '9px 11px', border: '1px solid #DEE0E3', borderRadius: 8, boxSizing: 'border-box' }
  const [staffId, setStaffId] = useState(rec?.staff_id || staff[0]?.id || '')
  const [ym, setYm] = useState(rec?.ym || ymOf(new Date()))
  const [pay, setPay] = useState(rec ? String(rec.pay) : '')
  const [items, setItems] = useState(() => (rec?.extra_items || []).map((x) => ({ ...x })))
  const [memo, setMemo] = useState(rec?.memo || '')
  const [err, setErr] = useState('')
  const t = payTax(Number(pay) || 0, items)
  return (
    <Modal onClose={onClose} max={520}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{rec ? '급여 기록 고치기' : '급여 직접 입력'}</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.6 }}>
          수업 기록이 없는 달이나 실장님처럼 수업이 없는 분 급여를 넣습니다. 2026년 이후 달은 소득세 3% + 지방세 0.3%로 자동 계산됩니다.{/* ★ [4차 시간표 28] */}
        </div>
      </div>
      <div style={{ padding: 18, display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={{ fontSize: 12, color: C.sub }}>
            이름
            <select value={staffId} disabled={!!rec} onChange={(e) => setStaffId(e.target.value)} style={{ ...inp, marginTop: 4 }}>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12, color: C.sub }}>
            몇 월분
            <input type="month" value={ym} disabled={!!rec} onChange={(e) => setYm(e.target.value)} style={{ ...inp, marginTop: 4 }} />
          </label>
        </div>
        <label style={{ fontSize: 12, color: C.sub }}>
          금액 (세금 떼기 전)
          <input
            type="number" inputMode="numeric" min="0" step="1" value={pay}
            onChange={(e) => { setPay(e.target.value); setErr('') }}
            placeholder="3000000" style={{ ...inp, marginTop: 4, textAlign: 'right' }}
          />
        </label>
        <div>
          <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>추가지급 · 공제</div>
          <ExtrasEditor items={items} setItems={(v) => { setItems(v); setErr('') }} />
        </div>
        <label style={{ fontSize: 12, color: C.sub }}>
          메모
          <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="실장님" style={{ ...inp, marginTop: 4 }} />
        </label>
        <div style={{ padding: 12, background: '#FAFAFB', borderRadius: 10 }}>
          <TaxLine gross={t.gross} incomeTax={t.incomeTax} localTax={t.localTax} net={t.net} />
        </div>
        {err && <div style={{ color: C.danger, fontSize: 12.5 }}>{err}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          {rec && (
            <Btn variant="danger" disabled={busy} onClick={async () => { if (await onDelete(rec)) onClose() }}>
              지우기
            </Btn>
          )}
          <Btn onClick={onClose} style={{ flex: 1 }}>닫기</Btn>
          <Btn
            variant="primary"
            disabled={busy}
            style={{ flex: 2 }}
            onClick={async () => {
              if (!staffId) return setErr('이름을 골라 주세요.') /* ★ [4차 검토] 띄어쓰기 */
              if (!/^\d{4}-\d{2}$/.test(ym)) return setErr('몇 월분인지 골라 주세요.') /* ★ [4차 검토] 띄어쓰기 */
              const p = Math.round(Number(pay))
              if (pay === '' || !(p >= 0)) return setErr('금액을 넣어 주세요.') // ★ [4차 시간표 36]
              const c = cleanItems(items)
              if (c.error) return setErr(c.error)
              if (await onSave({ ym, staffId, pay: p, items: c.items, memo })) onClose()
            }}
          >
            저장
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

/* 연도별 합계 인쇄 */
function YearPrint({ year, rows, onClose }) {
  return createPortal(
    <div className="yp-root">
      <style>{`
        .yp-root { position: fixed; inset: 0; z-index: 90; background: #fff; overflow: auto; }
        .yp-sheet { max-width: 760px; margin: 0 auto; padding: 24px 20px; font-family: inherit; color: #1D2023; }
        .yp-sheet table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .yp-sheet th, .yp-sheet td { border: 1px solid #C9CCD1; padding: 7px 9px; }
        .yp-sheet th { background: #F4F5F7; font-weight: 700; }
        .yp-sheet td.n { text-align: right; white-space: nowrap; }
        @media print {
          @page { size: A4 portrait; margin: 14mm; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body > *:not(.yp-root) { display: none !important; }
          .yp-root { position: static !important; overflow: visible !important; }
          .yp-bar { display: none !important; }
          .yp-sheet { padding: 0; max-width: none; }
        }
      `}</style>
      <div className="yp-bar" style={{ position: 'sticky', top: 0, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '12px 16px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{year}년 급여 합계 인쇄</div>
        <Btn onClick={onClose} style={{ marginLeft: 'auto' }}>닫기</Btn>
        <Btn variant="primary" onClick={() => printAs(`${year}년 급여 합계`)}>인쇄</Btn>
      </div>
      <div className="yp-sheet">
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>검단ABA언어행동연구소 {year}년 급여 합계</div>
        <div style={{ fontSize: 12, color: '#6B7079', marginBottom: 14 }}>
          근무월 기준 (12월분은 그해에 포함) · 세금 = 소득세 + 지방세 (3.3% 일괄 달은 기록된 3.3%)
        </div>
        <YearTable rows={rows} print />
      </div>
    </div>,
    document.body
  )
}

function YearTable({ rows, print }) {
  const tot = rows.reduce(
    (a, r) => ({ months: a.months + r.months, gross: a.gross + r.gross, it: a.it + r.it, lt: a.lt + r.lt, flat: a.flat + r.flat, tax: a.tax + r.tax, net: a.net + r.net }),
    { months: 0, gross: 0, it: 0, lt: 0, flat: 0, tax: 0, net: 0 }
  )
  const taxSub = (r) =>
    [r.flat ? `3.3% ${won(r.flat)}` : '', r.it ? `소득세 ${won(r.it)}` : '', r.lt ? `지방세 ${won(r.lt)}` : '']
      .filter(Boolean)
      .join(' · ')
  const td = print ? {} : { padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }
  return (
    <table style={print ? undefined : { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 520 }}>
      <thead>
        <tr style={print ? undefined : { background: '#FBFBFC', color: C.sub }}>
          {['이름', '개월', '금액', '세금', '실지급액'].map((h, i) => (
            <th key={h} style={print ? { textAlign: i ? 'right' : 'left' } : { padding: '8px 10px', textAlign: i ? 'right' : 'left', fontWeight: 600, borderBottom: `1px solid ${C.line}` }}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key || r.name} style={print ? undefined : { borderBottom: `1px solid ${C.line2}` }}>
            <td style={print ? undefined : { padding: '8px 10px', fontWeight: 700 }}>{r.name}</td>
            <td className="n" style={td}>{r.months}</td>
            <td className="n" style={td}>{won(r.gross)}</td>
            <td className="n" style={td}>
              {won(r.tax)}
              <div style={{ fontSize: 10.5, color: '#8A8F97', fontWeight: 400 }}>{taxSub(r)}</div>
            </td>
            <td className="n" style={{ ...td, fontWeight: 700 }}>{won(r.net)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr style={print ? { fontWeight: 700 } : { background: C.pkl, fontWeight: 700 }}>
          <td style={print ? undefined : { padding: '9px 10px' }}>합계</td>
          <td className="n" style={td}>{tot.months}</td>
          <td className="n" style={td}>{won(tot.gross)}</td>
          <td className="n" style={td}>
            {won(tot.tax)}
            <div style={{ fontSize: 10.5, color: '#8A8F97', fontWeight: 400 }}>{taxSub(tot)}</div>
          </td>
          <td className="n" style={{ ...td, color: print ? undefined : C.pkd }}>{won(tot.net)}</td>
        </tr>
      </tfoot>
    </table>
  )
}

// 기록 한 줄의 숫자 (예전 기록에 세금 칸이 비어 있으면 그 자리에서 계산)
function recNums(r) {
  if (r.net_pay != null) {
    const ded = (r.extra_items || []).filter((x) => x.kind === 'deduct').reduce((a, x) => a + (Number(x.amount) || 0), 0)
    return {
      gross: r.gross ?? r.pay ?? 0,
      it: r.income_tax || 0,
      lt: r.local_tax || 0,
      tax: r.tax_total ?? (r.income_tax || 0) + (r.local_tax || 0),
      net: r.net_pay,
      ded,
    }
  }
  const t = payTax(r.pay || 0, r.extra_items || [])
  // 예전 3.3% 일괄 기록이면 3.3%로 (10원 미만 버림) — 3% + 지방세로 다시 계산하면 10원 다를 수 있음
  if (r.tax_method === '3.3%') {
    const flat = Math.floor((t.base * 33) / 10000) * 10
    return { gross: t.gross, it: 0, lt: 0, tax: flat, net: t.gross - flat - t.deducts, ded: t.deducts }
  }
  return { gross: t.gross, it: t.incomeTax, lt: t.localTax, tax: t.incomeTax + t.localTax, net: t.net, ded: t.deducts }
}

/* ================= 급여 기록 (마감 · 직접 입력 · 엑셀에서 옮긴 것) ================= */
function PayrollHistory({ rows, staffOrder = [], ownerName, toneOf, busy, onPaid, allStaff = [], onSaveManual, onDeleteManual }) {
  const rank = (n) => (n === ownerName ? -1 : staffOrder.indexOf(n) < 0 ? 99 : staffOrder.indexOf(n))
  const [view, setView] = useState('month')
  const [manual, setManual] = useState(null) // null | 'new' | 기록
  const [printYear, setPrintYear] = useState(null)
  const [showAll, setShowAll] = useState(false)

  const isLegacy = (r) => r.source === '엑셀'
  const months = useMemo(() => {
    const m = {}
    rows.forEach((r) => {
      if (!m[r.ym]) m[r.ym] = { ym: r.ym, list: [], total: 0, unpaid: 0, legacy: true }
      const n = recNums(r)
      m[r.ym].list.push(r)
      if (r.voided) return // 마감 취소된 기록은 합계에서 뺌 (다시 마감하면 들어감)
      m[r.ym].total += n.net
      if (!isLegacy(r)) m[r.ym].legacy = false
      if (!r.paid_on && !isLegacy(r)) m[r.ym].unpaid += n.net
    })
    return Object.values(m)
      .map((g) => ({ ...g, list: g.list.sort((a, b) => rank(a.staff_name) - rank(b.staff_name) || a.staff_name.localeCompare(b.staff_name, 'ko')) }))
      .sort((a, b) => b.ym.localeCompare(a.ym))
  }, [rows, staffOrder, ownerName])

  // 연도별 · 사람별 합계 (근무월 기준)
  const years = useMemo(() => {
    const y = {}
    rows.forEach((r) => {
      if (r.voided) return // 마감 취소된 기록은 연도별 합계에서 뺌
      const yr = r.ym.slice(0, 4)
      if (!y[yr]) y[yr] = {}
      // 사람은 번호(staff_id)로 묶습니다 — 이름을 바꿨거나 이름이 같은 사람이 섞이지 않게
      const pk = r.staff_id != null ? 'id:' + r.staff_id : 'name:' + r.staff_name
      if (!y[yr][pk]) y[yr][pk] = { key: pk, name: r.staff_name, months: 0, gross: 0, it: 0, lt: 0, flat: 0, tax: 0, net: 0 }
      const a = y[yr][pk]
      const n = recNums(r)
      a.months += 1
      a.gross += n.gross
      a.net += n.net
      a.tax += n.tax
      if (r.tax_method === '3.3%') a.flat += n.tax
      else {
        a.it += n.it
        a.lt += n.lt
      }
    })
    return Object.keys(y)
      .sort((a, b) => b.localeCompare(a))
      .map((yr) => ({
        year: yr,
        rows: Object.values(y[yr]).sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, 'ko')),
      }))
  }, [rows, staffOrder, ownerName])
  const [year, setYear] = useState(null)
  const curYear = years.find((x) => x.year === year) || years[0]

  const unpaid = months.reduce((a, g) => a + g.unpaid, 0)
  // 달별 보기: 해마다 한 줄로 묶음 — 가장 최근 해만 펼쳐 두고, 지난해는 접어 둠 (누르면 펼침)
  const yearGroups = useMemo(() => {
    const m = {}
    months.forEach((g) => {
      const yr = g.ym.slice(0, 4)
      if (!m[yr]) m[yr] = { year: yr, months: [], total: 0 }
      m[yr].months.push(g)
      m[yr].total += g.total
    })
    return Object.values(m).sort((a, b) => b.year.localeCompare(a.year))
  }, [months])
  const [openYears, setOpenYears] = useState(null) // null = 처음엔 가장 최근 해만 펼침
  const isYearOpen = (yr) => (openYears ? openYears.has(yr) : yr === yearGroups[0]?.year)
  const toggleYear = (yr) => {
    const s = new Set(openYears || (yearGroups[0] ? [yearGroups[0].year] : []))
    if (s.has(yr)) s.delete(yr)
    else s.add(yr)
    setOpenYears(s)
  }

  const header = (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
      <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8 }}>
        {[['month', '달별'], ['year', '연도별 합계']].map(([k, label]) => (
          <button
            key={k}
            onClick={() => setView(k)}
            style={{
              border: 'none', cursor: 'pointer', padding: '5px 12px', borderRadius: 6, fontSize: 12.5, fontWeight: 600,
              background: view === k ? '#fff' : 'transparent', color: view === k ? C.ink : C.sub,
              boxShadow: view === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <Btn onClick={() => setManual('new')} disabled={busy} style={{ marginLeft: 'auto', padding: '6px 12px', fontSize: 12.5 }}>
        + 직접 입력
      </Btn>
    </div>
  )

  const modal = manual && (
    <ManualPayModal
      staff={allStaff}
      rec={manual === 'new' ? null : manual}
      busy={busy}
      onClose={() => setManual(null)}
      onSave={onSaveManual}
      onDelete={onDeleteManual}
    />
  )

  if (!rows.length)
    return (
      <div>
        {header}
        <Empty>
          {/* ★ [4차 시간표 8] '승인' 버튼은 없음 */}아직 급여 기록이 없습니다. 이 달 화면에서 <b>[마감하기]</b>를 누르면 그 달 급여가 금액까지 여기에 저장됩니다.
        </Empty>
        {modal}
      </div>
    )

  if (view === 'year')
    return (
      <div>
        {header}
        <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {years.map((y) => (
            <button
              key={y.year}
              onClick={() => setYear(y.year)}
              style={{
                border: `1px solid ${curYear?.year === y.year ? C.pkd : '#DEE0E3'}`, borderRadius: 99, cursor: 'pointer',
                padding: '4px 12px', fontSize: 12.5, fontWeight: 700,
                background: curYear?.year === y.year ? C.pkl : '#fff', color: curYear?.year === y.year ? C.pkd : C.sub,
              }}
            >
              {y.year}
            </button>
          ))}
          <Btn onClick={() => setPrintYear(curYear?.year)} style={{ marginLeft: 'auto', padding: '6px 12px', fontSize: 12.5 }}>
            인쇄
          </Btn>
        </div>
        {curYear && (
          <Card style={{ overflow: 'auto' }}>
            <YearTable rows={curYear.rows} />
          </Card>
        )}
        <div style={{ fontSize: 12, color: C.sub, marginTop: 8, lineHeight: 1.7 }}>
          근무월 기준이에요 (12월분은 그해에 들어갑니다). 금액은 세금 떼기 전, 실지급액은 세금·공제를 뺀 금액입니다.
          그만둔 선생님 기록도 함께 나옵니다.
        </div>
        {printYear && curYear && <YearPrint year={curYear.year} rows={curYear.rows} onClose={() => setPrintYear(null)} />}
        {modal}
      </div>
    )

  return (
    <div>
      {header}
      <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <Stat label={`기록된 달 ${months.length}개월`} value={`${won(months.reduce((a, g) => a + g.total, 0))}원`} />
      </div>

      <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.75, marginBottom: 12 }}>
        마감하면 그 달 급여가 세금까지 계산돼 저장됩니다. 마감한 달은 추가지급 · 공제가 잠기고, 고치려면 마감을 취소하면 됩니다.
        <b> 엑셀</b> 표시는 예전 엑셀에서 옮긴 기록입니다.
      </div>

      {yearGroups.map((yg) => (
        <div key={yg.year} style={{ marginBottom: 12 }}>
          <button
            onClick={() => toggleYear(yg.year)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', marginBottom: 8, cursor: 'pointer',
              background: '#fff', border: '1px solid #D3D1C7', borderRadius: 9, fontSize: 13.5, color: C.ink, textAlign: 'left',
            }}
          >
            <b>{isYearOpen(yg.year) ? '▾' : '▸'} {yg.year}년</b>
            <span style={{ fontSize: 12.5, color: C.sub }}>
              · {yg.months.length}개월 · 실지급 합계 {won(yg.total)}원
            </span>
          </button>
          {isYearOpen(yg.year) && yg.months.map((g) => (
        <Card key={g.ym} style={{ marginBottom: 12, overflow: 'hidden' }}>
          <div
            style={{
              padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10,
              background: '#FBFBFC', borderBottom: `1px solid ${C.line2}`, flexWrap: 'wrap',
            }}
          >
            <div style={{ fontSize: 14, fontWeight: 700 }}>{g.ym.replace('-', '년 ')}월분</div>
            <span style={{ fontSize: 12, color: C.sub }}>{g.list.length}명</span>
            {g.legacy && <Pill tone="gray">엑셀 기록</Pill>}
            <div style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 700 }}>
              {won(g.total)}원
              <span style={{ fontSize: 11, color: C.sub, fontWeight: 500, marginLeft: 4 }}>실지급</span>
            </div>
          </div>
          {g.list.map((r) => {
            const n = recNums(r)
            const extra = itemsText(r.extra_items)
            const sessions = r.source === '앱'
              ? r.units != null
                ? `${fmtUnits(r.units)}회기`
                : `회차 ${r.lesson_count}${r.makeup_count > 0 ? ` (보강 ${r.makeup_count})` : ''}`
              : r.sessions_text ? `회기 ${r.sessions_text}` : ''
            return (
              <div key={r.staff_id} style={{ padding: '10px 14px', borderBottom: `1px solid ${C.line2}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 7 }}>
                  <span style={{ fontWeight: 700, fontSize: 13.5, color: toneOf ? toneOf(r.staff_name).fg : C.ink }}>{r.staff_name}</span>
                  {sessions && <span style={{ fontSize: 12, color: C.sub }}>{sessions}</span>}
                  {r.source === '엑셀' && <Pill tone="gray">엑셀</Pill>}
                  {r.source === '직접' && <Pill tone="blue">직접 입력</Pill>}
                  {r.voided && (
                    <span style={{ fontSize: 11, fontWeight: 700, background: '#FAEEDA', color: '#633806', borderRadius: 4, padding: '1px 6px' }}>마감 취소됨</span>
                  )}
                  <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    {r.pay_now != null && r.pay_now !== r.pay && (
                      <span
                        title={`지금 다시 계산하면 수업분 ${won(r.pay_now)}원 (기록은 마감 당시 금액)`}
                        style={{ fontSize: 11, color: '#8A5A00', background: '#FEF6E7', borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap' }}
                      >
                        지금 {won(r.pay_now)}
                      </span>
                    )}
                    {r.source === '직접' && (
                      <Btn disabled={busy} onClick={() => setManual(r)} style={{ padding: '4px 10px', fontSize: 12 }}>
                        고치기
                      </Btn>
                    )}
                  </span>
                </div>
                <TaxLine
                  gross={n.gross}
                  incomeTax={n.it}
                  localTax={n.lt}
                  taxTotal={n.tax}
                  net={n.net}
                  method={r.tax_method}
                  deducts={n.ded}
                />
                {r.tax_method !== '3.3%' && n.ded > 0 && (
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 4, textAlign: 'right' }}>실지급액은 공제 {won(n.ded)}원을 뺀 금액</div>
                )}
                {(extra || r.memo) && (
                  <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
                    {extra}
                    {extra && r.memo ? ' · ' : ''}
                    {r.memo}
                  </div>
                )}
              </div>
            )
          })}
        </Card>
          ))}
        </div>
      ))}
      {modal}
    </div>
  )
}

/* ================= 연말정산 · 본인부담금 ================= */
// 납입액 = 그 달 수강료로 실제로 받은 돈 (바우처 포함, 환불 빠짐, 오래된 달부터 채움). 앱으로 영수증을 발행하기 전 달은 엑셀 기록지에서 옮긴 값.
const CENTER = {
  name: '검단ABA언어행동연구소',
  addr: '인천 검단구 이음1로 377 눈담봄 905호',
  head: '대표 민 다 혜',
}
const ymLabel = (ym) => `${Number(ym.slice(5))}월`
const ymLong = (ym) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`
const sessLabel = (r) => (r.sessions != null ? `${Number(r.sessions)}회` : r.sessions_text || '')

// 연말정산은 아이 고유번호로 묶습니다 (이름이 같은 아이가 섞이지 않게).
//   예전 엑셀에서 옮긴 기록처럼 번호가 없는 줄만 이름으로 묶습니다.
// 번호 없는 줄은, 같은 이름의 번호 묶음이 딱 하나면 그 아이로 합칩니다 (같은 아이가 두 줄로 나뉘어 금액이 갈리지 않게)
//   같은 이름이 둘 이상이면 누구 것인지 알 수 없으니 이름 줄로 따로 둡니다
const makeCopayKeyer = (list) => {
  const ids = {}
  ;(list || []).forEach((r) => {
    if (r.student_id != null && r.student_id !== '') (ids[r.child_name] = ids[r.child_name] || new Set()).add(String(r.student_id))
  })
  return (r) => {
    if (r.student_id != null && r.student_id !== '') return 'id:' + r.student_id
    const s = ids[r.child_name]
    return s && s.size === 1 ? 'id:' + [...s][0] : 'name:' + r.child_name
  }
}

function CopayView({ loadCopay, say }) {
  const thisYear = new Date().getFullYear()
  const years = useMemo(() => {
    const out = []
    for (let y = thisYear; y >= 2023; y--) out.push(y)
    return out
  }, [thisYear])
  const [year, setYear] = useState(thisYear)
  const [rows, setRows] = useState(null)
  const [q, setQ] = useState('')
  const [cert, setCert] = useState(null) // { key, name } — 증명서를 열 아동
  const [printAll, setPrintAll] = useState(false)

  useEffect(() => {
    let on = true
    setRows(null)
    loadCopay(year)
      .then((r) => on && setRows(r || []))
      .catch(() => {
        if (!on) return
        setRows([])
        say && say(`${year}년 기록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요`, 'err')
      })
    return () => { on = false }
  }, [year])

  const keyOf = useMemo(() => makeCopayKeyer(rows || []), [rows])
  const kids = useMemo(() => {
    const m = {}
    ;(rows || []).forEach((r) => {
      const k = keyOf(r)
      if (!m[k]) m[k] = { key: k, name: r.child_name, months: {}, total: 0, voucher: 0 }
      // 같은 달에 앱 기록(번호 있음)과 엑셀 기록이 둘 다 있으면 앱 기록 하나만 셈 (칸과 합계가 어긋나지 않게)
      const old = m[k].months[r.ym]
      if (old) {
        if (old.student_id != null || r.student_id == null) return
        m[k].total -= Number(old.copay) || 0
        m[k].voucher -= Number(old.voucher) || 0
      }
      m[k].months[r.ym] = r
      m[k].total += Number(r.copay) || 0
      m[k].voucher += Number(r.voucher) || 0
    })
    return Object.values(m).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  }, [rows, keyOf])
  const shown = q.trim() ? kids.filter((k) => k.name.includes(q.trim())) : kids
  const monthsInYear = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
  const usedMonths = monthsInYear.filter((m) => (rows || []).some((r) => r.ym === m))
  const grand = kids.reduce((a, k) => a + k.total, 0)

  return (
    <div>
      <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.75, marginBottom: 12 }}>
        {/* ★ [4차 시간표 41] */}보호자가 연말정산 서류를 요청하면 아이 이름 옆 <b>증명서</b>를 누르세요. 기간을 골라 인쇄하거나 이미지로 저장할 수 있어요.
        <br />
        금액은 그 달 수강료로 <b>실제로 받은 돈</b>(바우처 포함, 환불은 뺌)입니다. 아직 안 낸 달은 0원으로 나옵니다.
      </div>

      <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {years.map((y) => (
          <button
            key={y}
            onClick={() => setYear(y)}
            style={{
              border: `1px solid ${year === y ? C.pkd : '#DEE0E3'}`, borderRadius: 99, cursor: 'pointer',
              padding: '4px 12px', fontSize: 12.5, fontWeight: 700,
              background: year === y ? C.pkl : '#fff', color: year === y ? C.pkd : C.sub,
            }}
          >
            {y}
          </button>
        ))}
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="이름 찾기"
          style={{ fontSize: 13, padding: '6px 10px', border: '1px solid #DEE0E3', borderRadius: 8, width: 110, marginLeft: 'auto' }}
        />
        <Btn onClick={() => setPrintAll(true)} disabled={!kids.length} style={{ padding: '6px 12px', fontSize: 12.5 }}>
          전체 인쇄
        </Btn>
      </div>

      {rows === null ? (
        <Loading />
      ) : kids.length === 0 ? (
        <Empty>{year}년 기록이 없습니다.</Empty>
      ) : (
        <Card style={{ overflow: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 180 + usedMonths.length * 78 }}>
            <thead>
              <tr style={{ background: '#FBFBFC', color: C.sub }}>
                <th style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600, position: 'sticky', left: 0, background: '#FBFBFC' }}>아동</th>
                {usedMonths.map((m) => (
                  <th key={m} style={{ padding: '8px 6px', textAlign: 'right', fontWeight: 600 }}>{ymLabel(m)}</th>
                ))}
                <th style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 600 }}>합계</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((k) => (
                <tr key={k.key} style={{ borderTop: `1px solid ${C.line2}` }}>
                  <td style={{ padding: '7px 10px', fontWeight: 700, whiteSpace: 'nowrap', position: 'sticky', left: 0, background: '#fff' }}>{k.name}</td>
                  {usedMonths.map((m) => {
                    const r = k.months[m]
                    return (
                      <td key={m} style={{ padding: '7px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {r ? (
                          <>
                            {won(r.copay)}
                            <div style={{ fontSize: 10.5, color: C.mut }}>
                              {sessLabel(r)}
                              {r.source === '앱' && Number(r.charge) > Number(r.copay) && (
                                <span style={{ color: C.danger }}> · 미납 {won(Number(r.charge) - Number(r.copay))}</span>
                              )}
                            </div>
                          </>
                        ) : (
                          <span style={{ color: '#D0D3D8' }}>—</span>
                        )}
                      </td>
                    )
                  })}
                  <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap' }}>{won(k.total)}</td>
                  <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                    <Btn onClick={() => setCert({ key: k.key, name: k.name })} style={{ padding: '4px 10px', fontSize: 12 }}>
                      증명서
                    </Btn>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ background: C.pkl, fontWeight: 700 }}>
                <td style={{ padding: '9px 10px', position: 'sticky', left: 0, background: C.pkl }}>
                  {shown.length === kids.length ? `합계 ${kids.length}명` : `찾은 ${shown.length}명 합계`}
                </td>
                {usedMonths.map((m) => (
                  <td key={m} style={{ padding: '9px 6px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    {won(shown.reduce((a, k) => a + (k.months[m]?.copay || 0), 0))}
                  </td>
                ))}
                <td style={{ padding: '9px 10px', textAlign: 'right', color: C.pkd, whiteSpace: 'nowrap' }}>
                  {won(shown.reduce((a, k) => a + k.total, 0))}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </Card>
      )}

      {cert && (
        <CertificatePrint
          name={cert.name}
          kidKey={cert.key}
          year={year}
          rows={(() => {
            // 증명서도 표와 같게: 같은 달은 한 줄만 (앱 기록 우선)
            const seen = new Set()
            return [...(rows || [])]
              .filter((r) => keyOf(r) === cert.key)
              .sort((a, b) => (b.student_id != null) - (a.student_id != null))
              .filter((r) => !seen.has(r.ym) && seen.add(r.ym))
          })()}
          loadCopay={loadCopay}
          say={say}
          onClose={() => setCert(null)}
        />
      )}
      {printAll && (
        <CopayYearPrint year={year} kids={kids} months={usedMonths} rows={rows || []} onClose={() => setPrintAll(false)} />
      )}
    </div>
  )
}

/* 교육비 납입 증명서 (아동 한 명, 기간 선택)
   · 보호자 성명 · 주민번호, 금액 · 횟수는 증명서 위에서 바로 고칠 수 있습니다 (인쇄용, DB에는 저장 안 함)
   · 보호자 성명만 이 컴퓨터에 기억해 둡니다. 주민번호는 어디에도 저장하지 않습니다. */
const guardianKey = (name) => `copay-guardian:${name}`
const fmtRrn = (v) => {
  const d = String(v || '').replace(/\D/g, '').slice(0, 13)
  return d.length > 6 ? `${d.slice(0, 6)}-${d.slice(6)}` : d
}

function CertificatePrint({ name, kidKey, year, rows: yearRows, loadCopay, say, onClose }) {
  // 보호자 이름 기억 칸: 고유번호가 있으면 번호별로 (이름이 같은 아이와 섞이지 않게), 예전에 이름으로 적어 둔 것도 읽음
  const gKey = kidKey && kidKey.startsWith('id:') ? `copay-guardian:${kidKey}` : guardianKey(name)
  const today = isoOf(new Date())
  const [mode, setMode] = useState('year') // year | recent2 | custom
  const [from, setFrom] = useState(`${year}-01`)
  const [to, setTo] = useState(`${year}-12`)
  const [issued, setIssued] = useState(today)
  const [pool, setPool] = useState(yearRows) // 최근 2개월 · 기간 직접일 때 다른 해도 불러옴
  const [guardian, setGuardian] = useState(() => {
    try {
      return window.localStorage.getItem(gKey) || window.localStorage.getItem(guardianKey(name)) || ''
    } catch (e) {
      return ''
    }
  })
  const [kidRrn, setKidRrn] = useState('')
  const [guardRrn, setGuardRrn] = useState('')
  const [edits, setEdits] = useState({}) // { ym: { amt, sess } } — 증명서에서 고친 값
  const sheetRef = useRef(null)

  useEffect(() => {
    try {
      if (guardian.trim()) window.localStorage.setItem(gKey, guardian.trim())
      else {
        window.localStorage.removeItem(gKey)
        window.localStorage.removeItem(guardianKey(name))
      }
    } catch (e) {
      /* 저장 안 돼도 괜찮음 */
    }
  }, [guardian, gKey])

  // 기간 직접: 걸친 해를 모두 불러옵니다 / 최근 2개월: 해가 바뀐 1월에도 되도록 작년까지
  useEffect(() => {
    if (mode === 'year') return
    // 최근 2개월은 표에서 고른 해가 아니라 오늘 기준
    const nowY = new Date().getFullYear()
    const y1 = mode === 'recent2' ? nowY - 1 : Number(from.slice(0, 4))
    const y2 = mode === 'recent2' ? nowY : Number(to.slice(0, 4))
    if (!(y1 >= 2000 && y2 >= y1 && y2 - y1 < 6)) {
      setPool([]) // 기간이 잘못되면 예전 기록으로 인쇄되지 않게 비움
      return
    }
    let on = true
    setPool(null) // 불러오는 동안은 비워 두고 인쇄를 막음
    Promise.all(Array.from({ length: y2 - y1 + 1 }, (_, i) => loadCopay(y1 + i)))
      .then((all) => {
        if (!on) return
        // 이 아이 번호들 (표에서 고른 해의 이 아이 줄 기준)
        const ids = new Set(
          yearRows.filter((r) => r.student_id != null && r.student_id !== '').map((r) => String(r.student_id))
        )
        // 해마다 따로 묶습니다 — 표와 같은 규칙 (여러 해를 합쳐 묶으면 엑셀 기록이 다른 아이로 판정될 수 있음)
        const picked = []
        all.forEach((list) => {
          const rowsY = list || []
          const kfY = makeCopayKeyer(rowsY)
          const nameIdsY = new Set(
            rowsY
              .filter((r) => r.child_name === name && r.student_id != null && r.student_id !== '')
              .map((r) => String(r.student_id))
          )
          rowsY.forEach((r) => {
            const k = kfY(r)
            let ok
            if (k.startsWith('id:')) {
              ok = ids.has(k.slice(3)) || (ids.size === 0 && r.child_name === name && nameIdsY.size === 1)
            } else {
              // 번호 없이 이름으로만 묶인 줄: 그해에 같은 이름의 번호가 없을 때만 이 아이 것으로 봄
              ok = r.child_name === name && (ids.size === 0 || nameIdsY.size === 0)
            }
            if (ok) picked.push(r)
          })
        })
        const seen = new Set()
        // 같은 달에 앱 기록(번호 있음)과 엑셀 기록이 둘 다 있으면 앱 기록을 씀
        const ordered = [...picked].sort((a, b) => (b.student_id != null) - (a.student_id != null))
        setPool(ordered.filter((r) => !seen.has(r.ym) && seen.add(r.ym)))
      })
      .catch(() => {
        if (!on) return
        setPool([])
        say && say('기간 기록을 불러오지 못했습니다. 잠시 뒤 다시 골라 주세요', 'err')
      })
    return () => { on = false }
  }, [mode, from, to, name, kidKey, year])

  const list = useMemo(() => {
    const src = mode === 'year' ? yearRows : pool || []
    const sorted = [...src].sort((a, b) => a.ym.localeCompare(b.ym))
    if (mode === 'year') return sorted
    if (mode === 'recent2') return sorted.filter((r) => r.ym <= ymOf(new Date())).slice(-2)
    return sorted.filter((r) => r.ym >= from && r.ym <= to)
  }, [mode, pool, yearRows, from, to])

  // 고친 값 반영
  const amtOf = (r) => (edits[r.ym]?.amt != null ? edits[r.ym].amt : r.copay)
  const sessOf = (r) => (edits[r.ym]?.sess != null ? edits[r.ym].sess : sessLabel(r))
  const setEdit = (ym, patch) => setEdits((e) => ({ ...e, [ym]: { ...(e[ym] || {}), ...patch } }))
  const edited = Object.keys(edits).length > 0

  const period =
    list.length === 0
      ? ''
      : `${ymLong(list[0].ym)} ~ ${ymLong(list[list.length - 1].ym)}` // '○년 전체'도 실제로 기록이 있는 달까지
  const total = list.reduce((a, r) => a + (Number(amtOf(r)) || 0), 0)
  const sessNums = list.map((r) => String(sessOf(r) || '').match(/^\s*(\d+(?:\.\d+)?)\s*회?\s*$/))
  const sessKnown = list.length > 0 && sessNums.every(Boolean)
  // 소수 횟수를 더해도 15.600000000000001 처럼 찍히지 않게 소수 첫째 자리까지
  const sessTotal = sessKnown ? Math.round(sessNums.reduce((a, m) => a + Number(m[1]), 0) * 10) / 10 : 0
  const [iy, im, idd] = issued.split('-')

  const doPrint = () => {
    document.activeElement && document.activeElement.blur && document.activeElement.blur()
    setTimeout(() => printAs(`${name} 교육비 납입 증명서`), 50)
  }
  const savePdf = () => {
    say && say("인쇄 창에서 프린터(대상)를 'PDF로 저장'으로 고르세요")
    document.activeElement && document.activeElement.blur && document.activeElement.blur()
    setTimeout(() => printAs(`${name} 교육비 납입 증명서`), 400)
  }

  const chip = (k, label) => (
    <button
      key={k}
      onClick={() => setMode(k)}
      style={{
        border: `1px solid ${mode === k ? C.pkd : '#DEE0E3'}`, borderRadius: 99, cursor: 'pointer',
        padding: '4px 11px', fontSize: 12.5, fontWeight: 600,
        background: mode === k ? C.pkl : '#fff', color: mode === k ? C.pkd : C.sub,
      }}
    >
      {label}
    </button>
  )
  const th = { border: '1px solid #9AA0A6', padding: '6px 8px', background: '#F4F5F7', fontWeight: 700 }
  const td = { border: '1px solid #9AA0A6', padding: '6px 8px' }
  const tdIn = { border: '1px solid #9AA0A6', padding: '2px 4px' }

  return createPortal(
    <div className="cert-root">
      <style>{`
        @page certpage { size: A4 portrait; margin: 0; }
        .cert-root { position: fixed; inset: 0; z-index: 95; background: #E9EAEC; overflow: auto; }
        .cert-sheet { width: 210mm; min-height: 297mm; margin: 12px auto 30px; background: #fff; padding: 22mm 20mm;
          box-sizing: border-box; color: #1D2023; box-shadow: 0 1px 4px rgba(0,0,0,.12); page: certpage; }
        .cert-in { width: 100%; box-sizing: border-box; border: none; border-bottom: 1px dashed #C8324F; background: #FFF7F9;
          font: inherit; color: inherit; padding: 4px 4px; outline: none; }
        .cert-in:focus { background: #FFEDF2; }
        .cert-in.r { text-align: right; } .cert-in.c { text-align: center; }
        .cert-in::placeholder { color: #C9A3AE; }
        .cert-compact table { font-size: 12px !important; }
        .cert-compact td, .cert-compact th { padding-top: 2px !important; padding-bottom: 2px !important; }
        .cert-compact .cert-in { padding-top: 1px; padding-bottom: 1px; }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body > *:not(.cert-root) { display: none !important; }
          .cert-root { position: static !important; overflow: visible !important; background: #fff; }
          .cert-bar { display: none !important; }
          .cert-sheet { margin: 0; box-shadow: none; min-height: 0; height: auto; overflow: visible; }
          .cert-sheet tr { break-inside: avoid; page-break-inside: avoid; }
          .cert-in { border: none !important; background: transparent !important; padding: 0 !important; }
          .cert-in::placeholder { color: transparent !important; }
        }
      `}</style>
      <div className="cert-bar" style={{ position: 'sticky', top: 0, zIndex: 2, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '10px 14px' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{name} 납입증명서</div>
          {chip('year', `${year}년 전체 (연말정산)`)}
          {chip('recent2', '최근 2개월')}
          {chip('custom', '기간 직접')}
          {mode === 'custom' && (
            <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
              <input type="month" value={from} onChange={(e) => setFrom(e.target.value)} style={{ fontSize: 12.5, padding: '4px 6px', border: '1px solid #DEE0E3', borderRadius: 6 }} />
              ~
              <input type="month" value={to} onChange={(e) => setTo(e.target.value)} style={{ fontSize: 12.5, padding: '4px 6px', border: '1px solid #DEE0E3', borderRadius: 6 }} />
            </span>
          )}
          <label style={{ fontSize: 12.5, color: C.sub, display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            발급일
            <input type="date" value={issued} onChange={(e) => setIssued(e.target.value || today)} style={{ fontSize: 12.5, padding: '4px 6px', border: '1px solid #DEE0E3', borderRadius: 6 }} />
          </label>
          <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            <Btn onClick={onClose}>닫기</Btn>
            <Btn onClick={savePdf} disabled={!list.length || (mode !== 'year' && pool === null)}>PDF 저장</Btn>
            <Btn variant="primary" onClick={doPrint} disabled={!list.length || (mode !== 'year' && pool === null)}>
              {mode !== 'year' && pool === null ? '불러오는 중…' : '인쇄'}
            </Btn>
          </span>
        </div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
          분홍 칸은 눌러서 바로 적거나 고칠 수 있어요 (인쇄에는 글자만 나옵니다). 주민번호는 저장하지 않으니 매번 적어 주세요.{/* ★ [4차 시간표 36] */}
          {edited && (
            <>
              {' '}금액·횟수를 고친 곳이 있어요 —{' '}
              <button onClick={() => setEdits({})} style={{ border: 'none', background: 'none', color: C.pkd, cursor: 'pointer', padding: 0, fontSize: 12, fontWeight: 700 }}>
                원래대로
              </button>
            </>
          )}
        </div>
      </div>

      <div className={`cert-sheet${list.length > 15 ? ' cert-compact' : ''}`} ref={sheetRef}>
        <div style={{ textAlign: 'center', fontSize: 26, fontWeight: 700, letterSpacing: 10, marginBottom: 26 }}>교육비 납입 증명서</div>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, marginBottom: 14, tableLayout: 'fixed' }}>
          <tbody>
            <tr>
              <td style={{ ...th, width: '19%' }}>아 동 명</td>
              <td style={{ ...td, width: '31%' }}>{name}</td>
              <td style={{ ...th, width: '19%' }}>주민등록번호</td>
              <td style={tdIn}>
                <input className="cert-in" value={kidRrn} onChange={(e) => setKidRrn(fmtRrn(e.target.value))} placeholder="아동 주민번호" inputMode="numeric" autoComplete="off" />
              </td>
            </tr>
            <tr>
              <td style={th}>보호자 성명</td>
              <td style={tdIn}>
                <input className="cert-in" value={guardian} onChange={(e) => setGuardian(e.target.value)} placeholder="보호자 이름" autoComplete="off" />
              </td>
              <td style={th}>주민등록번호</td>
              <td style={tdIn}>
                <input className="cert-in" value={guardRrn} onChange={(e) => setGuardRrn(fmtRrn(e.target.value))} placeholder="보호자 주민번호" inputMode="numeric" autoComplete="off" />
              </td>
            </tr>
            <tr>
              <td style={th}>기 간</td>
              <td style={td} colSpan={3}>{period || '—'}</td>
            </tr>
          </tbody>
        </table>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5, tableLayout: 'fixed' }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: 'center' }}>납 입 월</th>
              <th style={{ ...th, textAlign: 'center', width: '22%' }}>수업 횟수</th>
              <th style={{ ...th, textAlign: 'center', width: '34%' }}>금 액 (원)</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.ym}>
                <td style={{ ...td, textAlign: 'center' }}>{ymLong(r.ym)}</td>
                <td style={tdIn}>
                  <input className="cert-in c" value={sessOf(r) || ''} onChange={(e) => setEdit(r.ym, { sess: e.target.value })} autoComplete="off" />
                </td>
                <td style={tdIn}>
                  <CertAmount value={Number(amtOf(r)) || 0} onChange={(v) => setEdit(r.ym, { amt: v })} />
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td style={{ ...td, textAlign: 'center', color: '#8A8F97' }} colSpan={3}>
                  {mode !== 'year' && pool === null ? '불러오는 중…' : '이 기간 기록이 없습니다'}
                </td>
              </tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td style={{ ...th, textAlign: 'center' }}>합 계</td>
              <td style={{ ...th, textAlign: 'center' }}>{sessKnown ? `${sessTotal}회` : ''}</td>
              <td style={{ ...th, textAlign: 'right' }}>{won(total)}</td>
            </tr>
          </tfoot>
        </table>

        <div style={{ textAlign: 'center', fontSize: 15, marginTop: 34, lineHeight: 2 }}>
          위 금액을 교육비로 납입하였음을 증명합니다.
          <div style={{ marginTop: 18 }}>{iy}년 {Number(im)}월 {Number(idd)}일</div>
        </div>

        <div style={{ textAlign: 'center', marginTop: 34, lineHeight: 1.9 }}>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{CENTER.name}</div>
          <div style={{ fontSize: 12.5, color: '#4B5057' }}>{CENTER.addr}</div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
            <span style={{ fontSize: 15, fontWeight: 700 }}>{CENTER.head}</span>
            <Stamp size={52} />
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

/* 증명서 금액 칸: 고치는 동안에는 숫자를 그대로 두고(쉼표 없이), 칸을 벗어나면 쉼표 형식으로.
   마이너스(-)도 받습니다. 소수는 반올림해 원 단위로. */
function CertAmount({ value, onChange }) {
  const [text, setText] = useState(null) // null = 고치는 중 아님
  const parse = (t) => Math.round(Number(String(t).replace(/[^\d.-]/g, '')) || 0)
  return (
    <input
      className="cert-in r"
      inputMode="numeric"
      autoComplete="off"
      // 안 낸 달(0원)은 '—' — 눌러서 고치면 숫자 칸
      value={text != null ? text : Math.round(value) === 0 ? '—' : won(Math.round(value))}
      onFocus={() => setText(Math.round(value) === 0 ? '' : String(Math.round(value)))}
      onChange={(e) => {
        setText(e.target.value)
        onChange(parse(e.target.value))
      }}
      onBlur={() => setText(null)}
    />
  )
}

/* 한 해 전체 표 인쇄 (엑셀 기록지 모양) */
function CopayYearPrint({ year, kids, months, rows, onClose }) {
  return createPortal(
    <div className="cyp-root">
      <style>{`
        .cyp-root { position: fixed; inset: 0; z-index: 95; background: #fff; overflow: auto; }
        .cyp-sheet { padding: 14px 16px; color: #1D2023; }
        .cyp-sheet table { width: 100%; border-collapse: collapse; font-size: 10.5px; table-layout: fixed; }
        .cyp-sheet th, .cyp-sheet td { border: 0.6px solid #9AA0A6; padding: 3px 4px; text-align: right; }
        .cyp-sheet th { background: #F4F5F7; text-align: center; }
        .cyp-sheet td.n { text-align: left; font-weight: 700; white-space: nowrap; overflow: hidden; }
        .cyp-sheet small { display: block; color: #6B7079; font-size: 9px; }
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body > *:not(.cyp-root) { display: none !important; }
          .cyp-root { position: static !important; overflow: visible !important; }
          .cyp-bar { display: none !important; }
          .cyp-sheet { padding: 0; }
          .cyp-sheet tr { break-inside: avoid; }
        }
      `}</style>
      <div className="cyp-bar" style={{ position: 'sticky', top: 0, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{year}년 본인부담금 기록 인쇄</div>
        <Btn onClick={onClose} style={{ marginLeft: 'auto' }}>닫기</Btn>
        <Btn variant="primary" onClick={() => printAs(`${year}년 본인부담금 기록`)}>인쇄</Btn>
      </div>
      <div className="cyp-sheet">
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 8 }}>({year}년) 본인 부담금 확인 기록지</div>
        <table>
          <thead>
            <tr>
              <th style={{ width: 62 }}>아동명</th>
              {months.map((m) => <th key={m}>{ymLabel(m)}</th>)}
              <th style={{ width: 78 }}>합계</th>
            </tr>
          </thead>
          <tbody>
            {kids.map((k) => (
              <tr key={k.key || k.name}>
                <td className="n">{k.name}</td>
                {months.map((m) => {
                  const r = k.months[m]
                  return (
                    <td key={m}>
                      {r ? (Number(r.copay) ? won(r.copay) : '—') : ''}
                      {r && sessLabel(r) && <small>{sessLabel(r)}</small>}
                    </td>
                  )
                })}
                <td style={{ fontWeight: 700 }}>{won(k.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>합계</th>
              {months.map((m) => (
                <th key={m} style={{ textAlign: 'right' }}>{won(kids.reduce((a, k) => a + (k.months[m]?.copay || 0), 0))}</th>
              ))}
              <th style={{ textAlign: 'right' }}>{won(kids.reduce((a, k) => a + k.total, 0))}</th>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>,
    document.body
  )
}

/* 영수증 화면 오른쪽 위 금액 — 눌러서 달별 · 연도별 매출 보기 */
function RevenueMenu({ total, loadRevenueList }) {
  const [open, setOpen] = useState(false)
  const [view, setView] = useState('month')
  const [list, setList] = useState(null)
  const boxRef = useRef(null)

  useEffect(() => {
    if (!open) return
    let on = true
    setList(null)
    loadRevenueList()
      .then((r) => on && setList(r || []))
      .catch(() => on && setList([]))
    const close = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('touchstart', close)
    return () => {
      on = false
      document.removeEventListener('mousedown', close)
      document.removeEventListener('touchstart', close)
    }
  }, [open])

  const years = useMemo(() => {
    const m = {}
    ;(list || []).forEach((r) => {
      const y = r.ym.slice(0, 4)
      if (!m[y]) m[y] = { y, amount: 0, months: 0 }
      m[y].amount += r.amount || 0
      m[y].months += 1
    })
    return Object.values(m).sort((a, b) => b.y.localeCompare(a.y))
  }, [list])

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(!open)}
        title="달별 · 연도별 매출 보기"
        style={{
          border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
          fontSize: 20, fontWeight: 700, color: C.pkd, display: 'inline-flex', alignItems: 'center', gap: 4,
        }}
      >
        {won(total)}원
        <span style={{ fontSize: 12, color: C.sub }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div
          style={{
            position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 30, width: 300, maxWidth: '86vw',
            background: '#fff', border: `1px solid ${C.line}`, borderRadius: 12, boxShadow: '0 8px 24px rgba(0,0,0,.12)',
          }}
        >
          <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8, margin: 10 }}>
            {[['month', '월별'], ['year', '연도별']].map(([k, l]) => (
              <button
                key={k}
                onClick={() => setView(k)}
                style={{
                  flex: 1, border: 'none', cursor: 'pointer', padding: '5px 0', borderRadius: 6, fontSize: 12.5, fontWeight: 600,
                  background: view === k ? '#fff' : 'transparent', color: view === k ? C.ink : C.sub,
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <div style={{ maxHeight: 320, overflow: 'auto', padding: '0 12px 10px' }}>
            {list === null ? (
              <div style={{ fontSize: 12.5, color: C.mut, padding: 10 }}>불러오는 중…</div>
            ) : list.length === 0 ? (
              <div style={{ fontSize: 12.5, color: C.mut, padding: 10 }}>기록이 없습니다.</div>
            ) : view === 'month' ? (
              list.map((r) => (
                <div key={r.ym} style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '6px 0', borderBottom: `1px solid ${C.line2}`, fontSize: 13 }}>
                  <span style={{ fontWeight: 600, minWidth: 82 }}>{ymLong(r.ym)}</span>
                  <span style={{ fontSize: 11, color: C.mut }}>{r.students}명{r.source !== '앱' ? ` · ${r.source}` : ''}</span>
                  <span style={{ marginLeft: 'auto', fontWeight: 700 }}>{won(r.amount)}</span>
                </div>
              ))
            ) : (
              years.map((y) => (
                <div key={y.y} style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '8px 0', borderBottom: `1px solid ${C.line2}`, fontSize: 13.5 }}>
                  <span style={{ fontWeight: 700, minWidth: 60 }}>{y.y}년</span>
                  <span style={{ fontSize: 11, color: C.mut }}>{y.months}개월</span>
                  <span style={{ marginLeft: 'auto', fontWeight: 700, color: C.pkd }}>{won(y.amount)}원</span>
                </div>
              ))
            )}
            <div style={{ fontSize: 11, color: C.mut, marginTop: 8, lineHeight: 1.6 }}>
              영수증 발행 금액 기준. '엑셀' 표시는 본인부담금 기록지에서 옮긴 금액이 들어간 달이에요.
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function BillingView({ ym, lines, byStaff, payroll, unmadeAll = null, receipts, onOpenReceipt, onPrintAll, onSetRate, onDetail, busy, closing, closings = [], closeCheck = null, onClose, staffOrder = [], ownerName, payHistory = [], onPayrollPaid, toneOf, allStaff = [], onSaveExtras, onSaveManual, onDeleteManual, loadCopay, loadRevenueList, say, group: groupProp, onGroup, monthSessions = [] }) {
  // 이 달 마감한 선생님 — 비율 칸을 잠금 (마감한 달은 저장된 급여 그대로)
  const closedIds = new Set((closings || []).filter((c) => c.status === '승인').map((c) => String(c.staff_id)))
  // 이 달 마감한 선생님
  const closedSet = useMemo(() => new Set((closings || []).filter((c) => c.status === '승인').map((c) => c.staff_name)), [closings])
  // 정산 화면 선생님 순서: 원장님은 맨 위 고정, 나머지는 등록 순서 (금액과 상관없이 늘 같은 자리)
  const moneyOrder = (an, _aAmt, bn, _bAmt) => {
    if (an === ownerName && bn !== ownerName) return -1
    if (bn === ownerName && an !== ownerName) return 1
    const ia = staffOrder.indexOf(an), ib = staffOrder.indexOf(bn)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || an.localeCompare(bn, 'ko')
  }
  // 영수증 · 급여 · 연말정산 — 왼쪽 메뉴에서 정하면 그걸 따르고, 아니면 이 화면 안 버튼으로
  const [groupLocal, setGroupLocal] = useState('staff')
  const group = groupProp || groupLocal
  const setGroup = onGroup || setGroupLocal
  const [payTab, setPayTab] = useState('now')
  const receiptShown = useMemo(() => new Set(), [byStaff, group])
  const [detailFor, setDetailFor] = useState(null)
  const [detail, setDetail] = useState(null)
  const [extrasFor, setExtrasFor] = useState(null)

  // 내역을 빨리 바꿔 열면 늦게 온 이전 선생님 내역이 덮지 않게, 마지막 요청만 반영
  const detailSeq = useRef(0)
  const openDetail = async (r) => {
    const my = ++detailSeq.current
    setDetailFor(r)
    setDetail(null)
    let d
    try {
      d = await onDetail(r.staff_id)
    } catch {
      d = 'err'
    }
    if (my === detailSeq.current) setDetail(d)
  }
  const byStudent = useMemo(() => {
    const m = {}
    lines.forEach((l) => {
      if (!m[l.student_id])
        m[l.student_id] = { id: l.student_id, name: l.student_name, label: l.label || l.student_name, lines: [], subtotal: 0, unmade: 0 }
      m[l.student_id].lines.push(l)
      m[l.student_id].subtotal += l.amount
      m[l.student_id].unmade += l.unmade_up
    })
    return Object.values(m).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  }, [lines])

  const staffGroups = useMemo(() => {
    const m = {}
    ;(byStaff || []).forEach((r) => {
      if (!m[r.staff_id])
        m[r.staff_id] = { id: r.staff_id, name: r.staff_name, rows: [], amount: 0, count: 0, minutes: 0, students: new Set() }
      const g = m[r.staff_id]
      g.rows.push(r)
      g.amount += r.amount
      g.count += r.lesson_count
      g.minutes += r.minutes
      g.students.add(r.student_id)
    })
    return Object.values(m)
      .map((g) => ({ ...g, rows: g.rows.sort((a, b) => a.student_name.localeCompare(b.student_name, 'ko')) }))
      .sort((a, b) => moneyOrder(a.name, a.amount, b.name, b.amount))
  }, [byStaff, staffOrder, ownerName])

  // 인쇄 순서 = 화면에 보이는 순서 (선생님별 묶음 → 그 안에서 이름순, 아이는 한 번만)
  const printOrder = useMemo(() => {
    const seen = new Set()
    const out = []
    staffGroups.forEach((g) => {
      g.rows.forEach((r) => {
        if (seen.has(r.student_id)) return
        seen.add(r.student_id)
        const kid = byStudent.find((x) => x.id === r.student_id)
        if (kid) out.push(kid)
      })
    })
    byStudent.forEach((k) => {
      if (!seen.has(k.id)) out.push(k)
    })
    return out
  }, [staffGroups, byStudent])


  const rMap = useMemo(() => Object.fromEntries(receipts.map((r) => [r.student_id, r])), [receipts])
  const total = byStudent.reduce((a, b) => a + b.subtotal + (rMap[b.id]?.adjustment || 0), 0)

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>
          {ym.replace('-', '년 ')}월 {groupProp ? { staff: '영수증', payroll: '급여', copay: '연말정산' }[groupProp] : '정산'}
        </div>
        {!groupProp && (
        <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8 }}>
          {[['staff', '영수증'], ['payroll', '급여'], ['copay', '연말정산']].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setGroup(k)}
              style={{
                border: 'none', cursor: 'pointer', padding: '5px 12px', borderRadius: 6,
                fontSize: 12.5, fontWeight: 600,
                background: group === k ? '#fff' : 'transparent',
                color: group === k ? C.ink : C.sub,
                boxShadow: group === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
              }}
            >
              {label}
            </button>
          ))}
        </div>
        )}
        {(groupProp ? group === 'staff' : group !== 'copay') && (
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <Btn onClick={() => onPrintAll(printOrder)} disabled={printOrder.length === 0}>
              영수증 {printOrder.length}장 인쇄
            </Btn>
            <RevenueMenu total={total} loadRevenueList={loadRevenueList} />
          </div>
        )}
      </div>

      {group === 'copay' ? (
        <CopayView loadCopay={loadCopay} say={say} />
      ) : group === 'payroll' ? (
        <div>
          <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8, width: 'fit-content', marginBottom: 12 }}>
            {[['now', '이 달'], ['hist', '기록']].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setPayTab(k)}
                style={{
                  border: 'none', cursor: 'pointer', padding: '5px 14px', borderRadius: 6,
                  fontSize: 12.5, fontWeight: 600,
                  background: payTab === k ? '#fff' : 'transparent',
                  color: payTab === k ? C.ink : C.sub,
                  boxShadow: payTab === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {payTab === 'hist' ? (
            <PayrollHistory
              rows={payHistory}
              staffOrder={staffOrder}
              ownerName={ownerName}
              toneOf={toneOf}
              busy={busy}
              onPaid={onPayrollPaid}
              allStaff={allStaff}
              onSaveManual={onSaveManual}
              onDeleteManual={onDeleteManual}
            />
          ) : (
        <div>
          <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.75, marginBottom: 12 }}>
            {/* ★ [4차 시간표 2] '진행' → '수업한 것', '정산 탭' → '돈 › 수강료' */}급여 = <b>(수업한 것 + 보강)</b> 수강료 합계 × 선생님 비율. 회기 = 50분 1회기 (100분 = 2, 150분 = 3). 결강은 보강해야 집계됩니다.
            보강은 <b>보강한 달</b>에 잡혀요.
            <br />
            수강료 청구는 (수업한 것 + 결강) 기준이라 아래 <b>수강료</b> 금액과 '돈 › 수강료' 화면의 청구 금액이 다를 수 있습니다.
          </div>
          {closeCheck && (payroll || []).length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <Btn disabled={busy} onClick={() => closeCheck.onRequestAll(payroll)} style={{ padding: '6px 12px', fontSize: 12.5 }}>
                전원 확인 요청
              </Btn>
              <span style={{ fontSize: 12, color: C.sub }}>선생님 마감 탭에 이 숫자(회기 · 보강 · 미보강)가 뜨고, 선생님이 맞아요 / 달라요로 답합니다.</span>
            </div>
          )}
          <Card style={{ overflow: 'auto', marginBottom: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 660 }}>
              <thead>
                <tr style={{ background: '#FBFBFC', color: C.sub }}>
                  {['선생님', '비율', '회기', '보강', '수강료', '수업분', '미보강', '', ''].map((h, i) => (
                    <th
                      key={i}
                      style={{
                        padding: '9px 12px',
                        textAlign: i >= 2 && i <= 6 ? 'right' : 'left',
                        fontWeight: 600,
                        borderBottom: `1px solid ${C.line}`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(payroll || []).length === 0 && (
                  <tr>
                    <td colSpan={9}>
                      <Empty>이 달 수업 기록이 없습니다.</Empty>
                    </td>
                  </tr>
                )}
                {[...(payroll || [])].sort((a, b) => moneyOrder(a.staff_name, a.pay ?? a.tuition, b.staff_name, b.pay ?? b.tuition)).map((r) => (
                  <React.Fragment key={r.staff_id}>
                  <tr>
                    <td style={{ padding: '9px 12px', fontWeight: 700 }}>{r.staff_name}</td>
                    <td style={{ padding: '9px 12px' }}>
                      {r.hourly != null ? (
                        <span style={{ fontSize: 13, whiteSpace: 'nowrap' }} title="시급은 관리 › 선생님에서 바꿉니다">시급 {won(r.hourly)}</span>
                      ) : (<>
                      <input
                        key={r.staff_id + ':' + r.pay_rate}
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        placeholder="—"
                        disabled={closedIds.has(String(r.staff_id))}
                        title={closedIds.has(String(r.staff_id)) ? '마감한 달이라 비율을 바꿀 수 없습니다 (저장된 급여 그대로)' : undefined}
                        defaultValue={r.pay_rate != null ? Math.round(r.pay_rate * 1000) / 10 : ''}
                        onBlur={async (e) => {
                          // 관리 화면과 같이 소수 첫째 자리까지 (58.5% → 0.585), 0~100만 저장
                          const el = e.target
                          const raw = el.value.trim()
                          const cur = r.pay_rate != null ? Number(r.pay_rate) : null
                          const shown = cur != null ? String(Math.round(cur * 1000) / 10) : ''
                          const back = () => { el.value = shown }
                          // 숫자로 읽을 수 없는 값(58.5. 같은)은 브라우저가 빈칸으로 넘기므로 따로 막음 — 지우기로 저장되지 않게
                          if (el.validity && el.validity.badInput) {
                            back()
                            return say?.('숫자만 넣어 주세요 (예: 58.5)', 'err') // ★ [4차 시간표 36]
                          }
                          // 눌렀다 나가기만 했으면(보이는 값 그대로) 저장하지 않음
                          if (raw === shown) return
                          if (raw === '' && !confirm(`${r.staff_name} 선생님 급여 비율을 지울까요?`)) return back()
                          const pct = raw === '' ? null : Number(raw)
                          if (pct != null && (isNaN(pct) || pct < 0 || pct > 100)) {
                            back()
                            return say?.('0에서 100 사이 숫자로 넣어 주세요', 'err') // ★ [4차 시간표 36]
                          }
                          const v = pct == null ? null : Math.round(pct * 10) / 1000
                          if (v === cur) return back()
                          const saved = await onSetRate(r.staff_id, v, r.staff_name, cur != null ? Math.round(cur * 1000) / 10 : null, pct)
                          if (!saved) back()
                        }}
                        style={{ width: 56, fontSize: 13, padding: '5px 7px', border: '1px solid #DEE0E3', borderRadius: 6, textAlign: 'right' }}
                      />
                      <span style={{ fontSize: 12, color: C.sub, marginLeft: 3 }}>%</span>
                      </>)}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right' }}>{fmtUnits(r.units)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', color: Number(r.makeup_units) ? '#254B8C' : '#C9CCD1' }}>
                      {Number(r.makeup_units) ? fmtUnits(r.makeup_units) : '—'}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', color: C.sub }}>{won(r.tuition)}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', fontWeight: 700, fontSize: 14, color: r.pay != null ? C.pkd : C.mut }}>
                      {r.pay != null ? `${won(r.pay)}원` : '비율 없음'}
                    </td>
                    {(() => {
                      // 보강 목록과 같은 기준: 지난달 것까지 아직 보강이 남은 결강
                      // 보고 있는 달의 결강 중 아직 보강 안 된 것만 (다른 달 결강까지 합치지 않게)
                      const um = unmadeAll ? unmadeAll.filter((u) => String(u.staff_id) === String(r.staff_id) && String(u.d || '').slice(0, 7) === ym).length : Number(r.unmade_up) || 0
                      return (
                        <td style={{ padding: '9px 12px', textAlign: 'right', color: um ? C.danger : '#C9CCD1', fontWeight: um ? 700 : 400 }}>
                          {um || '—'}
                        </td>
                      )
                    })()}
                    <td style={{ padding: '9px 12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                      {closeCheck && !closedSet.has(r.staff_name) && (() => {
                        const s = closeCheck.stateOf(r)
                        if (s.st === 'own') return null
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, marginBottom: 6, maxWidth: 230, marginLeft: 'auto', marginRight: 'auto' }}>
                            <CloseCheckPill s={s} />
                            {s.st !== 'agree' && s.st !== 'wait' && (
                              <Btn disabled={busy} onClick={() => closeCheck.onRequest(r)} style={{ padding: '4px 10px', fontSize: 11.5 }}>
                                {s.st === 'none' ? '확인 요청' : '다시 요청'}
                              </Btn>
                            )}
                            {/* 답을 아직 안 받은 요청은 거둘 수 있음 (잘못 눌렀을 때) */}
                            {s.st === 'wait' && closeCheck.onCancel && (
                              <Btn disabled={busy} onClick={() => closeCheck.onCancel(r, s)} style={{ padding: '4px 10px', fontSize: 11.5, color: C.sub }}>
                                요청 취소
                              </Btn>
                            )}
                          </div>
                        )
                      })()}
                      {closedSet.has(r.staff_name) ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Pill tone="green">마감함</Pill>
                          <Btn
                            disabled={busy}
                            onClick={() => onClose(r.staff_id, true)}
                            style={{ padding: '4px 9px', fontSize: 11.5, color: C.sub }}
                          >
                            취소
                          </Btn>
                        </span>
                      ) : (
                        <Btn
                          variant="primary"
                          disabled={busy}
                          onClick={() => onClose(r.staff_id, false)}
                          style={{ padding: '5px 11px', fontSize: 12 }}
                        >
                          마감하기
                        </Btn>
                      )}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right' }}>
                      <Btn disabled={busy} onClick={() => openDetail(r)} style={{ padding: '5px 11px', fontSize: 12 }}>
                        내역
                      </Btn>
                    </td>
                  </tr>
                  <tr style={{ borderBottom: `1px solid ${C.line2}` }}>
                    <td colSpan={9} style={{ padding: '0 12px 10px' }}>
                      <div style={{ background: '#FAFAFB', borderRadius: 9, padding: '9px 12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 7 }}>
                          <span style={{ fontSize: 12, color: C.sub }}>
                            {(r.extra_items || []).length ? itemsText(r.extra_items) : '추가지급 · 공제 없음'}
                          </span>
                          {closedSet.has(r.staff_name) ? (
                            <span style={{ marginLeft: 'auto', fontSize: 11.5, color: C.mut }}>마감한 달 — 고치려면 마감 취소</span>
                          ) : (
                            <Btn
                              disabled={busy}
                              onClick={() => setExtrasFor(r)}
                              style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 12 }}
                            >
                              추가지급 · 공제
                            </Btn>
                          )}
                        </div>
                        {r.pay == null ? (
                          <div style={{ fontSize: 12, color: C.mut }}>비율을 넣으면 세금이 계산됩니다.</div>
                        ) : (
                          <>
                            <TaxLine gross={r.gross} incomeTax={r.income_tax} localTax={r.local_tax} net={r.net_pay} />
                            {(() => {
                              // 공제(주차료 등)가 있으면 '금액 − 세금'과 실지급액이 다르므로 안내
                              const ded = (r.extra_items || []).filter((x) => x.kind === 'deduct').reduce((a, x) => a + (Number(x.amount) || 0), 0)
                              return ded > 0 ? (
                                <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, textAlign: 'right' }}>실지급액은 공제 {won(ded)}원을 뺀 금액</div>
                              ) : null
                            })()}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  </React.Fragment>
                ))}
              </tbody>
              {(payroll || []).length > 0 && (
                <tfoot>
                  <tr style={{ background: C.pkl, fontWeight: 700 }}>
                    <td style={{ padding: '10px 12px' }}>합계</td>
                    <td />
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      {fmtUnits(payroll.reduce((a, b) => a + Number(b.units || 0), 0))}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      {payroll.reduce((a, b) => a + Number(b.makeup_units || 0), 0) ? fmtUnits(payroll.reduce((a, b) => a + Number(b.makeup_units || 0), 0)) : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                      {won(payroll.reduce((a, b) => a + (Number(b.tuition) || 0), 0))}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: C.pkd }}>
                      {won(payroll.reduce((a, b) => a + (b.pay || 0), 0))}원
                    </td>
                    <td colSpan={3} />
                  </tr>
                  <tr style={{ background: C.pkl }}>
                    <td colSpan={9} style={{ padding: '4px 12px 12px' }}>
                      {(() => {
                        const ok = payroll.filter((b) => b.pay != null)
                        const sum = (k) => ok.reduce((a, b) => a + (b[k] || 0), 0)
                        return (
                          <TaxLine gross={sum('gross')} incomeTax={sum('income_tax')} localTax={sum('local_tax')} net={sum('net_pay')} />
                        )
                      })()}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </Card>
          <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.7 }}>
            비율 칸에 숫자를 넣고 다른 곳을 누르면 저장됩니다. 60이면 60%예요.
            <br />
            세금: 소득세 = 금액 × 3%, 지방세 = 소득세 × 10% (둘 다 10원 미만 버림). 공제(주차료 등)는 세금과 상관없이 실지급에서만 빠집니다.
          </div>

          {extrasFor && (
            <ExtrasModal
              ym={ym}
              row={extrasFor}
              busy={busy}
              onClose={() => setExtrasFor(null)}
              onSave={(items) => onSaveExtras(extrasFor.staff_id, items)}
            />
          )}

          {detailFor && (
            <Modal onClose={() => setDetailFor(null)} max={600}>
              <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{detailFor.staff_name} 급여 내역</div>
                <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>
                  {detailFor.hourly != null ? (
                    <>{ym.replace('-', '년 ')}월 · {fmtUnits(detailFor.units)}회기 × 시급 {won(detailFor.hourly)}원{detailFor.pay != null && ` = ${won(detailFor.pay)}원`}</>
                  ) : (<>
                  {ym.replace('-', '년 ')}월 · 수강료 {won(detailFor.tuition)}원 ×{' '}
                  {detailFor.pay_rate != null ? `${Math.round(detailFor.pay_rate * 1000) / 10}%` : '비율 미설정'}
                  {detailFor.pay != null && ` = ${won(detailFor.pay)}원`}
                  </>)}
                </div>
              </div>
              <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
                {(() => {
                  // 이 선생님의 이 달 수업 (취소 제외) — 아이 · 수업 종류별로 날짜를 붙여 보여 줌 (보기만)
                  const mine0 = monthSessions.filter((x) => String(x.staff_id) === String(detailFor.staff_id) && x.status !== '취소')
                  // '이 날만 시간 바꾸기'로 옮긴 수업은 결강 + 보강 두 칸이 아니라 옮긴 한 칸으로 (시간표와 같은 기준)
                  const movedOrig = new Set()
                  mine0.forEach((m) => {
                    if (!isMoveMakeup(m)) return
                    const o = mine0.find((y) => String(y.id) === String(m.makeup_for))
                    if (o && o.d === m.d && o.status === '결강' && !isPartial(o)) movedOrig.add(String(o.id))
                  })
                  const mine = mine0
                    .filter((x) => !movedOrig.has(String(x.id)))
                    .map((x) => (isMoveMakeup(x) && mine0.some((y) => String(y.id) === String(x.makeup_for) && movedOrig.has(String(y.id))) ? { ...x, _moved: true, _movedFrom: true } : x))
                  const used = new Set()
                  const sameKid = (x, d) => (d.student_id != null ? String(x.student_id) === String(d.student_id) : x.student_name === d.student_name)
                  const datesOf = (d) => {
                    const list = mine
                      .filter((x) => sameKid(x, d) && (!d.program_label || x.program_label === d.program_label))
                      .sort((a, b) => a.d.localeCompare(b.d) || String(a.start_time).localeCompare(String(b.start_time)))
                    list.forEach((x) => used.add(x.id))
                    return attachShortMakeups(list)
                  }
                  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
                  // 날짜 숫자만 한 줄로 (달은 제목에 있으니 뺌) · 자세한 건 마우스를 올리면
                  const chip = (x) => {
                    const day = Number(x.d.slice(8, 10))
                    const box = (bg, fg, extra, tip, text = day) => (
                      <span
                        key={x.id}
                        title={tip}
                        style={{
                          display: 'inline-block', minWidth: 22, boxSizing: 'border-box', textAlign: 'center',
                          fontSize: 11.5, fontWeight: 600, borderRadius: 4, padding: '1px 3px', lineHeight: '16px',
                          background: bg, color: fg, ...extra,
                        }}
                      >
                        {text}
                      </span>
                    )
                    if (x._moved)
                      return box('#F1EFE8', '#444441', { boxShadow: 'inset 0 0 0 1px #378ADD' }, `${md(x.d)} 수업 (이 날만 시간 옮김)`, `${day} 옮김`)
                    if (isPartial(x))
                      return box('#fff', '#A32D2D', { boxShadow: `inset 0 0 0 1px ${ABSENT}` }, `${md(x.d)} 일부 수업 ${x.done_min}분${x.needs_makeup ? ' · 미보강' : ' · 보강함'}`, `${day} 일부${x.done_min}`)
                    if (x.status === '결강')
                      return x.needs_makeup
                        ? box('#E24B4A', '#fff', { textDecoration: 'line-through' }, `${md(x.d)} 결강 · 미보강`)
                        : box('#FCEBEB', '#A32D2D', { textDecoration: 'line-through' }, `${md(x.d)} 결강 · 보강함`)
                    if (x.status === '보강') {
                      const a = x.makeup_for ? monthSessions.find((y) => y.id === x.makeup_for) : null
                      const mins = minutesBetween(hhmm(x.start_time), hhmm(x.end_time))
                      return box('#E6F1FB', '#0C447C', null, `${md(x.d)} 보강 ${mins}분${x.makeup_for ? (a ? ` · ${md(a.d)} ${Number(a.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'}` : ' · 지난달 결강분') : ''}`) // ★ [4차 검토] 일부 수업이면 '일부 수업 남은 시간'
                    }
                    if (x._plus) {
                      const pm = (m) => toMin((m._orig || m).end_time) - toMin((m._orig || m).start_time)
                      return (
                        <span
                          key={x.id}
                          title={`${md(x.d)} 수업 · ${x._plus.map((m) => `보강 ${pm(m)}분${m.makeup_for ? (() => { const a = monthSessions.find((y) => y.id === m.makeup_for); return a ? ` (${md(a.d)} ${Number(a.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'})` : ' (지난달 결강분)' })() : ''}`).join(' · ')}`} /* ★ [4차 검토] 일부 수업이면 '일부 수업 남은 시간' */
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 11.5, fontWeight: 600, borderRadius: 4,
                            padding: '1px 2px 1px 4px', lineHeight: '16px', background: '#F1EFE8', color: '#444441',
                          }}
                        >
                          {day}
                          {x._plus.map((m) => (
                            <span key={m.id} style={{ background: MAKEUP, color: '#fff', borderRadius: 99, padding: '0 4px', fontSize: 10.5, lineHeight: '14px' }}>
                              +{pm(m)}
                            </span>
                          ))}
                        </span>
                      )
                    }
                    return box('#F1EFE8', '#444441', null, `${md(x.d)} 수업`)
                  }
                  const dateRow = (list) =>
                    list.length > 0 && <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', marginTop: 5 }}>{list.map(chip)}</div>
                  const legend = (
                    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '9px 16px', borderTop: `1px solid ${C.line2}`, fontSize: 11, color: C.sub }}>
                      {[
                        ['수업', { background: '#F1EFE8' }],
                        ['결강 · 보강함', { background: '#FCEBEB' }],
                        ['결강 · 미보강', { background: '#E24B4A' }],
                        ['보강', { background: '#E6F1FB' }],
                        ['일부 수업 (수업한 분)', { background: '#fff', boxShadow: `inset 0 0 0 1px ${ABSENT}` }],
                      ].map(([t, st]) => (
                        <span key={t} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <span style={{ width: 10, height: 10, borderRadius: 3, ...st }} />
                          {t}
                        </span>
                      ))}
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ background: MAKEUP, color: '#fff', borderRadius: 99, padding: '0 4px', fontSize: 10, lineHeight: '13px' }}>+10</span>
                        그날 수업에 붙인 보강
                      </span>
                    </div>
                  )
                  if (detail === null) return <Empty>불러오는 중…</Empty>
                  if (detail === 'err') return <Empty>급여 내역을 불러오지 못했습니다. 창을 닫고 다시 열어 주세요.</Empty>
                  const rowsD = detail.map((d) => ({ d, dates: datesOf(d) }))
                  // 회기에는 안 잡혔지만 이 달 수업이 있는 아이 (예: 결강만 있고 아직 보강 안 함)
                  const rest = {}
                  mine.filter((x) => !used.has(x.id)).forEach((x) => {
                    const k = String(x.student_id ?? x.student_name)
                    if (!rest[k]) rest[k] = { name: x.student_name, list: [] }
                    rest[k].list.push(x)
                  })
                  const restRows = Object.values(rest).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                  if (!rowsD.length && !restRows.length) return <Empty>내역이 없습니다.</Empty>
                  return (
                    <>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ color: C.mut, fontSize: 11.5 }}>
                          <th style={{ textAlign: 'left', padding: '8px 16px', fontWeight: 600 }}>아동</th>
                          <th style={{ textAlign: 'right', padding: '8px 8px', fontWeight: 600 }}>회기</th>
                          <th style={{ textAlign: 'right', padding: '8px 16px', fontWeight: 600 }}>수강료</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rowsD.map(({ d, dates }, i) => (
                          <tr key={i} style={{ borderTop: `1px solid ${C.line2}` }}>
                            <td style={{ padding: '8px 16px' }}>
                              {d.student_name}
                              <div style={{ fontSize: 11, color: C.mut }}>
                                {d.program_label}
                                {(() => {
                                  // 진짜 보강만 — '이 날만 시간 바꾸기' 칸은 빼고 셈 (회기 · 수강료는 그대로)
                                  const mv = movedUnits(mine0, monthSessions, (x) => sameKid(x, d) && (!d.program_label || x.program_label === d.program_label))
                                  const mu = Math.max(0, (Number(d.makeup_units) || 0) - mv)
                                  return mu > 0 && ` · 보강 ${fmtUnits(mu)}회기`
                                })()}
                              </div>
                              {dateRow(dates)}
                            </td>
                            <td style={{ padding: '8px 8px', textAlign: 'right', verticalAlign: 'top' }}>
                              {fmtUnits(d.units)}
                            </td>
                            <td style={{ padding: '8px 16px', textAlign: 'right', fontWeight: 600, verticalAlign: 'top' }}>
                              {won(d.tuition)}
                            </td>
                          </tr>
                        ))}
                        {restRows.map((k, i) => (
                          <tr key={'r' + i} style={{ borderTop: `1px solid ${C.line2}`, background: '#FBFBFC' }}>
                            <td style={{ padding: '8px 16px' }}>
                              {k.name}
                              <div style={{ fontSize: 11, color: C.mut }}>이 달 급여 회기에는 안 들어간 수업</div>
                              {dateRow(attachShortMakeups(k.list.sort((a, b) => a.d.localeCompare(b.d))))}
                            </td>
                            <td style={{ padding: '8px 8px', textAlign: 'right', verticalAlign: 'top', color: C.mut }}>0</td>
                            <td style={{ padding: '8px 16px', textAlign: 'right', verticalAlign: 'top', color: C.mut }}>—</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {legend}
                    </>
                  )
                })()}
              </div>
              <div style={{ padding: 16 }}>
                <Btn onClick={() => setDetailFor(null)} style={{ width: '100%', padding: '11px 0' }}>
                  닫기
                </Btn>
              </div>
            </Modal>
          )}
        </div>
          )}
        </div>
      ) : group === 'staff' ? (
        <div>
          {(() => { receiptShown.clear(); return null })()}
          {staffGroups.map((g) => (
            <Card key={g.id} style={{ marginBottom: 12, overflow: 'hidden' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  gap: 10,
                  padding: '11px 16px',
                  background: '#FBFBFC',
                  borderBottom: `1px solid ${C.line}`,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 700 }}>{g.name}</div>
                <div style={{ fontSize: 12, color: C.sub }}>
                  아동 {g.students.size}명 · {g.count}회
                </div>
                <div style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 700, color: C.pkd }}>
                  {won(g.amount)}원
                </div>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <tbody>
                  {g.rows.map((r, i) => {
                    const kid = byStudent.find((x) => x.id === r.student_id)
                    const rc = receipts.find((x) => x.student_id === r.student_id)
                    const first = !receiptShown.has(r.student_id)
                    if (first) receiptShown.add(r.student_id)
                    return (
                    <tr key={i} style={{ borderBottom: `1px solid ${C.line2}` }}>
                      <td style={{ padding: '8px 16px', fontWeight: 600, width: '20%' }}>{r.student_name}</td>
                      <td style={{ padding: '8px 8px', color: '#4B5057' }}>{r.program_label}</td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', width: '13%' }}>{r.lesson_count}회</td>
                      <td style={{ padding: '8px 8px', textAlign: 'right', fontWeight: 600, width: '20%' }}>
                        {won(r.amount)}
                      </td>
                      <td style={{ padding: '8px 16px', textAlign: 'right', width: '17%' }}>
                        {kid && first && (
                          <Btn
                            onClick={() => onOpenReceipt(kid)}
                            style={{ padding: '4px 10px', fontSize: 12 }}
                          >
                            {rc?.locked ? '영수증 ✓' : '영수증'}
                          </Btn>
                        )}
                      </td>
                    </tr>
                  )})}
                </tbody>
              </table>
            </Card>
          ))}
          {staffGroups.length === 0 && (
            <Card>
              <Empty>이 달 수업 기록이 없습니다. 먼저 회차를 생성하세요.</Empty>
            </Card>
          )}
          <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.7 }}>
            아동이 두 선생님께 배우면 회차 단위로 나뉩니다. 선생님별 합계를 모두 더하면 아동별 총액과 같습니다.
          </div>
        </div>
      ) : null}
      {group === 'student' && (
        <div style={{ marginTop: 10, fontSize: 12, color: C.sub }}>
          아동 이름을 누르면 영수증이 열립니다.
        </div>
      )}
    </div>
  )
}

/* ---------------- 영수증 ---------------- */
function ReceiptModal({ ym, student, receipt, extra, extrasErr = false, onClose, onIssue, onUnlock, onSaveAdjust, busy }) {
  const [amount, setAmount] = useState(receipt?.adjustment || 0)
  const [reason, setReason] = useState(receipt?.adjust_reason || '')
  const locked = !!receipt?.locked
  const R = receiptShow(student.subtotal, Number(amount) || 0, extra)
  const partial = R.used > 0 && !R.full
  const showDue = R.carry < 0 || partial
  const total = showDue ? R.due : R.net
  // '이번에 내실 금액'으로 보여줄 때 선입금을 썼으면 그 줄도 보여줌 (선입금 전액 결제 + 지난 취소분이 있는 경우 포함)
  const usedLine = R.used > 0 && showDue
  // 입력한 감액이 아직 저장되지 않았는지 (저장 안 된 채 인쇄하면 다른 화면 금액과 달라짐)
  const dirty =
    !locked &&
    ((Number(amount) || 0) !== (Number(receipt?.adjustment) || 0) ||
      String(reason || '').trim() !== String(receipt?.adjust_reason || '').trim())
  // 감액 칸에 양수를 넣으면 금액이 늘어나므로 한 번 더 확인
  const okSign = () => {
    // 감액이 있는데 사유가 비어 있으면 엄마께 드리는 영수증에 '사유 없음'이 찍히므로 막음
    if ((Number(amount) || 0) !== 0 && !String(reason || '').trim()) {
      alert('감액 사유를 적어 주세요. (영수증에 그대로 찍힙니다)')
      return false
    }
    return (
      !((Number(amount) || 0) > 0) ||
      confirm(`감액 칸에 +${won(Number(amount))}원이 들어가 있어 금액이 늘어납니다.\n빼려면 앞에 -(마이너스)를 붙여야 합니다.\n\n늘리는 게 맞으면 확인을 누르세요.`)
    )
  }

  // 인쇄할 때 영수증 창만 나오도록 화면 맨 위(body)에 따로 그립니다 (뒤의 입금 표 · 버튼이 같이 찍히지 않게)
  return createPortal(
    <div className="rcpt-root">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body > *:not(.rcpt-root) { display: none !important; }
          /* 화면의 영수증 창 대신, 한꺼번에 인쇄와 같은 모양(로고 · 도장)으로 찍습니다 */
          .rcpt-root > *:not(.rcpt-print) { display: none !important; }
          .rcpt-print { display: block !important; }
          .rcpt-print .receipt-page { width: 100%; height: 289mm; overflow: hidden; margin: 0; border: none; box-sizing: border-box; background: #fff; }
        }
        .rcpt-print { display: none; }
      `}</style>
      <div className="rcpt-print">
        <Sheet ym={ym} s={student} stamp adjustment={Number(amount) || 0} reason={reason} x={extra} />
      </div>
    <Modal onClose={onClose} max={430}>
      <div style={{ padding: '24px 26px 18px', textAlign: 'center', borderBottom: `2px solid ${C.pk}` }}>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.06em', color: C.pkd }}>
          수강료 영수증
        </div>
        <div style={{ fontSize: 13, color: C.sub, marginTop: 5 }}>{ym.replace('-', '년 ')}월</div>
      </div>

      <div style={{ padding: '18px 26px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 14 }}>
          <div style={{ fontSize: 19, fontWeight: 700 }}>{student.label || student.name}</div>
          <div style={{ fontSize: 12, color: C.mut }}>귀하</div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ color: C.mut, fontSize: 11.5 }}>
              <th style={{ textAlign: 'left', padding: '0 0 6px', fontWeight: 600 }}>수업명</th>
              {/* 숫자 칸은 줄바꿈 없이, 칸 사이 여백을 둠 (수업이 20회쯤 되면 숫자끼리 붙어 보이던 문제) */}
              <th style={{ textAlign: 'right', padding: '0 0 6px 10px', fontWeight: 600, whiteSpace: 'nowrap' }}>횟수</th>
              <th style={{ textAlign: 'right', padding: '0 0 6px 10px', fontWeight: 600, whiteSpace: 'nowrap' }}>단가</th>
              <th style={{ textAlign: 'right', padding: '0 0 6px 10px', fontWeight: 600, whiteSpace: 'nowrap' }}>금액</th>
            </tr>
          </thead>
          <tbody>
            {student.lines.map((l, i) => {
              const absent = new Set((l.absent_dates || []).map((d) => d.slice(-2)))
              return (
                <tr key={i} style={{ borderTop: `1px solid ${C.line2}` }}>
                  <td style={{ padding: '9px 0' }}>
                    {l.program_label}
                    <div style={{ fontSize: 11, color: C.mut }}>
                      {teacherLabel(l.staff_summary)}
                    </div>
                    {/* 날짜가 많으면 다음 줄로 넘어가게 (한 줄로 길게 늘어나 숫자 칸을 밀어내지 않게) */}
                    <div style={{ fontSize: 11, color: C.sub, marginTop: 3, lineHeight: 1.55, display: 'flex', flexWrap: 'wrap' }}>
                      {(l.session_dates || []).map((d, k) => {
                        const dd = d.slice(-2)
                        const isAbsent = absent.has(dd)
                        return (
                          // 영수증에는 결강일 표시를 하지 않습니다 (보강은 따로 챙김)
                          <span key={k} style={{ marginRight: 5, color: C.sub }} data-absent={isAbsent ? '1' : undefined}>
                            {Number(dd)}
                          </span>
                        )
                      })}
                    </div>
                  </td>
                  <td style={{ padding: '9px 0 9px 10px', textAlign: 'right', verticalAlign: 'top', whiteSpace: 'nowrap' }}>{l.lesson_count}</td>
                  <td style={{ padding: '9px 0 9px 10px', textAlign: 'right', color: C.sub, verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                    {won(l.unit_price)}
                  </td>
                  <td style={{ padding: '9px 0 9px 10px', textAlign: 'right', fontWeight: 600, verticalAlign: 'top', whiteSpace: 'nowrap' }}>
                    {won(l.amount)}
                  </td>
                </tr>
              )
            })}
            {Number(amount) !== 0 && (
              <tr style={{ borderTop: `1px solid ${C.line2}` }}>
                <td colSpan={3} style={{ padding: '9px 0', color: C.danger }}>
                  조정
                  <div style={{ fontSize: 11, color: C.mut }}>{reason || '사유 없음'}</div>
                </td>
                <td style={{ padding: '9px 0', textAlign: 'right', fontWeight: 600, color: C.danger }}>
                  {won(Number(amount))}
                </td>
              </tr>
            )}
            {R.carry < 0 && (
              <tr style={{ borderTop: `1px solid ${C.line2}` }}>
                <td colSpan={3} style={{ padding: '9px 0', color: C.danger }}>{R.note || '지난 취소분'}</td>
                <td style={{ padding: '9px 0', textAlign: 'right', fontWeight: 600, color: C.danger }}>{won(R.carry)}</td>
              </tr>
            )}
            {usedLine && (
              <tr style={{ borderTop: `1px solid ${C.line2}` }}>
                <td colSpan={3} style={{ padding: '9px 0', color: '#1F5B3A' }}>선입금 사용</td>
                <td style={{ padding: '9px 0', textAlign: 'right', fontWeight: 600, color: '#1F5B3A' }}>{won(-R.used)}</td>
              </tr>
            )}
          </tbody>
        </table>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 12,
            paddingTop: 12,
            borderTop: `1.5px solid ${C.ink}`,
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 700 }}>{showDue ? '이번에 내실 금액' : '합계'}</div>
          <div style={{ fontSize: 21, fontWeight: 800, color: C.pkd }}>{won(total)}원</div>
        </div>
        {R.full && (
          <div style={{ marginTop: 8, textAlign: 'center' }}>
            <span style={{ fontSize: 12, color: '#1F5B3A', background: '#EDF7F1', borderRadius: 5, padding: '3px 9px' }}>
              선입금에서 결제됨{R.left > 0 && ` · 남은 선입금 ${won(R.left)}원`}{R.months > 0 && ` (${R.months}개월분)`}
            </span>
          </div>
        )}

        {student.unmade > 0 && (
          <div
            className="no-print"
            style={{
              marginTop: 10,
              padding: '9px 12px',
              background: '#FDECEF',
              borderRadius: 8,
              fontSize: 12,
              color: C.danger,
              fontWeight: 600,
            }}
          >
            아직 보강하지 않은 수업 {student.unmade}회가 있습니다
          </div>
        )}

        <div style={{ marginTop: 18, textAlign: 'center', fontSize: 12.5, color: '#4B5057', lineHeight: 1.9 }}>
          위 금액을 정히 영수합니다.
          <div style={{ fontWeight: 700, fontSize: 14, marginTop: 5, color: C.ink }}>
            검단ABA언어행동연구소
          </div>
          <div style={{ fontSize: 11, color: C.mut }}>인천 검단구 이음1로 377 눈담봄 905호</div>
          <div style={{ fontWeight: 700, marginTop: 2, color: C.ink }}>대표 민다혜 (인)</div>
        </div>

        <div
          className="no-print"
          style={{ marginTop: 18, padding: 13, background: '#FAFAFB', borderRadius: 9, border: `1px solid #EFF0F2` }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8, color: '#4B5057' }}>
            예외 감액 (여행 등)
          </div>
          <div style={{ display: 'flex', gap: 7 }}>
            <input
              type="number"
              placeholder="-160000"
              disabled={locked}
              value={amount || ''}
              onChange={(e) => setAmount(Math.round(Number(e.target.value) || 0))}
              style={{ width: 108, fontSize: 13, padding: '7px 9px', border: '1px solid #DEE0E3', borderRadius: 7 }}
            />
            <input
              placeholder="사유를 꼭 적으세요"
              disabled={locked}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{ flex: 1, minWidth: 0, fontSize: 13, padding: '7px 9px', border: '1px solid #DEE0E3', borderRadius: 7 }}
            />
          </div>
          {!locked && (Number(amount) || 0) > 0 && (
            <div style={{ fontSize: 11.5, color: C.danger, marginTop: 7 }}>
              지금은 금액이 {won(Number(amount))}원 늘어납니다. 빼려면 앞에 -(마이너스)를 붙이세요.
            </div>
          )}
          {locked && (
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 7 }}>
              발행 완료된 영수증입니다. 고치려면 잠금을 해제하세요.
            </div>
          )}
        </div>

        {extrasErr && (
          <div className="no-print" style={{ marginTop: 12, padding: '9px 12px', background: '#FDECEF', borderRadius: 8, fontSize: 12, color: C.danger, lineHeight: 1.6 }}>
            선입금 · 취소 차감 정보를 불러오지 못해 금액이 틀릴 수 있습니다. 발행 · 인쇄를 막았으니 화면을 새로고침한 뒤 다시 열어 주세요.
          </div>
        )}

        <div className="no-print" style={{ display: 'flex', gap: 7, marginTop: 14, flexWrap: 'wrap' }}>
          {locked ? (
            <Btn variant="danger" disabled={busy} onClick={() => onUnlock(student.id)} style={{ flex: 1 }}>
              잠금 해제
            </Btn>
          ) : dirty ? (
            // 발행은 수강료 화면 맨 위 [한 번에 발행]으로만 — 여기서는 적은 감액만 저장
            <Btn
              variant="primary"
              disabled={busy || extrasErr}
              onClick={() => okSign() && onSaveAdjust && onSaveAdjust(student.id, Number(amount) || 0, reason)}
              style={{ flex: 1 }}
            >
              감액 저장
            </Btn>
          ) : null}
          <Btn
            disabled={busy || extrasErr}
            onClick={async () => {
              // 입력한 감액이 저장 안 됐으면 먼저 저장하고 인쇄 (다른 화면 · 한꺼번에 인쇄와 금액이 같도록)
              if (dirty) {
                if (!okSign()) return
                if (!onSaveAdjust || !(await onSaveAdjust(student.id, Number(amount) || 0, reason))) return
                await new Promise((r) => setTimeout(r, 0)) // 다시 불러온 값이 화면에 반영된 뒤 인쇄
              }
              printAs(`${ym.replace('-', '년 ')}월 ${student.label || student.name} 영수증`)
            }}
            style={{ flex: 1 }}
          >
            {dirty ? '감액 저장 후 인쇄' : '인쇄 / PDF'}
          </Btn>
          <Btn onClick={onClose} style={{ flex: 1 }}>
            닫기
          </Btn>
        </div>
      </div>
    </Modal>
    </div>,
    document.body
  )
}

/* ---------------- 마감 ---------------- */
function ClosingView({ ym, rows, staff, onRequest, onReview, onPrevYm, onNextYm, busy, embedded }) {
  const [copied, setCopied] = useState(false)
  const map = Object.fromEntries(rows.map((r) => [r.staff_name, r]))

  const copyMsg = () => {
    const lines = staff
      .filter((s) => s.active)
      .map((s) => {
        const r = map[s.name]
        return `· ${s.name} 선생님 — ${r?.total_count ?? 0}회 · 결강 ${r?.absent_count ?? 0}`
      })
    const msg = `[검단ABA] ${ym.replace('-', '년 ')}월 마감 요청\n\n출결 확인 부탁드립니다.\n앱 > 마감 탭에서 제출해 주세요.\n\n${lines.join('\n')}\n\n확인 안 된 수업이 있으면 제출이 안 됩니다.`
    navigator.clipboard?.writeText(msg)
    setCopied(true)
    setTimeout(() => setCopied(false), 2200)
  }

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        {!embedded && (
          <>
            <Btn onClick={onPrevYm} style={{ padding: '6px 11px' }}>←</Btn>
            <div style={{ fontSize: 15, fontWeight: 700, minWidth: 96, textAlign: 'center' }}>
              {ym.replace('-', '년 ')}월 마감
            </div>
            <Btn onClick={onNextYm} style={{ padding: '6px 11px' }}>→</Btn>
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 7 }}>
          <Btn disabled={busy} onClick={() => onRequest(null)}>
            전원 마감 대상으로
          </Btn>
          <Btn variant="primary" onClick={copyMsg}>
            {copied ? '복사됨 — 단톡방에 붙여넣으세요' : '단톡방 문구 복사'}
          </Btn>
        </div>
      </div>

      <Card style={{ overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 640 }}>
          <thead>
            <tr style={{ background: '#FBFBFC', color: C.sub }}>
              {['선생님', '상태', '회차', '결강', '미보강', ''].map((h, i) => (
                <th
                  key={i}
                  style={{
                    padding: '9px 12px',
                    textAlign: i >= 2 && i <= 5 ? 'right' : 'left',
                    fontWeight: 600,
                    borderBottom: `1px solid ${C.line}`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {staff
              .filter((s) => s.active)
              .map((s, idx) => {
                const r = map[s.name]
                const st = r?.status || '—'
                const tone =
                  st === '제출' ? 'blue' : st === '승인' ? 'green' : st === '반려' ? 'amber' : 'gray'
                const label = st === '요청' ? '대상' : st
                return (
                  <tr key={s.id} style={{ borderBottom: `1px solid ${C.line2}` }}>
                    <td style={{ padding: '9px 12px', fontWeight: 700 }}>{s.name}</td>
                    <td style={{ padding: '9px 12px' }}>
                      <Pill tone={tone}>{label}</Pill>
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right' }}>{r?.total_count ?? '—'}</td>
                    <td style={{ padding: '9px 12px', textAlign: 'right' }}>{r?.absent_count ?? '—'}</td>
                    <td
                      style={{
                        padding: '9px 12px',
                        textAlign: 'right',
                        color: r?.unmade_up ? C.danger : '#C9CCD1',
                        fontWeight: r?.unmade_up ? 700 : 400,
                      }}
                    >
                      {r?.unmade_up || '—'}
                    </td>
                    <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {st === '제출' ? (
                        <>
                          <Btn
                            variant="ok"
                            disabled={busy}
                            onClick={() => onReview(s.id, true)}
                            style={{ padding: '5px 11px', fontSize: 12, marginRight: 5 }}
                          >
                            승인
                          </Btn>
                          <Btn
                            disabled={busy}
                            onClick={() => {
                              const why = prompt('반려 사유를 적어주세요')
                              if (why) onReview(s.id, false, why)
                            }}
                            style={{ padding: '5px 11px', fontSize: 12 }}
                          >
                            반려
                          </Btn>
                        </>
                      ) : st === '승인' ? (
                        <Btn
                          disabled={busy}
                          onClick={() => onReview(s.id, false, '재확인 필요')}
                          style={{ padding: '5px 11px', fontSize: 12 }}
                        >
                          잠금 해제
                        </Btn>
                      ) : (
                        <Btn disabled={busy} onClick={() => onRequest(s.id)} style={{ padding: '5px 11px', fontSize: 12 }}>
                          대상으로
                        </Btn>
                      )}
                    </td>
                  </tr>
                )
              })}
          </tbody>
        </table>
      </Card>
      <div style={{ marginTop: 10, fontSize: 12, color: C.sub, lineHeight: 1.75 }}>
        <b style={{ color: C.danger }}>앱이 선생님께 알림을 보내지는 않습니다.</b> 위 <b>단톡방 문구 복사</b>를
        눌러 단톡방에 붙여넣으셔야 선생님이 알 수 있어요.
        <br />
        <b>대상으로</b>는 이 달을 마감할 선생님으로 표시만 하는 것입니다. 선생님이 앱에 들어오면 "마감을
        요청하셨습니다"라고 보입니다.
        <br />
        승인하면 그 선생님의 해당 월 출결이 잠깁니다. 뒤늦게 고칠 일이 생기면 잠금을 해제하세요.
      </div>
    </div>
  )
}


/* ═════════════════ ManageViews.jsx ═════════════════ */

const DOW = ['일', '월', '화', '수', '목', '금', '토']

const thisMonthFirst = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}
const nextMonthFirst = () => {
  const d = new Date()
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1)
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`
}

/* ================= 휴원일 ================= */
// 2026~2030 공휴일 (대체공휴일 제외 · 일요일 제외 — 일요일은 원래 수업이 없음)
//   노동절·제헌절은 2026-05-11 시행 개정으로 법정 공휴일이 됐습니다.
const PUBLIC_HOLIDAYS = [
  ['2026-01-01', '신정'],
  ['2026-02-16', '설날 연휴'],
  ['2026-02-17', '설날'],
  ['2026-02-18', '설날 연휴'],
  ['2026-05-01', '노동절'],
  ['2026-05-05', '어린이날'],
  ['2026-06-03', '지방선거'],
  ['2026-06-06', '현충일'],
  ['2026-07-17', '제헌절'],
  ['2026-08-15', '광복절'],
  ['2026-09-24', '추석 연휴'],
  ['2026-09-25', '추석'],
  ['2026-09-26', '추석 연휴'],
  ['2026-10-03', '개천절'],
  ['2026-10-09', '한글날'],
  ['2026-12-25', '크리스마스'],

  ['2027-01-01', '신정'],
  ['2027-02-06', '설날 연휴'],
  ['2027-02-08', '설날 연휴'],
  ['2027-03-01', '삼일절'],
  ['2027-05-01', '노동절'],
  ['2027-05-05', '어린이날'],
  ['2027-05-13', '부처님오신날'],
  ['2027-07-17', '제헌절'],
  ['2027-09-14', '추석 연휴'],
  ['2027-09-15', '추석'],
  ['2027-09-16', '추석 연휴'],
  ['2027-10-09', '한글날'],
  ['2027-12-25', '크리스마스'],

  ['2028-01-01', '신정'],
  ['2028-01-26', '설날 연휴'],
  ['2028-01-27', '설날'],
  ['2028-01-28', '설날 연휴'],
  ['2028-03-01', '삼일절'],
  ['2028-04-12', '국회의원 선거'],
  ['2028-05-01', '노동절'],
  ['2028-05-02', '부처님오신날'],
  ['2028-05-05', '어린이날'],
  ['2028-06-06', '현충일'],
  ['2028-07-17', '제헌절'],
  ['2028-08-15', '광복절'],
  ['2028-10-02', '추석 연휴'],
  ['2028-10-03', '추석'],
  ['2028-10-04', '추석 연휴'],
  ['2028-10-09', '한글날'],
  ['2028-12-25', '크리스마스'],

  ['2029-01-01', '신정'],
  ['2029-02-12', '설날 연휴'],
  ['2029-02-13', '설날'],
  ['2029-02-14', '설날 연휴'],
  ['2029-03-01', '삼일절'],
  ['2029-05-01', '노동절'],
  ['2029-05-05', '어린이날'],
  ['2029-06-06', '현충일'],
  ['2029-07-17', '제헌절'],
  ['2029-08-15', '광복절'],
  ['2029-09-21', '추석 연휴'],
  ['2029-09-22', '추석'],
  ['2029-10-03', '개천절'],
  ['2029-10-09', '한글날'],
  ['2029-12-25', '크리스마스'],

  ['2030-01-01', '신정'],
  ['2030-02-02', '설날 연휴'],
  ['2030-02-04', '설날 연휴'],
  ['2030-03-01', '삼일절'],
  ['2030-05-01', '노동절'],
  ['2030-05-09', '부처님오신날'],
  ['2030-06-05', '지방선거'],
  ['2030-06-06', '현충일'],
  ['2030-07-17', '제헌절'],
  ['2030-08-15', '광복절'],
  ['2030-09-11', '추석 연휴'],
  ['2030-09-12', '추석'],
  ['2030-09-13', '추석 연휴'],
  ['2030-10-03', '개천절'],
  ['2030-10-09', '한글날'],
  ['2030-12-25', '크리스마스'],
]

// 아동 등록·수정 창 입력칸 모양
const inp = {
  width: '100%',
  fontSize: 14,
  padding: '10px 11px',
  border: '1px solid #DEE0E3',
  borderRadius: 8,
  background: '#fff',
}

function StudentModal({ student, staff, defaultMain, onClose, onSave, onRemove, onCancelPending, busy }) {
  const [name, setName] = useState(student?.name || '')
  const [display, setDisplay] = useState(student?.display_name || '')
  const [main, setMain] = useState(student?.main_staff_id || defaultMain || staff[0]?.id || '')
  const [status, setStatus] = useState(student?.status || '재원')
  // 원장님 수업을 '재원 가격'으로 받는 아이 (2026년부터 다니던 아이) — 새로 등록하는 아이는 꺼진 채로
  const [legacy, setLegacy] = useState(!!student?.legacy_price)
  // 퇴소·휴원 시작일 — 기본값은 다음 달 1일
  const [from, setFrom] = useState(() => {
    const d = new Date()
    return `${d.getFullYear() + (d.getMonth() === 11 ? 1 : 0)}-${String(((d.getMonth() + 1) % 12) + 1).padStart(2, '0')}-01`
  })

  return (
    <Modal onClose={onClose} max={370}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}`, fontSize: 17, fontWeight: 700 }}>
        {student ? '아동 수정' : '새 아동 등록'}
      </div>
      <div style={{ padding: 18 }}>
        <Field label="이름">
          <input value={name} onChange={(e) => setName(e.target.value)} style={inp} placeholder="김지환" />
          <div style={{ fontSize: 11.5, color: C.mut, marginTop: 5, lineHeight: 1.55 }}>
            같은 이름의 아동이 이미 다니고 있으면 뒤에 구분을 붙여 주세요 (예: 김지환B).{/* ★ [4차 시간표 36] */} 영수증에는 아래
            표기명이 나가니 거기에는 이름만 적으시면 됩니다.
          </div>
        </Field>
        <Field label="영수증 표기명 (비우면 이름 그대로)">
          <input value={display} onChange={(e) => setDisplay(e.target.value)} style={inp} placeholder="김 지 환" />
        </Field>
        <Field label="담당 선생님">
          <select value={main} onChange={(e) => setMain(e.target.value)} style={inp}>
            {staff.filter((s) => s.active || s.id === main).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="상태">
          <select value={status} onChange={(e) => setStatus(e.target.value)} style={inp}>
            {['재원', '휴원', '퇴소'].map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
        {status !== '재원' && student && status !== student.status && (
          <Field label={`${status} 시작일 — 이 날부터 수업이 없어집니다`}>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              style={inp}
            />
            <div style={{ fontSize: 12, color: C.sub, marginTop: 6, lineHeight: 1.6 }}>
              이 날부터의 시간표와 회차만 정리하고, <b>그 전 기록(회차·청구·영수증)은 그대로</b> 둡니다.
              출결을 찍었거나 영수증이 발행된 회차는 지우지 않습니다.
            </div>
          </Field>
        )}
        {status !== '재원' && !student && (
          <div style={{ fontSize: 12, color: C.sub, marginTop: -4, marginBottom: 12, lineHeight: 1.6 }}>
            재원이 아니면 회차가 만들어지지 않습니다.
          </div>
        )}
        {student?.pending_status && student?.pending_from && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#854F0B', background: '#FAEEDA', borderRadius: 8, padding: '7px 10px', marginBottom: 12, lineHeight: 1.55 }}>
            <span style={{ flex: 1 }}>
              {Number(student.pending_from.slice(5, 7))}/{Number(student.pending_from.slice(8, 10))}부터 {student.pending_status} 예정입니다. 그 전날까지 수업은 그대로 있습니다.
            </span>
            {onCancelPending && (
              <Btn
                disabled={busy}
                onClick={() => {
                  const mo = Number(student.pending_from.slice(5, 7))
                  if (confirm(`${student.name} 아동의 ${student.pending_status} 예정을 취소할까요?\n${mo}월 시간표가 다시 만들어집니다.`)) onCancelPending(student.id)
                }}
                style={{ padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}
              >
                예정 취소
              </Btn>
            )}
          </div>
        )}
        {/* 담당 선생님이 원장님일 때만 보임 — 다른 선생님 아이는 원장님 수업이 없어 쓰지 않는 값 (저장된 값은 그대로 둠) */}
        {staff.find((x) => String(x.id) === String(main))?.role === 'admin' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={legacy} onChange={(e) => setLegacy(e.target.checked)} />
            원장님 수업은 <b>재원 가격</b>으로 (예전부터 다니던 아이)
          </label>
        )}
        {student && onRemove && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.line2}` }}>
            <Btn
              disabled={busy}
              onClick={() => {
                if (
                  confirm(
                    `${student.name} 아동을 완전히 삭제할까요?\n\n` +
                      `수업 기록이 없으면 지워지고, 기록이 있으면 퇴소 처리됩니다.\n` +
                      `그만 다니는 경우라면 위 상태를 퇴소로 바꾸는 편이 낫습니다.`
                  )
                )
                  onRemove(student.id)
              }}
              style={{ padding: '7px 13px', fontSize: 12.5, color: C.danger, borderColor: '#F3AFBD' }}
            >
              아동 삭제
            </Btn>
            <span style={{ fontSize: 11.5, color: C.mut, marginLeft: 9 }}>잘못 등록했을 때만 쓰세요</span>
          </div>
        )}

        <div style={{ display: 'flex', gap: 7, marginTop: 14 }}>
          <Btn
            variant="primary"
            disabled={!name.trim() || busy || (student && status !== '재원' && status !== student.status && !from)}
            onClick={() =>
              onSave(
                { name: name.trim(), display_name: display.trim() || null, main_staff_id: main, status, legacy_price: legacy },
                student && status !== '재원' && status !== student.status ? from : null
              )
            }
            style={{ flex: 1, padding: '11px 0' }}
          >
            저장
          </Btn>
          <Btn onClick={onClose} style={{ flex: 1, padding: '11px 0' }}>
            취소
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: 13 }}>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>{label}</div>
      {children}
    </div>
  )
}


/* ═════════════════ PlanView.jsx ═════════════════ */

const PLAN_DOW = ['일', '월', '화', '수', '목', '금', '토']

// 그 달에만 있는 일 — 휴무일과 외부 일정
function MonthOnlyCard({ ym, leaves, outside, staff, busy, onAddLeave, onRemoveLeave, onAddOutside, onRemoveOutside, onEditOutside }) {
  // 날짜는 이 달 안에서만 고릅니다 (다른 달로 넣으면 이 목록에 안 보여서)
  const ymEnd = `${ym}-${String(new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate()).padStart(2, '0')}`
  const [open, setOpen] = useState(null) // 'leave' | 'out' | null
  const [editId, setEditId] = useState(null) // 고치는 중인 외부 일정 (없으면 새로 등록)
  const [d, setD] = useState('')
  const [label, setLabel] = useState('')
  const [staffId, setStaffId] = useState('')
  const [mode, setMode] = useState('취소')
  const [st, setSt] = useState('14:00')
  const [en, setEn] = useState('16:00')
  const [memo, setMemo] = useState('')

  const rows = [
    ...leaves.map((h) => ({ kind: 'leave', ...h })),
    ...outside.map((e) => ({ kind: 'out', ...e })),
  ].sort((a, b) => a.d.localeCompare(b.d) || (a.start_time || '').localeCompare(b.start_time || ''))

  const reset = () => {
    setD('')
    setLabel('')
    setMemo('')
    setStaffId('')
    setMode('취소')
    setEditId(null)
    setOpen(null)
  }

  return (
    <Card style={{ marginBottom: 16, overflow: 'hidden' }}>
      <div style={{ padding: '12px 15px', borderBottom: rows.length ? `1px solid ${C.line2}` : 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>이 달에만 있는 일</div>
          <div style={{ fontSize: 12, color: C.sub }}>쉬는 날과 외부 일정입니다. 매주 반복되지 않습니다.</div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <Btn
              variant={open === 'leave' ? 'primary' : 'default'}
              onClick={() => {
                if (editId) { reset(); setOpen('leave'); return }
                setOpen(open === 'leave' ? null : 'leave')
              }}
              style={{ padding: '6px 12px', fontSize: 12.5 }}
            >
              + 휴무일
            </Btn>
            <Btn
              variant={open === 'out' && !editId ? 'primary' : 'default'}
              onClick={() => {
                if (editId) { reset(); setOpen('out'); return }
                setOpen(open === 'out' ? null : 'out')
              }}
              style={{ padding: '6px 12px', fontSize: 12.5 }}
            >
              + 외부 일정
            </Btn>
          </div>
        </div>

        {open === 'leave' && (
          <div style={{ marginTop: 11, display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ fontSize: 12, color: C.sub }}>
              날짜
              <input type="date" value={d} min={ym + '-01'} max={ymEnd} onChange={(e) => setD(e.target.value)} style={{ ...planSel, width: 150, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12, color: C.sub, flex: 1, minWidth: 140 }}>
              이름
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="센터 휴무" style={{ ...planSel, width: '100%', marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12, color: C.sub }}>
              누구
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} style={{ ...planSel, width: 128, marginTop: 4 }}>
                <option value="">센터 전체</option>
                {staff.filter((x) => x.active).map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
            </label>
            <label style={{ fontSize: 12, color: C.sub }}>
              그날 수업은
              <select value={mode} onChange={(e) => setMode(e.target.value)} style={{ ...planSel, width: 112, marginTop: 4 }}>
                <option value="취소">취소</option>
                <option value="결강">결강</option>
                <option value="유지">그대로</option>
              </select>
            </label>
            <Btn
              variant="primary"
              disabled={busy || !d || d.slice(0, 7) !== ym || !label.trim()}
              onClick={() => {
                onAddLeave({ d, label: label.trim(), staffId: staffId || null, mode })
                reset()
              }}
              style={{ padding: '9px 16px' }}
            >
              등록
            </Btn>
          </div>
        )}

        {open === 'out' && (
          <div style={{ marginTop: 11, display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {editId && (
              <div style={{ width: '100%', fontSize: 12.5, fontWeight: 700, color: C.pkd }}>외부 일정 고치기 — 바꿀 칸만 고치고 저장을 누르세요</div>
            )}
            <label style={{ fontSize: 12, color: C.sub }}>
              날짜
              <input type="date" value={d} min={ym + '-01'} max={ymEnd} onChange={(e) => setD(e.target.value)} style={{ ...planSel, width: 150, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12, color: C.sub }}>
              시작
              <input type="time" step={300} value={st} onChange={(e) => setSt(e.target.value)} style={{ ...planSel, width: 116, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12, color: C.sub }}>
              종료
              <input type="time" step={300} value={en} onChange={(e) => setEn(e.target.value)} style={{ ...planSel, width: 116, marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12, color: C.sub, flex: 1, minWidth: 150 }}>
              일정 이름
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="서희학교 PBS 자문" style={{ ...planSel, width: '100%', marginTop: 4 }} />
            </label>
            <label style={{ fontSize: 12, color: C.sub, flex: 1, minWidth: 120 }}>
              메모 (선택)
              <input value={memo} onChange={(e) => setMemo(e.target.value)} style={{ ...planSel, width: '100%', marginTop: 4 }} />
            </label>
            <Btn
              variant="primary"
              disabled={busy || !d || d.slice(0, 7) !== ym || !label.trim()}
              onClick={() => {
                const v = { d, start_time: st, end_time: en, label: label.trim(), memo: memo.trim() }
                if (editId) onEditOutside(editId, v)
                else onAddOutside(v)
                reset()
              }}
              style={{ padding: '9px 16px' }}
            >
              {editId ? '저장' : '등록'}
            </Btn>
            {editId && (
              <Btn onClick={reset} style={{ padding: '9px 14px' }}>
                취소
              </Btn>
            )}
          </div>
        )}
      </div>

      {rows.map((r, i) => (
        <div
          key={r.kind + r.id}
          style={{
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 15px',
            borderBottom: i === rows.length - 1 ? 'none' : `1px solid ${C.line2}`, flexWrap: 'wrap',
          }}
        >
          <Pill tone={r.kind === 'leave' ? 'pink' : 'gray'}>{r.kind === 'leave' ? '휴무' : '외부'}</Pill>
          <div style={{ fontSize: 13.5, fontWeight: 700, minWidth: 100 }}>
            {r.d.slice(5)} ({r.weekday})
          </div>
          {r.kind === 'out' && (
            <div style={{ fontSize: 12.5, color: C.sub, minWidth: 92 }}>
              {clock(r.start_time)}~{clock(r.end_time)}
            </div>
          )}
          <div style={{ flex: 1, fontSize: 13.5, minWidth: 110 }}>
            {r.label}
            {r.kind === 'leave' && r.staff_name && (
              <span style={{ fontSize: 12, color: C.mut, marginLeft: 7 }}>· {r.staff_name}</span>
            )}
            {r.kind === 'out' && r.memo && (
              <span style={{ fontSize: 12, color: C.mut, marginLeft: 7 }}>· {r.memo}</span>
            )}
          </div>
          {r.kind === 'out' && onEditOutside && (
            <Btn
              disabled={busy}
              onClick={() => {
                setEditId(r.id)
                setD(r.d)
                setSt(hhmm(r.start_time))
                setEn(hhmm(r.end_time))
                setLabel(r.label || '')
                setMemo(r.memo || '')
                setOpen('out')
              }}
              style={{ padding: '5px 11px', fontSize: 12, background: editId === r.id ? C.pkl : undefined }}
            >
              수정
            </Btn>
          )}
          <Btn
            disabled={busy}
            onClick={() => {
              // 휴무일은 지울 때 '취소된 수업을 되살릴지' 함께 묻습니다 (App 쪽에서)
              // ★ [4차 시간표 22] 날짜를 '11/14'로, '을(를)' 앞 띄어쓰기 없앰
              if (r.kind === 'leave') return onRemoveLeave(r.id, `${Number(r.d.slice(5, 7))}/${Number(r.d.slice(8, 10))} '${r.label}'`)
              if (!confirm(`${Number(r.d.slice(5, 7))}/${Number(r.d.slice(8, 10))} '${r.label}'${eulReul(r.label)} 지울까요?`)) return // ★ [4차 검토] 조사
              onRemoveOutside(r.id)
            }}
            style={{ padding: '5px 11px', fontSize: 12, color: C.danger }}
          >
            삭제
          </Btn>
        </div>
      ))}

      {rows.length === 0 && (
        <div style={{ padding: '14px 15px', fontSize: 12.5, color: C.mut }}>
          이 달에 등록된 휴무일이나 외부 일정이 없습니다.
        </div>
      )}
    </Card>
  )
}

const key = (r) => `${r.student_id}|${r.staff_id}|${r.program_code}|${r.weekday}|${r.start_time}|${r.minutes || ''}`
// 바뀐 곳을 셀 때는 시작 · 까지 날짜도 함께 봅니다
const keyFull = (r) => `${key(r)}|${r.from || ''}|${r.to || ''}`

// 서버에서 받은 그 달 시간표 → 시간표 짜기 화면의 줄
function planToRows(plan, ym, later, programs) {
  const mStart = ym + '-01'
  const [yy, mm] = ym.split('-').map(Number)
  const mEnd = `${ym}-${String(new Date(yy, mm, 0).getDate()).padStart(2, '0')}`
  return (plan || [])
    // 지난달 시간표를 가져올 때, 지난달 안에 이미 끝난 수업은 빼고
    .filter((p) => !p.valid_to || p.valid_to >= mStart)
    .map((p, i) => ({
      uid: 'r' + i,
      student_id: p.student_id,
      staff_id: p.staff_id,
      program_code: p.program_code,
      weekday: p.weekday,
      start_time: hhmm(p.start_time),
      // 수업 종류 길이와 다른 수업(예: 50분 수업인데 이 요일만 40분)이면 그 분을 기억 — 같으면 비움(기본 길이)
      minutes: (() => {
        const pm = programs.find((x) => x.code === p.program_code)?.minutes || 50
        const len = p.end_time ? ttMin(p.end_time) - ttMin(p.start_time) : pm
        return len > 0 && len !== pm ? len : ''
      })(),
      // 이 달 중간에 시작/끝나는 수업이면 그 날짜를 그대로 둡니다
      from: p.valid_from && p.valid_from > mStart && p.valid_from <= mEnd ? p.valid_from : '',
      // 말일에 끝나는 수업: 뒤 달 시간표가 없으면 '말일까지 그만둠'이므로 날짜를 남겨 둡니다
      // (비워 두면 다시 적용할 때 다음 달부터 계속 수업이 생깁니다)
      to:
        p.valid_to && p.valid_to >= mStart && (p.valid_to < mEnd || (p.valid_to === mEnd && !later))
          ? p.valid_to
          : '',
      removed: false,
    }))
}

// 시간표 짜기 화면의 줄 → 서버로 보내는 모양
const rowsToPayload = (rows) =>
  rows.map((r) => ({
    student_id: r.student_id,
    staff_id: r.staff_id,
    program_code: r.program_code,
    weekday: r.weekday,
    start_time: r.start_time,
    ...(r.minutes ? { minutes: Number(r.minutes) } : {}),
    ...(r.from ? { from: r.from } : {}),
    ...(r.to ? { to: r.to } : {}),
  }))

// 이 달에서 바꾼 수업을, 이미 따로 적용해 둔 뒤 달 시간표에도 이어 줍니다.
//   before / after: 이 달의 고치기 전 · 고친 뒤 줄 (뺀 줄 제외) / rows: 뒤 달의 줄
//   돌려주는 값: rows = 이어서 바꾼 뒤 달 줄, ask = 뒤 달에 따로 짜 둔 시간이 있어 물어봐야 하는 아이들
//   · 달 안에서 끝나는 줄('까지' 날짜)은 다음 달로 이어지지 않는 수업이므로 빼고 견줌
//   · 바꾸기 전 수업이 뒤 달에 그대로 있으면 → 그 수업만 새 시간으로 (뒤 달에만 있는 다른 수업은 그대로)
//   · 뒤 달이 이미 다르게 짜여 있으면 → 바꾸지 않고 ask로
function carryPlan(before, after, rows, lenDiff) {
  const cont = (list, sid) => list.filter((r) => String(r.student_id) === sid && !r.to)
  const kids = [...new Set([...before, ...after].map((r) => String(r.student_id)))]
  let out = rows
  let changed = 0
  const ask = []
  for (const sid of kids) {
    const o = cont(before, sid)
    const n = cont(after, sid)
    const oKeys = new Set(o.map(key))
    const nKeys = new Set(n.map(key))
    const gone = [...oKeys].filter((k) => !nKeys.has(k))
    const add = n.filter((r) => !oKeys.has(key(r)))
    if (!gone.length && !add.length) continue
    const mine = out.filter((r) => String(r.student_id) === sid)
    const mKeys = new Set(mine.map(key))
    // 이미 바뀐 모습과 같으면 할 일 없음
    if (add.every((r) => mKeys.has(key(r))) && !gone.some((k) => mKeys.has(k))) continue
    const fresh = (list) => list.map((r, i) => ({ ...r, uid: `c${sid}-${i}`, from: '', to: '', removed: false }))
    const same = mKeys.size === oKeys.size && [...oKeys].every((k) => mKeys.has(k))
    const clean = !mine.some((r) => r.from || r.to)
    const next = [...mine.filter((r) => !gone.includes(key(r))), ...fresh(add.filter((r) => !mKeys.has(key(r))))]
    const auto = clean && (same || (gone.length > 0 && gone.every((k) => mKeys.has(k)))) && next.reduce((a, r) => a + lenDiff(r), 0) === n.reduce((a, r) => a + lenDiff(r), 0)
    if (auto) {
      out = [...out.filter((r) => String(r.student_id) !== sid), ...next]
      changed += 1
    } else ask.push({ sid, mine, want: fresh(n) })
  }
  return { rows: out, changed, ask }
}

function PlanView({
  ym, students, staff, programs, busy, onLoadPlan, onLoadLocked, onApply,
  onLoadBackups, onRestore, onCheck, say,
  leaves = [], outside = [], onAddLeave, onRemoveLeave, onAddOutside, onRemoveOutside, onEditOutside,
  toneOf, onEditStudent, onNewStudent, onDirty,
}) {
  const [rows, setRows] = useState(null)
  const [base, setBase] = useState(null)
  const [orig, setOrig] = useState([]) // 처음 불러온 그대로 (되돌리기용)
  const [locked, setLocked] = useState(0)
  const [loading, setLoading] = useState(true)
  const [backups, setBackups] = useState(null)
  const [clash, setClash] = useState([])
  const [goneOpen, setGoneOpen] = useState(false)

  const prev = shiftYm(ym, -1)
  const [from, setFrom] = useState(ym)

  // 이 달 마지막 날 (날짜 칸을 이 달 안에서만 고르게)
  const monthEnd = useMemo(() => {
    const [yy, mm] = ym.split('-').map(Number)
    return `${ym}-${String(new Date(yy, mm, 0).getDate()).padStart(2, '0')}`
  }, [ym])

  useEffect(() => {
    let alive = true
    setLoading(true)
    // 그 달 시간표가 있으면 그걸, 없으면 지난달 것을 가져옵니다
    onLoadPlan(ym)
      .then(async (own) => {
        if (own && own.length) return [own, ym]
        const before = await onLoadPlan(prev)
        return [before, prev]
      })
      .then(async ([plan, src]) => {
        const lk = await onLoadLocked(ym)
        // 뒤 달 시간표가 이미 있는지 (없으면 '말일까지'로 끝낸 수업의 '까지' 날짜를 그대로 보여줍니다)
        const later = await loadTemplates()
          // 이 확인에 실패하면 '말일까지' 날짜가 잘못 지워질 수 있어서, 추측하지 않고 불러오기 실패로 보여 줌
          // 바로 다음 달 1일에 시작하는 시간표가 있을 때만 '뒤 달 시간표 있음'
          //   (예: 11월을 다시 열 때 1월 시간표만 있으면, '까지'를 비우면 서버가 12/31까지로 채워 12월에 수업이 다시 생기므로 날짜를 남겨 둠)
          .then((all) => {
            const mEnd = `${ym}-${String(new Date(...ym.split('-').map(Number), 0).getDate()).padStart(2, '0')}`
            const next = (all || []).map((t) => t.valid_from).filter((v) => v && v > mEnd).sort()[0]
            return next === `${shiftYm(ym, 1)}-01`
          })
        if (alive) setFrom(src)
        return [plan, lk, later]
      })
      .then(([plan, lk, later]) => {
        if (!alive) return
        const mapped = planToRows(plan, ym, later, programs)
        setRows(mapped)
        setOrig(mapped)
        setBase(new Set(mapped.map(keyFull)))
        setLocked(lk || 0)
      })
      // 못 불러오면 '불러오지 못했습니다' 안내를 띄웁니다 (빈 목록으로 두면 + 수업을 누를 때 화면이 멈춤)
      .catch(() => alive && setRows(null))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [ym])

  // 줄을 하나라도 고치면 빨간 표시를 지웁니다
  useEffect(() => {
    setClash((c) => (c.length ? [] : c))
  }, [rows])

  const monthLeaves = useMemo(
    () => leaves.filter((h) => h.d.slice(0, 7) === ym).sort((a, b) => a.d.localeCompare(b.d)),
    [leaves, ym]
  )
  const monthOutside = useMemo(
    () => outside.filter((e) => e.d.slice(0, 7) === ym).sort((a, b) => a.d.localeCompare(b.d)),
    [outside, ym]
  )

  // 선생님별로 묶어서 보여줍니다.
  //   수업 단위로 나눠서, 두 선생님께 배우는 아이는 양쪽 묶음에 모두 나오고
  //   각 묶음에는 그 선생님 수업만 보입니다.
  //   수업이 하나도 없는 아이(새로 등록 등)는 담당 선생님 묶음에 나옵니다.
  const byStaff = useMemo(() => {
    if (!rows) return []
    // 재원 아동 + 이 달 수업 줄이 남아 있는 퇴소·휴원 예정 아동 (줄이 안 보인 채 적용되지 않게)
    const kids = students.filter((s) => s.status === '재원' || rows.some((r) => r.student_id === s.id))
    const groups = staff
      .filter((x) => x.active)
      .map((x) => ({
        id: x.id,
        name: x.name,
        kids: kids
          .map((k) => {
            const mine = rows.filter((r) => r.student_id === k.id && r.staff_id === x.id)
            const hasAny = rows.some((r) => r.student_id === k.id)
            if (mine.length) return { ...k, items: mine, shared: rows.some((r) => r.student_id === k.id && r.staff_id !== x.id && !r.removed) }
            if (!hasAny && k.main_staff_id === x.id) return { ...k, items: [], shared: false }
            return null
          })
          .filter(Boolean)
          .sort((a, b) => a.name.localeCompare(b.name, 'ko')),
      }))
    const shown = new Set(groups.flatMap((g) => g.kids.map((k) => k.id)))
    // 그만둔 선생님 수업 줄 — 재직 선생님 묶음에는 안 나오므로 여기서 보여 줍니다 (안 보인 채 적용되지 않게)
    const activeIds = new Set(staff.filter((x) => x.active).map((x) => String(x.id)))
    const orphanOf = (k) => rows.filter((r) => r.student_id === k.id && !activeIds.has(String(r.staff_id)))
    const rest = kids
      .map((k) =>
        !shown.has(k.id)
          ? { ...k, items: rows.filter((r) => r.student_id === k.id), shared: false }
          : orphanOf(k).length
            ? { ...k, items: orphanOf(k), shared: true }
            : null
      )
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    if (rest.length) groups.push({ id: 'etc', name: '담당 미지정', kids: rest })
    // 그만둔(퇴소·휴원) 아동 — 되돌리거나 고칠 수 있게 맨 아래에 따로
    const gone = students
      .filter((s) => (s.status === '퇴소' || s.status === '휴원') && !rows.some((r) => r.student_id === s.id))
      .map((k) => ({ ...k, items: [], shared: false, gone: true }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
    // 수업이 아직 없는 선생님(새로 온 선생님 등)도 묶음을 보여줍니다 — 아래에서 아이를 골라 수업을 넣을 수 있게
    const out = groups.filter((g) => g.kids.length || g.id !== 'etc')
    if (gone.length) out.push({ id: 'gone', name: '그만둔 아동', kids: gone, gone: true })
    return out
  }, [rows, students, staff])

  const stat = useMemo(() => {
    if (!rows || !base) return { changed: 0, live: 0 }
    const live = rows.filter((r) => !r.removed)
    const changed =
      live.filter((r) => !base.has(keyFull(r))).length + rows.filter((r) => r.removed).length
    return { changed, live: live.length }
  }, [rows, base])
  // 적용하지 않은 바뀐 곳 수를 App에 알려 둡니다 (퇴소 처리 등으로 화면을 다시 불러오기 전에 확인하려고)
  useEffect(() => {
    onDirty && onDirty(stat.changed)
  }, [stat.changed])
  useEffect(() => () => onDirty && onDirty(0), [])

  const set = (uid, patch) =>
    setRows((rs) => rs.map((r) => (r.uid === uid ? { ...r, ...patch } : r)))

  const addRow = (sid, staffId) =>
    setRows((rs) => [
      ...rs,
      {
        uid: 'n' + Date.now() + Math.random(),
        student_id: sid,
        staff_id:
          staffId ||
          (() => {
            const main = students.find((s) => s.id === sid)?.main_staff_id
            return staff.some((x) => x.active && String(x.id) === String(main)) ? main : staff.find((x) => x.active)?.id
          })(),
        program_code: programs[0]?.code,
        weekday: 1,
        start_time: '16:00',
        from: '',           // 비우면 1일부터
        isNewRow: true,
        removed: false,
      },
    ])

  // 겹치는 줄인지 (선생님·요일·시간이 검사 결과와 같으면)
  const clashKeys = useMemo(() => {
    const set = new Set()
    clash.forEach((c) => {
      const sf = staff.find((x) => x.name === c.staff_name)?.id
      set.add(`${sf}|${c.weekday}|${c.a_start.slice(0, 5)}`)
      set.add(`${sf}|${c.weekday}|${c.b_start.slice(0, 5)}`)
    })
    return set
  }, [clash, staff])

  const isClash = (r) => clashKeys.has(`${r.staff_id}|${r.weekday}|${r.start_time}`)

  const progMin = (r) => programs.find((p) => p.code === r.program_code)?.minutes || 50
  const lenOf = (r) => Number(r.minutes) || progMin(r)
  // 길이 규칙: 한 아이의 일주일 수업 시간 합은 그대로 — 어떤 날을 줄인 만큼만 다른 날을 늘릴 수 있음
  //   (예: 50분 · 50분 → 월 40분으로 줄이면 그때 수요일에 60분이 생김)
  //   spare > 0 : 줄였는데 아직 다른 날에 안 붙인 분 / spare < 0 : 더 늘어난 분
  //   달 중간에 시작/끝나는 줄(날짜가 있는 줄)은 주마다 합이 달라지므로 길이 조정에서 뺌
  const dated = (x) => !!(x.from || x.to)
  // 줄인 분 · 붙인 분 합계는 '같은 아이 · 같은 선생님' 수업 안에서만 맞춤 (다른 선생님 수업으로 시간을 옮기지 않음)
  const spareOf = (sid, tid) =>
    (rows || [])
      .filter((x) => x.student_id === sid && (tid == null || String(x.staff_id) === String(tid)) && !x.removed && !dated(x))
      .reduce((a, x) => a + progMin(x) - lenOf(x), 0)
  // 줄이기: 기본 길이에서 20분까지 (5분 단위로 직접 입력) — 이 안에서는 회기 수(50분 = 1회기)가 그대로
  // 붙이기: 다른 날 줄인 만큼 계산해서 '+○분 붙이기' 버튼 하나로 (기본 길이 + 20분까지)
  const addOf = (r) => (dated(r) ? 0 : Math.min(Math.max(0, spareOf(r.student_id, r.staff_id)), progMin(r) + 20 - lenOf(r)))
  const endOf = (r) => {
    if (!r.start_time) return ''
    const mins = Number(r.minutes) || progMin(r)
    const [h, m] = r.start_time.split(':').map(Number)
    const t = h * 60 + m + mins
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
  }

  // [적용]을 눌렀을 때: 무엇이 바뀌는지 보여 주고, 이미 따로 적용해 둔 뒤 달에도 바뀐 수업을 이어 줍니다
  const applying = useRef(false)
  const confirmApply = async (live, payload) => {
    if (applying.current) return
    applying.current = true
    try {
      const mName = (m) => `${m.slice(0, 4)}년 ${Number(m.slice(5))}월`
      const kid = (sid) => students.find((x) => String(x.id) === String(sid))?.name || '아동'
      const tName = (tid) => staff.find((x) => String(x.id) === String(tid))?.name || ''
      const when = (r) => `${PLAN_DOW[r.weekday]} ${clock(r.start_time)}~${clock(endOf(r))}`
      const dates = (r) => `${r.from ? ` ${Number(r.from.slice(5, 7))}/${Number(r.from.slice(8))}부터` : ''}${r.to ? ` ${Number(r.to.slice(5, 7))}/${Number(r.to.slice(8))}까지` : ''}`
      // 바뀐 수업 목록
      const lines = rows
        .map((r) => {
          const o = orig.find((x) => x.uid === r.uid)
          if (r.removed) return o ? `${kid(o.student_id)} ${when(o)} 빼기` : null
          if (!o) return `${kid(r.student_id)} ${when(r)}${dates(r)} 새로 넣기`
          if (keyFull(o) === keyFull(r)) return null
          const t = String(o.staff_id) !== String(r.staff_id) ? ` (${tName(o.staff_id)} → ${tName(r.staff_id)})` : ''
          const p = o.program_code !== r.program_code ? ` (${programs.find((x) => x.code === r.program_code)?.label || r.program_code})` : ''
          return `${kid(r.student_id)} ${when(o)} → ${when(r)}${dates(r)}${t}${p}`
        })
        .filter(Boolean)

      // 이 달보다 뒤에 이미 따로 적용해 둔 달 (지난달을 고칠 때는 지금 쓰는 시간표를 건드리지 않게 이어 가지 않음)
      const thisYm = ymOf(new Date())
      const all = await loadTemplates()
      const starts = [...new Set((all || []).map((t) => t.valid_from).filter(Boolean))].sort()
      const laterYms = [...new Set(starts.map((d) => d.slice(0, 7)))].filter((m) => m > ym)
      const canCarry = ym >= thisYm
      const plans = []
      if (canCarry && lines.length) {
        const before = orig
        for (const m of laterYms) {
          const plan = await onLoadPlan(m)
          const mRows = planToRows(plan, m, starts.includes(`${shiftYm(m, 1)}-01`), programs)
          plans.push({ ym: m, base: mRows, ...carryPlan(before, live, mRows, (r) => lenOf(r) - progMin(r)) })
        }
      }

      const show = lines.slice(0, 8)
      const ok = await askChoice({
        title: `${mName(ym)} 시간표를 적용할까요?`,
        body: [
          lines.length ? `· 바뀐 수업 ${lines.length}개` : `· 바뀐 곳 없음 (수업 ${live.length}개)`,
          ...show.map((t) => `   ${t}`),
          ...(lines.length > show.length ? [`   그 밖에 ${lines.length - show.length}개`] : []),
          ...(locked > 0 ? [`· 이미 진행한 ${locked}건은 그대로 둡니다`] : []),
          canCarry || !laterYms.length
            ? `· ${Number(shiftYm(ym, 1).slice(5))}월부터도 이 시간표로 이어집니다`
            : `· ${Number(laterYms[0].slice(5))}월부터 짜 둔 시간표는 그대로 둡니다`,
          `· ${mName(prev)}까지는 바뀌지 않습니다`,
        ].join('\n'),
        buttons: [{ label: '적용', value: 'ok', primary: true }],
      })
      if (ok !== 'ok') return

      const carry = []
      for (const pl of plans) {
        let mRows = pl.rows
        let n = pl.changed
        const mm = Number(pl.ym.slice(5))
        // 뒤 달에 따로 짜 둔 시간이 있는 아이만 한 번 더 묻습니다
        for (const q of pl.ask) {
          const list = (rs) => (rs.length ? rs.map((r) => `${when(r)}${dates(r)}`).join(', ') : '수업 없음')
          const pick = await askChoice({
            title: `${kid(q.sid)} — ${mm}월에 따로 짜 둔 시간이 있습니다`,
            body: `· ${mm}월에 짜 둔 시간: ${list(q.mine)}\n· 이번에 바꾼 시간: ${list(q.want)}`,
            buttons: [
              { label: `${mm}월 그대로 두기`, value: 'keep' },
              { label: `${mm}월도 바꾸기`, value: 'change', primary: true },
            ],
          })
          if (!pick) return say('적용하지 않았습니다')
          if (pick === 'change') {
            mRows = [...mRows.filter((r) => String(r.student_id) !== q.sid), ...q.want]
            n += 1
          }
        }
        if (!n) continue
        const body = rowsToPayload(mRows)
        const bad = (await onCheck(body)) || []
        if (bad.length) {
          const c = bad[0]
          const pick = await askChoice({
            title: `${mm}월은 시간이 겹칩니다`,
            body: `· ${c.staff_name} ${PLAN_DOW[c.weekday]}요일 — ${c.a_student} ${clock(c.a_start)}~${clock(c.a_end)} · ${c.b_student} ${clock(c.b_start)}~${clock(c.b_end)}${bad.length > 1 ? `\n· 그 밖에 ${bad.length - 1}군데` : ''}\n${mm}월은 그대로 두고 적용할까요?`,
            buttons: [{ label: `${mm}월은 그대로 두고 적용`, value: 'skip', primary: true }],
          })
          if (pick !== 'skip') return say('적용하지 않았습니다')
          continue
        }
        carry.push({ ym: pl.ym, rows: body })
      }
      await onApply(payload, carry)
    } catch (e) {
      say(koError(e?.message || String(e)), 'err')
    } finally {
      applying.current = false
    }
  }

  if (loading) return <Loading />
  if (!rows) return <Empty>시간표를 불러오지 못했습니다.</Empty>

  return (
    <div>
      <Card style={{ padding: '13px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{ym.replace('-', '년 ')}월 시간표 짜기</div>
          <div style={{ fontSize: 12, color: C.sub }}>
            {from === ym ? '지금 시간표' : `${prev.replace('-', '년 ')}월에서 가져옴`} · 수업{' '}
            {stat.live}개
            {stat.changed > 0 && (
              <b style={{ color: C.pkd, marginLeft: 6 }}>바뀐 곳 {stat.changed}</b>
            )}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 7 }}>
            <Btn
              disabled={busy}
              onClick={async () => {
                if (backups) return setBackups(null)
                try {
                  setBackups(await onLoadBackups())
                } catch {
                  setBackups([])
                }
              }}
            >
              지난 기록
            </Btn>
            <Btn
              disabled={busy || stat.changed === 0}
              onClick={() => {
                // 처음 불러온 그대로 돌려놓습니다 (시간·선생님을 고친 줄도 원래 값으로)
                setRows(orig.map((r) => ({ ...r })))
                say('되돌렸습니다')
              }}
            >
              되돌리기
            </Btn>
            <Btn
              variant="primary"
              disabled={busy}
              onClick={async () => {
                const live = rows.filter((r) => !r.removed)
                if (!live.length) return say('수업이 하나도 없습니다', 'err')
                // 시작 시각을 지운 줄이 있으면 적용하지 않음
                if (live.some((r) => !r.start_time)) return say('시작 시각이 비어 있는 수업이 있습니다. 시각을 넣어 주세요', 'err')
                if (live.some((r) => r.from && r.to && r.to < r.from)) return say('시작 날짜가 끝 날짜보다 늦은 수업이 있습니다. 날짜를 고쳐 주세요', 'err')
                {
                  // 날짜(부터/까지)가 있는 줄은 길이 조정을 쓰지 않음 — 주마다 합이 달라져서
                  const dl = live.find((r) => dated(r) && r.minutes)
                  if (dl) {
                    const nm = students.find((x) => x.id === dl.student_id)?.name || '아동'
                    return say(`${nm} — 날짜(부터/까지)가 있는 줄은 길이를 바꿀 수 없어요. 그 줄 길이를 ${progMin(dl)}분으로 돌려 주세요`, 'err')
                  }
                  const pairs = [...new Map(live.map((r) => [`${r.student_id}|${r.staff_id}`, [r.student_id, r.staff_id]])).values()]
                  const off = pairs.filter(([sid, tid]) => spareOf(sid, tid) !== 0)
                  if (off.length) {
                    const nm = (sid) => students.find((x) => x.id === sid)?.name || '아동'
                    const tn = (tid) => staff.find((x) => String(x.id) === String(tid))?.name || ''
                    return say(
                      off
                        .map(([sid, tid]) => {
                          const v = spareOf(sid, tid)
                          return `${nm(sid)}(${tn(tid)}) ${v > 0 ? `${v}분 남음` : `${-v}분 넘침`}`
                        })
                        .join(' · ') + ' — 줄인 만큼 같은 선생님의 다른 날 수업 길이에 붙여 주세요',
                      'err'
                    )
                  }
                }
                const payload = rowsToPayload(live)
                // 적용 전에 겹치는 곳을 미리 찾아 화면에 표시합니다
                let bad = []
                try {
                  bad = (await onCheck(payload)) || []
                } catch {
                  bad = []
                }
                setClash(bad)
                if (bad.length) {
                  say(`시간이 겹치는 곳이 ${bad.length}군데 있습니다. 빨간 줄을 고쳐 주세요`, 'err') // ★ [4차 검토] 띄어쓰기
                  return
                }
                await confirmApply(live, payload)
              }}
            >
              {ym.replace('-', '년 ')}월에 적용
            </Btn>
          </div>
        </div>
        <div style={{ fontSize: 12, color: C.sub, marginTop: 8, lineHeight: 1.65 }}>
          {from === ym
            ? `${ym.replace('-', '년 ')}월 시간표입니다. 바뀐 곳만 고치고 `
            : `${prev.replace('-', '년 ')}월 시간표를 그대로 가져왔습니다. 바뀐 곳만 고치고 `}
          <b>적용</b>을 누르세요.
          {locked > 0 && (
            <>
              {' '}
              이 달에 이미 진행한 수업 <b>{locked}건</b>은 그대로 남습니다.
            </>
          )}
          <br />
          <b>{prev.replace('-', '년 ')}월 이전 기록은 절대 바뀌지 않습니다.</b>
          <br />
          {/* ★ [4차 시간표 3] 이 화면 버튼 이름에 맞춤 */}달 중간에 들어온 아동은 아이 이름 아래 <b>[+ 수업]</b>으로 넣고, 그 줄의 <b>'시작'</b> 날짜를 정해 주세요. (새 아이면 먼저 <b>[+ 새 아동]</b>)
        </div>
      </Card>

      {clash.length > 0 && (
        <Card style={{ padding: '13px 16px', marginBottom: 14, border: `1px solid ${C.danger}`, background: '#FDECEF' }}>
          <div style={{ fontSize: 14.5, fontWeight: 700, color: C.danger, marginBottom: 6 }}>
            시간이 겹치는 곳 {clash.length}군데
          </div>
          {clash.map((c, i) => (
            <div key={i} style={{ fontSize: 12.5, color: '#8A3550', lineHeight: 1.75 }}>
              {c.staff_name} {PLAN_DOW[c.weekday]}요일 —{' '}
              <b>
                {c.a_student} {clock(c.a_start)}~{clock(c.a_end)}
              </b>{' '}
              와{' '}
              <b>
                {c.b_student} {clock(c.b_start)}~{clock(c.b_end)}
              </b>
            </div>
          ))}
          <div style={{ fontSize: 12, color: '#8A3550', marginTop: 7, lineHeight: 1.6 }}>
            아래 빨간 줄의 시간이나 선생님을 바꾸고 다시 적용하세요. 고친 내용은 그대로 남아 있습니다.
          </div>
        </Card>
      )}

      {backups && (
        <Card style={{ overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: `1px solid ${C.line2}` }}>
            <div style={{ fontSize: 14.5, fontWeight: 700 }}>시간표 되돌리기</div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 3, lineHeight: 1.6 }}>
              시간표를 적용할 때마다 직전 상태가 저장됩니다. 잘못 적용했으면 그 시점으로 되돌리세요.
              출결을 찍은 회차는 그대로 남습니다.
            </div>
          </div>
          {backups.length === 0 ? (
            <Empty>아직 저장된 기록이 없습니다.</Empty>
          ) : (
            backups.map((b) => (
              <div
                key={b.id}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 16px', borderBottom: `1px solid ${C.line2}`, flexWrap: 'wrap' }}
              >
                <div style={{ fontSize: 12.5, color: C.sub, minWidth: 128 }}>
                  {new Date(b.created_at).toLocaleString('ko-KR', {
                    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
                  })}
                </div>
                <div style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>{b.note}</div>
                <div style={{ fontSize: 12, color: C.mut }}>수업 {b.rows}개</div>
                <Btn
                  disabled={busy}
                  onClick={() => {
                    if (confirm(`${b.note} 시점으로 되돌릴까요?\n\n지금 시간표는 따로 저장되니 다시 되돌릴 수 있습니다.`))
                      onRestore(b.id)
                  }}
                  style={{ padding: '5px 12px', fontSize: 12.5 }}
                >
                  이 시점으로
                </Btn>
              </div>
            ))
          )}
        </Card>
      )}

      <MonthOnlyCard
        ym={ym}
        leaves={monthLeaves}
        outside={monthOutside}
        staff={staff}
        busy={busy}
        onAddLeave={onAddLeave}
        onRemoveLeave={onRemoveLeave}
        onAddOutside={onAddOutside}
        onRemoveOutside={onRemoveOutside}
        onEditOutside={onEditOutside}
      />

      <div style={{ fontSize: 14, fontWeight: 700, margin: '4px 0 8px' }}>
        매주 반복되는 수업{' '}
        <span style={{ fontSize: 12, fontWeight: 400, color: C.sub, marginLeft: 7 }}>
          {/* ★ [4차 시간표 9] 적용 버튼은 위에 하나 */}고친 뒤 위의 [{ym.replace('-', '년 ')}월에 적용]을 누르세요
        </span>
      </div>

      <Card style={{ overflow: 'hidden' }}>
        {byStaff.filter((g) => !g.gone).map((g) => (
          <div key={g.id}>
            <div
              style={{
                padding: '8px 14px',
                background: g.id === 'etc' || g.id === 'gone' ? '#F4F5F6' : toneOf(g.name).bg,
                color: g.id === 'etc' || g.id === 'gone' ? C.sub : toneOf(g.name).fg,
                fontSize: 13, fontWeight: 700,
                borderTop: `1px solid ${C.line2}`,
                borderBottom: `1px solid ${C.line2}`,
                display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap',
              }}
            >
              <span>{g.name}</span>
              <span style={{ fontWeight: 400, opacity: 0.8 }}>{g.kids.length}명</span>
              {g.gone && (
                <span style={{ fontWeight: 400, marginLeft: 1, fontSize: 11.5 }}>
                  다시 다니면 <b>수정</b>에서 상태를 재원으로 바꾼 뒤 수업을 넣어 주세요{/* ★ [4차 시간표 36] */}
                </span>
              )}
              {onNewStudent && !g.gone && (
                <button
                  onClick={() => onNewStudent(g.id === 'etc' ? null : g.id)}
                  title={g.id === 'etc' ? '새 아동 등록' : `${g.name} 선생님 담당으로 새 아동 등록`}
                  style={{
                    marginLeft: 'auto', border: `1px solid ${C.line}`, background: '#fff', borderRadius: 6,
                    padding: '3px 9px', cursor: 'pointer', fontSize: 12, fontWeight: 700, color: C.ink,
                  }}
                >
                  + 새 아동
                </button>
              )}
            </div>
            {g.kids.map((s, si) => (
          <div
            key={s.id}
            style={{
              padding: '10px 14px',
              borderBottom: si === g.kids.length - 1 ? 'none' : `1px solid ${C.line2}`,
              display: 'flex',
              gap: 10,
              alignItems: 'flex-start',
            }}
          >
            <div style={{ width: 100, paddingTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 14, fontWeight: 700 }}>
                {s.name}
                {/* 원장님 묶음에서만: 원장님 수업을 재원 가격으로 받는 아이 (다른 선생님 아이였다가 원장님 아이가 돼도 그대로 보임) */}
                {s.legacy_price && staff.find((x) => String(x.id) === String(g.id))?.role === 'admin' && (
                  <span style={{ marginLeft: 5, fontSize: 11, fontWeight: 600, color: '#254B8C' }}>기존가{/* ★ [4차 시간표 26] */}</span>
                )}
              </div>
              {(s.gone || (s.status && s.status !== '재원')) && <Pill tone="gray">{s.status}</Pill>}
              {!s.gone && [...new Set((rows || []).filter((x) => x.student_id === s.id && !x.removed).map((x) => String(x.staff_id)))]
                .filter((tid) => spareOf(s.id, tid) !== 0)
                .map((tid) => {
                  const v = spareOf(s.id, tid)
                  const tn = staff.find((x) => String(x.id) === tid)?.name || ''
                  return (
                    <div key={tid} style={{ fontSize: 11, fontWeight: 700, color: C.danger }} title="줄인 만큼 같은 선생님의 다른 날 수업에 붙여야 적용할 수 있어요">
                      {v > 0 ? `${tn} ${v}분 남음 — 다른 날에 붙이기` : `${tn} ${-v}분 넘침`}
                    </div>
                  )
                })}
              {s.shared && (
                <div style={{ fontSize: 10.5, color: C.sub }} title="다른 선생님 수업도 있는 아동입니다">
                  다른 선생님도
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {!s.gone && (
                  <button
                    onClick={() => addRow(s.id, g.id === 'etc' ? null : g.id)}
                    title="이 아동 수업을 한 줄 더 넣습니다"
                    style={{
                      border: `1px solid ${C.line}`, background: '#fff', borderRadius: 6, padding: '1px 6px',
                      cursor: 'pointer', fontSize: 11.5, fontWeight: 700, color: C.pkd,
                    }}
                  >
                    + 수업
                  </button>
                )}
                {onEditStudent && (
                  <button
                    onClick={() => onEditStudent(s)}
                    style={{
                      border: 'none', background: 'none', padding: 0, cursor: 'pointer',
                      fontSize: 11.5, color: C.sub, textAlign: 'left', textDecoration: 'underline',
                    }}
                  >
                    수정
                  </button>
                )}
              </div>
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
              {s.items.map((r) => {
                const isNew = !base.has(keyFull(r)) && !r.removed
                const bad = !r.removed && isClash(r)
                return (
                  <div
                    key={r.uid}
                    style={{
                      display: 'flex',
                      gap: 5,
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      opacity: r.removed ? 0.42 : 1,
                      background: bad ? '#FDECEF' : 'transparent',
                      border: bad ? `1px solid ${C.danger}` : '1px solid transparent',
                      borderRadius: 8,
                      padding: bad ? '5px 7px' : '0',
                      margin: bad ? '-1px 0' : 0,
                    }}
                  >
                    <select
                      value={r.weekday}
                      disabled={r.removed}
                      onChange={(e) => set(r.uid, { weekday: Number(e.target.value) })}
                      style={{ ...planSel, width: 56 }}
                    >
                      {[1, 2, 3, 4, 5, 6].map((d) => (
                        <option key={d} value={d}>
                          {PLAN_DOW[d]}
                        </option>
                      ))}
                    </select>
                    <input
                      type="time"
                      step={300}
                      value={r.start_time}
                      disabled={r.removed}
                      onChange={(e) => set(r.uid, { start_time: e.target.value })}
                      style={{ ...planSel, width: 132 }}
                    />
                    <span style={{ fontSize: 11.5, color: C.mut, minWidth: 38 }}>~{clock(endOf(r))}</span>
                    {/* 길이: 보통은 숨김(수업 종류 길이 그대로). '길이'를 누른 줄은 줄인 분을 직접 입력(5분 단위),
                        같은 아이 다른 날에는 줄인 만큼 계산된 '+○분 붙이기'만 나옴 (예: 목 45분 → 화 +5분 = 55분) */}
                    {!r.removed && (r.showLen || lenOf(r) < progMin(r)) && lenOf(r) <= progMin(r) && (!dated(r) || r.minutes) && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <input
                          type="number"
                          step={5}
                          min={progMin(r) - 20}
                          max={progMin(r)}
                          value={r.lenTyped ?? lenOf(r)}
                          title="이 요일만 수업을 짧게 할 때 (5분 단위 · 최대 20분까지 줄일 수 있어요)"
                          onChange={(e) => {
                            const t = e.target.value
                            const n = Number(t)
                            // 고치는 동안엔 입력한 그대로 보여 주고, 범위 안 숫자일 때만 길이에 반영
                            if (t !== '' && n % 5 === 0 && n >= progMin(r) - 20 && n <= progMin(r)) set(r.uid, { lenTyped: t, minutes: n === progMin(r) ? '' : n })
                            else set(r.uid, { lenTyped: t })
                          }}
                          onBlur={() => set(r.uid, { lenTyped: undefined })}
                          style={{ ...planSel, width: 62, color: lenOf(r) < progMin(r) ? C.pkd : undefined, fontWeight: lenOf(r) < progMin(r) ? 700 : undefined }}
                        />
                        <span style={{ fontSize: 11.5, color: C.sub }}>분</span>
                      </span>
                    )}
                    {!r.removed && lenOf(r) > progMin(r) && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, fontWeight: 700, color: C.pkd }}>
                        {lenOf(r)}분 (+{lenOf(r) - progMin(r)})
                        <button
                          onClick={() => set(r.uid, { minutes: '' })}
                          title="붙인 분을 빼고 기본 길이로"
                          style={{ border: 'none', background: 'none', color: C.sub, fontSize: 11, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
                        >
                          빼기
                        </button>
                      </span>
                    )}
                    {!r.removed && lenOf(r) >= progMin(r) && addOf(r) > 0 && (
                      // 남은 분을 이 날에 붙이기 — 5분씩 나눠 붙일 수 있게 (예: 10분 남으면 [+5] [+10] → 두 날에 5분씩도 가능)
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        {addOf(r) > 5 && <span style={{ fontSize: 11.5, color: C.pkd, fontWeight: 700 }}>붙이기</span>}
                        {Array.from({ length: Math.floor(addOf(r) / 5) }, (_, i) => (i + 1) * 5).map((m) => (
                          <button
                            key={m}
                            onClick={() => set(r.uid, { minutes: lenOf(r) + m, showLen: false })}
                            title={`다른 날 줄인 분 중 ${m}분을 이 날에 붙입니다`}
                            style={{ border: `1px solid ${C.pkd}`, background: '#FFF5F7', color: C.pkd, borderRadius: 6, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', padding: '3px 6px' }}
                          >
                            {addOf(r) > 5 ? `+${m}` : `+${m}분 붙이기`}
                          </button>
                        ))}
                      </span>
                    )}
                    <select
                      value={r.program_code}
                      disabled={r.removed}
                      onChange={(e) => set(r.uid, { program_code: e.target.value, minutes: '' })}
                      style={{ ...planSel, width: 126 }}
                    >
                      {programs.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                    <select
                      value={r.staff_id}
                      disabled={r.removed}
                      onChange={(e) => set(r.uid, { staff_id: e.target.value })}
                      style={{ ...planSel, width: 84 }}
                    >
                      {staff
                        .filter((x) => x.active || String(x.id) === String(r.staff_id))
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}{x.active ? '' : ' (퇴사)'}
                          </option>
                        ))}
                    </select>
                    {!r.minutes && !r.showLen && !r.removed && !dated(r) && addOf(r) === 0 && (
                      <button
                        onClick={() => set(r.uid, { showLen: true })}
                        title="앞뒤 사정으로 이 요일만 수업을 짧게 하고 다른 날에 붙일 때"
                        style={{ border: 'none', background: 'none', color: C.sub, fontSize: 11.5, cursor: 'pointer', textDecoration: 'underline', padding: '0 2px' }}
                      >
                        길이
                      </button>
                    )}
                    {!r.isNewRow && !r.from && !r.to && !r.showDates && !r.removed && (
                      <button
                        onClick={() => set(r.uid, { showDates: true })}
                        title="달 중간에 시작하거나 끝나는 수업이면 날짜를 넣으세요"
                        style={{ border: 'none', background: 'none', color: C.sub, fontSize: 11.5, cursor: 'pointer', textDecoration: 'underline', padding: '0 2px' }}
                      >
                        날짜
                      </button>
                    )}
                    {(r.isNewRow || r.from || r.showDates) && !r.removed && (
                      <label
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: C.sub }}
                        title="비우면 이 달 1일부터 시작합니다"
                      >
                        <span>시작</span>
                        <input
                          type="date"
                          value={r.from || ''}
                          min={ym + '-01'}
                          max={r.to || monthEnd}
                          onChange={(e) => set(r.uid, { from: e.target.value })}
                          style={{ ...planSel, width: 132, padding: '5px 7px' }}
                        />
                      </label>
                    )}
                    {(r.to || r.showDates) && !r.removed && (
                      <label
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: C.sub }}
                        title="이 날까지만 수업합니다"
                      >
                        <span>까지</span>
                        <input
                          type="date"
                          value={r.to || ''}
                          min={r.from || ym + '-01'}
                          max={monthEnd}
                          onChange={(e) => set(r.uid, { to: e.target.value })}
                          style={{ ...planSel, width: 132, padding: '5px 7px' }}
                        />
                      </label>
                    )}
                    {r.removed ? (
                      <>
                        <Pill tone="pink">뺌</Pill>
                        <Btn
                          onClick={() => set(r.uid, { removed: false })}
                          style={{ padding: '4px 10px', fontSize: 12 }}
                        >
                          되살리기
                        </Btn>
                      </>
                    ) : (
                      <>
                        {isNew && <Pill tone="amber">바뀜</Pill>}
                        <Btn
                          onClick={() => set(r.uid, { removed: true })}
                          style={{ padding: '4px 9px', fontSize: 12, color: C.danger }}
                        >
                          ×
                        </Btn>
                      </>
                    )}
                  </div>
                )
              })}
              {!s.gone && s.items.length === 0 && (
                <div style={{ fontSize: 12, color: C.mut, paddingTop: 7 }}>수업이 없습니다 · 왼쪽 + 수업을 눌러 넣으세요</div>
              )}
            </div>
          </div>
            ))}
            {g.id !== 'etc' && !g.gone && g.kids.length === 0 && (
              <PlanAddKid
                group={g}
                students={students.filter((k) => k.status === '재원')}
                onAdd={(sid) => addRow(sid, g.id)}
              />
            )}
          </div>
        ))}
      </Card>

      {/* 그만둔 아동(퇴소·휴원) — 평소에는 접어 두고, 필요할 때만 펼쳐서 수정 */}
      {(() => {
        const gone = byStaff.find((g) => g.gone)
        if (!gone) return null
        return (
          <div style={{ marginTop: 14 }}>
            <button
              onClick={() => setGoneOpen(!goneOpen)}
              style={{ border: 'none', background: 'none', cursor: 'pointer', padding: '4px 2px', fontSize: 13, color: C.sub, fontWeight: 600 }}
            >
              {goneOpen ? '▾' : '▸'} 그만둔 아동 {gone.kids.length}명
            </button>
            {goneOpen && (
              <Card style={{ marginTop: 6, padding: '10px 14px' }}>
                <div style={{ fontSize: 11.5, color: C.sub, marginBottom: 8 }}>
                  다시 다니면 <b>수정</b>에서 상태를 재원으로 바꾸세요. 그러면 담당 선생님 묶음으로 돌아갑니다.
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
                  {gone.kids.map((k) => (
                    <span key={k.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                      <b>{k.name}</b>
                      <Pill tone="gray">{k.status}</Pill>
                      {onEditStudent && (
                        <button
                          onClick={() => onEditStudent(k)}
                          style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontSize: 11.5, color: C.sub, textDecoration: 'underline' }}
                        >
                          수정
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </Card>
            )}
          </div>
        )
      })()}
    </div>
  )
}

// 선생님 묶음 맨 아래: 다른 아이를 골라 이 선생님 수업으로 넣기
function PlanAddKid({ group, students, onAdd }) {
  const [sid, setSid] = useState('')
  const mine = new Set(group.kids.map((k) => k.id))
  const list = students.filter((k) => !mine.has(k.id)).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  return (
    <div style={{ padding: '9px 14px', display: 'flex', gap: 7, alignItems: 'center', flexWrap: 'wrap', borderTop: group.kids.length ? `1px solid ${C.line2}` : 'none' }}>
      {group.kids.length === 0 && (
        <span style={{ fontSize: 12.5, color: C.sub }}>아직 맡은 수업이 없습니다.</span>
      )}
      <select value={sid} onChange={(e) => setSid(e.target.value)} style={{ ...planSel, width: 140 }}>
        <option value="">아동 고르기</option>
        {list.map((k) => (
          <option key={k.id} value={k.id}>{k.name}</option>
        ))}
      </select>
      <Btn
        disabled={!sid}
        onClick={() => {
          onAdd(sid)
          setSid('')
        }}
        style={{ padding: '4px 10px', fontSize: 12 }}
      >
        + {group.name} 선생님 수업 추가
      </Btn>
    </div>
  )
}

const planSel = {
  fontSize: 13,
  padding: '6px 8px',
  border: '1px solid #DEE0E3',
  borderRadius: 7,
  background: '#fff',
}


/* ═════════════════ HomeView.jsx ═════════════════ */

/* 동그란 진행 표시 */
function Dot({ state }) {
  if (state === 'done')
    return (
      <span
        style={{
          width: 18, height: 18, borderRadius: 99, flex: 'none',
          background: C.ok, position: 'relative', display: 'inline-block',
        }}
      >
        <span
          style={{
            position: 'absolute', left: 6, top: 3, width: 4, height: 8,
            border: 'solid #fff', borderWidth: '0 2px 2px 0', transform: 'rotate(45deg)',
          }}
        />
      </span>
    )
  return (
    <span
      style={{
        width: 18, height: 18, borderRadius: 99, flex: 'none', background: '#fff',
        border: `2px solid ${state === 'now' ? C.pk : C.line}`,
        boxShadow: state === 'now' ? `inset 0 0 0 3px ${C.pk}` : 'none',
        display: 'inline-block',
      }}
    />
  )
}

function TaskRow({ state, title, desc, action, onGo, first }) {
  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', gap: 11, padding: '13px 15px',
        borderBottom: `1px solid ${C.line2}`,
        background: state === 'now' ? C.pkl : 'transparent',
      }}
    >
      <Dot state={state} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 700 }}>{title}</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 2, lineHeight: 1.5 }}>{desc}</div>
      </div>
      <Btn variant={state === 'now' ? 'primary' : 'default'} onClick={onGo} style={{ padding: '6px 13px', fontSize: 12.5 }}>
        {action || (state === 'now' ? '지금 하기' : '열기')}
      </Btn>
    </div>
  )
}

function HomeView({ ym, onPrevYm, onNextYm, onLoad, onGo, busy }) {
  const [h, setH] = useState(null)
  const [hp, setHp] = useState(null) // 지난달 요약 (월초 마감 · 급여용)
  const [loading, setLoading] = useState(true)
  const [showLater, setShowLater] = useState(false)

  // 오늘 날짜로 지금 할 일과 나중 할 일을 나눕니다
  const today = new Date()
  const isThisMonth = ym === `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  const day = today.getDate()
  // 이번 달 1~10일에는 마감 · 급여를 지난달 기준으로 (월초에 처리하는 것은 지난달 마감)
  const early = isThisMonth && day <= 10
  const prevYm = shiftYm(ym, -1)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([onLoad(ym), early ? onLoad(prevYm).catch(() => null) : Promise.resolve(null)])
      .then(([r, rp]) => {
        if (!alive) return
        setH(r)
        setHp(rp)
      })
      .catch(() => alive && setH(null))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [ym, early])

  const nextYm = shiftYm(ym, 1)
  const nextLabel = `${Number(nextYm.slice(5))}월`
  const thisLabel = `${Number(ym.slice(5))}월`
  // 마감 · 급여 항목이 보는 달 (월초면 지난달, 지난달 요약을 못 불러오면 이번 달 그대로)
  const closeH = early && hp ? hp : h
  const closeYmH = early && hp ? prevYm : ym
  const closeLabel = `${Number(closeYmH.slice(5))}월`

  const tasks = useMemo(() => {
    if (!h) return { now: [], later: [] }
    const madePlan = (h.next_sessions || 0) > 0
    const allReceipts = (h.next_students || 0) > 0 && h.next_receipts >= h.next_students
    const closingDone = (closeH.closing_total || 0) > 0 && closeH.closing_done >= closeH.closing_total
    const paidAll = (h.unpaid_students || 0) === 0

    const plan = {
      key: 'plan',
      state: madePlan ? 'done' : 'todo',
      title: `다음 달(${nextLabel}) 시간표`,
      desc: madePlan
        ? `수업 ${h.next_templates}개 · 이번 달 시간표가 그대로 이어집니다. 바뀐 곳만 고치고 적용하세요`
        : '아직 수업이 없습니다 · 시간표 짜기에서 수업을 넣어 주세요',
      go: 'plan',
    }
    const receipt = {
      key: 'receipt',
      state: allReceipts ? 'done' : 'todo',
      title: `다음 달(${nextLabel}) 영수증 발행`,
      desc: h.next_students
        ? `${h.next_students}명 · ${h.next_receipts} / ${h.next_students}장 발행`
        : '다음 달 시간표에 수업이 없습니다',
      go: 'billing-next',
    }
    const makeup = {
      key: 'makeup',
      state: (h.unmade_up || 0) === 0 ? 'done' : 'todo',
      title: '보강 잡기',
      desc:
        (h.unmade_up || 0) === 0
          ? '보강할 수업이 없습니다'
          : `미보강 ${h.unmade_up}건 · 가장 오래된 건 ${h.unmade_oldest}일 지났습니다`,
      go: 'makeup',
    }
    const closing = {
      key: 'closing',
      state: closingDone ? 'done' : 'todo',
      title: `${closeLabel} 마감 · 급여`,
      desc: closeH.closing_total
        ? `선생님 ${closeH.closing_total}명 중 ${closeH.closing_done}명 마감함 (돈 › 급여에서)` // ★ [4차 시간표 1] 메뉴 이름 '정산' → '돈'
        : '돈 › 급여에서 선생님별로 마감하세요',
      go: 'closing',
      ym: closeYmH,
    }
    const pay = {
      key: 'pay',
      state: closingDone ? 'done' : 'todo', // 그 달 선생님 모두 마감하면 급여 확인도 끝난 것으로
      title: `${closeLabel} 급여 확인`,
      desc: closeH.payroll_staff
        ? `선생님 ${closeH.payroll_staff}명 · 합계 ${won(closeH.payroll_total)}원`
        : '급여 비율을 먼저 넣어 주세요', // ★ [4차 시간표 36]
      go: 'payroll',
      ym: closeYmH,
    }
    const paid = {
      key: 'paid',
      state: paidAll ? 'done' : 'todo',
      title: `${thisLabel} 입금 확인`,
      desc: paidAll ? '미납이 없습니다' : `미납 ${h.unpaid_students}명 · ${won(h.unpaid_amount)}원`,
      go: 'payment',
    }

    // 달 중순까지는 다음 달 준비, 월초에는 지난달 마무리를 앞으로
    const order = early ? [closing, pay, paid, plan, receipt, makeup] : [plan, receipt, makeup, closing, pay, paid]

    const undone = order.filter((t) => t.state !== 'done')
    const done = order.filter((t) => t.state === 'done')
    const now = undone.slice(0, 2)
    if (now.length) now[0] = { ...now[0], state: 'now' }
    return { now, later: [...undone.slice(2), ...done] }
  }, [h, closeH, closeYmH, closeLabel, nextLabel, thisLabel, early])

  if (loading) return <Loading />
  if (!h) return <Empty>불러오지 못했습니다.</Empty>

  return (
    <div>
      <Card style={{ overflow: 'hidden' }}>
        <div style={{ padding: '12px 15px', borderBottom: `1px solid ${C.line2}`, display: 'flex', alignItems: 'center', gap: 9 }}>
          <Btn onClick={onPrevYm} style={{ padding: '5px 11px' }}>←</Btn>
          <div style={{ fontSize: 15.5, fontWeight: 700 }}>{ym.replace('-', '년 ')}월</div>
          <Btn onClick={onNextYm} style={{ padding: '5px 11px' }}>→</Btn>
        </div>

        {tasks.now.length === 0 ? (
          <div style={{ padding: '18px 15px', fontSize: 14, color: C.sub, textAlign: 'center' }}>
            이번 달 할 일을 다 마쳤습니다.
          </div>
        ) : (
          tasks.now.map((t) => (
            <TaskRow key={t.key} state={t.state} title={t.title} desc={t.desc} onGo={() => onGo(t.go, t.ym)} />
          ))
        )}

        {tasks.later.length > 0 && (
          <>
            <button
              onClick={() => setShowLater(!showLater)}
              style={{
                width: '100%', textAlign: 'left', border: 'none', cursor: 'pointer',
                padding: '11px 15px', fontSize: 13, color: C.sub, background: '#FBFBFC',
                borderBottom: `1px solid ${C.line2}`,
              }}
            >
              {showLater ? '▾' : '▸'} 나중에 할 일 <b style={{ color: C.ink }}>{tasks.later.length}개</b>
              {!showLater && (
                <span style={{ marginLeft: 7, color: C.mut }}>
                  {tasks.later.map((t) => t.title.replace(/^\d+월\s*/, '')).join(' · ')}
                </span>
              )}
            </button>
            {showLater &&
              tasks.later.map((t) => (
                <TaskRow key={t.key} state={t.state} title={t.title} desc={t.desc} onGo={() => onGo(t.go, t.ym)} />
              ))}
          </>
        )}

        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', padding: '13px 15px' }}>
          <Btn
            onClick={() => onGo('mark')}
            style={{ padding: '9px 15px', fontSize: 13.5, borderColor: C.pk, color: C.pkd, fontWeight: 700 }}
          >
            결강 찍기
          </Btn>
          <Btn onClick={() => onGo('week')} style={{ padding: '9px 15px', fontSize: 13.5 }}>
            전체 시간표
          </Btn>
          <Btn onClick={() => onGo('students')} style={{ padding: '9px 15px', fontSize: 13.5 }}>
            아동
          </Btn>
          <Btn onClick={() => onGo('plan')} style={{ padding: '9px 15px', fontSize: 13.5 }}>
            휴무일 · 외부 일정
          </Btn>
        </div>
      </Card>
    </div>
  )
}

/* 결강 찍기 — 최근 며칠을 날짜별로 */
function MarkView({ onLoad, onMark, busy, say }) {
  const [rows, setRows] = useState(null)
  const [loading, setLoading] = useState(true)

  const reload = () => {
    setLoading(true)
    onLoad(7)
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setLoading(false))
  }
  useEffect(reload, [])

  const byDay = useMemo(() => {
    if (!rows) return []
    const m = {}
    rows.forEach((r) => {
      if (!m[r.d]) m[r.d] = []
      m[r.d].push(r)
    })
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]))
  }, [rows])

  const today = new Date()
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const yest = new Date(today.getTime() - 86400000)
  const yiso = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`

  if (loading) return <Loading />
  if (!rows || rows.length === 0) return <Empty>최근 7일에 수업이 없습니다.</Empty>

  return (
    <Card style={{ overflow: 'hidden' }}>
      <div style={{ padding: '13px 15px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>결강 찍기</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.6 }}>
          아이가 안 온 수업만 눌러 주세요. 정상 진행한 수업은 아무것도 안 누르시면 됩니다.{/* ★ [4차 검토] 띄어쓰기 */}
        </div>
      </div>

      {byDay.map(([d, list]) => (
        <div key={d}>
          <div
            style={{
              padding: '9px 15px 4px', fontSize: 12, fontWeight: 700, color: C.sub,
              background: '#FBFBFC', borderBottom: `1px solid ${C.line2}`,
            }}
          >
            {d === iso ? '오늘 · ' : d === yiso ? '어제 · ' : ''}
            {d.slice(5)} ({list[0].weekday})
          </div>
          {list.map((r) => {
            const off = r.status === '결강'
            const pt = isPartial(r)
            return (
              <div
                key={r.id}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '11px 15px',
                  borderBottom: `1px solid ${C.line2}`, flexWrap: 'wrap',
                  background: off ? '#FDECEF' : 'transparent',
                }}
              >
                <div style={{ fontSize: 14, fontWeight: 700, minWidth: 62 }}>{r.student_name}</div>
                <div style={{ fontSize: 12.5, color: C.sub }}>
                  {clock(r.start_time)} · {r.staff_name}
                </div>
                {off && (
                  <div style={{ fontSize: 12, fontWeight: 700, color: C.danger }}>
                    {pt ? partialText(r) : '결강'}{r.needs_makeup ? ' · 미보강' : ' · 보강 완료' /* ★ [4차 시간표 38] */}
                  </div>
                )}
                <div style={{ marginLeft: 'auto' }}>
                  {pt ? (
                    // 일부 수업은 여기서 한 번에 되돌리지 않음 (시간표에서 칸을 눌러 바꿈)
                    <span style={{ fontSize: 12, color: C.sub }}>일부 수업</span>
                  ) : r.status === '취소' ? (
                    <span style={{ fontSize: 12, color: C.mut }}>취소됨</span>
                  ) : r.status === '보강' ? (
                    // 보강 수업은 결강으로 바꾸지 않습니다 (월 화면과 같은 규칙)
                    <span style={{ fontSize: 12, color: '#254B8C', fontWeight: 700 }}>보강</span>
                  ) : (
                    <Btn
                      disabled={busy}
                      variant={off ? 'default' : 'danger'}
                      onClick={async () => {
                        await onMark(r.id, off ? '진행' : '결강', r)
                        reload()
                      }}
                      style={{ padding: '5px 12px', fontSize: 12.5 }}
                    >
                      {off ? '되돌리기' : '결강'}
                    </Btn>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      ))}
    </Card>
  )
}


/* ═════════════════ TimetablePrint.jsx ═════════════════ */

function ttIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/* 선생님 한 분의 한 달 — 날짜마다 한 줄, 시간은 가로 */
const TT_DOW = '일월화수목금토'

function ttMin(t) {
  const [h, m] = String(t).split(':').map(Number)
  return h * 60 + m
}

/* 선생님별 · 표 모양 — 엑셀로 쓰시던 모양 (요일 칸 · 시간 줄 · 아이별 색) */
const GRID_COLORS = [
  ['#BFD9F2', '#14314F'], ['#F7D9A8', '#5A3B10'], ['#F6BBD0', '#5C1230'],
  ['#D6E8A8', '#33470F'], ['#F7E8A8', '#5A4A10'], ['#CFC4EA', '#2F2358'],
  ['#BEE3DC', '#11423B'], ['#F2C9B8', '#5B2716'], ['#CBD5E1', '#1E293B'],
  ['#E7C9F0', '#4A1157'],
]
function TeacherGrid({ ym, teacher, tone, sessions: rawSessions, holidays, outside = [], unmade = [], endHour = 19, screen = false, onPick = null, onConsult = null }) {
  const sessions = useMemo(() => markMoves(rawSessions), [rawSessions])
  // screen: 시간표 화면의 '한 달' 보기 — 종이 한 장에 맞추지 않고, 한 주씩 위아래로 크게 (인쇄는 그대로)
  const SCREEN_W = 820
  const [y, m] = ym.split('-').map(Number)
  const lastDay = new Date(y, m, 0).getDate()
  const DOW = ['월', '화', '수', '목', '금', '토', '일']
  // 토요일 일정이 한 건도 없으면 토요일 칸을 빼서 나머지 칸 · 글자를 더 크게
  const hasSat = [...sessions, ...outside].some((x) => new Date(x.d + 'T00:00:00').getDay() === 6)
  // 일요일은 그 달에 일요일 수업·보강이 있을 때만 칸을 붙임 (없으면 지금과 똑같음)
  const hasSun = [...sessions, ...outside].some((x) => new Date(x.d + 'T00:00:00').getDay() === 0 && x.status !== '취소')
  const DAYS = DOW.filter((dw) => (dw === '토' ? hasSat : dw === '일' ? hasSun : true))

  // 아이마다 색 (엑셀에서 쓰시던 것처럼)
  const kidColor = useMemo(() => {
    const names = [...new Set(sessions.map((s) => s.student_name))].sort((a, b) => a.localeCompare(b, 'ko'))
    const m2 = {}
    names.forEach((n, i) => (m2[n] = GRID_COLORS[i % GRID_COLORS.length]))
    return m2
  }, [sessions])

  // 시간 범위 (시 단위)
  // 모든 선생님 항상 똑같이 9시 ~ 6시 줄(아침 9시 ~ 저녁 7시).
  //   7시를 넘겨 끝나는 수업은 칸 맨 아래에 붙여 그리고, 글씨에는 실제 시간(예: 5:30~7:10)이 그대로 나옵니다.
  const h1 = 9
  // 기본은 저녁 7시까지, 7시를 15분 넘게 넘겨 끝나는 수업(보강 등)이 있으면 그 시각까지 늘립니다 (모든 선생님 같은 높이)
  //   15분 이하로 넘기는 수업(예: 5:30~7:10)은 줄을 늘리지 않고 칸 맨 아래에 붙여 그림
  const h2 = Math.max(19, endHour)
  const hours = []
  for (let h = h1; h < Math.max(h2, h1 + 4); h++) hours.push(h)

  // 주 단위로 쪼개기 (월~토, 일요일 수업이 있는 달은 월~일)
  const weeks = []
  let cur = []
  for (let d = 1; d <= lastDay; d++) {
    const x = new Date(y, m - 1, d)
    if (x.getDay() === 1 && cur.length) {
      weeks.push(cur)
      cur = []
    }
    if (x.getDay() === 0 && !hasSun) continue
    cur.push(x)
  }
  if (cur.length) weeks.push(cur)
  // 빠진 요일만 있는 주(예: 1일이 토요일인데 토요일 칸이 없는 달)는 빈 주라서 그리지 않음
  for (let i = weeks.length - 1; i >= 0; i--) {
    if (!weeks[i].some((x) => DAYS.includes(DOW[(x.getDay() + 6) % 7]))) weeks.splice(i, 1)
  }

  const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  // 제목 옆 수업 요일 — 월·화·수·목·금·토 순서로
  const days = teacher ? DOW.filter((dw, i) => sessions.some((s) => (new Date(s.d + 'T00:00:00').getDay() + 6) % 7 === i)) : []

  // 화면 미리보기: 표를 기준 폭(GW)으로 그린 뒤 종이 칸에 맞춰 줄이거나 늘려 보여줍니다.
  // 인쇄: [N장 인쇄]를 누르면 이 표(.tt-gcap)를 그림으로 찍어서 그림을 인쇄합니다.
  //   그림은 어떤 브라우저 · 종이 방향에서도 종이 폭에 맞춰 줄어들 뿐 잘리지 않습니다.
  const fitRef = useRef(null)
  const capRef = useRef(null)
  const [GW, setGW] = useState(screen ? SCREEN_W : 1070)
  const [fit, setFit] = useState({ z: 1, x: 0, h: 0 })
  const tries = useRef(0)
  useEffect(() => {
    tries.current = 0
  }, [sessions, holidays, ym])
  useLayoutEffect(() => {
    const el = capRef.current
    const box = fitRef.current
    if (!el || !box) return
    // 4주짜리 달(예: 2027년 2월)은 표가 두 줄뿐이라, 그대로 종이에 맞추면 칸 폭 · 글씨가 다른 달과 달라집니다
    //   → 다른 달처럼 세 줄인 셈으로 크기를 정합니다 (아래 한 줄 자리는 비워 둠)
    const h = (() => {
      const real = el.offsetHeight
      const lines = Math.ceil(weeks.length / 2)
      const wk = el.querySelector('.tt-gw')
      if (screen || lines >= 3 || !wk) return real
      const band = el.querySelector('.tt-mk-band')
      const bandH = band ? band.offsetHeight + (parseFloat(getComputedStyle(band).marginTop) || 0) : 0
      const one = wk.offsetHeight + (parseFloat(getComputedStyle(wk).marginBottom) || 0)
      return Math.max(real, real - bandH + (3 - lines) * one)
    })()
    const bw = box.clientWidth
    const bh = box.clientHeight
    if (!(h > 0 && bw > 0 && (screen || bh > 0))) return
    const w = screen ? SCREEN_W : Math.max(900, Math.min(2400, Math.round((h * bw) / bh)))
    if (Math.abs(w - GW) > 6 && tries.current < 6) {
      tries.current += 1
      setGW(w)
      return
    }
    // 수업 칸 글자 크기는 표 전체가 똑같게: 한 칸이라도 안 들어가면 전체를 한 단계씩 줄입니다
    const LV = ['tt-fsm', 'tt-fxs', 'tt-fxxs']
    el.classList.remove(...LV)
    // 글자 폭을 소수점까지 재서 칸 안에 들어가는지 봅니다.
    //   scrollWidth는 정수로 반올림돼서 1px 안쪽으로 넘치는 경우를 놓치고, 그때 이름이 '서강…'처럼 잘립니다.
    const tooWide = (blk) => {
      const r = blk.getBoundingClientRect()
      const s = blk.offsetWidth ? r.width / blk.offsetWidth : 1
      if (!(s > 0)) return false
      const cs = getComputedStyle(blk)
      const inner = blk.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0)
      const textW = (node) => {
        if (!node) return 0
        const rg = document.createRange()
        rg.selectNodeContents(node)
        return rg.getBoundingClientRect().width / s
      }
      const bw = textW(blk.querySelector('b'))
      const sw = textW(blk.querySelector('small'))
      const need = cs.display === 'flex' ? bw + sw + (sw ? parseFloat(cs.columnGap) || 0 : 0) : Math.max(bw, sw)
      return need > inner - 0.5
    }
    const overAny = () =>
      [...el.querySelectorAll('.tt-gblk:not(.tt-gout):not(.tt-glane):not(.tt-gmk):not(.tt-gplus)')].some((blk) => {
        const bb = blk.querySelector('b')
        return blk.scrollWidth > blk.clientWidth + 1 || blk.scrollHeight > blk.clientHeight + 1 ||
          (bb && bb.scrollWidth > bb.clientWidth + 1) || tooWide(blk)
      })
    for (const lv of LV) {
      if (!overAny()) break
      el.classList.remove(...LV)
      el.classList.add(lv)
    }
    // 외부 일정(검은 칸) · 시간이 겹쳐 반쪽이 된 칸 · '보강' 딱지가 붙은 칸은 안 들어갈 때만 그 칸을 따로 줄입니다
    el.querySelectorAll('.tt-gblk.tt-gout, .tt-gblk.tt-glane, .tt-gblk.tt-gmk, .tt-gblk.tt-gplus').forEach((blk) => {
      const ALL = ['tt-gsm', 'tt-gxs', 'tt-g2t', 'tt-g2n', 'tt-g3']
      blk.classList.remove(...ALL)
      const over = () => {
        const bb = blk.querySelector('b')
        const sm = blk.querySelector('small')
        return blk.scrollWidth > blk.clientWidth + 1 || blk.scrollHeight > blk.clientHeight + 1 ||
          (bb && bb.scrollWidth > bb.clientWidth + 1) || (sm && sm.scrollWidth > sm.clientWidth + 1) || tooWide(blk)
      }
      // 안 들어가면: 먼저 같은 크기로 두 줄(이름 / 시간) → 한 단계 작게 한 줄 → 두 줄 … 순서로 (글자가 겹치지 않게)
      //   (반쪽 칸처럼 폭이 좁으면 '보강' 딱지를 이름 위로 올린 세 줄도 시도)
      const steps = [['tt-g2n'], ['tt-gsm'], ['tt-g2n', 'tt-gsm'], ['tt-g3', 'tt-gsm'], ['tt-gxs'], ['tt-g2n', 'tt-gxs'], ['tt-g3', 'tt-gxs'], ['tt-g2t']]
      for (const st of over() ? steps : []) {
        blk.classList.remove(...ALL)
        blk.classList.add(...st)
        if (!over()) break
      }
    })
    // 화면 '한 달': 폭에 맞춰 키우고 높이는 내용만큼 (아래로 스크롤) / 인쇄 미리보기: 종이 한 장에 맞춤
    const z = screen ? bw / GW : Math.min(bw / GW, bh / h)
    const x = screen ? 0 : Math.max(0, (bw - GW * z) / 2)
    const hh = screen ? Math.ceil(el.offsetHeight * z) : 0
    if (Math.abs(z - fit.z) > 0.002 || Math.abs(x - fit.x) > 1 || Math.abs(hh - (fit.h || 0)) > 1) setFit({ z, x, h: hh })
  })

  // 시간 비례: 한 시간 = GH px. 수업은 시작 분 ~ 끝 분 위치에 그 길이만큼 그립니다.
  //   같은 시간에 겹치는 일정은 나란히 (겹친 것끼리만 폭을 나눔)
  const GH = 26
  const MIN_BLK = 20 // 짧은 수업 칸의 최소 높이 (한 줄이 들어가는 높이)
  // 이 달 내내 일정이 한 건도 없는 시간 줄은 얇게 접어서, 그만큼 표 전체(글자)를 크게 씁니다.
  //   일정이 있는 시간 줄 안에서는 분 단위 위치 · 길이가 그대로 정확합니다.
  // 시간 줄 높이는 모두 같게 (선생님끼리 비교하기 쉽게)
  const rows = hours.map((h) => ({ h, H: GH, thin: false }))
  const rowTop = []
  rows.reduce((acc, r, i) => ((rowTop[i] = acc), acc + r.H), 0)
  const bodyH = rows.reduce((a, r) => a + r.H, 0)
  const yOf = (min) => {
    const i = Math.min(Math.max(Math.floor(min / 60) - h1, 0), rows.length - 1)
    const frac = Math.min(Math.max((min - (h1 + i) * 60) / 60, 0), 1)
    return rowTop[i] + frac * rows[i].H
  }

  // holOnly: 빨간 날(휴무)에는 따로 잡은 수업(보강 · 진행)만 그립니다 (결강 · 취소 처리된 원래 수업은 빼고)
  const blocksOf = (dIso, holOnly = false) => {
    let items = [
      ...outside.filter((e) => e.d === dIso).map((x) => ({ x, out: true })),
      // 같은 아이 수업 바로 앞뒤에 붙은 40분 이하 보강은 그 수업 칸에 '+보강 ○분'으로 붙입니다
      ...attachShortMakeups(sessions.filter((x) => x.d === dIso && (!holOnly || x.status === '보강' || x.status === '진행')))
        .map((x) => ({ x, out: false })),
    ]
      .map((k) => {
        const a = Math.min(Math.max(ttMin(k.x.start_time), h1 * 60), h2 * 60 - 15)
        const b = Math.min(Math.max(ttMin(k.x.end_time), a + 10), h2 * 60)
        return { ...k, a, b }
      })
      .sort((p, q) => p.a - q.a || q.b - p.b)
    // 결강한 수업 자리에 보강이 겹치면, 반으로 쪼개면 둘 다 글씨가 작아지므로
    //   결강은 따로 그리지 않고 그 보강 칸에 '○○ 결강'으로 함께 적습니다
    const absentHit = new Set()
    items.forEach((k) => {
      if (k.out || k.x.status !== '결강') return
      let best = null
      let bestOv = 0
      items.forEach((o) => {
        if (o.out || o.x.status !== '보강') return
        const ov = Math.min(o.b, k.b) - Math.max(o.a, k.a)
        if (ov > bestOv) { bestOv = ov; best = o }
      })
      // 결강도 원래 결강 칸(빨간 테두리 · 빗금)으로 그대로 그리고, 같은 시간 보강은 옆에 칸을 나눠 그립니다
      //   (예전에는 결강을 보강 칸에 '· ○○ 결강'으로 붙였는데 눈에 잘 안 띄어서)
      void best
    })
    // 외부 일정끼리 겹치면 한 칸에 이어서 적습니다 (반쪽 칸 두 개보다 크게)
    const outs = items.filter((k) => k.out)
    const outGone = new Set()
    outs.forEach((k) => {
      if (outGone.has(k)) return
      outs.forEach((o) => {
        if (o === k || outGone.has(o) || o.a >= k.b || o.b <= k.a) return
        if (k.x.consultId != null || o.x.consultId != null) return // ★ 상담 칸은 외부 일정과 합치지 않고 따로 그림
        k.x = { ...k.x, label: `${k.x.label} · ${o.x.label}`, end_time: ttMin(o.x.end_time) > ttMin(k.x.end_time) ? o.x.end_time : k.x.end_time }
        k.b = Math.max(k.b, o.b)
        outGone.add(o)
      })
    })
    items = items.filter((k) => !absentHit.has(k) && !outGone.has(k))
    // 겹치는 묶음마다 줄(lane) 나누기
    let group = []
    let groupEnd = -1
    const flush = () => {
      const lanes = Math.max(1, ...group.map((g) => g.lane + 1))
      group.forEach((g) => (g.lanes = lanes))
      // 결강은 늘 맨 왼쪽 줄로 (결강 줄과 0번 줄을 통째로 맞바꿈 — 칸끼리 겹치지 않음)
      const abL = group.find((g) => !g.out && g.x.status === '결강')?.lane
      if (abL > 0) group.forEach((g) => (g.lane = g.lane === abL ? 0 : g.lane === 0 ? abL : g.lane))
      group = []
    }
    for (const k of items) {
      if (k.a >= groupEnd && group.length) flush()
      const used = new Set(group.filter((g) => g.b > k.a).map((g) => g.lane))
      let lane = 0
      while (used.has(lane)) lane++
      k.lane = lane
      group.push(k)
      groupEnd = Math.max(groupEnd, k.b)
    }
    if (group.length) flush()
    // 짧은 수업(나눠 보강 20분 등)은 칸이 너무 낮아 글씨가 잘리므로,
    //   바로 아래 다른 칸이나 표 끝에 닿지 않는 범위에서 칸을 한 줄 높이까지 늘려 그립니다 (시작 위치는 그대로)
    items.forEach((k) => {
      const x0 = k.lane / k.lanes
      const x1 = (k.lane + 1) / k.lanes
      let room = bodyH
      items.forEach((o) => {
        if (o === k || o.a < k.b) return
        if (o.lane / o.lanes >= x1 || (o.lane + 1) / o.lanes <= x0) return
        room = Math.min(room, yOf(o.a))
      })
      k.room = room - yOf(k.a) - 1
    })
    // 위쪽 빈자리: 짧은 칸 바로 아래에 다른 칸이 붙어 있어 아래로 못 늘릴 때 위로 늘림
    items.forEach((k) => {
      const x0 = k.lane / k.lanes
      const x1 = (k.lane + 1) / k.lanes
      let floor = 0
      items.forEach((o) => {
        if (o === k || o.b > k.a) return
        if (o.lane / o.lanes >= x1 || (o.lane + 1) / o.lanes <= x0) return
        const shown = Math.max(yOf(o.b), yOf(o.a) + Math.min(MIN_BLK, o.room))
        floor = Math.max(floor, shown)
      })
      k.above = Math.max(0, yOf(k.a) - floor - 1)
    })
    return items
  }
  // 보강 잡아야 할 것 — 아직 보강을 안 잡은 결강을 아이별로 묶어서, 오래된 결강부터
  //   타임 = 단가 ÷ 80,000원 (1타임 = 40분 수업 + 10분 상담). 단가를 모르면 수업 길이 ÷ 50분
  const makeupKids = useMemo(() => {
    // 회기는 수업 길이로 (50분 = 1회기) — 수강료로 나누면 가격이 바뀌는 달에 틀려짐
    const tOf = (u) => Math.max(1, Math.round((ttMin(u.end_time) - ttMin(u.start_time)) / 50) || 1)
    const m = {}
    ;[...unmade].sort((a, b) => a.d.localeCompare(b.d) || a.start_time.localeCompare(b.start_time)).forEach((u) => {
      const k = u.student_name
      if (!m[k]) m[k] = { name: k, first: u.d, items: [] }
      // 나눠 보강 중이면 남은 분만큼만 (예: 50분 중 10분 했으면 남은 40분)
      const total = Math.round(ttMin(u.end_time) - ttMin(u.start_time))
      const left = Math.max(total - (Number(u.made_min) || 0), 0)
      const t = left < total ? Math.max(1, Math.round((tOf(u) * left) / total)) : tOf(u)
      m[k].items.push({ d: u.d, t, left: left < total ? left : null })
    })
    return Object.values(m).sort((a, b) => a.first.localeCompare(b.first))
  }, [unmade])
  const makeupBox =
    makeupKids.length === 0 ? null : (
      <div className={`tt-mk${makeupKids.length > 7 ? ' tt-mk2' : ''}`}>
        <div className="tt-mk-h">
          보강 잡아야 할 것 {makeupKids.reduce((a, k) => a + k.items.length, 0)}건
          <span>(모두 {makeupKids.reduce((a, k) => a + k.items.reduce((b, x) => b + x.t, 0), 0)}회기)</span>
        </div>
        {makeupKids.map((k) => {   // 보강 남은 아이는 전부 (개수 제한 없음)
          const tot = k.items.reduce((a, x) => a + x.t, 0)
          return (
            <div key={k.name} className="tt-mk-r">
              <i className="tt-mk-cb" />
              <b>{k.name}</b>
              <em className={tot >= 2 ? 'tt-mk-t2' : ''}>{tot}회기</em>
              <span>
                {k.items
                  .map((x) => `${Number(x.d.slice(5, 7))}/${Number(x.d.slice(8, 10))}${x.left ? `(남은 ${x.left}분)` : x.t > 1 ? `(${x.t})` : ''}`)
                  .join('  ·  ')}
              </span>
            </div>
          )
        })}
      </div>
    )

  // 50분 이상 빈 시간 (그 날 첫 일정과 마지막 일정 사이) — 보강 · 새 수업 넣을 자리 찾기용
  const gapsOf = (items) => {
    const out = []
    let end = null
    ;[...items].sort((p, q) => p.a - q.a).forEach((k) => {
      if (end != null && k.a - end >= 50) out.push([end, k.a])
      end = end == null ? k.b : Math.max(end, k.b)
    })
    return out
  }

  return (
    <div className="tt-page tt-grid-page" style={screen ? { width: '100%', height: 'auto', padding: 14 } : undefined}>
      <div className="tt-gfit" ref={fitRef} style={screen ? { height: fit.h || 400, flex: 'none' } : undefined}>
      <div className="tt-gscale" style={{ width: GW, transform: `translateX(${fit.x}px) scale(${fit.z})` }}>
      <div className="tt-gcap" ref={capRef} style={{ width: GW }} data-name={teacher.name}>
      <div className="tt-gh">
        <b>{teacher.name} 선생님</b>
        <span>
          {y}년 {m}월 시간표
        </span>
        {days.length > 0 && <span className="tt-gd">({days.join('·')})</span>}
        <span className="tt-glg"><i />50분 이상 빈 시간</span>
      </div>
      <div className="tt-gwrap">
        {/* 날짜 순서대로 왼쪽 → 오른쪽, 다음 줄: 1주 | 2주 / 3주 | 4주 / 5주 | (보강) */}
        {(screen ? [weeks] : [weeks.filter((_, i) => i % 2 === 0), weeks.filter((_, i) => i % 2 === 1)]).map((col, ci) => (
        <div key={ci} className="tt-gcol">
        {col.map((wk, wj) => { const wi = screen ? wj : wj * 2 + ci; return (
          <div key={wi} className="tt-gw" style={{ '--H': `${GH}px`, '--ND': DAYS.length }}>
            <div className="tt-gw-head">
              <div />
              {DAYS.map((dw, di) => {
                const day = wk.find((x) => DOW[(x.getDay() + 6) % 7] === dw)
                return (
                  <div key={dw} className={day && holidays[iso(day)] ? 'tt-ghol' : ''}>
                    <div className="tt-gdw">{dw}</div>
                    <div className="tt-gdt">
                      {day ? day.getDate() : ''}
                      {/* 빨간 날에 보강을 잡았으면 휴일 이름은 날짜 옆에 (칸 안 수업과 안 겹치게) */}
                      {day && holidays[iso(day)] && sessions.some((x) => x.d === iso(day) && (x.status === '보강' || x.status === '진행')) && (
                        <span style={{ fontSize: '0.8em', marginLeft: 4 }}>{holidays[iso(day)]}</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="tt-gw-body" style={{ height: bodyH }}>
              <div className="tt-gw-axis">
                {hours.map((h) => (
                  <div key={h} style={{ height: rows[hours.indexOf(h)].H }}>{hourLabel(h)}</div>
                ))}
              </div>
              {DAYS.map((dw, di) => {
                const day = wk.find((x) => DOW[(x.getDay() + 6) % 7] === dw)
                if (!day) return <div key={dw} className="tt-gw-day tt-gempty" />
                const dIso = iso(day)
                const hol = holidays[dIso]
                const holBlocks = hol ? blocksOf(dIso, true) : []
                if (hol && !holBlocks.length)
                  return (
                    <div key={dw} className="tt-gw-day tt-ghol">
                      <span>{hol}</span>
                    </div>
                  )
                return (
                  <div key={dw} className={`tt-gw-day${hol ? ' tt-gholx' : ''}`}>
                    <div className="tt-glines">
                      {rows.map((r) => <div key={r.h} style={{ height: r.H }} />)}
                    </div>
                    {(hol ? [] : gapsOf(blocksOf(dIso))).map(([g0, g1]) => {
                      const top = yOf(g0) + 1
                      const hh = Math.max(yOf(g1) - yOf(g0) - 2, 4)
                      return (
                        <div key={'g' + g0} className="tt-ggap" style={{ top, height: hh }} />
                      )
                    })}
                    {(hol ? holBlocks : blocksOf(dIso)).map((k) => {
                      let top = yOf(k.a)
                      let hgt = Math.max(yOf(k.b) - top - 1, Math.min(MIN_BLK, k.room), 8)
                      if (hgt < MIN_BLK && k.above > 0) {
                        const up = Math.min(MIN_BLK - hgt, k.above)
                        top -= up
                        hgt += up
                      }
                      const pos = {
                        top, height: hgt,
                        left: `calc(${(k.lane / k.lanes) * 100}% + 1px)`,
                        width: `calc(${100 / k.lanes}% - 2px)`,
                      }
                      // 수업 칸은 길이와 상관없이 모두 '이름 시간' 한 줄 · 같은 글자 크기 (1타임 · 2타임 · 3타임 통일)
                      const one = k.out ? hgt < 40 : true
                      // ★ 상담(설문 앱에 적은 상담 날짜) — 분홍 점선 칸 · 시작 시간만 · 누르면 그 상담 신청서가 열림 (인쇄에도 그대로)
                      if (k.out && k.x.consultId != null)
                        return (
                          <div
                            key={'o' + k.x.id}
                            className={`tt-gblk tt-gout tt-gcon${k.x.cancelled ? ' tt-gcx' : ''}${one ? ' tt-g1' : ''}`}
                            style={{ ...pos, cursor: onConsult ? 'pointer' : undefined }}
                            title={onConsult ? '누르면 상담 신청서가 열립니다' : undefined}
                            onClick={onConsult ? () => onConsult(k.x.consultId) : undefined}
                          >
                            <b>{k.x.cancelled ? <>{k.lanes > 1 ? '취소' : '상담 취소'} · <s>{k.x.who}</s></> : k.x.label}</b>
                            <small>{clock(k.x.start_time)}</small>
                          </div>
                        )
                      if (k.out)
                        return (
                          <div key={'o' + k.x.id} className={`tt-gblk tt-gout${one ? ' tt-g1' : ''}`} style={pos}>
                            <b>{k.x.label}</b>
                            <small>{clock(k.x.start_time)}~{clock(k.x.end_time)}</small>
                          </div>
                        )
                      const s2 = k.x
                      const c = kidColor[s2.student_name] || ['#EEE', '#333']
                      const mvTo = s2._movedTo // 옮긴 수업의 원래 칸 → 회색 점선 '→ 새 시간'
                      const mvFrom = s2._movedFrom // 옮긴 수업의 새 칸 → 평소 색 + 파란 '옮김'
                      const mk = s2.status === '보강' && !mvFrom
                      const pt = isPartial(s2) // 일부 수업: 한 만큼 아이 색 · 못 한 만큼 빗금 + 빨간 '일부 ○분'
                      const ab = s2.status === '결강' && !mvTo && !pt
                      // 붙은 짧은 보강 '+10분' 딱지: 칸 글자와 같은 줄에 넣으면 표 전체 글자가 작아지므로,
                      //   칸 오른쪽 모서리(보강이 뒤면 아래, 앞이면 위) 테두리에 걸쳐 따로 붙임 — 글자 크기 맞추기 계산에 안 들어감
                      const plusAfter = s2._plus && s2._plus.some((m) => ttMin((m._orig || m).start_time) >= ttMin((s2._orig || s2).end_time))
                      const plusBadge = s2._plus && (
                        <span
                          key={s2.id + 'p'}
                          className="tt-gpl"
                          style={{
                            top: plusAfter ? pos.top + pos.height : pos.top,
                            left: `calc(${((k.lane + 1) / k.lanes) * 100}% - 3px)`,
                          }}
                        >
                          +{plusMinOf(s2)}분
                        </span>
                      )
                      // 딱지가 붙는 칸(보강 · 옮김 · 일부)은 'tt-gmk'로 — 넘치면 그 칸만 글자를 줄임 (표 전체 글자 크기는 그대로)
                      // 시간표 짜기에서 길이를 조정한 수업 (예: 50분 수업을 이 요일만 40분 · 다른 날 60분)
                      const adjD = (() => {
                        if (mk || mvFrom || mvTo || pt || ab || s2.status !== '진행' || !(s2._orig || s2).from_template) return 0
                        const o = s2._orig || s2
                        const pm = progMinOfSession(o)
                        return pm ? ttMin(o.end_time) - ttMin(o.start_time) - pm : 0
                      })()
                      const adjTxt = adjD ? `${adjD > 0 ? '+' : '−'}${Math.abs(adjD)}` : ''
                      const tagged = mk || mvFrom || pt
                      // 일부 수업 '일부 ○분' 딱지: 칸 안에 넣으면 그 칸 글자가 작아지므로, 칸 왼쪽 위 모서리에 빨간 딱지로 따로 붙임
                      const partBadge = null
                      // '보강' · '옮김' 딱지: 칸 글자와 겹치지 않게 칸 바깥 빈자리에 붙임 — 위가 비면 칸 바로 위, 아니면 칸 바로 아래
                      //   (위아래 모두 다른 칸이 붙어 있으면 예전처럼 이름 앞에 작은 딱지)
                      const BADGE_H = 12
                      const freeUp = k.above + (yOf(k.a) - pos.top)
                      const freeDown = k.room - pos.height - (pos.top - yOf(k.a))
                      const badgeAt = !(mk || mvFrom || pt) ? null : freeUp >= BADGE_H ? 'up' : freeDown >= BADGE_H && !(s2._plus && plusAfter) ? 'down' : 'in'
                      const kindBadge = badgeAt && badgeAt !== 'in' && (
                        <span
                          key={s2.id + 'k'}
                          className="tt-gpl tt-gkind"
                          style={{
                            top: badgeAt === 'up' ? pos.top : pos.top + pos.height,
                            // 오른쪽 끝에 (왼쪽의 주황 빈 시간 막대를 가리지 않게) — '+○분' 딱지가 있는 칸은 왼쪽 끝에
                            left: s2._plus ? `calc(${(k.lane / k.lanes) * 100}% + 1px)` : `calc(${((k.lane + 1) / k.lanes) * 100}% - 2px)`,
                            transform: `translate(${s2._plus ? '0' : '-100%'}, ${badgeAt === 'up' ? '-100%' : '0'})`,
                            borderRadius: badgeAt === 'up' ? '3px 3px 0 0' : '0 0 3px 3px',
                            background: mvFrom ? MOVED_BLUE : pt ? ABSENT : adjD ? '#8A8F98' : undefined,
                          }}
                        >
                          {mvFrom ? '옮김' : pt ? `일부 ${Number(s2.done_min)}분` : adjD ? `길이 ${adjTxt}` : '보강'}
                        </span>
                      )
                      return (
                        <React.Fragment key={s2.id}>
                        {plusBadge}
                        {partBadge}
                        {kindBadge}
                        <div
                          className={`tt-gblk tt-gcell${tagged ? ' tt-gmk' : ''}${ab ? ' tt-gab' : ''}${pt ? ' tt-gpart' : ''}${mvTo ? ' tt-gmv0' : ''}${one ? ' tt-g1' : ''}${k.lanes > 1 ? ' tt-glane' : ''}`}
                          style={{
                            ...(mvTo
                              ? pos
                              : pt
                                ? { ...pos, background: c[0], color: c[1], border: 'none', boxShadow: `inset 0 0 0 2px ${ABSENT}` }
                                : mvFrom
                                  ? { ...pos, background: c[0], color: c[1], border: `1.5px solid ${MOVED_BLUE}` }
                                  : ab
                                    ? pos
                                    : { ...pos, background: mk ? '#fff' : c[0], color: mk ? '#5C3200' : c[1],
                                        // 길이를 조정한 수업: 칸 테두리만 회색 점선 (글씨는 그대로)
                                        ...(adjD && ADJ_MODE === 'border' ? { outline: '1.5px dashed #7C828C', outlineOffset: -1.5 } : null) }),
                            ...(onPick ? { cursor: 'pointer' } : null),
                          }}
                          onClick={onPick ? () => onPick(s2._orig || s2) : undefined}
                        >
                          <b>
                            {badgeAt === 'in' && mk && <span className="tt-gtag">보강</span>}
                            {badgeAt === 'in' && mvFrom && <span className="tt-gtag" style={{ background: MOVED_BLUE }}>옮김</span>}
                            {badgeAt === 'in' && pt && <span className="tt-gtag" style={{ background: ABSENT }}>일부</span>}
                            {s2.student_name}
                          </b>
                          <small>
                            {ab ? '결강' : mvTo ? `→ ${clock(mvTo.start_time)}` : pt ? (
                              <>
                                {/* 칸이 반으로 나뉜 날은 시작 시간을 빼고 '~끝 시간 [○분]'만 (글자가 너무 작아지지 않게) */}
                                {k.lanes > 1 ? '' : clock((s2._orig || s2).start_time)}~
                                <span style={{ color: ABSENT, fontWeight: 800 }}>
                                  {clock(`${String(Math.floor((ttMin((s2._orig || s2).start_time) + Number(s2.done_min)) / 60)).padStart(2, '0')}:${String((ttMin((s2._orig || s2).start_time) + Number(s2.done_min)) % 60).padStart(2, '0')}`)}
                                </span>
                                {badgeAt === 'in' && <span className="tt-gpin-xs">{Number(s2.done_min)}분</span>}
                              </>
                            ) : (
                              <>
                                {clock((s2._orig || s2).start_time)}~{clock((s2._orig || s2).end_time)}
                                
                              </>
                            )}

                            {k.notes && <span className="tt-gnote"> · {k.notes.join('·')} 결강</span>}
                          </small>
                        </div>
                        </React.Fragment>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        ) })}
        {/* 주가 홀수(5주 등)면 오른쪽 아래 빈 자리에 */}
        {!screen && ci === 1 && weeks.length % 2 === 1 && makeupBox}
        {screen && makeupBox}
        </div>
        ))}
      </div>
      {/* 주가 짝수면 빈 자리가 없어서 맨 아래 띠로 */}
      {!screen && weeks.length % 2 === 0 && makeupBox && <div className="tt-mk-band">{makeupBox}</div>}
      </div>
      </div>
      </div>
    </div>
  )
}

/* 전체 — 한 주에 한 장, 날짜마다 선생님 줄 */
const OUT_TONE = { bg: '#F3F4F6', bd: '#D1D5DB', fg: '#111827', bar: '#374151' } // 외부 일정: 연한 칸 + 왼쪽 진한 띠

function WeekSheet({ ym, days, weekNo, teachers, sessions: rawSessions, outside, holidays, leaves, toneOf, colorOf, ownerName, st, en }) {
  const sessions = useMemo(() => markMoves(rawSessions), [rawSessions])
  const span = en - st
  const pct = (v) => `${(((v - st) / span) * 100).toFixed(3)}%`
  const ticks = []
  for (let t = st; t <= en; t += 30) ticks.push(t)
  const Lines = () =>
    ticks.map((t) => <div key={t} className={`tt-vl${t % 60 === 0 ? ' tt-h' : ''}`} style={{ left: pct(t) }} />)

  const [y, m] = ym.split('-').map(Number)
  const a = days[0]
  const z = days[days.length - 1]

  const dayBlocks = days.map((x) => {
    const iso = ttIso(x)
    const hol = holidays[iso]
    const subs = teachers
      .map((t) => {
        const list = sessions
          // 빨간 날에는 따로 잡은 수업(보강 · 진행)만
          .filter((s) => s.d === iso && s.staff_name === t.name && (!hol || s.status === '보강' || s.status === '진행'))
          .map((s) => ({ ...s, s0: ttMin(s.start_time), s1: ttMin(s.end_time) }))
        const outs =
          t.name === ownerName
            ? outside
                .filter((e) => e.d === iso)
                .map((e) => ({ ...e, out: true, s0: ttMin(e.start_time), s1: ttMin(e.end_time) }))
            : []
        const leave = leaves[`${t.id}|${iso}`]
        const all = [...list, ...outs].sort((p, q) => p.s0 - q.s0)
        return { t, all, leave }
      })
      .filter((r) => r.all.length || (!hol && r.leave))
    if (hol && !subs.some((r) => r.all.length)) return { iso, x, hol, subs: [] }
    return { iso, x, hol: null, holName: hol || null, subs }
  })

  return (
    <div className="tt-page">
      <div className="tt-ph">
        <b>전체 시간표</b>
        <span>
          {y}년 {m}월 {weekNo}주 ({a.getMonth() + 1}/{a.getDate()} ~ {z.getMonth() + 1}/{z.getDate()})
        </span>
        <span className="tt-lg">
          {teachers.map((t) => (
            <span key={t.id}>
              <i style={{ background: toneOf(t.name).bg, border: `1px solid ${toneOf(t.name).bd}`, borderLeft: `3px solid ${colorOf(t.name)}` }} />
              {t.name}
            </span>
          ))}
          <span>
            <i style={{ background: OUT_TONE.bg, border: `1px solid ${OUT_TONE.bd}`, borderLeft: `3px solid ${OUT_TONE.bar}` }} />
            외부 일정
          </span>
          <span>
            <i style={{ background: '#fff', border: '1.5px dashed #E07B00' }} />
            보강
          </span>
          <span>
            <i style={{ background: '#E9B93A', height: 3, verticalAlign: 2 }} />
            50분 이상 빈 시간
          </span>
        </span>
      </div>

      <div className="tt-tbl">
        <div className="tt-axis tt-axis3">
          <div />
          <div />
          <div className="tt-lane">
            {ticks
              .filter((t) => t % 60 === 0)
              .map((t) => (
                <span key={t} className="tt-tk" style={{ left: pct(t) }}>
                  {hourLabel(t / 60)}
                </span>
              ))}
          </div>
        </div>

        {dayBlocks.map((d) => {
          const w = d.x.getDay()
          const label = (
            <div className={`tt-dl${w === 6 ? ' tt-sat' : ''}`}>
              {d.x.getMonth() + 1}/{d.x.getDate()}
              <i>{TT_DOW[w]}</i>
              {d.holName && <i style={{ color: '#AE2340', fontWeight: 800 }}>{d.holName}</i>}
            </div>
          )
          if (d.hol)
            return (
              <div key={d.iso} className="tt-day tt-dayoff" style={{ flex: 1 }}>
                {label}
                <div className="tt-lane">
                  <Lines />
                  <span className="tt-lbl">{d.hol}</span>
                </div>
              </div>
            )
          const n = Math.max(d.subs.length, 1)
          return (
            <div key={d.iso} className="tt-day" style={{ flex: n }}>
              {label}
              <div className="tt-subs">
                {d.subs.length === 0 && (
                  <div className="tt-sub">
                    <div className="tt-tn" />
                    <div className="tt-lane">
                      <Lines />
                    </div>
                  </div>
                )}
                {d.subs.map(({ t, all, leave }) => {
                  const tone = toneOf(t.name)
                  const line = colorOf(t.name)
                  // 앞 일정들 중 가장 늦게 끝나는 시각부터 재야 합니다 (긴 외부 일정 안의 수업 사이를 빈 시간으로 보지 않게)
                  const gaps = []
                  let busyEnd = null
                  all.forEach((x) => {
                    if (!Number.isFinite(x.s0) || !Number.isFinite(x.s1)) return
                    if (busyEnd != null && x.s0 - busyEnd >= 50) gaps.push([busyEnd, x.s0])
                    busyEnd = busyEnd == null ? x.s1 : Math.max(busyEnd, x.s1)
                  })
                  return (
                    <div key={t.id} className="tt-sub">
                      <div className="tt-tn" style={{ color: tone.fg }}>
                        {t.name}
                      </div>
                      <div className="tt-lane" style={leave && !all.length ? { background: 'repeating-linear-gradient(135deg, #F6C9D3 0px, #F6C9D3 4px, #FFFFFF 4px, #FFFFFF 10px)' } : undefined}>
                        <Lines />
                        {leave && !all.length && <span className="tt-lbl tt-lbl-s">{leave}</span>}
                        {gaps.map(([g0, g1]) => (
                          <div key={g0} className="tt-gap" style={{ left: pct(g0), width: `${(((g1 - g0) / span) * 100).toFixed(3)}%` }} />
                        ))}
                        {all.map((s) => {
                          const mvTo = !s.out && s._movedTo // 옮긴 수업의 원래 칸
                          const mvFrom = !s.out && s._movedFrom // 옮긴 수업의 새 칸
                          const mk = s.status === '보강' && !mvFrom
                          const pt = !s.out && isPartial(s) // 일부 수업: 왼쪽(수업함)·오른쪽(못 한 시간)으로 나눔
                          const ab = s.status === '결강' && !pt && !mvTo
                          const style = s.out
                            ? { background: OUT_TONE.bg, borderColor: OUT_TONE.bd, borderWidth: 1, borderLeftWidth: 4, borderLeftColor: OUT_TONE.bar, color: OUT_TONE.fg }
                            : mvTo
                              ? { background: '#F3F4F6', borderColor: '#9CA3AF', borderWidth: 1, borderStyle: 'dashed', borderLeftWidth: 3, borderLeftStyle: 'solid', borderLeftColor: line, color: '#6B7280', '--ln': line }
                              : pt
                                ? { background: partialBg(s, 'right', tone.bg), borderColor: ABSENT, borderWidth: 1, borderLeftWidth: 3, borderLeftColor: line, color: tone.fg, '--ln': line }
                                : mvFrom
                                  ? { background: tone.bg, borderColor: MOVED_BLUE, borderWidth: 1.5, borderLeftWidth: 3, borderLeftColor: line, color: tone.fg, '--ln': line }
                                  : { background: mk ? '#fff' : tone.bg, borderColor: tone.bd, borderLeftColor: line, color: tone.fg, '--ln': line }
                          return (
                            <div
                              key={(s.out ? 'o' : 's') + s.id}
                              className={`tt-ev${mk ? ' tt-mk' : ''}${ab ? ' tt-ab' : ''}`}
                              style={{ ...style, left: pct(s.s0), width: `calc(${(((s.s1 - s.s0) / span) * 100).toFixed(3)}% - 1px)` }}
                            >
                              <b>
                                {mk && <span className="tt-tag">보강</span>}
                                {mvFrom && <span className="tt-tag" style={{ background: MOVED_BLUE }}>옮김</span>}
                                {pt && <span className="tt-tag" style={{ background: ABSENT }}>{partialText(s)}</span>}
                                {s.out ? s.label : s.student_name}
                              </b>
                              <small>
                                {s.out && <span className="tt-outtag">외부</span>}
                                {mvTo ? (
                                  `→ ${clock(mvTo.start_time)}`
                                ) : (
                                  <>
                                    {clock(s.start_time)}
                                    <span className="tt-end">~{clock(s.end_time)}</span>
                                  </>
                                )}
                              </small>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function TimetablePrint({ ym, staff, sessions, outside = [], consults = [], unmade = [], ownerName, loadHolidays, toneOf, colorOf, onClose, onlyTeacher, say, inline = false, onPick = null, onConsult = null }) {
  // inline: '시간표 → 한 달' 화면 안에 인쇄와 같은 모양으로 바로 보여줄 때 (인쇄 창 · 그림 만들기 없이)
  const rootRef = useRef(null)
  // 그 달에 수업이 있었던 선생님은 퇴사했어도 인쇄에 넣습니다 (퇴사 전 수업이 종이에서 빠지지 않게)
  const teachers = useMemo(
    () => staff.filter((x) => x.active || sessions.some((s) => s.staff_name === x.name && s.status !== '취소')),
    [staff, sessions]
  )
  // 시간표 화면에서 선생님을 골라둔 채 인쇄를 누르면 그 선생님만 골라진 상태로 엽니다
  const [picked, setPicked] = useState(() => {
    const one = onlyTeacher && teachers.find((t) => t.name === onlyTeacher)
    return new Set(one ? [one.id] : teachers.map((t) => t.id))
  })
  const [hols, setHols] = useState([])
  const [mode, setMode] = useState('grid')
  // 선생님별: 표를 미리 그림으로 찍어 두고, 인쇄할 때는 그 그림만 나가게 합니다.
  //   그림은 어떤 브라우저 · 종이 방향에서도 종이에 맞춰 줄어들 뿐 잘리지 않습니다.
  //   미리 만들어 두므로 [인쇄] 버튼이든 Ctrl+P 든 똑같이 그림이 인쇄됩니다.
  const [imgs, setImgs] = useState(null)
  const [making, setMaking] = useState(false)
  const [imgErr, setImgErr] = useState('')
  // 인쇄용 그림을 다시 만들지 정하는 표시 — 건수뿐 아니라 시각 · 상태가 바뀌어도 다시 만들도록 내용을 요약
  const sig = (list, f) => list.map(f).join(';')
  const snapKey =
    mode + '|' + [...picked].sort().join(',') + '|' + ym + '|' +
    sig(sessions, (s) => `${s.id}${s.d}${s.start_time}${s.end_time}${s.status}${s.staff_name}`) + '|' +
    sig(hols, (h) => `${h.d}${h.staff_id || ''}${h.label || ''}`) + '|' +
    sig(unmade, (u) => `${u.id}${u.made_min || 0}`) + '|' +
    sig(outside, (e) => `${e.id}${e.d}${e.start_time}${e.end_time}${e.label}`) + '|' +
    sig(consults, (e) => `${e.id}${e.d}${e.start_time}${e.label}`)
  useEffect(() => {
    if (mode !== 'grid' || inline) return
    let on = true
    setImgs(null)
    setMaking(true)
    setImgErr('')
    const t = setTimeout(async () => {
      try {
        const { toPng } = await import('html-to-image')
        const nodes = [...(rootRef.current || document).querySelectorAll('.tt-gcap')]
        if (!nodes.length) throw new Error('시간표를 찾지 못함')
        const out = []
        for (const n of nodes) {
          // 12초 안에 못 만들면 멈춘 것으로 보고 알려줍니다
          const shot = toPng(n, {
            pixelRatio: 2, backgroundColor: '#ffffff', width: n.offsetWidth, height: n.offsetHeight,
            skipFonts: true, cacheBust: false, style: { margin: '0', transform: 'none' },
          })
          const url = await Promise.race([
            shot,
            new Promise((_, rej) => setTimeout(() => rej(new Error('시간 초과')), 12000)),
          ])
          if (!url || url.length < 2000) throw new Error('빈 그림')
          out.push(url)
        }
        if (on) setImgs(out)
      } catch (e) {
        if (on) setImgErr(koError((e && e.message) || e) || '알 수 없는 오류')
      }
      if (on) setMaking(false)
    }, 700)
    return () => {
      on = false
      clearTimeout(t)
    }
  }, [snapKey])
  const useImgs = mode === 'grid' && imgs && imgs.length > 0
  const printNow = () => {
    const one = mode === 'grid' && shown.length === 1 ? shown[0].name : null
    printAs(`${ym.replace('-', '년 ')}월 ${one ? one + ' 선생님 ' : mode === 'all' ? '전체 ' : ''}시간표`)
  }

  // 카톡으로 보내실 수 있게 이미지(PNG)로 저장 — 여러 장이면 압축파일(zip)
  //   선생님별: 인쇄용으로 미리 만들어 둔 그림을 그대로 저장 (인쇄와 똑같은 모양)
  //   전체: 주마다 한 장씩 그 자리에서 찍어서 저장
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState(0)
  const saveImages = async () => {
    setSaving(true)
    setProgress(0)
    const mLabel = `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`
    try {
      let files = [] // [{ name, url }]
      if (mode === 'grid') {
        const names = [...(rootRef.current || document).querySelectorAll('.tt-gcap')].map((n) => n.dataset.name || '')
        files = (imgs || []).map((url, i) => ({ name: `${names[i] || i + 1} ${mLabel} 시간표.png`, url }))
      } else {
        const { toPng } = await import('html-to-image')
        const nodes = [...(rootRef.current || document).querySelectorAll('.tt-wrap .tt-page')]
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i]
          const url = await toPng(n, {
            pixelRatio: 2, backgroundColor: '#ffffff', width: n.offsetWidth, height: n.offsetHeight,
            skipFonts: true, cacheBust: false, style: { margin: '0' },
          })
          files.push({ name: `${mLabel} 시간표 ${i + 1}주.png`, url })
          setProgress(i + 1)
        }
      }
      if (!files.length) throw new Error('저장할 그림이 없습니다')
      if (files.length === 1) {
        const a = document.createElement('a')
        a.href = files[0].url
        a.download = files[0].name
        a.click()
        say?.('저장했습니다')
      } else {
        const JSZipMod = await import('jszip')
        const JSZip = JSZipMod.default || JSZipMod
        const zip = new JSZip()
        files.forEach((f) => zip.file(f.name, f.url.split(',')[1], { base64: true }))
        const blob = await zip.generateAsync({ type: 'blob' })
        const a = document.createElement('a')
        a.href = window.URL.createObjectURL(blob)
        a.download = `${mLabel} 시간표 ${mode === 'all' ? '전체(주별)' : '선생님별'} ${files.length}장.zip`
        a.click()
        setTimeout(() => window.URL.revokeObjectURL(a.href), 4000)
        say?.(`${files.length}장을 압축파일로 저장했습니다`)
      }
    } catch (e) {
      say?.('이미지 저장에 실패했습니다', 'err')
    }
    setSaving(false)
    setProgress(0)
  }

  useEffect(() => {
    const [y, m] = ym.split('-').map(Number)
    const last = new Date(y, m, 0).getDate()
    loadHolidays(`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`)
      .then((r) => setHols(r || []))
      .catch(() => setHols([]))
  }, [ym])

  // 센터 전체 휴무 + 선생님 개인 휴무
  const holFor = (t) => {
    const out = {}
    hols.forEach((h) => {
      if (!h.staff_id) out[h.d] = h.label || '휴무'
      else if (h.staff_id === t.id) out[h.d] = h.label || '휴무'
    })
    return out
  }

  const shown = teachers.filter((t) => picked.has(t.id))

  // ── 전체(주별) 계산 ──
  const monthOut = outside.filter((e) => e.d.slice(0, 7) === ym)
  const centerHol = {}
  const leaves = {}
  hols.forEach((h) => {
    if (!h.staff_id) centerHol[h.d] = h.label || '휴무'
    else leaves[`${h.staff_id}|${h.d}`] = h.label || '휴무'
  })
  const live = sessions.filter((s) => s.status !== '취소')
  const allMin = [...live.map((s) => ttMin(s.start_time)), ...monthOut.map((e) => ttMin(e.start_time))]
  const allMax = [...live.map((s) => ttMin(s.end_time)), ...monthOut.map((e) => ttMin(e.end_time))]
  const gSt = allMin.length ? Math.floor(Math.min(...allMin) / 60) * 60 : 9 * 60
  let gEn = allMax.length ? Math.ceil(Math.max(...allMax) / 60) * 60 : 19 * 60
  const gEnAll = allMax.length ? Math.max(...allMax) : 19 * 60
  if (gEn - gSt < 240) gEn = gSt + 240

  const weeks = (() => {
    const [y, m] = ym.split('-').map(Number)
    const last = new Date(y, m, 0).getDate()
    const out = []
    let cur = []
    const isoD = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
    for (let d = 1; d <= last; d++) {
      const x = new Date(y, m - 1, d)
      if (x.getDay() === 1 && cur.length) {
        out.push(cur)
        cur = []
      }
      // 일요일은 그날 수업·보강·외부 일정이 있을 때만 그 주에 넣음 (빠지지 않게)
      if (x.getDay() === 0 && !live.some((s) => s.d === isoD(x)) && !monthOut.some((e) => e.d === isoD(x))) continue
      cur.push(x)
    }
    if (cur.length) out.push(cur)
    return out
  })()

  const pageCount = mode === 'all' ? weeks.length : shown.length

  // 화면 안에 넣을 때는 인쇄용 규칙(@media print)을 빼서, 다른 화면 인쇄에 영향이 없게 합니다
  const ttCss = (css) => (inline ? css.replace(/@media print \{[\s\S]*$/, '') : css)
  const node = (
    <div ref={rootRef} className={`tt-root${useImgs ? ' tt-hasimgs' : ''}${inline ? ' tt-inline' : ''}`}>
      <style>{ttCss(`
        .tt-root { position: fixed; inset: 0; background: #E9EAEC; z-index: 100; overflow: auto; }
        .tt-bar { position: sticky; top: 0; z-index: 2; background: #fff; border-bottom: 1px solid ${C.line};
          padding: 11px 16px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
        .tt-wrap { padding: 16px 12px 40px; overflow-x: auto; }
        .tt-grid-page { padding: 7mm; overflow: hidden; }
        .tt-gh { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; margin-bottom: 6px;
          border-bottom: 2px solid #1F2328; padding-bottom: 5px; }
        .tt-gh b { font-size: 15px; } .tt-gh span { font-size: 12px; color: #4A4F57; }
        .tt-gd { color: #71757C !important; }
        /* 한 달이 한 장에 들어오도록 2단으로 */
        .tt-gwrap { display: flex; gap: 18px; align-items: flex-start; }
        .tt-gfit { flex: 1; min-height: 0; position: relative; overflow: hidden; }
        .tt-gscale { position: absolute; top: 0; left: 0; transform-origin: top left; }
        /* 그림으로 찍을 때 웹글꼴이 빠져도 글자 폭이 같도록 컴퓨터에 있는 글꼴로 고정 */
        .tt-gcap { background: #fff; font-family: 'Malgun Gothic', '맑은 고딕', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif; }
        .tt-gcap .tt-gh b, .tt-gcap .tt-gh span { white-space: nowrap; }
        .tt-gcap .tt-gh { margin-bottom: 10px; padding-bottom: 8px; border-bottom-width: 3px; }
        .tt-gcap .tt-gh b { font-size: 26px; } .tt-gcap .tt-gh span { font-size: 18px; }
        /* 인쇄용 그림 (화면에서는 숨김) */
        .tt-imgs { display: none; }
        .tt-gcol { flex: 1 1 0; min-width: 0; }
        .tt-gw { break-inside: avoid; page-break-inside: avoid; margin-bottom: 3.5mm; border: 0.6px solid #9AA0A6; }
        .tt-gw-head, .tt-gw-body { display: grid; grid-template-columns: 42px repeat(6, minmax(0, 1fr)); }
        .tt-gw-head > div { background: #F2E9C9; border-left: 0.6px solid #9AA0A6; text-align: center; padding: 1px 0 2px; }
        .tt-gw-head > div:first-child { border-left: none; }
        .tt-gw-head > div.tt-ghol { background: #E9A9A2; color: #5A1410; }
        .tt-gw-axis { background: #FAFAFB; border-top: 0.6px solid #9AA0A6; }
        .tt-gw-axis > div { box-sizing: border-box; border-bottom: 0.6px solid #DADDE1; font-size: 7.5px; color: #4A4F57;
          text-align: center; padding-top: 2px; white-space: nowrap; }
        .tt-gw-day { position: relative; border-left: 0.6px solid #9AA0A6; border-top: 0.6px solid #9AA0A6;
          }
        .tt-glines { position: absolute; inset: 0; pointer-events: none; }
        /* 보강 잡아야 할 것 */
        .tt-mk { border: 3px solid #D93025; border-radius: 6px; background: #fff; padding: 10px 14px 12px; }
        .tt-mk-band { margin-top: 2mm; }
        /* 보강 남은 아이가 8명 이상이면 두 줄로 (표가 작아지지 않게) */
        .tt-mk.tt-mk2 { display: grid; grid-template-columns: 1fr 1fr; column-gap: 20px; }
        .tt-mk.tt-mk2 .tt-mk-h { grid-column: 1 / -1; }
        .tt-mk.tt-mk2 .tt-mk-r b { min-width: 0; }
        .tt-mk-band .tt-mk { display: grid; grid-template-columns: 1fr 1fr; column-gap: 24px; }
        .tt-mk-band .tt-mk-h, .tt-mk-band .tt-mk-more { grid-column: 1 / -1; }
        .tt-mk-h { font-size: 22px; font-weight: 800; color: #B3261E; margin-bottom: 6px; }
        .tt-mk-h span { font-size: 17px; margin-left: 10px; }
        .tt-mk-r { display: flex; align-items: center; gap: 10px; padding: 3px 0; white-space: nowrap; overflow: hidden; }
        .tt-mk-cb { flex: none; width: 16px; height: 16px; border: 2.5px solid #1D2023; border-radius: 2px; }
        .tt-mk-r b { flex: none; font-size: 18px; font-weight: 800; color: #1D2023; min-width: 64px; }
        .tt-mk-r em { flex: none; font-style: normal; font-size: 13.5px; font-weight: 800; border-radius: 5px; padding: 1px 7px;
          background: #E6E9ED; color: #1D2023; }
        .tt-mk-r em.tt-mk-t2 { background: #D93025; color: #fff; }
        .tt-mk-r span { font-size: 16px; color: #1D2023; overflow: hidden; text-overflow: ellipsis; }
        .tt-mk-more { font-size: 14px; color: #6B7079; margin-top: 4px; }
        /* 50분 이상 빈 시간 — 칸 왼쪽에 주황 세로줄만 */
        .tt-ggap { position: absolute; left: 2px; width: 5px; box-sizing: border-box; background: #F07C1B; border-radius: 3px; }
        .tt-gcap .tt-gh .tt-glg { margin-left: auto; font-size: 15px; color: #B85A0C; display: inline-flex; align-items: center; gap: 6px; }
        .tt-glg i { display: inline-block; width: 5px; height: 18px; background: #F07C1B; border-radius: 3px; }
        .tt-glines > div { box-sizing: border-box; border-bottom: 0.6px solid #DADDE1; }
        .tt-gw-axis > div.tt-gthin { font-size: 8.5px !important; padding-top: 0; line-height: 1; color: #9AA0A6; }
        .tt-gw-day.tt-ghol { display: flex; align-items: center; justify-content: center; background: #E9A9A2; }
        /* 빨간 날인데 보강 등을 따로 잡은 날: 연분홍 바탕 + 위에 휴일 이름 + 잡은 수업 */
        .tt-gw-day.tt-gholx { background: #FBE3E0; }
        .tt-gholtag { position: absolute; top: 2px; left: 0; right: 0; text-align: center; font-size: 11px; font-weight: 800; color: #A8322A; pointer-events: none; z-index: 1; }
        .tt-gw-day.tt-gempty { background: #F7F8F9; }
        .tt-gblk { position: absolute; box-sizing: border-box; overflow: hidden; margin: 0 !important; padding: 1px 3px !important;
          line-height: 1.08 !important; border-radius: 3px; }
        /* 표 모양 글자 최대로 — 이름 17px · 시간 14px (칸이 좁으면 그 칸만 한 단계씩 줄임) */
        .tt-gblk b { display: block; font-size: 17px !important; font-weight: 800; white-space: nowrap; letter-spacing: -0.3px; overflow: hidden; text-overflow: ellipsis; }
        .tt-gblk small { display: block; font-size: 14px !important; font-weight: 700; opacity: .9 !important; white-space: nowrap; letter-spacing: -0.3px; }
        .tt-gblk.tt-g1 { display: flex; align-items: center; gap: 4px; padding-top: 0 !important; padding-bottom: 0 !important; }
        .tt-gblk.tt-g1 b { flex: 0 1 auto; min-width: 0; }
        .tt-gblk.tt-g1 small { flex: none; }
        .tt-gblk .tt-gtag { font-size: 10.5px !important; padding: 0 3px; margin-right: 3px; }
        .tt-gblk .tt-gnote { color: #B3261E; font-weight: 800; }
        /* 반쪽 칸(결강 옆 보강 등)이 좁을 때: '보강' 딱지 / 이름 / 시간 세 줄 */
        .tt-gblk.tt-g3 { display: block !important; padding-top: 1px !important; line-height: 1.05 !important; }
        .tt-gblk.tt-g3 b, .tt-gblk.tt-g3 small { display: block !important; }
        .tt-gblk.tt-g3 .tt-gtag { display: table; margin: 0 0 1px 0 !important; }
        .tt-gpl { position: absolute; z-index: 3; transform: translate(-100%, -50%); padding: 0 3px; border-radius: 3px; background: #E07B00;
          color: #fff; font-weight: 800; font-size: 9.5px; line-height: 12px; white-space: nowrap; letter-spacing: -0.2px; box-shadow: 0 0 0 1px #fff; }
        .tt-gblk.tt-gout b { font-size: 14.5px !important; } .tt-gblk.tt-gout small { font-size: 12.5px !important; }
        .tt-gblk.tt-gsm b { font-size: 14.5px !important; } .tt-gblk.tt-gsm small { font-size: 12px !important; }
        .tt-gblk.tt-gxs b { font-size: 12.5px !important; } .tt-gblk.tt-gxs small { font-size: 10.5px !important; }
        .tt-gblk.tt-g2n { display: block !important; padding-top: 1px !important; line-height: 1.12 !important; }
        .tt-gblk.tt-g2n b, .tt-gblk.tt-g2n small { display: block !important; }
        .tt-gblk.tt-g2t { display: block !important; padding-top: 0 !important; line-height: 1 !important; }
        .tt-gblk.tt-g2t b { font-size: 9.5px !important; } .tt-gblk.tt-g2t small { font-size: 8.5px !important; }
        .tt-gcap.tt-fsm .tt-gblk:not(.tt-gout):not(.tt-gmk):not(.tt-glane):not(.tt-gplus) b { font-size: 15px !important; } .tt-gcap.tt-fsm .tt-gblk:not(.tt-gout):not(.tt-gmk):not(.tt-glane):not(.tt-gplus) small { font-size: 12.5px !important; }
        .tt-gcap.tt-fxs .tt-gblk:not(.tt-gout):not(.tt-gmk):not(.tt-glane):not(.tt-gplus) b { font-size: 13.5px !important; } .tt-gcap.tt-fxs .tt-gblk:not(.tt-gout):not(.tt-gmk):not(.tt-glane):not(.tt-gplus) small { font-size: 11.5px !important; }
        .tt-gcap.tt-fxxs .tt-gblk:not(.tt-gout):not(.tt-gmk):not(.tt-glane):not(.tt-gplus) b { font-size: 12px !important; } .tt-gcap.tt-fxxs .tt-gblk:not(.tt-gout):not(.tt-gmk):not(.tt-glane):not(.tt-gplus) small { font-size: 10.5px !important; }
        .tt-gblk.tt-gsm .tt-gtag, .tt-gblk.tt-gxs .tt-gtag, .tt-gblk.tt-g2t .tt-gtag { font-size: 9px !important; padding: 0 2px; margin-right: 2px; }
        .tt-gw-axis > div { font-size: 13px !important; font-weight: 700; }
        .tt-gw-head .tt-gdw { font-size: 13px; } .tt-gw-head .tt-gdt { font-size: 15px; }
        .tt-gw-head, .tt-gw-body { grid-template-columns: 48px repeat(var(--ND, 6), minmax(0, 1fr)) !important; }
        .tt-gw-day.tt-ghol span { font-size: 15px; font-weight: 800; }
        .tt-gtbl { width: 100%; border-collapse: collapse; table-layout: fixed; }
        .tt-gtbl th, .tt-gtbl td { border: 0.6px solid #9AA0A6; height: 23px; vertical-align: top; padding: 1px; }
        .tt-gtbl th { background: #F2E9C9; height: 19px; padding: 0; }
        .tt-gdw { font-size: 8.5px; font-weight: 700; } .tt-gdt { font-size: 9.5px; font-weight: 700; }
        .tt-gt { width: 42px; background: #FAFAFB; font-size: 7.5px; color: #4A4F57; text-align: center;
          vertical-align: middle !important; white-space: nowrap; }
        .tt-gempty { background: #F7F8F9; }
        .tt-ghol { background: #E9A9A2 !important; color: #5A1410; font-size: 10px; font-weight: 700;
          text-align: center; vertical-align: middle !important; }
        .tt-gcell { border-radius: 2px; padding: 2px 3px; margin-bottom: 1px; line-height: 1.15; }
        .tt-gcell b { display: block; font-size: 9px; font-weight: 700; }
        .tt-gcell small { font-size: 7.5px; opacity: .85; }
        .tt-gmk { border: 1px dashed #E07B00; }
        .tt-gtag { font-size: 8px; background: #E07B00; color: #fff; border-radius: 2px;
          padding: 0 3px; margin-right: 3px; vertical-align: 1px; }
        .tt-gab { text-decoration: line-through; opacity: .55; }
        /* 표 모양 결강: 빨간 테두리 + 빗금, 시간 대신 '결강' */
        .tt-gblk.tt-gab { text-decoration: none; opacity: 1; border: 2px solid #D93025 !important; color: #B3261E !important;
          background: repeating-linear-gradient(135deg, #FDE3E0 0, #FDE3E0 6px, #fff 6px, #fff 12px) !important; }
        .tt-gblk.tt-gab small { font-weight: 800; opacity: 1 !important; }
        /* 일부 수업: 결강 칸과 같은 빨간 테두리, 수업한 위쪽은 초록 · 못 한 아래쪽은 빗금 */
        .tt-gblk.tt-gpart { text-decoration: none; opacity: 1; }
        .tt-gadj { margin-left: 3px; color: #8A8F98; font-weight: 800; font-size: .8em; }
        .tt-gpin-xs { margin-left: 2px; color: ${ABSENT}; font-weight: 800; font-size: .7em; }
        .tt-gpin { display: inline-block; margin-left: 3px; padding: 0 3px; border-radius: 3px; background: ${ABSENT}; color: #fff; font-weight: 800; font-size: .9em; line-height: 1.25; }
        .tt-gpbar { position: absolute; z-index: 3; height: 11px; border-radius: 2px; background: #FDE3E0; overflow: hidden; box-shadow: 0 0 0 1px #fff; }
        .tt-gpbar i { position: absolute; left: 0; top: 0; bottom: 0; background: ${ABSENT}; }
        .tt-gpbar em { position: absolute; left: 4px; top: 0; font-style: normal; font-size: 9.5px; font-weight: 800; color: #fff; line-height: 11px; white-space: nowrap; }
        /* 옮긴 수업의 원래 칸: 회색 점선 · 흐린 글씨 '→ 새 시간' */
        .tt-gblk.tt-gmv0 { background: #F3F4F6 !important; color: #6B7280 !important; border: 1px dashed #9CA3AF !important; }
        .tt-gout { background: #F3F4F6; color: #111827; border: 1px solid #D1D5DB; border-left: 4px solid #374151; border-radius: 2px; padding: 2px 3px; margin-bottom: 1px; line-height: 1.15; }
        .tt-gout b { display: block; font-size: 8.5px; font-weight: 900; color: #000; } .tt-gout small { font-size: 7.5px; opacity: 1; color: #111827; font-weight: 700; }
        .tt-gout.tt-gcon { background: #fff; border: 1.5px dashed #D4728A; border-left: 1.5px dashed #D4728A; }
        .tt-gout.tt-gcon b { color: #B0506B; } .tt-gout.tt-gcon small { color: #D4728A; }
        .tt-gout.tt-gcon.tt-gcx { background: #F4F2F3; border-color: #BDB6B9; }
        .tt-gout.tt-gcx b, .tt-gout.tt-gcx small { color: #857D81; }
        .tt-page { width: 297mm; height: 210mm; margin: 0 auto 10mm; background: #fff; padding: 6mm 8mm;
          box-shadow: 0 1px 4px rgba(0,0,0,.12); display: flex; flex-direction: column; box-sizing: border-box; color: ${C.ink}; }
        .tt-ph { display: flex; align-items: baseline; gap: 8px; margin-bottom: 2mm; flex-wrap: wrap; row-gap: 2px; }
        .tt-ph b, .tt-ph > span { white-space: nowrap; }
        .tt-ph b { font-size: 16px; }
        .tt-ph > span { font-size: 14px; color: ${C.sub}; }
        .tt-lg { margin-left: auto; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px 11px; font-size: 11px !important; align-items: center; white-space: normal !important; }
        .tt-lg > span { white-space: nowrap; }
        .tt-lg i { display: inline-block; width: 22px; height: 10px; border-radius: 2px; vertical-align: -1px; margin-right: 4px; }
        .tt-tbl { flex: 1; display: flex; flex-direction: column; border-top: 1.5px solid ${C.ink}; min-height: 0; }
        .tt-axis, .tt-row { display: grid; grid-template-columns: 20mm 1fr; }
        .tt-axis { border-bottom: 1.5px solid ${C.ink}; }
        .tt-axis .tt-lane { height: 16px; }
        .tt-tk { position: absolute; top: 1px; font-size: 10px; color: ${C.sub}; transform: translateX(-50%); white-space: nowrap; }
        .tt-row { flex: 1; min-height: 0; border-bottom: 1px solid #E3E5E8; }
        .tt-row.tt-wk { border-top: 1.5px solid #9AA0A6; }
        .tt-dt { font-size: 11.5px; font-weight: 700; display: flex; align-items: center; gap: 4px; padding-left: 3px;
          border-right: 1px solid #D9DBDF; }
        .tt-dt i { font-style: normal; font-weight: 500; color: #8A8F98; }
        .tt-dt.tt-sat i { color: #2E6FD0; }
        .tt-lane { position: relative; margin-right: 6mm; }
        .tt-vl { position: absolute; top: 0; bottom: 0; border-left: 1px solid #EFF0F2; }
        .tt-vl:not(.tt-h) { display: none; }
        .tt-vl.tt-h { border-left-color: #ECEEF1; }
        .tt-gap { position: absolute; bottom: 2px; height: 3px; background: #E9B93A; border-radius: 2px; }
        .tt-ev { position: absolute; top: 1.5px; bottom: 1.5px; border-radius: 3px; padding: 0 4px; overflow: hidden;
          white-space: nowrap; display: flex; flex-direction: column; justify-content: center; align-items: flex-start;
          border: 0 solid; border-left-width: 3px; }
        .tt-ev b { font-size: 11px; line-height: 1.12; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
        .tt-ev small { font-size: 9px; line-height: 1.12; opacity: .85; display: flex; align-items: center; gap: 3px; max-width: 100%; overflow: hidden; }
        .tt-ev.tt-mk { border: 1.5px dashed #E07B00 !important; border-left: 3px solid var(--ln, #999) !important; background: #fff !important; }
        .tt-ev small { opacity: .8; }
        .tt-ev.tt-ab { opacity: .55; }
        .tt-ev.tt-ab b { text-decoration: line-through; }
        .tt-tag { font-size: 9.5px; font-weight: 700; color: #fff; background: #E07B00; border-radius: 99px; padding: 0 4px; flex: none; font-size: 8.5px !important; line-height: 1.3; }
        .tt-row.tt-off .tt-lane { background: repeating-linear-gradient(135deg, #F6C9D3 0px, #F6C9D3 4px, #FFFFFF 4px, #FFFFFF 10px); }
        .tt-row.tt-off .tt-dt { color: #AE2340; }
        .tt-axis3 { grid-template-columns: 17mm 15mm 1fr; }
        .tt-day { display: grid; grid-template-columns: 17mm 1fr; border-bottom: 1.5px solid #9AA0A6; min-height: 0; }
        .tt-dl { font-size: 12.5px; font-weight: 700; display: flex; flex-direction: column; justify-content: center;
          padding-left: 3px; border-right: 1px solid #D9DBDF; }
        .tt-dl i { font-style: normal; font-size: 11px; color: #8A8F98; font-weight: 500; }
        .tt-dl.tt-sat i { color: #2E6FD0; }
        .tt-dayoff .tt-lane { background: repeating-linear-gradient(135deg, #F6C9D3 0px, #F6C9D3 4px, #FFFFFF 4px, #FFFFFF 10px); }
        .tt-dayoff .tt-dl { color: #AE2340; }
        .tt-subs { display: flex; flex-direction: column; min-height: 0; }
        .tt-sub { flex: 1; display: grid; grid-template-columns: 15mm 1fr; border-bottom: 1px solid transparent; min-height: 0; }
        .tt-sub:last-child { border-bottom: none; }
        .tt-tn { font-size: 10.5px; font-weight: 700; display: flex; align-items: center; padding-left: 4px; border-right: 1px solid #E3E5E8; }
        .tt-outtag { font-size: 9px; font-weight: 700; color: #4B5563; flex: none; }
        .tt-day .tt-ev b { font-size: 10.5px; }
        .tt-row .tt-ev { top: 1px; bottom: 1px; }
        .tt-row .tt-ev b { font-size: 10.5px; line-height: 1.02; }
        .tt-row .tt-ev small { font-size: 8.5px; line-height: 1.02; margin-top: 1px; }
        .tt-end { opacity: .6; margin-left: -2px; }
        .tt-ev b .tt-tag { margin-right: 3px; vertical-align: 1px; }
        .tt-row .tt-tag { font-size: 7.5px !important; line-height: 1.2; padding: 0 3px; }
        .tt-lbl-s { font-size: 10px !important; padding: 0 7px !important; }
        .tt-lbl { position: absolute; left: 8px; top: 50%; transform: translateY(-50%); font-size: 11px; font-weight: 700;
          color: #fff; background: #C8324F; border-radius: 99px; padding: 1px 9px; }
        /* 이름 붙인 페이지 — 다른 화면의 @page 규칙과 섞이지 않고 무조건 A4 가로 */
        @page ttland { size: A4 landscape; margin: 7mm; }
        @media print {
          /* 종이 크기에 고정하지 않고, 인쇄 영역 폭에 맞춰 줄어들게 합니다.
             브라우저·프린터마다 여백과 배율 계산이 달라도 잘리지 않습니다. */
          @page { size: A4 landscape; margin: 7mm; }
          .tt-page { page: ttland; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important;
            margin: 0 !important; padding: 0 !important; min-width: 0 !important; }
          body > *:not(.tt-root) { display: none !important; }
          .tt-root { position: static !important; overflow: visible !important; background: #fff; inset: auto; }
          .tt-bar { display: none !important; }
          .tt-wrap { padding: 0 !important; overflow: visible !important; }
          .tt-page { width: 100% !important; height: auto !important; aspect-ratio: 283 / 194;
            max-height: 100vh; margin: 0 !important; padding: 0 !important; box-shadow: none;
            page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid;
            -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .tt-page:last-child { page-break-after: auto; break-after: auto; }
          /* [N장 인쇄]로 만든 그림이 있으면 그림만 인쇄 */
          .tt-root.tt-hasimgs .tt-wrap { display: none !important; }
          .tt-root.tt-hasimgs .tt-imgs { display: block !important; }
          .tt-imgpage { page: ttland; break-after: page; page-break-after: always; break-inside: avoid; }
          .tt-imgpage:last-child { break-after: auto; page-break-after: auto; }
          .tt-imgpage img { display: block; width: 100%; height: auto; max-height: 194mm; object-fit: contain; margin: 0 auto; }
        }
      `)}</style>
      {inline && (
        <style>{`
          .tt-root.tt-inline { position: static; inset: auto; background: transparent; overflow: visible; z-index: auto; }
          .tt-inline .tt-wrap { padding: 0 0 20px; }
          .tt-inline .tt-page { margin: 0 0 14px; box-shadow: 0 1px 4px rgba(0,0,0,.10); }
        `}</style>
      )}

      {!inline && (
      <div className="tt-bar">
        <div style={{ fontSize: 15, fontWeight: 700 }}>
          {ym.replace('-', '년 ')}월 시간표 인쇄
          {/* 새 파일이 제대로 올라갔는지 확인용 — 브라우저가 옛 파일을 기억하고 있으면 이 표시가 안 보입니다 */}
          {/* ★ [4차 시간표 35] 확인용 'v1014-40' 표시 뺌 */}
          {mode === 'grid' && (
            <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 500, color: imgErr ? C.danger : useImgs ? '#1F7A45' : C.mut }}>
              {imgErr ? `그림 실패: ${imgErr.slice(0, 60)}` : useImgs ? `그림 준비됨 ${imgs.length}장` : '그림 만드는 중'}
              {/* ★ [4차 시간표 35] '화면 N%' 뺌 */}
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 9 }}>
          {[['grid', '선생님별'], ['all', '전체']].map(([k, l]) => (
            <button
              key={k}
              onClick={() => setMode(k)}
              style={{
                border: 'none', cursor: 'pointer', padding: '6px 14px', borderRadius: 7, fontSize: 13, fontWeight: 700,
                background: mode === k ? '#fff' : 'transparent', color: mode === k ? C.ink : C.sub,
                boxShadow: mode === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
              }}
            >
              {l}
            </button>
          ))}
        </div>
        {mode === 'grid' && (
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginLeft: 6 }}>
          {teachers.map((t) => {
            const on = picked.has(t.id)
            return (
              <button
                key={t.id}
                onClick={() => {
                  const n = new Set(picked)
                  on ? n.delete(t.id) : n.add(t.id)
                  setPicked(n)
                }}
                style={{
                  border: `1px solid ${on ? colorOf(t.name) : C.line}`,
                  background: on ? toneOf(t.name).bg : '#fff',
                  color: on ? toneOf(t.name).fg : C.mut,
                  borderRadius: 99, padding: '5px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
                }}
              >
                {on ? '✓ ' : ''}
                {t.name}
              </button>
            )
          })}
        </div>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 7 }}>
          {mode === 'grid' && imgErr && (
            <span style={{ fontSize: 12, color: C.danger, alignSelf: 'center' }} title={imgErr}>
              그림 만들기 실패 — 화면 그대로 인쇄됩니다 ({imgErr.slice(0, 40)})
            </span>
          )}
          <Btn disabled={!pageCount || saving || (mode === 'grid' && (making || !useImgs))} onClick={saveImages}>
            {saving ? (progress ? `저장 중 ${progress}/${pageCount}` : '저장 중…') : '이미지 저장'}
          </Btn>
          <Btn variant="primary" disabled={!pageCount || (mode === 'grid' && making)} onClick={printNow}>
            {mode === 'grid' && making ? '인쇄 준비 중…' : `${pageCount}장 인쇄`}
          </Btn>
          <Btn onClick={onClose}>닫기</Btn>
        </div>
      </div>
      )}

      <div className="tt-wrap">
        {mode === 'all' &&
          weeks.map((days, i) => (
            <WeekSheet
              key={i}
              ym={ym}
              days={days}
              weekNo={i + 1}
              teachers={teachers}
              sessions={live}
              outside={monthOut}
              holidays={centerHol}
              leaves={leaves}
              toneOf={toneOf}
              colorOf={colorOf}
              ownerName={ownerName}
              st={gSt}
              en={gEn}
            />
          ))}
        {mode === 'grid' && shown.map((t) => (
          <TeacherGrid
            key={t.id}
            ym={ym}
            teacher={t}
            tone={{ ...toneOf(t.name), line: colorOf(t.name) }}
            holidays={holFor(t)}
            sessions={sessions.filter((s) => s.staff_name === t.name && s.status !== '취소')}
            outside={t.name === ownerName ? [...outside, ...consults].filter((e) => e.d.slice(0, 7) === ym) : []}
            endHour={gEnAll > 19 * 60 + 15 ? Math.ceil(gEnAll / 60) : 19 /* 7시를 15분 이하로 넘기면 줄을 늘리지 않음 */}
            unmade={unmade.filter((u) => u.staff_name === t.name)}
            onPick={inline ? onPick : null}
            onConsult={inline && t.name === ownerName ? onConsult : null}
          />
        ))}
        {mode === 'grid' && !shown.length && (
          <div style={{ textAlign: 'center', color: C.sub, padding: 40 }}>뽑을 선생님을 골라 주세요.{/* ★ [4차 검토] 띄어쓰기 */}</div>
        )}
      </div>
      {useImgs && (
        <div className="tt-imgs">
          {imgs.map((u, i) => (
            <div key={i} className="tt-imgpage">
              <img src={u} alt="" />
            </div>
          ))}
        </div>
      )}
    </div>
  )
  return inline ? node : createPortal(node, document.body)
}


/* ═════════════════ AddSession.jsx ═════════════════ */

const ADD_DOW = ['일', '월', '화', '수', '목', '금', '토']

/* ================= 보강 (선생님별 → 달별) ================= */
let makeupTabMemo = 'todo' // 보강 화면에서 마지막으로 본 탭 (이 창에서만 기억)

function MakeupLog({ rows, loadErr = false, staffOrder = [], activeNames = [], ownerName, toneOf, busy, isAdmin, unmade = [], onMakeup, onAdd, onFix }) {
  const rank = (n) => (n === ownerName ? -1 : staffOrder.indexOf(n) < 0 ? 99 : staffOrder.indexOf(n))
  const md = (d) => (d ? d.slice(5).replace('-', '/') : '')
  const hm2 = (t) => clock(t)
  const canBook = useMemo(() => new Set(unmade.map((x) => x.id)), [unmade])
  // 1분마다 다시 그려서, 보강 시작 시각이 지나면 '예정'에서 '끝'으로 넘어가게
  const [, setTick] = useState(0)
  useEffect(() => {
    const iv = setInterval(() => setTick((n) => n + 1), 60000)
    return () => clearInterval(iv)
  }, [])
  // 보강 날짜가 아직 안 온 것은 '보강 예정' — 그 날짜(시작 시각)가 지나야 '보강 끝'으로 넘어갑니다
  const nowIso = isoOf(new Date())
  const nowHm = `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`
  const isPlanned = (r) => !!r.makeup_d && (r.makeup_d > nowIso || (r.makeup_d === nowIso && hhmm(r.makeup_start) > nowHm))
  // '이 날만 시간 바꾸기'(결강한 날 = 보강한 날 · 일부 수업 아님)는 진짜 보강이 아니라 '보강 예정 · 보강 끝'에서 뺌
  //   (시간 바꾼 날은 시간표 · 출결 · 급여 내역에 '옮김'으로 보임)
  const isMoveRow = (r) =>
    !!r.makeup_d && r.makeup_d === r.absent_d && !(Number(r.done_min) > 0) &&
    (r.makeup_note == null || String(r.makeup_note).startsWith(MOVE_NOTE))

  // 탭: 'todo' 잡아야 함 · 'plan' 예정 · 'done' 끝 — 보강을 잡거나 고친 뒤 화면을 다시 불러와도 보던 탭 그대로
  const [stTab, setStTabRaw] = useState(() => makeupTabMemo)
  const setStTab = (k) => {
    makeupTabMemo = k
    setStTabRaw(k)
  }
  const narrowMk = useNarrow(760)               // 휴대폰처럼 좁으면 선생님 칸을 위아래로
  // '보강 끝': 보강한 달마다 한 줄 · 해마다 한 줄 — 펼친 해 · 달 (null = 처음 모양: 가장 최근 해와 그 해 가장 최근 달만 펼침)
  const [openDoneYears, setOpenDoneYears] = useState(null)
  const [openDoneMonths, setOpenDoneMonths] = useState(null)
  const W7 = ['일', '월', '화', '수', '목', '금', '토']
  const dlabel = (iso) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8))}(${W7[new Date(iso + 'T00:00:00').getDay()]})`
  const tone = (n) => (toneOf ? toneOf(n) : { bg: '#F2F3F5', fg: C.sub })

  const allTodo = rows.filter((r) => !r.makeup_d).length
  const allPlan = rows.filter((r) => isPlanned(r) && !isMoveRow(r)).length
  const allDone = rows.filter((r) => r.makeup_d && !isMoveRow(r)).length - allPlan

  const buttons = (r) => (
    <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
      {!r.makeup_d && isAdmin && canBook.has(r.absent_id) && (
        <Btn variant="primary" disabled={busy} onClick={() => onMakeup(r)} style={{ padding: '5px 12px', fontSize: 12, whiteSpace: 'nowrap' }}>
          보강 잡기
        </Btn>
      )}
      {/* 잡아 둔 보강 고치기 (다른 날로 옮기기 · 지우기) */}
      {isAdmin && onFix && (r.makeup_d || r.made_min > (Number(r.done_min) || 0)) && (
        <Btn disabled={busy} onClick={() => onFix(r)} style={{ padding: '5px 12px', fontSize: 12, whiteSpace: 'nowrap' }}>
          고치기
        </Btn>
      )}
    </span>
  )
  // 일부 수업(그날 한 시간이 있음)은 '일부 ○분' 딱지 + 남은 분 / 나눠 보강 중이면 남은 분
  const partBadge = (r) =>
    !r.makeup_d && r.made_min > 0 && (
      <>
        {Number(r.done_min) > 0 && (
          <span style={{ fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap', ...PARTIAL_TAG }}>
            일부 수업 · {r.absent_min}분 중 {r.done_min}분 함
          </span>
        )}
        <span style={{ fontSize: 11.5, color: '#8A5A00', background: '#FEF6E7', borderRadius: 99, padding: '2px 8px', whiteSpace: 'nowrap' }}>
          {r.made_min > (Number(r.done_min) || 0) ? '나눠 보강 중 · ' : ''}남은 {Math.max((r.absent_min || 0) - r.made_min, 0)}분
        </span>
      </>
    )

  if (rows.length === 0)
    return (
      <div>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 12 }}>보강</div>
        {loadErr ? (
          <Empty>보강 목록을 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.</Empty>
        ) : (
          <Empty>결강 기록이 없습니다.</Empty>
        )}
      </div>
    )

  // ── 모양 C: 상태는 탭, 탭 안에서는 선생님이 모두 나란히 ──
  {
    const pick = stTab === 'todo' ? rows.filter((r) => !r.makeup_d) : stTab === 'plan' ? rows.filter((r) => isPlanned(r) && !isMoveRow(r)) : rows.filter((r) => r.makeup_d && !isPlanned(r) && !isMoveRow(r))
    const sorter =
      stTab === 'todo'
        ? (a, b) => (a.absent_d + a.absent_start).localeCompare(b.absent_d + b.absent_start)
        : stTab === 'plan'
          ? (a, b) => (a.makeup_d + hhmm(a.makeup_start)).localeCompare(b.makeup_d + hhmm(b.makeup_start))
          : (a, b) => b.makeup_d.localeCompare(a.makeup_d)
    // 지금 일하는 선생님은 할 일이 없어도 모두 칸을 보여줌 (+ 그만둔 선생님 기록이 있으면 그 칸도)
    const names = [...new Set([...activeNames, ...pick.map((r) => r.staff_name)])].sort((a, b) => rank(a) - rank(b))
    const tabsDef = [
      ['todo', '보강 잡아야 함', allTodo, '#FDECEF', C.danger],
      ['plan', '보강 예정', allPlan, '#EEF3FD', '#254B8C'],
      ['done', '보강 끝', allDone, '#EDF7F1', '#1F5B3A'],
    ]
    const cur = tabsDef.find((t) => t[0] === stTab)
    // 달 이름: 올해면 '11월', 지난해 이전이면 '2026년 12월'
    const thisYear = nowIso.slice(0, 4)
    const moLabel = (ym) => (ym.slice(0, 4) === thisYear ? `${Number(ym.slice(5, 7))}월` : `${ym.slice(0, 4)}년 ${Number(ym.slice(5, 7))}월`)
    const mini = (r) => (
      <div key={r.absent_id} style={{ background: '#fff', border: `1px solid ${C.line}`, borderRadius: 10, padding: '9px 10px', marginBottom: 7 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 14, fontWeight: 800 }}>{r.student_name}</span>
          {stTab === 'todo' && (
            <span style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 700, color: daysSince(r.absent_d) >= 14 ? C.danger : C.mut, whiteSpace: 'nowrap' }}>
              {/* 아직 안 온 날(미리 결강 처리)은 '○일 뒤', 오늘은 '오늘' */}
              {daysSince(r.absent_d) < 0 ? `${-daysSince(r.absent_d)}일 뒤` : daysSince(r.absent_d) === 0 ? '오늘' : `${daysSince(r.absent_d)}일 지남`}
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: stTab === 'todo' ? C.danger : C.sub, marginTop: 2 }}>
          {dlabel(r.absent_d)} {clock(r.absent_start)} {Number(r.done_min) > 0 ? '일부 수업' : '결강'}
        </div>
        {r.makeup_d && (
          <div style={{ fontSize: 12.5, fontWeight: 700, color: stTab === 'plan' ? '#254B8C' : '#1F5B3A', marginTop: 2 }}>
            → {dlabel(r.makeup_d)} {clock(r.makeup_start)} 보강
          </div>
        )}
        {(partBadge(r) || r.by_other) && (
          <div style={{ marginTop: 4, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
            {partBadge(r)}
            {r.by_other && <span style={{ fontSize: 11.5, color: C.sub }}>{r.makeup_staff} 선생님이 함</span>}
          </div>
        )}
        {isAdmin && (canBook.has(r.absent_id) || r.makeup_d || r.made_min > 0) && (
          <div style={{ display: 'flex', marginTop: 7 }}>{buttons(r)}</div>
        )}
      </div>
    )
    // '보강 끝': 보강한 달마다 한 줄 (그 안에 선생님 칸), 해마다 한 줄 — 가장 최근 해 · 그 해 가장 최근 달만 펼쳐 둠
    let doneBands = null
    if (stTab === 'done') {
      const byYm = {}
      pick.forEach((r) => {
        const k = String(r.makeup_d).slice(0, 7)
        ;(byYm[k] = byYm[k] || []).push(r)
      })
      const yms = Object.keys(byYm).sort((a, b) => b.localeCompare(a))
      const yrs = [...new Set(yms.map((k) => k.slice(0, 4)))]
      const yOpen = (y) => (openDoneYears ? openDoneYears.has(y) : y === yrs[0])
      const mOpen = (k) => (openDoneMonths ? openDoneMonths.has(k) : k === yms[0])
      const flip = (cur0, init, setter, key) => {
        const s = new Set(cur0 || init)
        if (s.has(key)) s.delete(key)
        else s.add(key)
        setter(s)
      }
      const band = { width: '100%', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', textAlign: 'left', color: C.ink, flexWrap: 'wrap' }
      doneBands = (
        <div>
          {yrs.map((y) => {
            const ymsY = yms.filter((k) => k.startsWith(y))
            const cnt = ymsY.reduce((a, k) => a + byYm[k].length, 0)
            return (
              <div key={y} style={{ marginBottom: 10 }}>
                <button
                  onClick={() => flip(openDoneYears, yrs.length ? [yrs[0]] : [], setOpenDoneYears, y)}
                  style={{ ...band, padding: '9px 12px', marginBottom: 8, background: '#fff', border: '1px solid #D3D1C7', borderRadius: 9, fontSize: 13.5 }}
                >
                  <b>{yOpen(y) ? '▾' : '▸'} {y}년</b>
                  <span style={{ fontSize: 12.5, color: C.sub }}>· 보강 {cnt}건</span>
                </button>
                {yOpen(y) &&
                  ymsY.map((k) => {
                    const list = byYm[k]
                    const namesM = [...new Set([...activeNames, ...list.map((r) => r.staff_name)])].sort((a, b) => rank(a) - rank(b))
                    const per = namesM.map((n) => [n, list.filter((r) => r.staff_name === n).length]).filter(([, c]) => c > 0)
                    const open = mOpen(k)
                    return (
                      <div key={k} style={{ marginLeft: narrowMk ? 0 : 14, marginBottom: 8 }}>
                        <button
                          onClick={() => flip(openDoneMonths, yms.length ? [yms[0]] : [], setOpenDoneMonths, k)}
                          style={{ ...band, padding: '8px 11px', marginBottom: open ? 8 : 0, background: '#fff', border: `1px solid ${C.line}`, borderRadius: 9, fontSize: 13 }}
                        >
                          <b>{open ? '▾' : '▸'} {Number(k.slice(5, 7))}월</b>
                          <span style={{ fontSize: 12.5, color: C.sub }}>
                            · {list.length}건{!open && per.length ? ` · ${per.map(([n, c]) => `${n} ${c}`).join(' · ')}` : ''}
                          </span>
                        </button>
                        {open && (
                          <div style={{ display: 'grid', gridTemplateColumns: narrowMk ? '1fr' : `repeat(${Math.max(namesM.length, 1)}, minmax(0, 1fr))`, gap: 10, alignItems: 'start' }}>
                            {namesM.map((n) => {
                              const items = list.filter((r) => r.staff_name === n).sort(sorter)
                              return (
                                <div key={n} style={{ background: tone(n).bg, borderRadius: 12, padding: 9, minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '2px 3px 8px', color: tone(n).fg }}>
                                    <span style={{ fontSize: 14, fontWeight: 800 }}>{n}</span>
                                    <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 800 }}>{items.length}건</span>
                                  </div>
                                  {items.length ? items.map(mini) : (
                                    <div style={{ fontSize: 12.5, color: C.mut, background: '#fff', borderRadius: 10, padding: '10px', textAlign: 'center' }}>없음</div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
              </div>
            )
          })}
          {!yms.length && <Empty>보강 끝 없습니다.</Empty>}
        </div>
      )
    }
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>보강</div>
          <span style={{ fontSize: 12.5, color: C.sub }}>보강은 결강 칸의 <b>보강 잡기</b>로 넣고, 잡은 보강은 <b>고치기</b>로 옮기거나 지웁니다.</span>
        </div>
        {loadErr && (
          <div style={{ fontSize: 12.5, color: C.danger, background: '#FDECEF', borderRadius: 8, padding: '7px 10px', marginBottom: 10 }}>
            보강 목록을 새로 불러오지 못해 전에 불러온 목록을 보여 주고 있습니다. 잠시 뒤 새로고침해 주세요.
          </div>
        )}
        {/* 탭: 숫자가 큰 단추 세 개 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginBottom: 14 }}>
          {tabsDef.map(([k, label, n, bg, fg]) => {
            const on = stTab === k
            return (
              <button
                key={k}
                onClick={() => setStTab(k)}
                style={{
                  background: on ? bg : '#fff', border: `2px solid ${on ? fg : C.line}`, borderRadius: 12, padding: '11px 16px',
                  display: 'flex', alignItems: 'baseline', gap: 8, cursor: 'pointer', textAlign: 'left',
                }}
              >
                <span style={{ fontSize: 13.5, fontWeight: 800, color: on ? fg : C.sub }}>{label}</span>
                <span style={{ marginLeft: 'auto', fontSize: 26, fontWeight: 800, color: n ? fg : C.mut }}>{n}</span>
                <span style={{ fontSize: 13, color: on ? fg : C.sub }}>건</span>
              </button>
            )
          })}
        </div>
        {/* 선생님 칸: 모두 나란히 — '보강 끝'은 아래에서 달마다 묶어 따로 그림 */}
        {stTab === 'done' ? doneBands : (
        <div style={{ display: 'grid', gridTemplateColumns: narrowMk ? '1fr' : `repeat(${Math.max(names.length, 1)}, minmax(0, 1fr))`, gap: 10, alignItems: 'start' }}>
          {names.map((n) => {
            const items = pick.filter((r) => r.staff_name === n).sort(sorter)
            return (
              <div key={n} style={{ background: tone(n).bg, borderRadius: 12, padding: 9, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, padding: '2px 3px 8px', color: tone(n).fg }}>
                  <span style={{ fontSize: 14, fontWeight: 800 }}>{n}</span>
                  <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 800 }}>{items.length}건</span>
                </div>
                {items.length ? (
                  // '보강 잡아야 함': 결강한 달이 바뀌는 곳에 달 이름 줄을 끼움 (접지 않음 — 오래된 결강이 숨지 않게)
                  stTab === 'todo'
                    ? items.map((r, i) => {
                        const k = String(r.absent_d).slice(0, 7)
                        const showMo = i === 0 || String(items[i - 1].absent_d).slice(0, 7) !== k
                        return (
                          <React.Fragment key={r.absent_id}>
                            {showMo && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#5F5E5A', margin: i === 0 ? '0 2px 5px' : '8px 2px 5px' }}>
                                {moLabel(k)} 결강
                                <span style={{ flex: 1, height: 1, background: 'rgba(0,0,0,0.12)' }} />
                              </div>
                            )}
                            {mini(r)}
                          </React.Fragment>
                        )
                      })
                    : items.map(mini)
                ) : (
                  <div style={{ fontSize: 12.5, color: C.mut, background: '#fff', borderRadius: 10, padding: '10px', textAlign: 'center' }}>
                    {stTab === 'todo' ? '잡을 보강 없음' : '없음'}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        )}
        {pick.length === 0 && names.length === 0 && <Empty>{cur[1]} 없습니다.</Empty>}
      </div>
    )
  }

}

// 보강 고치기 창: 한 결강에 잡힌 보강(나눠 보강이면 여러 개)을 보여 주고 다른 날로 옮기거나 지웁니다
// 네이버 캘린더 연결 — 선생님별 · 외부 일정 주소를 복사하는 창 (보기 전용, 관리자만)
function CalendarLinkModal({ onClose, say, colorOf }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [copied, setCopied] = useState(null)
  const [busy, setBusy] = useState(false)
  const load = () =>
    loadCalendarFeeds()
      .then((r) => setRows(r || []))
      .catch((e) => {
        const m = e?.message || String(e)
        setErr(/calendar_feed_list/i.test(m) ? '서버에 네이버 캘린더 연결이 아직 준비되지 않았습니다' : koError(m))
      })
  useEffect(() => {
    load()
  }, [])
  const copy = async (r) => {
    const url = `${SUPABASE_URL}/functions/v1/calendar-ics/${r.token}.ics`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(r.key)
    } catch (e) {
      // 복사가 막힌 브라우저면 직접 복사할 수 있게 보여 줌
      await askChoice({ title: `${r.name} 주소`, body: url, buttons: [] })
    }
  }
  const reset = async () => {
    const pick = await askChoice({
      title: '새 주소로 모두 바꿀까요?',
      body: '예전 주소는 바로 막힙니다. 네이버 캘린더에 넣어 둔 것도 더는 바뀌지 않으니, 지우고 새 주소를 다시 넣어야 합니다.',
      buttons: [{ label: '모두 바꾸기', value: 'ok', primary: true }],
    })
    if (pick !== 'ok') return
    setBusy(true)
    try {
      await resetCalendarFeeds()
      setCopied(null)
      await load()
      say('새 주소로 바꿨습니다')
    } catch (e) {
      say(koError(e?.message || String(e)), 'err')
    }
    setBusy(false)
  }
  const seen = (t) =>
    t
      ? `마지막으로 가져간 때 ${new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
      : '아직 연결 안 함'
  return (
    <Modal onClose={onClose} max={420}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>네이버 캘린더 연결</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.6 }}>
          주소를 복사해 네이버 캘린더의 'URL로 구독하기'에 한 번만 붙여 넣으세요. 주소를 아는 사람은 일정을 볼 수 있으니 다른 분께 보내지 마세요.
        </div>
      </div>
      <div style={{ padding: '6px 18px 16px' }}>
        {err ? (
          <Empty>{err}</Empty>
        ) : !rows ? (
          <Loading />
        ) : (
          rows.map((r) => (
            <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', borderBottom: `1px solid ${C.line2}` }}>
              <span style={{ width: 12, height: 12, borderRadius: 3, flex: 'none', background: r.key === 'outside' ? OUTSIDE.bar : colorOf(r.name) }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 700 }}>{r.name}</div>
                <div style={{ fontSize: 11.5, color: C.mut, marginTop: 1 }}>{seen(r.last_read_at)}</div>
              </div>
              <Btn onClick={() => copy(r)} style={{ padding: '6px 13px', fontSize: 12.5 }}>
                {copied === r.key ? '복사됨 ✓' : '주소 복사'}
              </Btn>
            </div>
          ))
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          {rows && !err && (
            <Btn disabled={busy} onClick={reset} style={{ padding: '9px 14px', fontSize: 12.5 }}>
              새 주소로 모두 바꾸기
            </Btn>
          )}
          <Btn onClick={onClose} style={{ marginLeft: 'auto', padding: '9px 18px' }}>
            닫기
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

function MakeupFixModal({ row, busy, onClose, onMove, onRemove }) {
  const [parts, setParts] = useState(null)
  const [absent, setAbsent] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let on = true
    Promise.all([loadMakeupsOf(row.absent_id), loadSessionById(row.absent_id)])
      .then(([ps, ab]) => {
        if (!on) return
        setParts((ps || []).filter((x) => x.status === '보강'))
        setAbsent(ab)
      })
      .catch((e) => on && setErr(koError(e?.message || e)))
    return () => { on = false }
  }, [row.absent_id])
  const minOf = (x) => minutesBetween(hhmm(x.start_time), hhmm(x.end_time))
  return (
    <Modal onClose={onClose} max={400}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>보강 고치기</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.6 }}>
          {row.student_name} · {row.absent_d.slice(5).replace('-', '/')} {clock(row.absent_start)} {Number(row.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'} · {row.staff_name} 선생님{/* ★ [4차 검토] 일부 수업이면 '일부 수업 남은 시간' */}
        </div>
      </div>
      <div style={{ padding: 18 }}>
        {err ? (
          <div style={{ fontSize: 13, color: C.danger }}>{err}</div>
        ) : parts === null ? (
          <Loading />
        ) : parts.length === 0 ? (
          <div style={{ fontSize: 13, color: C.sub }}>잡힌 보강이 없습니다.</div>
        ) : (
          parts.map((x) => (
            <div key={x.id} style={{ border: `1px solid ${C.line}`, borderRadius: 10, padding: '11px 13px', marginBottom: 9 }}>
              <div style={{ fontSize: 14.5, fontWeight: 700 }}>
                {x.d.slice(5).replace('-', '/')} ({x.weekday}) {clock(x.start_time)}~{clock(x.end_time)}
                <span style={{ fontSize: 12, fontWeight: 400, color: C.sub, marginLeft: 6 }}>{minOf(x)}분 · {x.staff_name}</span>
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 9 }}>
                <Btn
                  variant="primary"
                  disabled={busy || !absent}
                  onClick={() => onMove(x, absent, parts)}
                  style={{ flex: 1, padding: '8px 0', fontSize: 13 }}
                >
                  다른 날로 옮기기
                </Btn>
                <Btn disabled={busy} onClick={() => onRemove(x)} style={{ flex: 1, padding: '8px 0', fontSize: 13, color: C.danger }}>
                  지우기
                </Btn>
              </div>
            </div>
          ))
        )}
        <div style={{ fontSize: 11.5, color: C.sub, lineHeight: 1.6, marginTop: 4 }}>
          옮기면 원래 보강은 지워지고 새 날짜로 다시 잡힙니다. 지우면 이 결강은 다시 '보강 잡아야 함'으로 돌아갑니다.{/* ★ [4차 시간표 11] */}
        </div>
        <Btn onClick={onClose} style={{ width: '100%', marginTop: 12 }}>닫기</Btn>
      </div>
    </Modal>
  )
}

// 시작 시각 고르기: 목록(오전 9시 ~ 오후 8시, 5분 단위)으로 골라서 오전·오후를 헷갈릴 일이 없게.
//   그 밖의 시간이 필요할 때만 '그 외 시간 직접 입력'으로 적습니다.
const TP_HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
const tpHourLabel = (h) => (h < 12 ? `오전 ${h}시` : h === 12 ? '낮 12시' : `오후 ${h - 12}시`)
function TimePick({ value, onChange, style, directLabel = '그 외 시간 직접 입력' }) {
  const [h, m] = (value || '').split(':').map(Number)
  const inList = value && TP_HOURS.includes(h) && m % 5 === 0
  const [directPick, setDirect] = useState(!!value && !inList)
  // 밖에서 목록에 없는 시각(예: 8:30, 21:00)이 채워지면 직접 입력 칸으로 보여 줍니다 (시 칸이 빈칸으로 보이지 않게)
  const direct = directPick || (!!value && !inList)
  const sel = { padding: '8px 10px', border: `1px solid ${C.line}`, borderRadius: 8, fontSize: 14, background: '#fff', ...style }
  const pad = (n) => String(n).padStart(2, '0')
  if (direct)
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <input type="time" step={300} value={value || ''} onChange={(e) => { setDirect(true); onChange(e.target.value) }} style={sel} />
        <button type="button" onClick={() => { setDirect(false); if (!inList) onChange('') }}
          style={{ border: 'none', background: 'none', color: C.sub, fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
          목록에서 고르기
        </button>
      </span>
    )
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
      <select value={inList ? String(h) : ''} onChange={(e) => onChange(e.target.value ? `${pad(Number(e.target.value))}:${pad(inList ? m : 0)}` : '')} style={sel}>
        <option value="">시</option>
        {TP_HOURS.map((x) => (
          <option key={x} value={x}>{tpHourLabel(x)}</option>
        ))}
      </select>
      <select value={inList ? String(m) : ''} disabled={!inList} onChange={(e) => onChange(`${pad(h)}:${pad(Number(e.target.value))}`)} style={sel}>
        <option value="">분</option>
        {Array.from({ length: 12 }, (_, i) => i * 5).map((x) => (
          <option key={x} value={x}>{pad(x)}분</option>
        ))}
      </select>
      <button type="button" onClick={() => setDirect(true)}
        style={{ border: 'none', background: 'none', color: C.sub, fontSize: 12, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}>
        {directLabel}
      </button>
    </span>
  )
}

function AddSessionModal({ students, staff, programs, absent, preset = null, pairs = [], onClose, onSave, busy }) {
  // preset: 선생님이 '보강 했어요'로 보낸 날짜 · 시작 · 분을 미리 채워 둡니다
  const linked = !!absent
  const [staffId, setStaffId] = useState(absent?.staff_id || staff[0]?.id || '')

  // 고른 선생님이 가르치는 아이들 (수업 기록 + 담당으로 지정된 아이)
  const myKids = useMemo(() => {
    if (!staffId) return students
    const ids = new Set(pairs.filter((x) => x.staff_id === staffId).map((x) => x.student_id))
    students.forEach((k) => {
      if (k.main_staff_id === staffId) ids.add(k.id)
    })
    const list = students.filter((k) => ids.has(k.id))
    return list.length ? list : students
  }, [staffId, students, pairs])

  const [studentId, setStudentId] = useState(absent?.student_id || '')
  useEffect(() => {
    if (linked) return
    if (!myKids.some((k) => k.id === studentId)) setStudentId(myKids[0]?.id || '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myKids])

  const [pcode, setPcode] = useState(absent?.program_code || programs[0]?.code || '')

  const [status, setStatus] = useState(linked ? '보강' : '진행') // 수업 추가는 한 번짜리 정규 수업(진행)만
  const [saveErr, setSaveErr] = useState('') // 서버가 막은 이유 (영수증 발행·마감한 달 등)
  const [date, setDate] = useState(preset?.d || isoOf(new Date()))

  // 고른 날짜의 '요일'에 그 아이가 하는 정규 수업 시간·종류로 채웁니다 (고칠 수 있습니다)
  //   그 요일에 정규 수업이 없으면 건드리지 않습니다.
  const regular = useMemo(() => {
    if (linked || !studentId || !staffId || !date) return null
    const wd = new Date(date + 'T00:00:00').getDay()
    return pairs.find((x) => x.staff_id === staffId && x.student_id === studentId && x.weekday === wd) || null
  }, [linked, studentId, staffId, date, pairs])

  // 1분마다 시간표를 다시 불러와도 원장님이 고친 시간·프로그램을 덮지 않게, 날짜·아이·선생님이 바뀔 때만 채웁니다
  const filledFor = useRef('')
  useEffect(() => {
    if (!regular) return
    const fk = `${staffId}|${studentId}|${date}`
    if (filledFor.current === fk) return
    filledFor.current = fk
    if (regular.program_code) setPcode(regular.program_code)
    if (regular.start_time) setStart(hhmm(regular.start_time))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regular])
  const [start, setStart] = useState(preset?.start ? hhmm(preset.start) : absent ? hhmm(absent.start_time) : '19:00')
  // 길이는 프로그램이 정합니다. 보강은 결강 수업에서 '남은 시간'까지 — 나눠서(예: 10분씩) 할 수도 있습니다.
  const absentMin = useMemo(() => {
    if (!absent) return 0
    const [h1, m1] = absent.start_time.split(':').map(Number)
    const [h2, m2] = absent.end_time.split(':').map(Number)
    return h2 * 60 + m2 - (h1 * 60 + m1)
  }, [absent])
  const madeMin = absent ? Number(absent.made_min) || 0 : 0
  const leftMin = Math.max(absentMin - madeMin, 0)
  const [partMin, setPartMin] = useState(preset?.minutes || null) // null = 남은 시간 전부
  const [typed, setTyped] = useState(preset?.minutes && ![10, 20, 30].includes(preset.minutes) ? String(preset.minutes) : '') // 직접 입력한 분
  const mins = useMemo(() => {
    if (absent) return partMin && partMin < leftMin ? partMin : leftMin
    return programs.find((p) => p.code === pcode)?.minutes ?? 50
  }, [absent, leftMin, partMin, pcode, programs])
  const [note, setNote] = useState(absent ? `${absent.d.slice(5).replace('-', '/')} ${Number(absent.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'}` : '') // ★ [4차 시간표 17·결정 사]
  // 추가한 수업은 언제나 수강료를 청구합니다 ('청구 안 함'은 없음)
  const noCharge = false

  const end = useMemo(() => {
    if (!start) return '' // 시작 시각을 비우면 끝 시각도 비움 (NaN 표시 안 되게)
    const [h, m] = start.split(':').map(Number)
    const t = h * 60 + m + mins
    if (!(t < 24 * 60)) return '' // 자정을 넘기면 저장할 수 없음
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`
  }, [start, mins])

  const dow = date ? ADD_DOW[new Date(date + 'T00:00:00').getDay()] : ''

  return (
    <Modal onClose={onClose} max={380}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{linked ? (preset?.moving ? '보강 옮기기 — 새 날짜·시간을 고르세요' : '보강 등록') : '수업 추가'}</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3, lineHeight: 1.6 }}>
          {linked
            ? `${absent.student_name} · ${absent.d.slice(5).replace('-', '/')} ${Number(absent.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'}` /* ★ [4차 시간표 17·결정 사] */
            : '정규 시간표에 없는 수업을 한 번만 넣을 때 씁니다. 결강의 보강은 보강 화면의 보강 잡기로 넣으세요.'}
        </div>
      </div>

      <div style={{ padding: 18 }}>
        {!linked && (
          <>
            <AddField label="선생님">
              <select value={staffId} onChange={(e) => setStaffId(e.target.value)} style={addInp}>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </AddField>
            <AddField label={`아동 (${staff.find((x) => x.id === staffId)?.name || ''} 선생님 아이)`}>
              <select value={studentId} onChange={(e) => setStudentId(e.target.value)} style={addInp}>
                {myKids.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </AddField>
            <AddField label="프로그램">
              <select value={pcode} onChange={(e) => setPcode(e.target.value)} style={addInp}>
                {programs.map((p) => (
                  <option key={p.code} value={p.code}>{p.label}</option>
                ))}
              </select>
            </AddField>
          </>
        )}

        <AddField label="날짜">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={addInp} />
          {dow && <div style={{ fontSize: 11.5, color: C.mut, marginTop: 5 }}>{dow}요일</div>}
        </AddField>

        {linked && (
          <AddField label="보강 시간">
            <div style={{ fontSize: 12.5, marginBottom: 7, padding: '7px 10px', borderRadius: 8, background: '#FEF6E7', color: '#8A5A00', lineHeight: 1.6 }}>
              {/* 일부 수업이면 그날 한 시간과 보강한 시간을 나눠서 적음 */}
              {Number(absent?.done_min) > 0 ? '일부 수업' : '결강'} {absentMin}분 중 <b>남은 보강 {leftMin}분</b>
              {Number(absent?.done_min) > 0 && ` · 그날 수업 ${absent.done_min}분`}
              {madeMin - (Number(absent?.done_min) || 0) > 0 && ` · 보강 ${madeMin - (Number(absent?.done_min) || 0)}분 함`}
            </div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {[10, 20, 30].filter((m) => m < leftMin).map((m) => (
                <Btn key={m} variant={partMin === m && !typed ? 'primary' : 'default'} onClick={() => { setPartMin(m); setTyped('') }} style={{ padding: '7px 12px', fontSize: 13 }}>
                  {m}분
                </Btn>
              ))}
              <Btn variant={!typed && (!partMin || partMin >= leftMin) ? 'primary' : 'default'} onClick={() => { setPartMin(null); setTyped('') }} style={{ padding: '7px 12px', fontSize: 13 }}>
                남은 {leftMin}분 전부
              </Btn>
            </div>
            {/* 위 칸에 없는 길이는 직접 입력 (예: 100분 수업을 70분만) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 8 }}>
              <span style={{ fontSize: 12.5, color: C.sub }}>직접 입력</span>
              <input
                type="number"
                inputMode="numeric"
                min="1"
                max={leftMin}
                step="5"
                value={typed}
                placeholder={String(leftMin)}
                onChange={(e) => {
                  const v = e.target.value
                  setTyped(v)
                  const n = Math.round(Number(v))
                  setPartMin(n > 0 ? Math.min(n, leftMin) : null)
                }}
                style={{ ...addInp, width: 90, textAlign: 'right', borderColor: typed !== '' && (Number(typed) > leftMin || !(Math.round(Number(typed)) > 0)) ? C.danger : undefined }}
              />
              <span style={{ fontSize: 12.5, color: C.sub }}>분</span>
              {typed && Number(typed) > leftMin && (
                <span style={{ fontSize: 12, color: C.danger }}>남은 {leftMin}분까지만 돼요</span>
              )}
              {typed !== '' && !(Math.round(Number(typed)) > 0) && (
                <span style={{ fontSize: 12, color: C.danger }}>1분 이상 넣어 주세요 (비우면 남은 {leftMin}분 전부)</span>
              )}
            </div>
            <div style={{ fontSize: 11.5, color: C.sub, marginTop: 6, lineHeight: 1.55 }}>
              나눠서 하면 남은 시간이 0분이 될 때까지 보강 목록에 남습니다. 선생님 급여는 보강으로 50분(1회기)을 채울 때마다 그 회기만큼, 채운 달에 잡힙니다.
            </div>
          </AddField>
        )}

        <AddField label={`시작 시각 (${mins}분${linked ? ' 보강' : ' 수업'})`}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <TimePick value={start} onChange={setStart} style={start && start < '07:00' ? { borderColor: C.danger } : undefined} />
            <span style={{ fontSize: 13, color: start && !end ? C.danger : C.sub }}>{start && !end ? '자정을 넘겨 저장할 수 없습니다' : end ? `~ ${Number(end.slice(0, 2)) < 12 ? '오전' : '오후'} ${clock(end)}` : ''}</span>
          </div>
          {/* 직접 입력에서 저녁 시간을 오전으로 넣는 실수 알림 (저장은 막지 않음) */}
          {start && start >= '07:00' && (start < '09:00' || start >= '20:00') && (
            <div style={{ fontSize: 12.5, color: '#8A5A00', marginTop: 6, lineHeight: 1.5 }}>
              {Number(start.slice(0, 2)) < 12 ? '오전' : '오후'} {clock(start)} 시작으로 들어가 있습니다. 시간이 맞는지 한 번 더 봐 주세요.
            </div>
          )}
          {/* 오후 12시대를 '오전 12시'(새벽 0시)로 넣는 실수 막기 — 새벽 시간은 저장되지 않게 */}
          {start && start < '07:00' && (
            <div style={{ fontSize: 12.5, color: C.danger, marginTop: 6, lineHeight: 1.5 }}>
              새벽 시간({start})으로 들어가 있습니다. 낮 12시대라면 시 칸에서 <b>'낮 12시'</b>를 고르세요.{/* ★ [4차 시간표 40] */}
            </div>
          )}
        </AddField>

        {!linked && (
          <div style={{ fontSize: 12.5, color: '#8A5A00', background: '#FEF6E7', borderRadius: 8, padding: '8px 11px', marginBottom: 12, lineHeight: 1.55 }}>
            이 수업은 <b>그 달 수강료에 더해서 청구</b>됩니다.
          </div>
        )}

        <AddField label="메모 (선택)">
          <input value={note} onChange={(e) => setNote(e.target.value)} style={addInp} placeholder={linked ? '8/12 결강분 등' : '예: 시험 전 추가 수업'} />
        </AddField>

        {saveErr && (
          <div style={{ fontSize: 12.5, color: '#791F1F', background: '#FCEBEB', borderRadius: 8, padding: '8px 11px', marginBottom: 10, lineHeight: 1.55 }}>
            {saveErr}
          </div>
        )}

        <div style={{ display: 'flex', gap: 7, marginTop: 4 }}>
          <Btn
            variant="primary"
            disabled={busy || !date || !start || !end || start < '07:00' || (!linked && !studentId) || (linked && typed !== '' && (Number(typed) > leftMin || !(Math.round(Number(typed)) > 0)))}
            onClick={async () => {
              setSaveErr('')
              const errMsg = await onSave({
                student_id: linked ? absent.student_id : studentId,
                staff_id: linked ? absent.staff_id : staffId,
                program_code: linked ? absent.program_code : pcode,
                d: date,
                start_time: start,
                end_time: end,
                status: linked ? '보강' : status,
                makeup_for: linked ? absent.id : null,
                note: note.trim() || null,
                no_charge: !linked && noCharge,
              })
              if (typeof errMsg === 'string' && errMsg) setSaveErr(errMsg)
            }}
            style={{ flex: 1, padding: '11px 0' }}
          >
            저장
          </Btn>
          <Btn onClick={onClose} style={{ flex: 1, padding: '11px 0' }}>취소</Btn>
        </div>
      </div>
    </Modal>
  )
}

const addInp = {
  width: '100%', fontSize: 14, padding: '10px 11px',
  border: '1px solid #DEE0E3', borderRadius: 8, background: '#fff',
}

function AddField({ label, children }) {
  return (
    <div style={{ marginBottom: 13 }}>
      <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>{label}</div>
      {children}
    </div>
  )
}


/* ═════════════════ PaymentView.jsx ═════════════════ */

/* ================= 입금 내역 한 장 인쇄 (A4 세로) ================= */
function PayPrint({ ym, rows, teachersOf, rank, loadMonthDeposits, onClose }) {
  const [deps, setDeps] = useState(null)
  const [fs, setFs] = useState(12)
  const sheetRef = useRef(null)
  useEffect(() => {
    let on = true
    ;(loadMonthDeposits ? loadMonthDeposits(ym) : Promise.resolve([]))
      .then((r) => on && setDeps(r || []))
      .catch(() => on && setDeps('err')) // 못 불러오면 인쇄를 막음 (빈 목록으로 두면 모두 '충당'으로 잘못 찍힘)
    return () => { on = false }
  }, [ym])

  // 모든 아이, 선생님별 묶음 (입금 화면과 같은 순서)
  const groups = useMemo(() => {
    const g = {}
    rows.forEach((r) => {
      const home = teachersOf[r.student_id]?.[0] || r.staff_name || '담당 미지정'
      if (!g[home]) g[home] = []
      g[home].push(r)
    })
    return Object.entries(g)
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([name, list]) => ({ name, list: [...list].sort((a, b) => a.student_name.localeCompare(b.student_name, 'ko')) }))
  }, [rows, teachersOf])

  const depOf = useMemo(() => {
    const m = {}
    ;(Array.isArray(deps) ? deps : []).forEach((d) => {
      if (!m[d.student_id]) m[d.student_id] = []
      m[d.student_id].push(d)
    })
    return m
  }, [deps])
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  const detail = (r) => {
    const list = depOf[r.student_id] || []
    const parts = list.map((d) =>
      `${md(d.received_on)} ${d.method === '바우처' ? `바우처${d.voucher_kind ? `(${d.voucher_kind})` : ''}` : d.method === '계좌이체' ? '계좌' : d.method || '입금'} ${won(d.amount)}`
    )
    // 이 달에 받은 돈보다 충당된 돈이 많으면, 그 차이는 다른 달에 받은 돈(선입금 또는 늦게 낸 돈)에서 채워진 것
    const thisMonth = list.filter((d) => d.amount > 0).reduce((a, d) => a + d.amount, 0)
    if (r.allocated > thisMonth) parts.push(`선입금 사용 ${won(r.allocated - thisMonth)}`)
    return parts.join(' · ')
  }

  const prevOf = (r) => Math.max(Number(r.prev_balance) || 0, 0)
  const tot = rows.reduce((a, r) => ({ b: a.b + r.billed, a: a.a + r.allocated, u: a.u + Math.max(r.balance, 0), p: a.p + prevOf(r) }), { b: 0, a: 0, u: 0, p: 0 })
  const unpaidN = rows.filter((r) => r.balance > 0 || prevOf(r) > 0).length
  const today = isoOf(new Date())

  // 한 장에 들어갈 때까지 글자를 한 단계씩 줄입니다 (A4 세로 인쇄 영역 약 273mm)
  useLayoutEffect(() => {
    const el = sheetRef.current
    if (!el || !Array.isArray(deps)) return
    const limit = (273 * 96) / 25.4
    if (el.scrollHeight > limit && fs > 7.5) setFs((v) => Math.round((v - 0.5) * 10) / 10)
  })

  return createPortal(
    <div className="pp-root">
      <style>{`
        @page payport { size: A4 portrait; margin: 12mm; }
        .pp-root { position: fixed; inset: 0; z-index: 95; background: #E9EAEC; overflow: auto; }
        .pp-sheet { width: 186mm; margin: 12px auto 30px; background: #fff; padding: 10mm 12mm; box-sizing: content-box;
          color: #1D2023; box-shadow: 0 1px 4px rgba(0,0,0,.12); page: payport; }
        .pp-sheet h1 { font-size: calc(var(--fs) * 1.7); margin: 0 0 2px; }
        .pp-sub { font-size: calc(var(--fs) * 0.9); color: #6B7079; margin-bottom: 8px; }
        .pp-sum { display: flex; gap: 6px; margin-bottom: 8px; }
        .pp-sum div { flex: 1; border: 1px solid #C9CCD1; border-radius: 4px; padding: 4px 7px; font-size: calc(var(--fs) * 0.9); color: #4A4F57; }
        .pp-sum b { display: block; font-size: calc(var(--fs) * 1.25); color: #1D2023; }
        .pp-sheet table { width: 100%; border-collapse: collapse; font-size: var(--fs); table-layout: fixed; }
        .pp-sheet th, .pp-sheet td { border: 0.6px solid #B9BDC3; padding: 2px 5px; line-height: 1.25; }
        .pp-sheet th { background: #F2E9C9; font-weight: 700; }
        .pp-sheet td.n { text-align: right; white-space: nowrap; }
        .pp-sheet tr.g td { background: #F4F5F7; font-weight: 800; }
        .pp-sheet tr.u td { background: #FDE3E0; }
        .pp-sheet .red { color: #B3261E; font-weight: 800; }
        .pp-sheet td.d { font-size: calc(var(--fs) * 0.88); color: #3A3F46; }
        @media print {
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body > *:not(.pp-root) { display: none !important; }
          .pp-root { position: static !important; overflow: visible !important; background: #fff; }
          .pp-bar { display: none !important; }
          .pp-sheet { margin: 0; box-shadow: none; padding: 0; }
          .pp-sheet tr.u td, .pp-sheet th, .pp-sheet tr.g td { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      `}</style>
      <div className="pp-bar" style={{ position: 'sticky', top: 0, zIndex: 2, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>{ym.replace('-', '년 ')}월 입금 내역 인쇄</div>
        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
          <Btn onClick={onClose}>닫기</Btn>
          {deps === 'err' && <span style={{ fontSize: 12.5, color: C.danger }}>입금 내역을 불러오지 못했습니다. 닫고 다시 열어 주세요</span>}
          <Btn variant="primary" disabled={!Array.isArray(deps)} onClick={() => printAs(`${ym.replace('-', '년 ')}월 입금 내역`)}>
            {deps === null ? '불러오는 중…' : '인쇄'}
          </Btn>
        </span>
      </div>
      <div className="pp-sheet" ref={sheetRef} style={{ '--fs': `${fs}px` }}>
        <h1>{ym.replace('-', '년 ')}월 입금 내역</h1>
        <div className="pp-sub">검단ABA언어행동연구소 · {today} 인쇄 · 모든 아동 (빨간 줄 = 미수)</div>
        <div className="pp-sum">
          <div>이 달 청구<b>{won(tot.b)}원</b></div>
          <div>받은 돈(선입금 포함)<b>{won(tot.a)}원</b></div>
          <div>미납 {unpaidN}명<b className="red">{won(tot.u)}원</b>{tot.p > 0 && <span>+ 지난달 미납 {won(tot.p)}원</span>}{/* ★ [4차 시간표 27] */}</div>
          <div>아동 수<b>{rows.length}명</b></div>
        </div>
        <table>
          <colgroup>
            <col style={{ width: '12%' }} /><col style={{ width: '11%' }} /><col style={{ width: '11%' }} /><col style={{ width: '19%' }} /><col />
          </colgroup>
          <thead>
            <tr><th>아동</th><th>청구</th><th>받은 돈</th><th>미수</th><th>입금 내역 (날짜 · 방법 · 금액)</th></tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <React.Fragment key={g.name}>
                <tr className="g"><td colSpan={5}>{g.name} 선생님 · {g.list.length}명</td></tr>
                {g.list.map((r) => (
                  <tr key={r.student_id} className={r.balance > 0 || prevOf(r) > 0 ? 'u' : ''}>
                    <td>{r.student_name}</td>
                    <td className="n">{won(r.billed)}</td>
                    <td className="n">{r.allocated > 0 ? won(r.allocated) : ''}</td>
                    <td className={`n${r.balance > 0 || prevOf(r) > 0 ? ' red' : ''}`}>
                      {r.balance > 0 ? won(r.balance) : prevOf(r) > 0 ? '0' : ''}
                      {prevOf(r) > 0 && <span style={{ fontWeight: 400 }}> (+지난달 {won(prevOf(r))})</span>}
                    </td>
                    <td className="d">{Array.isArray(deps) ? detail(r) : ''}</td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
            <tr className="g">
              <td>합계</td>
              <td className="n">{won(tot.b)}</td>
              <td className="n">{won(tot.a)}</td>
              <td className="n red">{tot.u ? won(tot.u) : ''}</td>
              <td>{tot.p > 0 ? `지난달 미수 ${won(tot.p)}원` : ''}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>,
    document.body
  )
}

/* ================= 방 배정표 ================= */
// 수업 · 보강 · 급여와는 연결되지 않는 정리용 표. 칸 = 방 × 요일, 종일이면 칸 가득 · 오전/오후면 반칸
const ROOMS = ['흰방', '민트방', '노랑방', '보라방']
const ROOM_DAYS = ['월', '화', '수', '목', '금']
function RoomBoardGrid({ rows, toneOf, onCell, print = false }) {
  const at = (room, wd) => rows.filter((r) => r.room === room && Number(r.weekday) === wd)
  const pill = (r, half) => {
    const t = toneOf ? toneOf(r.staff_name) : { bg: '#F2F3F5', fg: C.ink }
    return (
      <div className="rb-p" style={{ flex: 1, background: t.bg, color: t.fg, borderRadius: 5, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4, fontWeight: 700, fontSize: half ? (print ? 12 : 12) : print ? 14 : 13.5, minHeight: 0 }}>
        {r.staff_name}
        {half && <span style={{ fontWeight: 500, fontSize: print ? 10.5 : 11, opacity: 0.85 }}>{half}</span>}
      </div>
    )
  }
  const empty = (txt) => (
    <div style={{ flex: 1, color: C.mut, fontSize: print ? 11 : 11.5, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `1px dashed ${C.line}`, borderRadius: 5 }}>
      {txt}
    </div>
  )
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `${print ? 70 : 64}px repeat(5, minmax(0, 1fr))`, gap: print ? 6 : 6 }}>
      <div />
      {ROOM_DAYS.map((d) => (
        <div key={d} style={{ textAlign: 'center', fontSize: print ? 14 : 12.5, color: C.sub, fontWeight: 700, padding: '2px 0' }}>{d}</div>
      ))}
      {ROOMS.map((room) => (
        <React.Fragment key={room}>
          <div style={{ display: 'flex', alignItems: 'center', fontWeight: 800, fontSize: print ? 16 : 14 }}>{room}</div>
          {ROOM_DAYS.map((d, i) => {
            const wd = i + 1
            const list = at(room, wd)
            const full = list.find((r) => r.half === '종일')
            const am = list.find((r) => r.half === '오전')
            const pm = list.find((r) => r.half === '오후')
            return (
              <div
                key={d}
                role={onCell ? 'button' : undefined}
                onClick={onCell ? () => onCell(room, wd) : undefined}
                style={{
                  background: print ? '#fff' : '#F6F7F8', border: print ? `1px solid ${C.line}` : 'none',
                  borderRadius: 7, height: print ? 104 : 56, display: 'flex', flexDirection: 'column', gap: 3, padding: 3,
                  cursor: onCell ? 'pointer' : 'default',
                }}
              >
                {full
                  ? pill(full, null)
                  : am || pm
                    ? (
                      <>
                        {am ? pill(am, '오전') : empty('오전 비어 있음')}
                        {pm ? pill(pm, '오후') : empty('오후 비어 있음')}
                      </>
                    )
                    : empty('비어 있음')}
              </div>
            )
          })}
        </React.Fragment>
      ))}
    </div>
  )
}

function RoomBoard({ staff, toneOf, say }) {
  const [rows, setRows] = useState(undefined) // undefined: 불러오는 중 · null: SQL 실행 전
  const [edit, setEdit] = useState(null) // { room, wd }
  const [half, setHalf] = useState('종일')
  const [saving, setSaving] = useState(false)
  const [printing, setPrinting] = useState(false)
  // 인터넷이 끊긴 것 같은 오류는 'SQL을 실행하세요'가 아니라 다시 열어 달라는 안내로 ('err')
  const reload = useCallback(() => loadRoomBoard().then(setRows).catch(() => setRows('err')), [])
  // 선생님 이름을 바꾸거나 퇴사 처리하면 표도 다시 불러옴
  useEffect(() => { reload() }, [reload, staff])
  const active = staff.filter((x) => x.active)
  const openCell = (room, wd) => {
    const list = (Array.isArray(rows) ? rows : []).filter((r) => r.room === room && Number(r.weekday) === wd)
    // 지금 반칸으로 나뉘어 있으면 오전부터, 아니면 종일부터
    setHalf(list.some((r) => r.half !== '종일') ? '오전' : '종일')
    setEdit({ room, wd })
  }
  const cellRows = edit && Array.isArray(rows) ? rows.filter((r) => r.room === edit.room && Number(r.weekday) === edit.wd) : []
  const cur = cellRows.find((r) => r.half === half) || null
  const fullRow = cellRows.find((r) => r.half === '종일') || null
  // '지금' 안내: 종일을 보고 있는데 반칸으로 나뉘어 있으면 둘 다, 반칸을 보고 있는데 종일이 있으면 종일 선생님을
  const nowText =
    half === '종일'
      ? fullRow
        ? fullRow.staff_name
        : cellRows.length
          ? cellRows.map((r) => `${r.half} ${r.staff_name}`).join(' · ')
          : null
      : cur
        ? cur.staff_name
        : fullRow
          ? `종일 ${fullRow.staff_name} (${half}을 정하면 종일은 지워짐)`
          : null
  const save = async (staffId) => {
    setSaving(true)
    try {
      await setRoomCell(edit.room, edit.wd, half, staffId)
      await reload()
      setEdit(null)
    } catch (e) {
      say?.(koError(e?.message || String(e)), 'err')
    }
    setSaving(false)
  }
  return (
    <div style={{ maxWidth: 880, marginTop: 26 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>방 배정표</div>
        <span style={{ fontSize: 12.5, color: C.sub }}>칸을 눌러 선생님을 바꿈</span>
        <Btn disabled={!Array.isArray(rows)} onClick={() => setPrinting(true)} style={{ marginLeft: 'auto', padding: '6px 14px' }}>
          인쇄
        </Btn>
      </div>
      <Card style={{ padding: 14 }}>
        {rows === undefined && <div style={{ fontSize: 13, color: C.mut }}>불러오는 중…</div>}
        {rows === null && (
          <div style={{ fontSize: 13, color: C.sub, lineHeight: 1.6 }}>
            {/* ★ [4차 시간표 33] */}원장님께 알려 주세요 — 방 배정표가 DB에 아직 없습니다. Supabase SQL Editor에서 <b>room_board.sql</b>을 먼저 실행해 주세요.
          </div>
        )}
        {rows === 'err' && (
          <div style={{ fontSize: 13, color: C.danger, lineHeight: 1.6 }}>방 배정표를 불러오지 못했습니다. 인터넷을 확인한 뒤 화면을 새로고침해 주세요.</div>
        )}
        {Array.isArray(rows) && <RoomBoardGrid rows={rows} toneOf={toneOf} onCell={openCell} />}
      </Card>

      {edit && (
        <Modal onClose={() => setEdit(null)} max={380}>
          <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
            <div style={{ fontSize: 17, fontWeight: 700 }}>{edit.room} · {ROOM_DAYS[edit.wd - 1]}요일</div>
          </div>
          <div style={{ padding: 18 }}>
            <div style={{ fontSize: 12.5, color: C.sub, marginBottom: 6 }}>언제</div>
            <div style={{ display: 'flex', gap: 6 }}>
              {['종일', '오전', '오후'].map((h) => (
                <Btn key={h} variant={half === h ? 'primary' : 'default'} onClick={() => setHalf(h)} style={{ flex: 1, padding: '8px 0' }}>
                  {h}
                </Btn>
              ))}
            </div>
            <div style={{ fontSize: 12.5, color: C.sub, margin: '14px 0 6px' }}>
              누가 {nowText ? <span>· 지금 <b style={{ color: C.ink }}>{nowText}</b></span> : <span>· 지금 비어 있음</span>}
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {active.map((x) => {
                const t = toneOf ? toneOf(x.name) : null
                const on = cur && String(cur.staff_id) === String(x.id)
                return (
                  <Btn
                    key={x.id}
                    disabled={saving}
                    onClick={() => save(x.id)}
                    style={{ padding: '7px 12px', background: on ? t?.fg || C.ink : t?.bg, color: on ? '#fff' : t?.fg, borderColor: t?.bd || C.line }}
                  >
                    {x.name}
                  </Btn>
                )
              })}
              {/* 종일 비우기 = 칸 전체(오전 · 오후 포함), 오전/오후 비우기 = 그 반만 */}
              <Btn disabled={saving || !(half === '종일' ? cellRows.length : cur)} onClick={() => save(null)} style={{ padding: '7px 12px' }}>
                {half === '종일' && !fullRow && cellRows.length ? '칸 전체 비우기' : '비우기'}
              </Btn>
            </div>
            <div style={{ fontSize: 12, color: C.sub, marginTop: 12, lineHeight: 1.6 }}>
              종일을 고르면 칸 가득 이름만 · 오전/오후를 고르면 반칸으로 나옵니다.
              <br />
              종일로 정하면 그 칸의 오전 · 오후는 지워지고, 오전/오후로 정하면 종일은 지워집니다.
            </div>
            <Btn onClick={() => setEdit(null)} style={{ width: '100%', marginTop: 14, padding: '10px 0' }}>
              닫기
            </Btn>
          </div>
        </Modal>
      )}

      {printing && Array.isArray(rows) &&
        createPortal(
          <div className="rb-root">
            <style>{`
              @page rbport { size: A4 landscape; margin: 12mm; }
              .rb-root { position: fixed; inset: 0; z-index: 95; background: #E9EAEC; overflow: auto; }
              .rb-sheet { width: 273mm; margin: 12px auto 30px; background: #fff; padding: 10mm 12mm; box-sizing: border-box;
                color: #1D2023; box-shadow: 0 1px 4px rgba(0,0,0,.12); page: rbport; }
              @media print {
                html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
                body > *:not(.rb-root) { display: none !important; }
                .rb-root { position: static !important; overflow: visible !important; background: #fff; }
                .rb-bar { display: none !important; }
                .rb-sheet { margin: 0; box-shadow: none; padding: 0; width: auto; }
                .rb-sheet * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              }
            `}</style>
            <div className="rb-bar" style={{ position: 'sticky', top: 0, zIndex: 2, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 700 }}>방 배정표 인쇄</div>
              <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 6 }}>
                <Btn onClick={() => setPrinting(false)}>닫기</Btn>
                <Btn variant="primary" onClick={() => printAs('방 배정표')}>인쇄</Btn>
              </span>
            </div>
            <div className="rb-sheet">
              <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>방 배정표</div>
              <div style={{ fontSize: 12, color: C.sub, marginBottom: 12 }}>검단ABA언어행동연구소 · {isoOf(new Date())} 인쇄</div>
              <RoomBoardGrid rows={rows} toneOf={toneOf} print />
            </div>
          </div>,
          document.body
        )}
    </div>
  )
}

/* ================= 수강료 가격표 ================= */
// 치료사 · 원장(신규) · 원장(재원) 가격을 '몇 월부터'와 함께 넣습니다.
//   원장(재원) = 아동 수정 창에서 '재원 가격'을 켠 아이가 원장님 수업을 들을 때
const PRICE_TIERS = [
  ['teacher', '치료사'],
  ['owner_new', '원장(신규)'],
  ['owner_old', '원장(재원)'],
]
function PriceTable({ say, students = [] }) {
  const nextYm = shiftYm(ymOf(new Date()), 1)
  const [rows, setRows] = useState(null) // null 불러오는 중 · 'err' · 'none'(SQL 전)
  const [overrides, setOverrides] = useState([])
  const [from, setFrom] = useState(nextYm)
  const [edit, setEdit] = useState({}) // 'CODE|tier' → 입력한 금액(문자)
  const [saving, setSaving] = useState(false)
  const load = useCallback(() => {
    setRows(null)
    loadPriceTable()
      .then((r) => setRows(r || []))
      .catch((e) => setRows(/could not find|does not exist|schema cache/i.test(String(e?.message || e)) ? 'none' : 'err'))
    loadPriceOverrides().then((r) => setOverrides(r || [])).catch(() => setOverrides([]))
  }, [])
  useEffect(() => { load() }, [load])
  if (rows === 'none') return null
  const list = Array.isArray(rows) ? rows : []
  const programs = []
  list.forEach((r) => {
    if (!programs.some((p) => p.code === r.program_code)) programs.push({ code: r.program_code, label: r.program_label, sort: r.sort_order })
  })
  // 그 달에 실제로 쓰일 가격 (그 종류 가격이 없으면 '전체' 가격)
  const priceOf = (code, tier, ym) => {
    const c = list
      .filter((r) => r.program_code === code && r.effective_ym && r.effective_ym <= ym && (r.tier === tier || r.tier === 'all'))
      .sort((a, b) => b.effective_ym.localeCompare(a.effective_ym) || (a.tier === 'all') - (b.tier === 'all'))
    return c.length ? Number(c[0].unit_price) : null
  }
  const changed = Object.entries(edit).filter(([k, v]) => {
    const [code, tier] = k.split('|')
    return v !== '' && Number(v) !== priceOf(code, tier, from)
  })
  const legacyCount = students.filter((k) => k.legacy_price && k.status !== '퇴소').length
  const save = async () => {
    const bad = changed.find(([, v]) => !(Number.isInteger(Number(v)) && Number(v) >= 0))
    if (bad) return say?.('가격은 0원 이상 원 단위 숫자로 넣어 주세요', 'err')
    if (!confirm(`${from.slice(0, 4)}년 ${Number(from.slice(5, 7))}월부터 이 가격으로 바꿀까요? (바꾼 칸 ${changed.length}개)\n\n이미 발행한 영수증의 수업은 영수증 가격 그대로 청구·급여가 계산되고, 잠금을 풀고 다시 발행해도 그때 가격 그대로입니다. 새 가격은 아직 발행하지 않은 영수증부터 적용됩니다.`)) return
    setSaving(true)
    try {
      for (const [k, v] of changed) {
        const [code, tier] = k.split('|')
        await setPrice(code, tier, from, Number(v))
      }
      say?.(`${Number(from.slice(5, 7))}월부터 가격을 저장했습니다`)
      setEdit({})
      load()
    } catch (e) {
      say?.(koError(e?.message || String(e)), 'err')
      load()
    }
    setSaving(false)
  }
  const cell = { padding: '7px 8px', borderTop: `1px solid ${C.line2}`, fontSize: 13 }
  return (
    <Card style={{ marginTop: 16, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>수강료 가격표</div>
        <span style={{ fontSize: 12, color: C.sub }}>적용 시작</span>
        <input
          type="month"
          value={from}
          min={ymOf(new Date())}
          onChange={(e) => { setFrom(e.target.value || nextYm); setEdit({}) }}
          style={{ fontSize: 13, padding: '5px 8px', border: '1px solid #DEE0E3', borderRadius: 6 }}
        />
      </div>
      {rows === null ? (
        <Empty>불러오는 중…</Empty>
      ) : rows === 'err' ? (
        <Empty>가격표를 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.</Empty>
      ) : (
        <>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ fontSize: 11.5, color: C.mut }}>
                <th style={{ textAlign: 'left', padding: '6px 8px', fontWeight: 600 }}>수업</th>
                {PRICE_TIERS.map(([t, l]) => (
                  <th key={t} style={{ textAlign: 'right', padding: '6px 8px', fontWeight: 600 }}>{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {programs.map((p) => (
                <tr key={p.code}>
                  <td style={cell}>{p.label}</td>
                  {PRICE_TIERS.map(([t]) => {
                    const k = `${p.code}|${t}`
                    const now = priceOf(p.code, t, from)
                    return (
                      <td key={t} style={{ ...cell, textAlign: 'right' }}>
                        <input
                          inputMode="numeric"
                          value={edit[k] ?? (now != null ? String(now) : '')}
                          placeholder="—"
                          onChange={(e) => setEdit((x) => ({ ...x, [k]: e.target.value.replace(/[^0-9]/g, '') }))}
                          style={{
                            width: 92, fontSize: 13, padding: '5px 7px', textAlign: 'right', borderRadius: 6,
                            border: `1px solid ${edit[k] != null && edit[k] !== '' && Number(edit[k]) !== now ? '#378ADD' : '#DEE0E3'}`,
                          }}
                        />
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ fontSize: 12, color: '#633806', background: '#FAEEDA', borderRadius: 8, padding: '8px 11px', marginTop: 10, lineHeight: 1.6 }}>
            아이별 가격이 따로 정해진 아이:{' '}
            {overrides.length ? overrides.map((o) => `${o.student_name}(${o.program_label || o.program_code} ${won(o.unit_price)}원)`).join(', ') : '없음'}
            {' · '}기존 가격(원장 재원가) 받는 아이 {legacyCount}명{/* ★ [4차 시간표 26] */}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
            <Btn variant="primary" disabled={saving || changed.length === 0} onClick={save}>
              {Number(from.slice(5, 7))}월부터 이 가격으로 저장
            </Btn>
            <span style={{ fontSize: 11.5, color: C.mut }}>칸에 보이는 숫자는 그 달에 쓰일 가격 · 바꾼 칸만 저장됩니다</span>
          </div>
        </>
      )}
    </Card>
  )
}

/* ================= 선생님 관리 ================= */
// 선생님 관리 › 급여 칸: [비율 | 시급] 중 하나 (시급 선생님 급여 = 회기 × 시급)
function StaffPayCell({ x, run, say }) {
  const [mode, setMode] = useState(x.hourly != null ? 'hourly' : 'rate')
  useEffect(() => { setMode(x.hourly != null ? 'hourly' : 'rate') }, [x.hourly, x.pay_rate])
  const seg = (on) => ({
    border: 'none', padding: '3px 8px', fontSize: 11.5, cursor: 'pointer', fontFamily: 'inherit',
    background: on ? C.pkl : '#fff', color: on ? C.pkd : C.sub, fontWeight: on ? 700 : 500,
  })
  const toggle = (
    <span style={{ display: 'inline-flex', border: '1px solid #DEE0E3', borderRadius: 6, overflow: 'hidden', marginRight: 6, verticalAlign: 'middle' }}>
      <button type="button" style={seg(mode === 'rate')} onClick={() => setMode('rate')}>비율</button>
      <button type="button" style={seg(mode === 'hourly')} onClick={() => setMode('hourly')}>시급</button>
    </span>
  )
  if (mode === 'hourly') {
    const shownH = x.hourly != null ? String(x.hourly) : ''
    return (
      <>
        {toggle}
        <input
          key={x.id + ':h:' + x.hourly}
          defaultValue={shownH}
          placeholder="—"
          inputMode="numeric"
          onBlur={async (e) => {
            const el = e.target
            const v = el.value.replace(/[^0-9]/g, '')
            if (v === shownH && !x.next_from) return
            if (v === '') { el.value = shownH; return }
            const h = Number(v)
            if (!(h > 0)) { el.value = shownH; return say?.('시급은 0원보다 큰 숫자로 넣어 주세요', 'err') }
            if (h === x.hourly && !x.next_from) return
            const before = x.hourly != null ? payLabel(null, x.hourly) : x.pay_rate != null ? Math.round(x.pay_rate * 1000) / 10 : null
            const from = await askRateFrom(x.id, x.name, before, payLabel(null, h))
            if (!from) { el.value = shownH; return }
            const later = from > ymOf(new Date())
            const okSaved = await run(
              () => setPayHourly(x.id, h, from),
              later
                ? `${Number(from.slice(5, 7))}월부터 시급 ${won(h)}원으로 바꿨습니다. ${Number(shiftYm(from, -1).slice(5, 7))}월까지는 ${payLabel(x.pay_rate, x.hourly) || '비율 없음'}입니다.`
                : `시급을 저장했습니다 (${Number(from.slice(5, 7))}월부터)`
            )
            if (!okSaved || later) el.value = shownH
          }}
          style={{ width: 72, fontSize: 13, padding: '5px 7px', border: '1px solid #DEE0E3', borderRadius: 6, textAlign: 'right' }}
        />
        <span style={{ fontSize: 12, color: C.sub, marginLeft: 3 }}>원</span>
                        {x.next_from && (
                          <div style={{ fontSize: 11.5, color: '#254B8C', marginTop: 3 }}>
                            {Number(x.next_from.slice(5, 7))}월부터 {payLabel(x.next_rate, x.next_hourly) || '비율 없음'}
                          </div>
                        )}
      </>
    )
  }
  return (
    <>
      {toggle}

                        <input
                          key={x.id + ':' + x.pay_rate}
                          defaultValue={x.pay_rate != null ? Math.round(x.pay_rate * 1000) / 10 : ''}
                          placeholder="—"
                          onBlur={async (e) => {
                            const el = e.target
                            const v = el.value.trim()
                            const shown = x.pay_rate != null ? String(Math.round(x.pay_rate * 1000) / 10) : ''
                            // 눌렀다 나가기만 했으면 저장하지 않음 (미리 정해 둔 비율이 있으면 같은 값으로 다시 넣어 그 예약을 없앨 수 있게)
                            // 시급 선생님 칸에서 비율 칸을 눌렀다 빈칸으로 나가면 아무것도 안 함
                            if (x.hourly != null && v === '') return
                            if (v === shown && !x.next_from) return
                            // 소수 첫째 자리까지 (57.7% → 0.577, 0.5770000000000001 같은 값이 저장되지 않게)
                            const rate = v === '' ? null : Math.round(Number(v) * 10) / 1000
                            if (v !== '' && (isNaN(rate) || rate < 0 || rate > 1)) {
                              el.value = shown // 잘못 넣은 값은 원래 값으로 되돌림
                              return say?.('0에서 100 사이 숫자로 넣어 주세요', 'err') // ★ [4차 시간표 36]
                            }
                            if (rate === (x.pay_rate != null ? Number(x.pay_rate) : null) && !x.next_from && x.hourly == null) return
                            if (v === '' && !confirm(`${x.name} 선생님 급여 비율을 지울까요?`)) { el.value = shown; return }
                            const from = await askRateFrom(x.id, x.name, x.hourly != null ? payLabel(null, x.hourly) : shown === '' ? null : Number(shown), v === '' ? null : Number(v))
                            if (!from) { el.value = shown; return }
                            const later = from > ymOf(new Date())
                            const okSaved = await run(
                              () => setPayRate(x.id, rate, from),
                              later
                                ? `${Number(from.slice(5, 7))}월부터 ${v === '' ? '비율 없음' : v + '%'}로 바꿨습니다. ${Number(shiftYm(from, -1).slice(5, 7))}월까지는 ${shown === '' ? '비율 없음' : shown + '%'}입니다.`
                                : `급여 비율을 저장했습니다 (${Number(from.slice(5, 7))}월부터)`
                            )
                            // 저장이 안 됐거나 다음 달부터 바뀌면 칸은 지금 비율 그대로
                            if (!okSaved || later) el.value = shown
                          }}
                          style={{ width: 56, fontSize: 13, padding: '5px 7px', border: '1px solid #DEE0E3', borderRadius: 6, textAlign: 'right' }}
                        />
                        <span style={{ fontSize: 12, color: C.sub, marginLeft: 3 }}>%</span>
                        {x.next_from && (
                          <div style={{ fontSize: 11.5, color: '#254B8C', marginTop: 3 }}>
                            {Number(x.next_from.slice(5, 7))}월부터 {payLabel(x.next_rate, x.next_hourly) || '비율 없음'}
                          </div>
                        )}
    </>
  )
}

function StaffManage({ staff, busy, onChanged, say, toneOf }) {
  const [logins, setLogins] = useState({})
  const [newName, setNewName] = useState('')
  const [working, setWorking] = useState(false)
  const [showOld, setShowOld] = useState(false)
  const loadLogins = useCallback(() => {
    loadStaffLogins()
      .then((rows) => setLogins(Object.fromEntries((rows || []).map((r) => [r.staff_id, r.email]))))
      .catch(() => {})
  }, [])
  useEffect(() => { loadLogins() }, [loadLogins, staff])

  const run = async (fn, msg) => {
    // 저장과 목록 새로고침을 나눕니다 — 저장은 됐는데 새로고침만 실패해도 '실패'로 보여 두 번 추가하지 않게
    setWorking(true)
    let r
    try {
      r = await fn()
    } catch (e) {
      say?.(koError(e?.message || String(e)), 'err')
      setWorking(false)
      return false
    }
    say?.(typeof r === 'string' ? r : msg)
    try {
      await onChanged()
    } catch (e) {
      say?.('저장은 됐습니다. 목록이 안 바뀌었으면 새로고침해 주세요', 'err')
    }
    loadLogins()
    setWorking(false)
    return true
  }
  const now = staff.filter((x) => x.active)
  const old = staff.filter((x) => !x.active)
  const dis = busy || working
  const cell = { padding: '10px 12px', borderBottom: `1px solid ${C.line2}`, verticalAlign: 'middle' }

  return (
    <div style={{ maxWidth: 880 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>선생님 관리</div>
        <span style={{ fontSize: 12, color: C.sub }}>지금 {now.length}명</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !dis && newName.trim() && run(() => staffAdd(newName.trim()).then(() => setNewName('')), `${newName.trim()} 선생님을 추가했습니다`)}
            placeholder="새 선생님 이름"
            style={{ width: 160, fontSize: 13.5, padding: '7px 10px', border: '1px solid #DEE0E3', borderRadius: 8 }}
          />
          <Btn variant="primary" disabled={dis || !newName.trim()} onClick={() => run(() => staffAdd(newName.trim()).then(() => setNewName('')), `${newName.trim()} 선생님을 추가했습니다`)}>
            + 선생님 추가
          </Btn>
        </div>
      </div>

      <Card style={{ overflow: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <thead>
            <tr style={{ background: '#FBFBFC', color: C.sub, fontSize: 12 }}>
              {['순서', '이름', '급여 비율', '로그인', ''].map((h, i) => (
                <th key={i} style={{ ...cell, fontWeight: 600, textAlign: 'left', borderBottom: `1px solid ${C.line}` }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {now.map((x, i) => {
              const tone = toneOf ? toneOf(x.name) : null
              const email = logins[x.id]
              return (
                <tr key={x.id}>
                  <td style={{ ...cell, width: 70, whiteSpace: 'nowrap' }}>
                    <Btn disabled={dis || i === 0} onClick={() => run(() => staffMove(x.id, -1), '순서를 바꿨습니다')} style={{ padding: '2px 7px', fontSize: 12, marginRight: 3 }}>↑</Btn>
                    <Btn disabled={dis || i === now.length - 1} onClick={() => run(() => staffMove(x.id, 1), '순서를 바꿨습니다')} style={{ padding: '2px 7px', fontSize: 12 }}>↓</Btn>
                  </td>
                  <td style={cell}>
                    <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 99, background: tone?.fg || '#999', marginRight: 7, verticalAlign: 'middle' }} />
                    <b>{x.name}</b>
                    {x.role === 'admin' && <span style={{ marginLeft: 6 }}><Pill tone="pink">원장</Pill></span>}
                    <button
                      disabled={dis}
                      onClick={() => {
                        const n = prompt('바꿀 이름을 넣어 주세요', x.name) // ★ [4차 시간표 36]
                        if (n && n.trim() && n.trim() !== x.name) run(() => staffRename(x.id, n.trim()), '이름을 바꿨습니다')
                      }}
                      style={{ marginLeft: 6, border: 'none', background: 'none', color: C.mut, cursor: 'pointer', fontSize: 12 }}
                    >
                      이름 바꾸기
                    </button>
                  </td>
                  <td style={{ ...cell, whiteSpace: 'nowrap' }}>
                    {x.role === 'admin' ? (
                      <span style={{ color: C.mut }}>—</span>
                    ) : x.pay_rate === undefined ? (
                      <span style={{ fontSize: 12, color: C.mut }}>불러오지 못함</span>
                    ) : (
                      <StaffPayCell x={x} run={run} say={say} />
                    )}
                  </td>
                  <td style={cell}>
                    {email ? (
                      <span style={{ fontSize: 12.5, color: '#1F7A45', fontWeight: 600 }}>✓ {email}</span>
                    ) : (
                      <span style={{ fontSize: 12.5, color: C.mut }}>연결 안 됨</span>
                    )}
                    <button
                      disabled={dis}
                      onClick={() => {
                        const e = prompt(
                          email
                            ? `${x.name} 선생님 로그인 이메일을 바꾸려면 새 이메일을, 연결을 끊으려면 비워서 확인을 눌러 주세요.` /* ★ [4차 검토] 띄어쓰기 */
                            : `${x.name} 선생님 로그인 이메일을 넣어 주세요.\n(Supabase → Authentication → Users 에서 먼저 계정을 만들어야 합니다)`,
                          email || ''
                        )
                        if (e === null) return
                        run(() => staffLinkLogin(x.id, e.trim()), e.trim() ? '로그인을 연결했습니다' : '로그인 연결을 끊었습니다')
                      }}
                      style={{ marginLeft: 8, border: 'none', background: 'none', color: C.pkd, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                    >
                      {email ? '바꾸기' : '연결하기'}
                    </button>
                  </td>
                  <td style={{ ...cell, textAlign: 'right' }}>
                    {x.role !== 'admin' && (
                      <Btn
                        disabled={dis}
                        onClick={() => {
                          if (!confirm(`${x.name} 선생님을 퇴사 처리할까요?\n\n· 지난 수업 · 급여 기록은 그대로 남습니다\n· 지금 목록과 시간표 짜기에서 빠지고, 로그인 연결도 끊깁니다\n· 나중에 다시 재직으로 돌릴 수 있어요 (로그인은 [연결하기]로 이메일을 다시 넣어야 합니다)`)) return
                          run(() => staffSetActive(x.id, false), `${x.name} 선생님을 퇴사 처리했습니다`)
                        }}
                        style={{ padding: '5px 11px', fontSize: 12, color: C.danger }}
                      >
                        퇴사 처리
                      </Btn>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </Card>

      <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.7, marginTop: 10 }}>
        · 새 선생님을 추가하면 <b>시간표 짜기</b>에서 바로 고를 수 있고, 색은 자동으로 정해집니다.<br />
        · 로그인은 Supabase → Authentication → Users → <b>Add user</b>로 계정을 만든 뒤, 여기서 <b>연결하기</b>에 그 이메일을 넣으면 됩니다. 선생님은 자기 수업 · 출결만 봅니다.
      </div>

      {old.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <button onClick={() => setShowOld(!showOld)} style={{ border: 'none', background: 'none', cursor: 'pointer', fontSize: 13, color: C.sub, fontWeight: 600, padding: 0 }}>
            {showOld ? '▾' : '▸'} 퇴사한 선생님 {old.length}명
          </button>
          {showOld && (
            <Card style={{ marginTop: 8 }}>
              {old.map((x) => (
                <div key={x.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderBottom: `1px solid ${C.line2}`, fontSize: 13.5 }}>
                  <span style={{ color: C.sub }}>{x.name}</span>
                  <Btn disabled={dis} onClick={() => run(() => staffSetActive(x.id, true), `${x.name} 선생님을 다시 재직으로 바꿨습니다. 로그인은 [연결하기]로 이메일을 다시 넣어 주세요.`)} style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 12 }}>
                    다시 재직
                  </Btn>
                </div>
              ))}
            </Card>
          )}
        </div>
      )}
    </div>
  )
}

function PaymentView({
  ym, rows, revenue, busy, onDeposit, onRefund, onRemoveDeposit, loadHistory, say,
  byStaff = [], staffOrder = [], ownerName, toneOf, loadMonthDeposits,
  // 수강료 화면(영수증 + 입금 합침)
  receipts = [], kids = [], printOrder = [], onOpenReceipt, onPrintAll, loadRevenueList, onIssueAll,
}) {
  const [filter, setFilter] = useState(onOpenReceipt ? 'all' : 'unpaid')
  const [printOpen, setPrintOpen] = useState(false)
  const [depositFor, setDepositFor] = useState(null)
  const [refundFor, setRefundFor] = useState(null)
  const [historyFor, setHistoryFor] = useState(null)

  const t = useMemo(() => {
    const billed = rows.reduce((a, b) => a + b.billed, 0)
    const allocated = rows.reduce((a, b) => a + b.allocated, 0)
    // 지난달 미수가 남은 아이도 미납으로 (이번 달 수업이 없어도 목록에 나옴)
    const unpaid = rows.filter((r) => r.balance > 0 || Number(r.prev_balance) > 0)
    // 미수는 인쇄본과 같은 기준 (아이마다 0보다 큰 이 달 미수만 더함) · 지난달 미수는 따로
    const thisUnpaid = rows.filter((r) => r.balance > 0)
    const prevUnpaid = rows.filter((r) => Number(r.prev_balance) > 0)
    return {
      billed, allocated, balance: rows.reduce((a, r) => a + Math.max(r.balance, 0), 0), unpaid, thisUnpaid,
      prevN: prevUnpaid.length, prev: prevUnpaid.reduce((a, r) => a + Number(r.prev_balance), 0),
    }
  }, [rows])

  const shown = useMemo(() => {
    if (filter === 'unpaid') return rows.filter((r) => r.balance > 0 || Number(r.prev_balance) > 0)
    if (filter === 'paid') return rows.filter((r) => r.balance <= 0 && !(Number(r.prev_balance) > 0))
    if (filter === 'credit') return rows.filter((r) => r.credit_left > 0)
    return rows
  }, [rows, filter])

  // 선생님별로 묶기 — 청구 화면과 같은 순서(원장님 → 등록 순서)
  //   두 선생님께 배우는 아이는 순서상 먼저 나오는 선생님 묶음에 (청구 화면에서 영수증 버튼이 있는 곳)
  const rank = (n) => (n === ownerName ? -1 : staffOrder.indexOf(n) < 0 ? 99 : staffOrder.indexOf(n))
  const teachersOf = useMemo(() => {
    const m = {}
    byStaff.forEach((b) => {
      if (!m[b.student_id]) m[b.student_id] = new Set()
      m[b.student_id].add(b.staff_name)
    })
    return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...v].sort((a, b) => rank(a) - rank(b))]))
  }, [byStaff, staffOrder, ownerName])
  const groups = useMemo(() => {
    const g = {}
    shown.forEach((r) => {
      const home = teachersOf[r.student_id]?.[0] || r.staff_name || '담당 미지정'
      if (!g[home]) g[home] = []
      g[home].push(r)
    })
    return Object.entries(g)
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([name, list]) => ({
        name,
        list: list.sort((a, b) => a.student_name.localeCompare(b.student_name, 'ko')),
        billed: list.reduce((a, b) => a + b.billed, 0),
        balance: list.reduce((a, b) => a + Math.max(b.balance, 0), 0),
      }))
  }, [shown, teachersOf])

  const copyUnpaid = () => {
    if (!t.unpaid.length) return say('미납이 없습니다')
    const order = groups.flatMap((g) => g.list.map((r) => r.student_id))
    const lines = [...t.unpaid]
      .sort((a, b) => (order.indexOf(a.student_id) + 1 || 999) - (order.indexOf(b.student_id) + 1 || 999))
      .map((r) => `· ${r.student_name}  ${won(Math.max(r.balance, 0) + (Number(r.prev_balance) || 0))}원`)
    const msg =
      `[검단ABA] ${ym.replace('-', '년 ')}월 수강료 안내\n\n` +
      `아직 입금이 확인되지 않았습니다.\n확인 후 납부 부탁드립니다.\n\n${lines.join('\n')}\n\n` +
      `검단ABA언어행동연구소`
    if (!navigator.clipboard?.writeText) return say('이 브라우저에서는 복사가 안 됩니다', 'err')
    navigator.clipboard.writeText(msg).then(
      () => say('미납 목록이 복사됐습니다'),
      () => say('복사하지 못했습니다. 다시 눌러 주세요', 'err')
    )
  }

  const pct = t.billed ? Math.round((t.allocated / t.billed) * 100) : 0
  const creditCount = rows.filter((r) => r.credit_left > 0).length

  return (
    <div>
      {onOpenReceipt && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{ym.replace('-', '년 ')}월 수강료</div>
          <span style={{ fontSize: 12, color: C.sub }}>
            영수증 {receipts.filter((x) => x.locked).length}/{kids.length}명 발행
          </span>
          {(() => {
            // 아직 발행 안 한 아이를 한 번에 발행 (한 달이 끝날 때 한 번 누름)
            const lockedIds = new Set(receipts.filter((x) => x.locked).map((x) => x.student_id))
            const left = kids.filter((k) => !lockedIds.has(k.id))
            if (!onIssueAll || left.length === 0) return null
            const m = Number(ym.slice(5))
            return (
              <button
                disabled={busy}
                onClick={() => {
                  if (!confirm(`${m}월 영수증 ${left.length}명을 발행할까요?\n\n발행하면 금액이 고정됩니다. 고치려면 그 아이 영수증에서 잠금을 해제하면 됩니다.`)) return
                  onIssueAll(left.map((k) => k.id))
                }}
                style={{
                  border: `1px solid ${C.pkd}`, borderRadius: 8, cursor: busy ? 'default' : 'pointer',
                  padding: '5px 12px', fontSize: 12.5, fontWeight: 700, background: C.pkl, color: C.pkd,
                  opacity: busy ? 0.6 : 1,
                }}
              >
                {left.length}명 한 번에 발행
              </button>
            )
          })()}
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 12 }}>
            <Btn onClick={() => onPrintAll(printOrder)} disabled={printOrder.length === 0}>
              영수증 {printOrder.length}장 인쇄
            </Btn>
            <RevenueMenu total={t.billed} loadRevenueList={loadRevenueList} />
          </div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
        <Stat label="이 달 청구" value={`${won(t.billed)}원`} />
        <Stat label={onOpenReceipt ? '받은 돈' : '충당됨'} value={`${won(t.allocated)}원`} tone="#1F5B3A" />
        <Stat
          label={`미납 (${t.thisUnpaid.length}명)` /* ★ [4차 시간표 27] */}
          value={`${won(t.balance)}원`}
          tone={t.balance > 0 ? C.danger : C.mut}
        />
        {t.prevN > 0 && <Stat label={`지난달 미납 (${t.prevN}명)` /* ★ [4차 시간표 27] */} value={`${won(t.prev)}원`} tone={C.danger} />}
      </div>

      <div style={{ marginBottom: 14 }}>
        <div style={{ height: 8, background: '#EFF0F2', borderRadius: 99, overflow: 'hidden' }}>
          <div style={{ width: `${pct}%`, height: '100%', background: C.pk, transition: 'width .3s' }} />
        </div>
        <div style={{ fontSize: 11.5, color: C.sub, marginTop: 5 }}>
          {rows.length}명 중 {rows.length - t.unpaid.length}명 납부 완료 ({pct}%)
          {creditCount > 0 && ` · 선입금 남은 아동 ${creditCount}명`}
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8, flexWrap: 'wrap' }}>
          {[
            ['unpaid', `미납 ${t.unpaid.length}`],
            ['paid', '완납'],
            ['credit', `선입금 ${creditCount}`],
            ['all', `전체 ${rows.length}`],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setFilter(k)}
              style={{
                border: 'none', cursor: 'pointer', padding: '5px 12px', borderRadius: 6,
                fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap',
                background: filter === k ? '#fff' : 'transparent',
                color: filter === k ? C.ink : C.sub,
                boxShadow: filter === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <Btn onClick={copyUnpaid} style={{ marginLeft: 'auto' }}>
          미납 안내 문구 복사
        </Btn>
        <Btn onClick={() => setPrintOpen(true)} disabled={!rows.length}>
          입금 내역 한 장 인쇄
        </Btn>
      </div>
      {printOpen && (
        <PayPrint
          ym={ym}
          rows={rows}
          teachersOf={teachersOf}
          rank={rank}
          loadMonthDeposits={loadMonthDeposits}
          onClose={() => setPrintOpen(false)}
        />
      )}

      <Card style={{ overflow: 'auto', marginBottom: 16 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 660 }}>
          <thead>
            <tr style={{ background: '#FBFBFC', color: C.sub }}>
              {(onOpenReceipt
                ? ['아동', '담당', '이 달 청구', '영수증', '받은 돈', '미수', '선입금 잔액', '']
                : ['아동', '담당', '이 달 청구', '충당', '미수', '선입금 잔액', '']
              ).map((h, i, arr) => (
                <th
                  key={i}
                  style={{
                    padding: '9px 12px',
                    textAlign: i >= 2 && i <= arr.length - 2 ? (onOpenReceipt && i === 3 ? 'center' : 'right') : 'left',
                    fontWeight: 600,
                    borderBottom: `1px solid ${C.line}`,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={onOpenReceipt ? 8 : 7}>
                  <Empty>해당하는 아동이 없습니다.</Empty>
                </td>
              </tr>
            )}
            {groups.map((g) => [
              <tr key={'h-' + g.name}>
                <td
                  colSpan={onOpenReceipt ? 8 : 7}
                  style={{
                    padding: '8px 12px', fontWeight: 700, fontSize: 13,
                    background: toneOf ? toneOf(g.name).bg : '#F7F8F9',
                    color: toneOf ? toneOf(g.name).fg : C.ink,
                    borderBottom: `1px solid ${C.line}`,
                  }}
                >
                  {g.name}
                  <span style={{ fontWeight: 400, marginLeft: 7, opacity: 0.85 }}>{g.list.length}명</span>
                  <span style={{ float: 'right', fontWeight: 400, opacity: 0.9 }}>
                    청구 {won(g.billed)}
                    {g.balance > 0 && <span style={{ marginLeft: 10, fontWeight: 700 }}>미수 {won(g.balance)}</span>}
                  </span>
                </td>
              </tr>,
              ...g.list.map((r) => {
              const prevOwed = Number(r.prev_balance) > 0
              const done = r.balance <= 0 && !prevOwed
              const partial = r.allocated > 0 && r.balance > 0
              return (
                <tr key={r.student_id} style={{ borderBottom: `1px solid ${C.line2}`, background: onOpenReceipt && r.balance > 0 ? '#FFF6F7' : undefined }}>
                  <td style={{ padding: '9px 12px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                    {r.student_name}
                    {done && (
                      <span style={{ marginLeft: 6 }}>
                        <Pill tone="green">완납</Pill>
                      </span>
                    )}
                    {partial && (
                      <span style={{ marginLeft: 6 }}>
                        <Pill tone="amber">부분</Pill>
                      </span>
                    )}
                    {r.balance <= 0 && prevOwed && (
                      <span style={{ marginLeft: 6 }}>
                        <Pill tone="pink">지난달 미수</Pill>
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '9px 12px', color: C.sub, whiteSpace: 'nowrap' }}>
                    {(teachersOf[r.student_id] || [r.staff_name]).join(' · ')}
                  </td>
                  <td style={{ padding: '9px 12px', textAlign: 'right' }}>{won(r.billed)}</td>
                  {onOpenReceipt && (() => {
                    const kid = kids.find((x) => x.id === r.student_id)
                    const rc = receipts.find((x) => x.student_id === r.student_id)
                    return (
                      <td style={{ padding: '9px 12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        {!kid ? (
                          <span style={{ color: '#C9CCD1' }}>—</span>
                        ) : rc?.locked ? (
                          <button
                            onClick={() => onOpenReceipt(kid)}
                            style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#1F7A45', fontWeight: 700, fontSize: 12.5 }}
                          >
                            발행 ✓
                          </button>
                        ) : (
                          <Btn onClick={() => onOpenReceipt(kid)} style={{ padding: '4px 11px', fontSize: 12 }}>
                            발행
                          </Btn>
                        )}
                      </td>
                    )
                  })()}
                  <td
                    style={{
                      padding: '9px 12px', textAlign: 'right',
                      color: r.allocated ? '#1F5B3A' : '#C9CCD1',
                      fontWeight: r.allocated ? 600 : 400,
                    }}
                  >
                    {r.allocated ? won(r.allocated) : '—'}
                  </td>
                  <td
                    style={{
                      padding: '9px 12px', textAlign: 'right',
                      color: r.balance > 0 ? C.danger : '#C9CCD1',
                      fontWeight: r.balance > 0 ? 700 : 400,
                    }}
                  >
                    {r.balance > 0 ? won(r.balance) : Number(r.prev_balance) > 0 ? '' : '—'}
                    {Number(r.prev_balance) > 0 && (
                      <div style={{ fontSize: 11, fontWeight: 600, color: C.danger }}>+ 지난달 미수 {won(r.prev_balance)}</div>
                    )}
                  </td>
                  <td
                    style={{
                      padding: '9px 12px', textAlign: 'right',
                      color: r.credit_left > 0 ? '#254B8C' : '#C9CCD1',
                      fontWeight: r.credit_left > 0 ? 700 : 400,
                    }}
                  >
                    {r.credit_left > 0 ? won(r.credit_left) : '—'}
                    {r.credit_left > 0 && r.billed > 0 && Math.floor(r.credit_left / r.billed) >= 1 && (
                      <span
                        style={{
                          marginLeft: 6, fontSize: 11, fontWeight: 700, color: '#1F5B3A',
                          background: '#EDF7F1', borderRadius: 99, padding: '1px 7px', whiteSpace: 'nowrap',
                        }}
                      >
                        {Math.floor(r.credit_left / r.billed)}개월분
                      </span>
                    )}
                  </td>
                  <td style={{ padding: '9px 12px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <Btn
                      variant="ok"
                      disabled={busy}
                      onClick={() => setDepositFor(r)}
                      style={{ padding: '5px 11px', fontSize: 12, marginRight: 5 }}
                    >
                      입금
                    </Btn>
                    <Btn
                      disabled={busy}
                      onClick={() => setRefundFor(r)}
                      style={{ padding: '5px 11px', fontSize: 12, marginRight: 5, color: C.danger }}
                    >
                      환불
                    </Btn>
                    <Btn disabled={busy} onClick={() => setHistoryFor(r)} style={{ padding: '5px 11px', fontSize: 12 }}>
                      내역
                    </Btn>
                  </td>
                </tr>
              )
              }),
            ])}
          </tbody>
        </table>
      </Card>

      <div style={{ fontSize: 12, color: C.sub, lineHeight: 1.75, marginBottom: 16 }}>
        선입금은 받은 순서대로 매달 청구에서 자동으로 빠집니다. 3개월치를 한 번에 받으셔도 달마다 알아서
        차감돼요. <b>선입금 잔액</b>은 앞으로 쓸 수 있는 돈입니다.
        <br />
        {/* ★ [4차 시간표 37] */}지난달 청구는 영수증을 뽑았으면 <b>영수증 금액</b>, 안 뽑았으면 <b>그 달 수업으로 계산한 금액</b>으로 셉니다. 받은 돈은 오래된 달부터 채워져요.
      </div>

      {depositFor && (
        <DepositModal
          row={depositFor}
          ym={ym}
          busy={busy}
          onClose={() => setDepositFor(null)}
          onSave={async (v) => {
            if (await onDeposit(depositFor.student_id, v)) setDepositFor(null)
          }}
        />
      )}

      {refundFor && (
        <RefundModal
          row={refundFor}
          ym={ym}
          busy={busy}
          onClose={() => setRefundFor(null)}
          onSave={async (v) => {
            if (await onRefund(refundFor.student_id, v)) setRefundFor(null)
          }}
        />
      )}

      {historyFor && (
        <HistoryModal
          row={rows.find((r) => r.student_id === historyFor.student_id) || historyFor}
          busy={busy}
          loadHistory={loadHistory}
          onRemove={onRemoveDeposit}
          onClose={() => setHistoryFor(null)}
        />
      )}
    </div>
  )
}

function DepositModal({ row, ym, onClose, onSave, busy }) {
  const [amount, setAmount] = useState(
    Math.max(row.balance, 0) + (Number(row.prev_balance) || 0) > 0 ? Math.max(row.balance, 0) + (Number(row.prev_balance) || 0) : row.billed
  )
  const [date, setDate] = useState(isoOf(new Date()))
  const [method, setMethod] = useState('계좌이체')
  const [memo, setMemo] = useState('')
  const [voucherKind, setVoucherKind] = useState('')
  const [forYm, setForYm] = useState(ym || ymOf(new Date()))
  const isVoucher = method === '바우처'

  const months = row.billed ? (amount / row.billed).toFixed(1) : '0'

  return (
    <Modal onClose={onClose} max={350}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{row.student_name} 입금</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>
          이 달 청구 {won(row.billed)}원
          {row.balance > 0 ? ` · 미수 ${won(row.balance)}원` : Number(row.prev_balance) > 0 ? '' : ' · 완납'}
          {Number(row.prev_balance) > 0 && ` · 지난달 미수 ${won(row.prev_balance)}원`}
        </div>
      </div>
      <div style={{ padding: 18 }}>
        <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>입금액</div>
        <input
          type="number"
          value={amount}
          onChange={(e) => setAmount(Number(e.target.value) || 0)}
          style={{ width: '100%', fontSize: 16, padding: '11px 12px', border: '1px solid #DEE0E3', borderRadius: 8, fontWeight: 700 }}
        />
        <div style={{ display: 'flex', gap: 5, marginTop: 7, flexWrap: 'wrap' }}>
          {[
            // 받은 돈은 오래된 달부터 채워지므로 '미수만'은 지난달 미수까지 합친 금액
            ...(Math.max(row.balance, 0) + (Number(row.prev_balance) || 0) > 0
              ? [['미수만', Math.max(row.balance, 0) + (Number(row.prev_balance) || 0)]]
              : []),
            ['1개월', row.billed],
            ['3개월', row.billed * 3],
            ['6개월', row.billed * 6],
          ].map(([l, v]) => (
            <Btn key={l} onClick={() => setAmount(v)} style={{ padding: '5px 10px', fontSize: 12 }}>
              {l}
            </Btn>
          ))}
        </div>
        {amount > Math.max(row.balance, 0) + (Number(row.prev_balance) || 0) && row.billed > 0 && (
          <div style={{ marginTop: 10, padding: '9px 12px', background: '#EEF3FD', borderRadius: 8, fontSize: 12, color: '#254B8C', lineHeight: 1.6 }}>
            이 달 청구({won(row.billed)}원) 기준 약 <b>{months}개월치</b>입니다. 남는 금액은 선입금으로 쌓여 다음 달부터 자동
            차감돼요.
          </div>
        )}

        <div style={{ fontSize: 12, color: C.sub, margin: '13px 0 6px' }}>입금일</div>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          style={{ width: '100%', fontSize: 14, padding: '10px 11px', border: '1px solid #DEE0E3', borderRadius: 8 }}
        />

        <div style={{ fontSize: 12, color: C.sub, margin: '13px 0 6px' }}>방법</div>
        <div style={{ display: 'flex', gap: 5 }}>
          {['계좌이체', '현금', '카드', '바우처'].map((m) => (
            <Btn
              key={m}
              variant={method === m ? 'primary' : 'default'}
              onClick={() => setMethod(m)}
              style={{ flex: 1, padding: '9px 0', fontSize: 12.5 }}
            >
              {m}
            </Btn>
          ))}
        </div>
        {isVoucher && (
          <div style={{ marginTop: 10, padding: '10px 12px', background: '#EEF3FD', borderRadius: 8 }}>
            <div style={{ fontSize: 12, color: '#254B8C', marginBottom: 6 }}>바우처 종류</div>
            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {['심리지원', '방과후카드', '드림스타트'].map((k) => (
                <Btn
                  key={k}
                  variant={voucherKind === k ? 'primary' : 'default'}
                  onClick={() => setVoucherKind(k)}
                  style={{ padding: '5px 10px', fontSize: 12 }}
                >
                  {k}
                </Btn>
              ))}
            </div>
            <div style={{ fontSize: 12, color: '#254B8C', margin: '10px 0 6px' }}>몇 월분</div>
            <input
              type="month"
              value={forYm}
              onChange={(e) => setForYm(e.target.value)}
              style={{ width: '100%', fontSize: 14, padding: '8px 10px', border: '1px solid #DEE0E3', borderRadius: 8, boxSizing: 'border-box' }}
            />
            <div style={{ fontSize: 11.5, color: '#254B8C', marginTop: 7, lineHeight: 1.6 }}>
              받은 돈으로 똑같이 셉니다. 연말정산 서류(교육비 납입증명서)에도 낸 돈으로 들어갑니다.
            </div>
          </div>
        )}

        <div style={{ fontSize: 12, color: C.sub, margin: '13px 0 6px' }}>메모 (선택)</div>
        <input
          placeholder="3개월치, 형제 합산 등"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          style={{ width: '100%', fontSize: 13, padding: '9px 11px', border: '1px solid #DEE0E3', borderRadius: 8 }}
        />

        <div style={{ display: 'flex', gap: 7, marginTop: 16 }}>
          <Btn
            variant="primary"
            disabled={busy || !(amount > 0) || !Number.isInteger(amount) || !date || (isVoucher && (!voucherKind || !/^\d{4}-\d{2}$/.test(forYm)))}
            onClick={() => onSave({ amount, date, method, memo: memo.trim() || null, voucherKind, forYm })}
            style={{ flex: 1, padding: '11px 0' }}
          >
            기록
          </Btn>
          <Btn onClick={onClose} style={{ flex: 1, padding: '11px 0' }}>
            취소
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

function RefundModal({ row, ym, onClose, onSave, busy }) {
  const [amount, setAmount] = useState(row.credit_left > 0 ? row.credit_left : 0)
  const [date, setDate] = useState(isoOf(new Date()))
  const [method, setMethod] = useState('계좌이체')
  const [memo, setMemo] = useState('')
  // 이 달 수업 중 환불하면서 같이 취소할 수업 (체크하면 환불액이 그 수업 금액 합으로 채워짐)
  const [lessons, setLessons] = useState(undefined) // undefined: 불러오는 중 · null: SQL 실행 전 · 'err': 못 불러옴
  const [picked, setPicked] = useState([])
  const [typed, setTyped] = useState(false) // 환불액을 직접 고쳤으면 체크해도 덮어쓰지 않음
  useEffect(() => {
    let on = true
    if (!ym) { setLessons(null); return }
    // 못 불러오면(인터넷 끊김 등) 목록이 말없이 사라지지 않게 'err'로 — 이 상태로는 저장 못 함
    loadRefundLessons(row.student_id, ym).then((l) => on && setLessons(l)).catch(() => on && setLessons('err'))
    return () => { on = false }
  }, [row.student_id, ym])
  const lessonList = Array.isArray(lessons) ? lessons : []
  const today = isoOf(new Date())
  const pickedRows = lessonList.filter((l) => picked.includes(l.id))
  const pickedSum = pickedRows.reduce((a, l) => a + (Number(l.price) || 0), 0)
  const remaining = lessonList.filter((l) => l.can && l.d >= today)
  // 수업을 취소하면 청구가 줄어서, 이 달에 받은 돈 중 남는 만큼 + 선입금까지만 돌려드릴 수 있음
  //   예: 청구 320,000 · 받은 돈 0 → 1회 취소해도 돌려드릴 돈 0 (청구만 240,000으로 줄어듦)
  const paidThis = Number(row.allocated) || 0
  const roomFor = (sum) => Math.max(paidThis - ((Number(row.billed) || 0) - sum), 0) + Math.max(Number(row.credit_left) || 0, 0)
  const room = roomFor(pickedSum)
  const setPick = (ids) => {
    setPicked(ids)
    const sum = lessonList.filter((l) => ids.includes(l.id)).reduce((a, l) => a + (Number(l.price) || 0), 0)
    if (!typed) setAmount(ids.length ? Math.min(sum, roomFor(sum)) : 0)
  }
  const over = picked.length > 0 && amount > room
  const locked = lessonList.some((l) => l.receipt_locked)

  const after = (row.credit_left || 0) - amount

  return (
    <Modal onClose={onClose} max={350}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{row.student_name} 환불</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>
          {Number(ym.slice(5))}월 청구 {won(row.billed)}원 · 받은 돈 {won(paidThis)}원
          {row.credit_left > 0 && ` · 남은 선입금 ${won(row.credit_left)}원`}
        </div>
      </div>
      <div style={{ padding: 18 }}>
        {lessons === undefined && <div style={{ fontSize: 12, color: C.mut, marginBottom: 10 }}>{Number(ym.slice(5))}월 수업 불러오는 중…</div>}
        {lessons === 'err' && (
          <div style={{ fontSize: 12.5, color: '#791F1F', background: '#FCEBEB', borderRadius: 8, padding: '8px 11px', marginBottom: 12, lineHeight: 1.55 }}>
            빠지는 수업 목록을 불러오지 못했습니다. 인터넷을 확인한 뒤 창을 닫고 다시 열어 주세요. (이 상태로는 저장되지 않습니다)
          </div>
        )}
        {lessonList.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: C.sub }}>{Number(ym.slice(5))}월 빠지는 수업 (체크하면 같이 취소)</span>
              {remaining.length > 0 && (
                <Btn
                  onClick={() => setPick(remaining.map((l) => l.id))}
                  style={{ marginLeft: 'auto', padding: '3px 9px', fontSize: 11.5 }}
                >
                  남은 수업 모두
                </Btn>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
              {lessons.map((l) => {
                const on = picked.includes(l.id)
                return (
                  <label
                    key={l.id}
                    title={l.why || ''}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '6px 9px', borderRadius: 7,
                      border: `1px solid ${on ? ABSENT : C.line}`, background: on ? '#FFF7F8' : l.can ? '#fff' : '#F6F7F8',
                      fontSize: 13, color: l.can ? C.ink : C.mut, cursor: l.can ? 'pointer' : 'default',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!l.can}
                      onChange={() => setPick(on ? picked.filter((x) => x !== l.id) : [...picked, l.id])}
                    />
                    <span style={{ fontWeight: 700, minWidth: 64 }}>{mdw(l.d)}</span>
                    <span>{clock(l.start_time)} · {l.staff_name}{l.status === '결강' ? ' · 결강' : ''}</span>
                    <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{l.can ? `${won(l.price)}원` : l.why}</span>
                  </label>
                )
              })}
            </div>
            {picked.length > 0 && (
              <div style={{ marginTop: 7, padding: '8px 11px', borderRadius: 8, fontSize: 12, lineHeight: 1.6, background: '#FFF7F8', color: '#AE2340' }}>
                체크한 {picked.length}회({won(pickedSum)}원)는 <b>취소</b>됩니다 — 수강료 · 선생님 급여에서 빠지고 보강 목록에도 안 뜹니다.
                {locked && ' 이 달 영수증이 이미 발행돼 있어서, 줄어든 금액으로 다시 발행됩니다.'}
              </div>
            )}
            {picked.length > 0 && room === 0 && (
              <div style={{ marginTop: 7, padding: '8px 11px', borderRadius: 8, fontSize: 12, lineHeight: 1.6, background: '#FAEEDA', color: '#633806' }}>
                {paidThis === 0
                  ? `아직 돈을 받지 않은 달입니다. 수업만 취소하면 청구가 ${won(pickedSum)}원 줄어들고, 돌려드릴 돈은 없습니다.`
                  : `받은 돈(${won(paidThis)}원)은 줄어든 수강료에 그대로 쓰여서 돌려드릴 돈이 없습니다. 수업만 취소하면 청구가 ${won(pickedSum)}원 줄어듭니다.`}
              </div>
            )}
          </div>
        )}
        <div style={{ fontSize: 12, color: C.sub, marginBottom: 6 }}>환불액</div>
        <input
          type="number"
          value={amount}
          onChange={(e) => {
            setTyped(true)
            setAmount(Number(e.target.value) || 0)
          }}
          style={{ width: '100%', fontSize: 16, padding: '11px 12px', border: '1px solid #DEE0E3', borderRadius: 8, fontWeight: 700 }}
        />
        {over && (
          <div style={{ fontSize: 12, color: C.danger, marginTop: 5, lineHeight: 1.5 }}>
            받은 돈보다 많습니다. 돌려드릴 수 있는 돈은 {won(room)}원까지입니다.
            <Btn onClick={() => { setTyped(false); setAmount(Math.min(pickedSum, room)) }} style={{ marginLeft: 6, padding: '2px 8px', fontSize: 11.5 }}>맞추기</Btn>
          </div>
        )}
        {picked.length > 0 && !over && amount !== Math.min(pickedSum, room) && (
          <div style={{ fontSize: 12, color: '#8A5A00', marginTop: 5 }}>
            체크한 수업 금액({won(Math.min(pickedSum, room))}원)과 다릅니다. 이대로 저장해도 됩니다.
            <Btn onClick={() => { setTyped(false); setAmount(Math.min(pickedSum, room)) }} style={{ marginLeft: 6, padding: '2px 8px', fontSize: 11.5 }}>맞추기</Btn>
          </div>
        )}
        {row.credit_left > 0 && (
          <div style={{ display: 'flex', gap: 5, marginTop: 7, flexWrap: 'wrap' }}>
            <Btn onClick={() => { setTyped(true); setAmount(row.credit_left) }} style={{ padding: '5px 10px', fontSize: 12 }}>
              남은 선입금 전액
            </Btn>
          </div>
        )}
        {/* 수업을 같이 취소하면 그만큼 청구가 줄어서 이 안내(선입금 기준)는 맞지 않으므로 숨김 */}
        {amount > 0 && picked.length === 0 && (
          <div
            style={{
              marginTop: 10, padding: '9px 12px', borderRadius: 8, fontSize: 12, lineHeight: 1.6,
              background: after < 0 ? '#FDECEF' : '#F4F5F6',
              color: after < 0 ? C.danger : C.sub,
            }}
          >
            {after < 0
              ? `남은 선입금보다 ${won(-after)}원 많습니다. 이미 받은 수업료에서 돌려주는 경우라면 그대로 진행하세요.`
              : `환불 후 남은 선입금 ${won(after)}원`}
          </div>
        )}

        <div style={{ fontSize: 12, color: C.sub, margin: '13px 0 6px' }}>환불일</div>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          style={{ width: '100%', fontSize: 14, padding: '10px 11px', border: '1px solid #DEE0E3', borderRadius: 8 }}
        />

        <div style={{ fontSize: 12, color: C.sub, margin: '13px 0 6px' }}>방법</div>
        <div style={{ display: 'flex', gap: 6 }}>
          {['계좌이체', '현금', '카드'].map((m) => (
            <Btn key={m} variant={method === m ? 'primary' : 'default'} onClick={() => setMethod(m)} style={{ flex: 1, padding: '9px 0', fontSize: 13 }}>
              {m}
            </Btn>
          ))}
        </div>

        <div style={{ fontSize: 12, color: C.sub, margin: '13px 0 6px' }}>사유</div>
        <div style={{ display: 'flex', gap: 5, marginBottom: 7, flexWrap: 'wrap' }}>
          {['퇴소 환불', '수업 불만족', '센터 사정'].map((m) => (
            <Btn key={m} onClick={() => setMemo(m)} style={{ padding: '5px 10px', fontSize: 12 }}>
              {m}
            </Btn>
          ))}
        </div>
        <input
          placeholder={"사유를 적어 주세요" /* ★ [4차 시간표 36] */}
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          style={{ width: '100%', fontSize: 13, padding: '9px 11px', border: '1px solid #DEE0E3', borderRadius: 8 }}
        />

        <div style={{ display: 'flex', gap: 7, marginTop: 16 }}>
          <Btn
            variant="danger"
            disabled={
              busy || lessons === 'err' || !Number.isInteger(amount) || amount < 0 || !date || over ||
              (picked.length === 0 && !(amount > 0))
            }
            onClick={() => onSave({ amount, date, method, memo: memo.trim() || '환불', lessons: pickedRows })}
            style={{ flex: 1, padding: '11px 0' }}
          >
            {picked.length > 0 ? (amount > 0 ? `환불 기록 + ${picked.length}회 취소` : `수업만 취소 (${picked.length}회)`) : '환불 기록'}
          </Btn>
          <Btn onClick={onClose} style={{ flex: 1, padding: '11px 0' }}>
            취소
          </Btn>
        </div>
      </div>
    </Modal>
  )
}

function HistoryModal({ row, onClose, onRemove, loadHistory, busy }) {
  const [list, setList] = useState(null)

  React.useEffect(() => {
    loadHistory(row.student_id)
      .then(setList)
      .catch(() => setList('err')) // 못 불러오면 '기록 없음'이 아니라 오류로 보여 줌 (다시 입금해 두 번 들어가지 않게)
  }, [row.student_id])

  const total = (Array.isArray(list) ? list : []).reduce((a, b) => a + b.amount, 0)

  return (
    <Modal onClose={onClose} max={380}>
      <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>{row.student_name} 입금 내역</div>
        <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>
          누적 {won(total)}원
          {row.credit_left > 0 && ` · 선입금 잔액 ${won(row.credit_left)}원`}
        </div>
      </div>
      <div style={{ maxHeight: 340, overflow: 'auto' }}>
        {list === 'err' ? (
          <Empty>내역을 불러오지 못했습니다. 닫고 다시 열어 주세요.</Empty>
        ) : list === null ? (
          <Empty>불러오는 중…</Empty>
        ) : list.length === 0 ? (
          <Empty>입금 기록이 없습니다.</Empty>
        ) : (
          list.map((d) => (
            <div
              key={d.id}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '11px 18px', borderBottom: `1px solid ${C.line2}` }}
            >
              <div style={{ minWidth: 76, fontSize: 12.5, color: C.sub }}>
                {d.received_on.slice(2).replace(/-/g, '/')}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: d.amount < 0 ? C.danger : C.ink }}>
                  {d.amount < 0 ? `환불 ${won(-d.amount)}` : won(d.amount)}원
                </div>
                <div style={{ fontSize: 11.5, color: C.mut }}>
                  {[d.method, d.voucher_kind, d.for_ym ? `${Number(String(d.for_ym).slice(5, 7))}월분` : null, d.memo].filter(Boolean).join(' · ') || '—'}
                </div>
              </div>
              <Btn
                disabled={busy}
                onClick={async () => {
                  if (!confirm(
                    d.amount < 0
                      ? `${d.received_on} 환불 ${won(-d.amount)}원 기록을 지울까요?\n환불하면서 같이 취소한 수업이 있었다면 그 수업도 되살아납니다.`
                      : `${d.received_on} ${won(d.amount)}원 기록을 지울까요?`
                  )) return
                  const done = await onRemove(d.id)
                  // 서버에서 지워졌을 때만 목록에서 뺍니다 (실패하면 그대로 남김)
                  if (done) setList((cur) => (Array.isArray(cur) ? cur : []).filter((x) => x.id !== d.id))
                }}
                style={{ padding: '5px 10px', fontSize: 12 }}
              >
                삭제
              </Btn>
            </div>
          ))
        )}
      </div>
      <div style={{ padding: 16 }}>
        <Btn onClick={onClose} style={{ width: '100%', padding: '11px 0' }}>
          닫기
        </Btn>
      </div>
    </Modal>
  )
}


/* ═════════════════ PrintAll.jsx ═════════════════ */

/* 도장 — STAMP_URL 이 있으면 실제 이미지, 없으면 그려서 표시 */
//   저장소 public 폴더에 파일을 올린 뒤 아래 경로만 바꾸면 됩니다.
const STAMP_URL = import.meta.env.BASE_URL + 'stamp.png'
const LOGO_URL = import.meta.env.BASE_URL + 'logo.png'

// 인쇄 · PDF 저장할 때 파일 이름이 되는 제목을 잠깐 바꿨다가 인쇄 창을 닫으면 되돌립니다
// (그대로 두면 PDF가 모두 같은 이름으로 저장됨)
let baseTitle = null
function printAs(title) {
  // 앞 인쇄에서 되돌리지 못했어도(인쇄 창 닫힘 신호가 안 오는 기기) 원래 제목으로 돌아가게 처음 제목을 기억
  if (baseTitle === null) baseTitle = document.title
  const old = baseTitle
  const name = String(title || '').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()
  if (name) document.title = name
  const back = () => {
    document.title = old
    window.removeEventListener('afterprint', back)
  }
  window.addEventListener('afterprint', back)
  window.print()
}

function Stamp({ size = 40 }) {
  // stamp.png 를 못 불러오면 깨진 그림 대신 그려 둔 도장을 씁니다
  const [broken, setBroken] = useState(false)
  if (STAMP_URL && !broken) {
    return <img src={STAMP_URL} alt="" onError={() => setBroken(true)} style={{ height: size, width: 'auto', objectFit: 'contain' }} />
  }
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="45" fill="none" stroke="#C0392B" strokeWidth="5" />
      <text x="50" y="34" textAnchor="middle" fill="#C0392B" fontSize="26" fontWeight="700">검단</text>
      <text x="50" y="66" textAnchor="middle" fill="#C0392B" fontSize="26" fontWeight="700">ABA</text>
      <text x="50" y="86" textAnchor="middle" fill="#C0392B" fontSize="15" fontWeight="700">민다혜</text>
    </svg>
  )
}

/* 영수증 한 장 — compact=true 면 3등분용 납작한 형태 */
// '민다혜3, 최성현4' → '민다혜T · 최성현T' (회차 수는 횟수 칸에 있으니 이름만)
function teacherLabel(summary) {
  return (summary || '')
    // 서버가 '김은혜9·전승원4'처럼 쉼표 대신 가운뎃점으로 이어 보내는 경우도 나눕니다
    .split(/[,·・.\/]/)
    .map((x) => x.trim().replace(/\s*\d+$/, ''))
    .filter(Boolean)
    .map((n) => n + ' 선생님')
    .join(' · ')
}

function Sheet({ ym, s, adjustment, reason, compact, stamp, x }) {
  // 3등분 칸: 글자를 줄여도 칸(A4 1/3)을 넘치면 칸 높이에 딱 맞게 영수증 전체를 줄임
  const slotRef = useRef(null)
  const innerRef = useRef(null)
  useLayoutEffect(() => {
    if (!compact) return
    const slot = slotRef.current
    const inner = innerRef.current
    if (!slot || !inner) return
    inner.style.zoom = '' // 줄이기 전 원래 높이를 잼
    // 인쇄할 때 칸이 화면보다 조금 작으므로(289mm÷3) 3% 여유를 둠
    const avail = slot.clientHeight * 0.97
    const need = inner.scrollHeight
    if (avail > 0 && need > avail) inner.style.zoom = String(Math.max(0.5, Math.floor((avail / need) * 100) / 100))
  })
  const R = receiptShow(s.subtotal, adjustment, x)
  const partial = R.used > 0 && !R.full
  const showDue = R.carry < 0 || partial
  const total = showDue ? R.due : R.net
  // '이번에 내실 금액'으로 보여줄 때 선입금을 썼으면 그 줄도 보여줌 (선입금 전액 결제 + 지난 취소분이 있는 경우 포함)
  const usedLine = R.used > 0 && showDue
  const rowsN = s.lines.length + (adjustment ? 1 : 0) + (R.carry < 0 ? 1 : 0) + (usedLine ? 1 : 0)
  const F = compact
    ? (rowsN >= 9
        // 줄이 아주 많으면 더 작게 (그래도 넘치면 아래에서 칸 높이에 맞게 전체를 줄임)
        ? { title: 13, sub: 9.5, name: 14, th: 9, td: 10, note: 9, sum: 15, foot: 9, pad: '3mm 9mm', row: '1px 0', logo: 15, stamp: 30, lbl: 10 }
        : rowsN >= 7
        ? { title: 15, sub: 10.5, name: 16.5, th: 9.5, td: 11.5, note: 9.5, sum: 18, foot: 10, pad: '4mm 10mm', row: '2px 0', logo: 18, stamp: 34, lbl: 11 }
        : rowsN >= 5
        // 줄 수에 맞춰 글자 크기를 정합니다 — 칸(A4 1/3)을 넘치지 않으면서 비어 보이지 않게
        ? { title: 17, sub: 11.5, name: 19, th: 10.5, td: 13, note: 10.5, sum: 21, foot: 11, pad: '5mm 10mm', row: '3px 0', logo: 20, stamp: 40, lbl: 12 }
        : rowsN >= 3
        ? { title: 20, sub: 13, name: 23, th: 12, td: 15.5, note: 12, sum: 26, foot: 12.5, pad: '6mm 11mm', row: '6px 0', logo: 24, stamp: 48, lbl: 14 }
        : { title: 23, sub: 14.5, name: 27, th: 13, td: 17.5, note: 13, sum: 31, foot: 13.5, pad: '7mm 12mm', row: '10px 0', logo: 28, stamp: 58, lbl: 16 })
    : { title: 19, sub: 12.5, name: 18, th: 11, td: 12.5, note: 10.5, sum: 19, foot: 11, pad: '14mm 13mm', row: '8px 0', logo: 34, stamp: 42, lbl: 13 }

  return (
    <div ref={slotRef} className={compact ? 'receipt-slot' : 'receipt-page'}>
      <div ref={innerRef} style={{ padding: F.pad, height: compact ? 'auto' : '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', boxSizing: 'border-box' }}>
        {compact ? (
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 7, borderBottom: `1px solid ${C.pk}`, paddingBottom: 3, marginBottom: 5 }}>
            {LOGO_URL && (
              <img src={LOGO_URL} alt="" style={{ height: F.logo, objectFit: 'contain', alignSelf: 'center' }} />
            )}
            <span style={{ fontSize: F.title, fontWeight: 800, color: C.pkd, letterSpacing: '0.04em' }}>수강료 영수증</span>
            <span style={{ fontSize: F.sub, color: C.sub }}>{ym.replace('-', '년 ')}월</span>
            <span style={{ marginLeft: 'auto', fontSize: F.name, fontWeight: 700 }}>{s.label || s.name}</span>
            <span style={{ fontSize: F.sub, color: C.mut }}>귀하</span>
          </div>
        ) : (
          <>
            <div style={{ textAlign: 'center', borderBottom: `2px solid ${C.pk}`, paddingBottom: 14, marginBottom: 16 }}>
              {LOGO_URL && (
                <img src={LOGO_URL} alt="" style={{ height: 34, objectFit: 'contain', marginBottom: 8 }} />
              )}
              <div style={{ fontSize: F.title, fontWeight: 800, letterSpacing: '0.06em', color: C.pkd }}>수강료 영수증</div>
              <div style={{ fontSize: F.sub, color: C.sub, marginTop: 4 }}>{ym.replace('-', '년 ')}월</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 12 }}>
              <div style={{ fontSize: F.name, fontWeight: 700 }}>{s.label || s.name}</div>
              <div style={{ fontSize: F.sub, color: C.mut }}>귀하</div>
            </div>
          </>
        )}

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: F.td }}>
          <thead>
            <tr style={{ color: C.mut, fontSize: F.th }}>
              <th style={{ textAlign: 'left', padding: '0 0 3px', fontWeight: 600 }}>수업명</th>
              <th style={{ textAlign: 'right', padding: '0 0 3px', fontWeight: 600, width: '13%' }}>횟수</th>
              <th style={{ textAlign: 'right', padding: '0 0 3px', fontWeight: 600, width: '22%' }}>단가</th>
              <th style={{ textAlign: 'right', padding: '0 0 3px', fontWeight: 600, width: '24%' }}>금액</th>
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l, i) => {
              const absent = new Set((l.absent_dates || []).map((d) => d.slice(-2)))
              const days = (l.session_dates || []).map((d) => {
                const dd = d.slice(-2)
                return { n: Number(dd), a: absent.has(dd) }
              })
              return (
                <tr key={i} style={{ borderTop: `1px solid ${C.line2}` }}>
                  <td style={{ padding: F.row }}>
                    {l.program_label}
                    <div style={{ fontSize: F.note, color: C.mut, lineHeight: 1.35 }}>
                      {/* 최성현5 → 최성현T (회차 수는 옆 칸에 있으니 뺍니다) */}
                      {teacherLabel(l.staff_summary)}
                      {days.length > 0 && ' · '}
                      {days.map((d, k) => (
                        <span
                          key={k}
                          style={{
                            color: C.ink,
                            fontWeight: 600,
                            marginLeft: k > 0 ? (compact ? 5 : 7) : 0,
                          }}
                        >
                          {k > 0 && <span style={{ color: '#C9CCD1', fontWeight: 400, marginRight: compact ? 5 : 7 }}>·</span>}
                          {d.n}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td style={{ padding: F.row, textAlign: 'right', verticalAlign: 'top' }}>{l.lesson_count}</td>
                  <td style={{ padding: F.row, textAlign: 'right', color: C.sub, verticalAlign: 'top' }}>{won(l.unit_price)}</td>
                  <td style={{ padding: F.row, textAlign: 'right', fontWeight: 600, verticalAlign: 'top' }}>{won(l.amount)}</td>
                </tr>
              )
            })}
            {!!adjustment && (
              <tr style={{ borderTop: `1px solid ${C.line2}` }}>
                <td colSpan={3} style={{ padding: F.row, color: C.danger }}>
                  조정
                  <span style={{ fontSize: F.note, color: C.mut, marginLeft: 5 }}>{reason || '사유 없음'}</span>
                </td>
                <td style={{ padding: F.row, textAlign: 'right', fontWeight: 600, color: C.danger }}>
                  {won(adjustment)}
                </td>
              </tr>
            )}
            {R.carry < 0 && (
              <tr style={{ borderTop: `1px solid ${C.line2}` }}>
                <td colSpan={3} style={{ padding: F.row, color: C.danger }}>
                  {R.note || '지난 취소분'}
                </td>
                <td style={{ padding: F.row, textAlign: 'right', fontWeight: 600, color: C.danger }}>
                  {won(R.carry)}
                </td>
              </tr>
            )}
            {usedLine && (
              <tr style={{ borderTop: `1px solid ${C.line2}` }}>
                <td colSpan={3} style={{ padding: F.row, color: '#1F5B3A' }}>선입금 사용</td>
                <td style={{ padding: F.row, textAlign: 'right', fontWeight: 600, color: '#1F5B3A' }}>
                  {won(-R.used)}
                </td>
              </tr>
            )}
          </tbody>
        </table>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: compact ? 8 : 10, paddingTop: compact ? 8 : 10, borderTop: `1.5px solid ${C.ink}` }}>
          <div style={{ fontSize: F.lbl, fontWeight: 700 }}>{showDue ? '이번에 내실 금액' : '합계'}</div>
          <div style={{ fontSize: F.sum, fontWeight: 800, color: C.pkd }}>{won(total)}원</div>
        </div>
        {R.full && (
          <div style={{ marginTop: compact ? 3 : 8, textAlign: compact ? 'left' : 'center' }}>
            <span style={{ fontSize: compact ? F.note : 11.5, color: '#1F5B3A', background: '#EDF7F1', borderRadius: 4, padding: '2px 7px', display: 'inline-block' }}>
              선입금에서 결제됨
              {R.left > 0 && ` · 남은 선입금 ${won(R.left)}원`}
              {R.months > 0 && ` (${R.months}개월분)`}
            </span>
          </div>
        )}

        {compact ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'flex-end', gap: 6, marginTop: 4 }}>
            <div style={{ fontSize: F.foot, textAlign: 'right', lineHeight: 1.4 }}>
              검단ABA언어행동연구소
              <div style={{ color: C.mut }}>대표 민 다 혜{stamp ? '' : ' (인)'}</div>
            </div>
            {stamp && <Stamp size={F.stamp} />}
          </div>
        ) : (
          <div style={{ marginTop: 18, textAlign: 'center', fontSize: F.foot, color: '#4B5057', lineHeight: 1.9 }}>
            위 금액을 정히 영수합니다.
            <div style={{ fontWeight: 700, fontSize: 14, marginTop: 5, color: C.ink }}>검단ABA언어행동연구소</div>
            <div style={{ fontSize: 10.5, color: C.mut }}>인천 검단구 이음1로 377 눈담봄 905호</div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
              <span style={{ fontWeight: 700, color: C.ink }}>대표 민 다 혜{stamp ? '' : ' (인)'}</span>
              {stamp && <Stamp size={42} />}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function PrintAll({ ym, students, receipts, extras = [], extrasErr = false, onClose, say }) {
  const xMap = useMemo(() => Object.fromEntries(extras.map((x) => [x.student_id, x])), [extras])
  const [mode, setMode] = useState('three')
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState(0)
  const boxRef = useRef(null)

  const rMap = useMemo(() => Object.fromEntries(receipts.map((r) => [r.student_id, r])), [receipts])
  const pages = useMemo(() => {
    if (mode !== 'three') return []
    const out = []
    for (let i = 0; i < students.length; i += 3) out.push(students.slice(i, i + 3))
    return out
  }, [students, mode])

  const saveImages = async () => {
    setSaving(true)
    setProgress(0)
    try {
      const [{ toPng }, JSZipMod] = await Promise.all([
        import('html-to-image'),
        import('jszip'),
      ])
      const JSZip = JSZipMod.default || JSZipMod
      const nodes = [...boxRef.current.querySelectorAll('[data-shot]')]
      const mLabel = String(Number(ym.slice(5))) + '월'
      // 폰트 CDN 을 다시 받으려다 막히므로 건너뜁니다 (화면에 이미 로드돼 있음)
      const opt = (n) => ({
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        width: n.offsetWidth,
        height: n.offsetHeight,
        skipFonts: true,
        cacheBust: false,
        style: { margin: '0' },
      })

      if (nodes.length === 1) {
        const n = nodes[0]
        const url = await toPng(n, opt(n))
        const a = document.createElement('a')
        a.href = url
        a.download = `${n.dataset.shot} ${mLabel} 영수증.png`
        a.click()
        say('저장했습니다')
        setSaving(false)
        return
      }

      const zip = new JSZip()
      const used = {}
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]
        const url = await toPng(n, opt(n))
        // 이름이 같은 아이가 있으면 뒤에 (2), (3)을 붙여 한 장이 다른 장을 덮어쓰지 않게
        const base = `${n.dataset.shot} ${mLabel} 영수증`
        const cnt = (used[base] = (used[base] || 0) + 1)
        zip.file(`${base}${cnt > 1 ? ` (${cnt})` : ''}.png`, url.split(',')[1], { base64: true })
        setProgress(i + 1)
      }
      const blob = await zip.generateAsync({ type: 'blob' })
      const a = document.createElement('a')
      a.href = window.URL.createObjectURL(blob)
      a.download = `${ym.replace('-', '년 ')}월 영수증 ${nodes.length}장.zip`
      a.click()
      setTimeout(() => window.URL.revokeObjectURL(a.href), 4000)
      say(`${nodes.length}장을 압축파일로 저장했습니다`)
    } catch (e) {
      say('이미지 저장에 실패했습니다', 'err')
    }
    setSaving(false)
    setProgress(0)
  }

  return createPortal(
    <div className="print-root">
      <style>{`
        .print-root { position: fixed; inset: 0; background: #fff; z-index: 100; overflow: auto; }
        .a4 {
          width: 210mm; min-height: 297mm; margin: 0 auto 8mm;
          background: #fff; border: 1px solid ${C.line}; box-sizing: border-box;
          display: flex; flex-direction: column;
        }
        .receipt-slot {
          flex: 1 1 0; min-height: 0; border-bottom: 1px dashed #B9BCC1;
          display: flex; flex-direction: column; justify-content: center;
        }
        .a4 .receipt-slot:last-child { border-bottom: none; }
        .receipt-page {
          width: 210mm; min-height: 297mm; margin: 0 auto 8mm;
          background: #fff; border: 1px solid ${C.line}; box-sizing: border-box;
        }
        .shot-wrap {
          width: 420px; background: #fff; border: 1px solid ${C.line};
          border-radius: 8px; margin: 0 auto 10px; overflow: hidden;
        }
        .shot-wrap .receipt-page { width: 100%; min-height: 0; margin: 0; border: none; }
        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body { height: auto !important; overflow: visible !important; }
          body > *:not(.print-root) { display: none !important; }
          .print-root { position: static !important; overflow: visible !important; height: auto !important; }
          .no-print { display: none !important; }
          .print-wrap { background: #fff !important; padding: 0 !important; }
          /* 종이 높이(297mm)에 딱 맞추면 아이패드 등에서 몇 mm가 넘쳐 빈 장이 끼므로 조금 작게 + 넘치는 부분은 자름 */
          .a4, .receipt-page {
            border: none; margin: 0; width: 100%; height: 289mm; overflow: hidden;
            page-break-after: always; break-after: page; page-break-inside: avoid; break-inside: avoid;
          }
          .a4:last-child, .receipt-page:last-child { page-break-after: auto; break-after: auto; }
        }
      `}</style>

      <div className="no-print" style={{ position: 'sticky', top: 0, background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '12px 16px', zIndex: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', maxWidth: 900, margin: '0 auto' }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {ym.replace('-', '년 ')}월 영수증 {students.length}장
          </div>
          <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8 }}>
            {[
              ['three', `A4 3등분 · ${Math.ceil(students.length / 3)}장`],
              ['one', `한 명씩 · ${students.length}장`],
              ['image', '이미지 저장'],
            ].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setMode(k)}
                style={{
                  border: 'none', cursor: 'pointer', padding: '6px 12px', borderRadius: 6,
                  fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap',
                  background: mode === k ? '#fff' : 'transparent',
                  color: mode === k ? C.ink : C.sub,
                  boxShadow: mode === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 7, alignItems: 'center' }}>
            {extrasErr && (
              <span style={{ fontSize: 12.5, color: C.danger }}>선입금 · 취소 차감 정보를 못 불러와 인쇄를 막았습니다. 닫고 화면을 새로고침해 주세요</span>
            )}
            {mode === 'image' ? (
              <Btn variant="primary" disabled={saving || extrasErr} onClick={saveImages}>
                {saving
                  ? progress
                    ? `만드는 중… ${progress}/${students.length}`
                    : '저장 중…'
                  : students.length === 1
                    ? '이미지 저장'
                    : `${students.length}장 압축 저장`}
              </Btn>
            ) : (
              <Btn
                variant="primary"
                disabled={extrasErr}
                onClick={() =>
                  printAs(
                    students.length === 1
                      ? `${ym.replace('-', '년 ')}월 ${students[0].label || students[0].name} 영수증`
                      : `${ym.replace('-', '년 ')}월 영수증 ${students.length}명${mode === 'three' ? ' (3등분)' : ''}`
                  )
                }
              >
                인쇄 / PDF 저장
              </Btn>
            )}
            <Btn onClick={onClose}>닫기</Btn>
          </div>
        </div>
        <div style={{ maxWidth: 900, margin: '8px auto 0', fontSize: 12, color: C.sub, lineHeight: 1.65 }}>
          {mode === 'three' && '한 장에 3명씩 들어갑니다. 점선을 따라 자르세요. 인쇄 창에서 용지 A4, 여백 없음으로 두세요.'}
          {mode === 'one' && '한 명당 한 장입니다. 자르지 않고 그대로 드릴 수 있어요.'}
          {mode === 'image' &&
            '한 명씩 PNG 로 만들어 압축파일(zip) 하나로 내려받습니다. 풀어서 카카오톡으로 보내세요. 밖으로 나가는 파일이라 도장은 빼고 (인) 글자만 들어갑니다.'}
        </div>
      </div>

      <div className="print-wrap" ref={boxRef} style={{ padding: '16px 0', background: mode === 'image' ? C.bg : '#EFEFF1' }}>
        {mode === 'three' &&
          pages.map((group, i) => (
            <div key={i} className="a4">
              {group.map((s) => (
                <Sheet key={s.id} ym={ym} s={s} compact stamp adjustment={rMap[s.id]?.adjustment || 0} reason={rMap[s.id]?.adjust_reason} x={xMap[s.id]} />
              ))}
              {group.length < 3 &&
                Array.from({ length: 3 - group.length }, (_, k) => (
                  <div key={'e' + k} className="receipt-slot" style={{ borderBottom: 'none' }} />
                ))}
            </div>
          ))}

        {mode === 'one' &&
          students.map((s) => (
            <Sheet key={s.id} ym={ym} s={s} stamp adjustment={rMap[s.id]?.adjustment || 0} reason={rMap[s.id]?.adjust_reason} x={xMap[s.id]} />
          ))}

        {mode === 'image' &&
          students.map((s) => (
            <div key={s.id} className="shot-wrap" data-shot={s.name}>
              <Sheet ym={ym} s={s} adjustment={rMap[s.id]?.adjustment || 0} reason={rMap[s.id]?.adjust_reason} x={xMap[s.id]} />
            </div>
          ))}
      </div>
    </div>,
    document.body
  )
}


/* ═════════════════ App.jsx ═════════════════ */

// '하루' 보기의 날: 고른 날이 지금 보는 주 안이면 그날, 아니면 (오늘이 그 주면) 오늘, 아니면 그 주 월요일
function dayOf(iso, weekStart) {
  const ws = new Date(weekStart)
  ws.setHours(0, 0, 0, 0)
  const we = new Date(ws)
  we.setDate(we.getDate() + 5)
  const inWeek = (d) => d >= ws && d <= we
  if (iso) {
    const d = new Date(iso + 'T00:00:00')
    if (inWeek(d)) return d
  }
  const t = new Date()
  t.setHours(0, 0, 0, 0)
  if (inWeek(t) && t.getDay() !== 0) return t
  return ws
}
const mondayOf = (d) => {
  const x = new Date(d)
  const day = x.getDay()
  x.setDate(x.getDate() - (day === 0 ? 6 : day - 1))
  x.setHours(0, 0, 0, 0)
  return x
}

// 한 주가 두 달에 걸치면 목요일이 속한 달을 그 주의 달로 봅니다 (주의 절반 이상)
const weekYm = (monday) => {
  const t = new Date(monday)
  t.setDate(t.getDate() + 3)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`
}
// 그 달을 대표하는 주 — 오늘이 그 달이면 이번 주, 아니면 그 달 첫 목요일이 있는 주
const weekOfYm = (ym) => {
  const today = new Date()
  const tYm = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`
  if (tYm === ym) {
    // 이번 주(월~토)가 그 달에 하루라도 걸칠 때만 이번 주 (1일이 일요일이면 지난달 마지막 주가 열리지 않게)
    const mon = mondayOf(today)
    const sat = new Date(mon)
    sat.setDate(sat.getDate() + 5)
    if (mon.getMonth() === today.getMonth() || sat.getMonth() === today.getMonth()) return mon
  }
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1, 1)
  while (d.getDay() !== 4) d.setDate(d.getDate() + 1)
  return mondayOf(d)
}

// ── 설문 알림 줄 (원장 화면 맨 위) ──────────────────────────────────
//   설문 앱에 새로 들어온 설문·7일 넘게 안 온 설문이 있을 때만 보입니다.
//   아무것도 없으면 줄 자체가 안 나와서 화면이 그대로입니다.
//   설문 쪽 준비(survey_counts)가 아직 없거나 실패해도 시간표는 그대로 씁니다.
// 설문 앱에 넘겨줄 1시간짜리 출입증 (시간표 앱 로그인에는 영향 없음)
async function makeSurveyPass(minLeftSec = 600) {
    let s = null
    try {
      s = (await supabase.auth.getSession())?.data?.session || null
    } catch (e) {}
    // 출입증이 10분 안에 끝나면 새것으로 (평소 자동 갱신과 같은 일)
    if (!s || !s.expires_at || s.expires_at - Date.now() / 1000 < minLeftSec) {
      try {
        const r = await supabase.auth.refreshSession()
        if (r?.data?.session) s = r.data.session
      } catch (e) {}
    }
    if (!s?.access_token) return null
    return { access_token: s.access_token, expires_at: s.expires_at, user_id: s.user?.id || '' }
}
// 설문 관리 화면 주소 — 시간표와 같은 주소(aba-geomdan.github.io) 아래 /survey/
const SURVEY_URL = (typeof window !== 'undefined' ? window.location.origin : '') + '/survey/'

// ── 상담 일정 — 설문 앱 상담 신청서에 적어 둔 상담 날짜 (원장·실장 화면에만) ─────────
//   상담 날짜가 적힌 것은 진행 상태와 상관없이 모두 기록으로 남고, '상담취소'는 회색 칸 + 이름에 줄로 보입니다.
//   준비(consult_upcoming)가 없거나 실패하면 그냥 안 보입니다.
async function loadConsults() {
  try {
    const { data, error } = await supabase.rpc('consult_upcoming')
    if (error || !Array.isArray(data)) return []
    return data.filter((c) => c && c.id != null && c.consult_at)
  } catch (e) {
    return []
  }
}
const CONSULT_MIN = 60 // 시간표 칸에 그릴 상담 길이(분)
const CONSULT = { bd: '#D4728A', fg: '#B0506B', tag: '#D4728A' }
const CONSULT_X = { bg: '#F4F2F3', bd: '#BDB6B9', fg: '#857D81', tag: '#857D81' } // 취소된 상담
const hm = (dt) => `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`
// 시간표 칸(원장 줄)에 외부 일정처럼 놓을 수 있게 모양을 맞춤
function consultsAsOutside(list) {
  return (list || []).map((c) => {
    const a = new Date(c.consult_at)
    const b = new Date(a.getTime() + CONSULT_MIN * 60000)
    return {
      id: 'consult-' + c.id,
      consultId: c.id,
      d: isoOf(a),
      start_time: hm(a),
      end_time: isoOf(b) === isoOf(a) ? hm(b) : '23:59',
      cancelled: c.status === '상담취소',
      who: c.child_name || '(이름 없음)',
      label: `${c.status === '상담취소' ? '상담 취소' : '상담'} · ${c.child_name || '(이름 없음)'}`,
    }
  })
}
// 알림 줄에 띄울 것: 오늘 아직 안 지난 상담 + 내일 상담 (취소된 상담은 빼고)
function consultsSoon(list, now = new Date()) {
  const t0 = isoOf(now)
  const t1 = (() => {
    const x = new Date(now)
    x.setDate(x.getDate() + 1)
    return isoOf(x)
  })()
  return (list || [])
    .map((c) => ({ ...c, at: new Date(c.consult_at) }))
    .filter((c) => c.status !== '상담취소' && !isNaN(c.at) && ((isoOf(c.at) === t0 && c.at > now) || isoOf(c.at) === t1))
    .sort((p, q) => p.at - q.at)
    .map((c) => ({ ...c, when: isoOf(c.at) === t0 ? '오늘' : '내일' }))
}

function SurveyBar({ onOpen, onCount, hidden, consults = [], onConsult }) {
  const [c, setC] = useState(null)
  const passRef = useRef(null) // 미리 준비해 둔 출입증 — 누르는 순간 바로 새 창을 열려고 (팝업 차단 방지)
  const makePass = makeSurveyPass
  useEffect(() => {
    let alive = true
    const load = () => {
      makePass().then((p) => {
        if (alive) passRef.current = p
      })
      supabase
        .rpc('survey_counts')
        .then(({ data, error }) => {
          if (alive && !error && data) {
            setC(data)
            if (onCount) onCount(data)
          }
        })
        .catch(() => {})
    }
    load()
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 120000)
    const onFocus = () => load()
    window.addEventListener('focus', onFocus)
    return () => {
      alive = false
      clearInterval(t)
      window.removeEventListener('focus', onFocus)
    }
  }, [])
  const soon = consultsSoon(consults)
  if (hidden) return null
  if (!c && soon.length === 0) return null
  const n = Number(c?.new) || 0
  const w = Number(c?.wait) || 0
  const o = Number(c?.old) || 0
  const showCounts = !!c && (n > 0 || o > 0 || !!c.mail_error)
  if (!showCounts && soon.length === 0) return null

  // 누르면 설문 앱을 새 창으로 열고, 지금 로그인을 넘겨줘서 로그인 화면 없이 바로 들어가게 합니다
  //   (통합본 → 시간표 앱과 같은 방식. 넘기는 것은 1시간짜리 출입증뿐이라 시간표 앱 로그인에는 영향 없음)
  const openSurvey = () => {
    // 시간표 안 '설문' 메뉴로 옮겨 감 (새 창을 열지 않음)
    if (onOpen) return onOpen()
    if (!c?.url) return
    const p = passRef.current
    const fresh = p && p.expires_at && p.expires_at - Date.now() / 1000 > 120
    const pass = fresh ? JSON.stringify(p) : ''
    // 1) 넘겨줄 출입증을 이 창 저장소에 먼저 둠 — 새 창은 열릴 때 이 저장소를 그대로 복사해 감
    try {
      if (pass) window.sessionStorage.setItem('rein-handoff', pass)
    } catch (e) {}
    // 2) 새 창 열기 (누르는 즉시 — 기다렸다 열면 팝업 차단에 걸림)
    const win = window.open(c.url, '_blank')
    // 3) 혹시 복사가 안 되는 브라우저를 위해 새 창 저장소에도 직접 한 번 더 넣음
    try {
      if (win && pass) win.sessionStorage.setItem('rein-handoff', pass)
    } catch (e) {}
    // 4) 이 창에 둔 것은 바로 치움
    setTimeout(() => {
      try {
        window.sessionStorage.removeItem('rein-handoff')
      } catch (e) {}
    }, 1500)
    if (!win) window.location.href = c.url // 새 창이 막혔으면 이 창에서 엶
  }

  return (
    <div
      className="no-print"
      onClick={c?.url || onOpen ? openSurvey : undefined}
      title={c?.url || onOpen ? '누르면 설문 현황이 열립니다' : undefined}
      style={{
        marginBottom: 14, padding: '10px 14px', borderRadius: 10,
        border: `1px solid ${c?.url || onOpen ? C.pk : C.line}`, background: '#fff',
        display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
        cursor: c?.url || onOpen ? 'pointer' : 'default',
      }}
    >
      <span style={{ fontSize: 16 }} aria-hidden="true">🔔</span>
      <div style={{ flex: 1, minWidth: 200, fontSize: 14, lineHeight: 1.6 }}>
        {showCounts && (
          <>
            설문{' '}
            {n > 0 && <b style={{ color: C.ok }}>새로 {n}건</b>}
            {n > 0 && ' · '}기다리는 중 {w}건
            {o > 0 && (
              <>
                {' · '}
                <span style={{ color: C.danger }}>7일 넘음 {o}건</span>
              </>
            )}
          </>
        )}
        {/* 상담 알림 — 하루 전에는 '내일', 당일에는 '오늘'. 누르면 그 상담 신청서가 바로 열림 */}
        {soon.map((x, i) => (
          <React.Fragment key={x.id}>
            {(showCounts || i > 0) && ' · '}
            <b
              role="button"
              tabIndex={0}
              title="누르면 이 상담 신청서가 열립니다"
              onClick={(e) => {
                e.stopPropagation()
                if (onConsult) onConsult(x.id)
              }}
              style={{ color: x.when === '오늘' ? C.danger : C.pkd, cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}
            >
              {x.when} {clock(hm(x.at))} 상담 – {x.child_name || '(이름 없음)'}
            </b>
          </React.Fragment>
        ))}
        {c?.mail_error && (
          <span style={{ display: 'block', fontSize: 12, color: C.danger }}>
            알림 메일이 안 나가고 있습니다 — 설문 앱 첫 화면을 확인해 주세요
          </span>
        )}
      </div>
      {c?.url || onOpen ? (
        <span
          style={{
            fontSize: 13, fontWeight: 700, color: C.pkd,
            border: `1px solid ${C.pk}`, borderRadius: 8, padding: '6px 12px', whiteSpace: 'nowrap',
          }}
        >
          설문 현황 열기 →
        </span>
      ) : null}
    </div>
  )
}

// ── 설문 메뉴: 설문 관리 화면을 시간표 안에 그대로 띄웁니다 ─────────────
//   로그인은 시간표 것을 넘겨주므로 다시 로그인하지 않습니다.
//   넘겨주는 출입증이 1시간짜리라, 5분마다 확인해서 20분 안에 끝나면 새 출입증을 건네줍니다.
function SurveyFrame({ openId, openKey }) {
  const [n, setN] = useState(0) // 화면을 새로 열 때마다 1씩 올림
  const lastSent = useRef('') // 설문 화면에 마지막으로 건넨 출입증
  const [ready, setReady] = useState(false)
  const [fail, setFail] = useState(false)
  const openFresh = async () => {
    setReady(false)
    const p = await makeSurveyPass(20 * 60)
    if (!p) {
      setFail(true)
      return
    }
    try {
      window.sessionStorage.setItem('rein-handoff', JSON.stringify(p))
    } catch (e) {}
    lastSent.current = p.access_token
    setFail(false)
    setN((x) => x + 1)
    setReady(true)
  }
  const frameRef = useRef(null)
  // 새 출입증을 화면을 다시 열지 않고 살짝 건네줌 → 쓰던 내용이 날아가지 않고 로그인이 계속 이어짐
  const passOn = async (force) => {
    // 남은 시간이 20분보다 적으면 새로 받아서 건넴 (5분마다 확인하므로 틀 안 출입증은 늘 15분 넘게 남아 있음)
    const p = await makeSurveyPass(20 * 60)
    if (!p || (!force && p.access_token === lastSent.current)) return
    const w = frameRef.current && frameRef.current.contentWindow
    if (!w) return
    try {
      w.postMessage({ type: 'rein-pass', pass: p }, window.location.origin)
      lastSent.current = p.access_token // 실제로 건넨 것만 기록
    } catch (e) {}
  }
  // ★ 상담 알림·시간표 칸에서 다른 상담 신청서를 누르면 (설문 메뉴가 이미 열려 있어도) 그 신청서로 새로 엶
  const firstOpen = useRef(true)
  useEffect(() => {
    if (firstOpen.current) {
      firstOpen.current = false
      return
    }
    if (openKey) openFresh()
  }, [openKey])
  useEffect(() => {
    openFresh()
    const t = setInterval(() => passOn(false), 5 * 60 * 1000)
    const onShow = () => {
      if (document.visibilityState === 'visible') passOn(false)
    }
    // 설문 화면이 '출입증이 끝났다'고 알려 오면 바로 새것을 건넴 (같은 주소의 틀에서 온 것만)
    const onAsk = (e) => {
      if (e.origin !== window.location.origin) return
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return
      if (e.data && e.data.type === 'rein-need-pass') passOn(true)
    }
    document.addEventListener('visibilitychange', onShow)
    window.addEventListener('message', onAsk)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onShow)
      window.removeEventListener('message', onAsk)
    }
  }, [])
  // 새 창: 창을 먼저 열고(팝업 차단 방지) 넉넉한 출입증을 넣은 뒤 설문 주소로 보냄
  const openWin = async () => {
    const win = window.open('', '_blank')
    if (!win) {
      window.open(SURVEY_URL, '_blank')
      return
    }
    const p = await makeSurveyPass(45 * 60)
    try {
      if (p) win.sessionStorage.setItem('rein-handoff', JSON.stringify(p))
    } catch (e) {}
    win.location.href = SURVEY_URL
  }
  if (fail) {
    return (
      <Card style={{ padding: 18 }}>
        <div style={{ fontSize: 14, marginBottom: 10 }}>설문 화면을 여는 데 필요한 로그인 정보를 만들지 못했습니다.</div>
        <Btn onClick={openFresh}>다시 열기</Btn>
      </Card>
    )
  }
  if (!ready) return <Loading />
  return (
    <div>
      <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 8 }}>
        <Btn variant="ghost" onClick={openFresh} style={{ padding: '6px 11px', fontSize: 12.5 }}>새로고침</Btn>
        <Btn variant="ghost" onClick={openWin} style={{ padding: '6px 11px', fontSize: 12.5 }}>새 창으로 열기</Btn>
      </div>
      <iframe
        ref={frameRef}
        key={n}
        title="설문 관리"
        src={openId != null ? `${SURVEY_URL}?open=inq:${encodeURIComponent(openId)}` : SURVEY_URL}
        style={{ width: '100%', height: 'calc(100vh - 140px)', minHeight: 560, border: `1px solid ${C.line}`, borderRadius: 12, background: '#fff', display: 'block' }}
      />
    </div>
  )
}

function App() {
  const [session, setSession] = useState(undefined)
  const [surveyNew, setSurveyNew] = useState(0) // 설문 메뉴 옆 숫자 (새로 들어온 설문)
  const [consults, setConsults] = useState([]) // ★ 상담 일정 (설문 앱 상담 신청서에 적은 날짜)
  const [surveyOpen, setSurveyOpen] = useState(null) // ★ 설문 메뉴를 열 때 바로 띄울 상담 신청서 { id, k }
  const [me, setMe] = useState(null)
  const [staff, setStaff] = useState([])
  const [isAdmin, setIsAdmin] = useState(false)

  const [tab, setTab] = useState('') // 계정 정보를 불러온 뒤 정해짐 (원장 'home' · 선생님 'tmonth')
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()))
  const [ym, setYm] = useState(() => ymOf(new Date()))
  // 홈은 다른 화면에서 보던 달과 상관없이 늘 '이번 달' 기준으로 (영수증 화면이 다음 달로 넘어가 있어도 홈은 그대로)
  const [homeYm, setHomeYm] = useState(() => ymOf(new Date()))
  const [closeYm, setCloseYm] = useState(defaultClosingYm)
  const [monthSessions, setMonthSessions] = useState([])
  const [autoGen, setAutoGen] = useState(false)

  const [sessions, setSessions] = useState([])
  const [holidays, setHolidays] = useState([])
  const [today, setToday] = useState([])
  const [unmadeUp, setUnmadeUp] = useState([])
  const [billing, setBilling] = useState([])
  const [byStaff, setByStaff] = useState([])
  const [payroll, setPayroll] = useState([])
  const [myClose, setMyClose] = useState(null)
  const [payments, setPayments] = useState([])
  const [revenue, setRevenue] = useState([])
  const [closings, setClosings] = useState([])
  const [receipts, setReceipts] = useState([])

  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(null)
  const [pick, setPick] = useState(null)
  const [receiptFor, setReceiptFor] = useState(null)
  const [filter, setFilter] = useState(null)
  const [makeupFor, setMakeupFor] = useState(null)
  const [addOpen, setAddOpen] = useState(false)
  const [printAll, setPrintAll] = useState(null)
  const [needRegen, setNeedRegen] = useState(false)
  // 휴무일을 넣거나 뺀 달 — 분홍 안내의 '회차 다시 만들기' 버튼이 이 달로 회차를 만듦 (없으면 보던 달 ym)
  //   여러 달에 휴무일을 넣으면 그 달들을 모두 기억합니다 (11월·12월을 연달아 넣어도 둘 다 남게)
  const [regenYms, setRegenYms] = useState([])
  const addRegenYm = (m) => setRegenYms((l) => (l.includes(m) ? l : [...l, m].sort()))
  const [schedView, setSchedView] = useState('month')
  // 왼쪽 메뉴 접기 (원장 화면) — 이 컴퓨터에 기억
  const [navFold, setNavFoldRaw] = useState(() => {
    try { return localStorage.getItem('sched-nav-fold') === '1' } catch { return false }
  })
  const setNavFold = (v) => {
    setNavFoldRaw(v)
    try { localStorage.setItem('sched-nav-fold', v ? '1' : '0') } catch {}
  }
  // 휴대폰(폭 640px 미만)에서는 왼쪽 메뉴를 접어 두고, ☰ 메뉴를 누를 때만 화면 위에 덮어서 띄웁니다
  //   (컴퓨터 화면은 지금과 같음 · 컴퓨터에 기억한 접기 설정도 그대로)
  const phoneW = useNarrow()
  const [phoneNav, setPhoneNav] = useState(false)
  const [billGroup, setBillGroup] = useState('staff') // 정산 화면: 영수증 · 급여 · 연말정산 (왼쪽 메뉴)
  const [weekMode, setWeekMode] = useState('week') // 시간표 화면: 하루 | 이번 주 | 한 달
  const [dayIso, setDayIso] = useState(null) // '하루' 보기에서 보는 날 (없으면 오늘 · 그 주 월요일)
  const [editStudent, setEditStudent] = useState(null)
  // 아동을 퇴소·휴원으로 바꾸면 시간표 짜기 화면을 서버 기준으로 다시 불러옵니다
  //   (화면에 남아 있던 예전 줄이 '적용'으로 다시 들어가지 않게)
  const [planReload, setPlanReload] = useState(0)
  const planDirty = useRef(0) // 시간표 짜기에서 아직 적용 안 한 바뀐 곳 수
  // 시간표 짜기 화면을 다시 불러오기 전에, 적용 안 한 변경이 있으면 한 번 묻습니다
  const okToDropPlan = () =>
    !(tabRef.current === 'plan' && planDirty.current > 0) ||
    confirm(`시간표 짜기에서 아직 [적용]하지 않은 변경 ${planDirty.current}곳이 사라집니다.\n먼저 [적용]을 누르시는 편이 좋습니다.\n\n그래도 계속할까요?`)
  const [ttPrint, setTtPrint] = useState(false)
  const [calLink, setCalLink] = useState(false) // 네이버 캘린더 연결 창
  const [receiptExtras, setReceiptExtras] = useState([])
  // 영수증 선입금 · 취소 차감 정보를 못 불러왔는지 (그때는 영수증 발행 · 인쇄를 막음 — 금액이 크게 찍히지 않게)
  const [extrasErr, setExtrasErr] = useState(false)
  const [payHistory, setPayHistory] = useState([])
  const [makeupLog, setMakeupLog] = useState([])
  const [makeupErr, setMakeupErr] = useState(false)
  const [notices, setNotices] = useState([]) // 원장님 ↔ 선생님 확인 문구
  const [makeupPreset, setMakeupPreset] = useState(null) // 선생님 보강 체크로 보강 등록할 때 미리 채울 값
  const [fixMk, setFixMk] = useState(null)       // 보강 화면 '고치기'로 연 결강 줄
  const [moveFrom, setMoveFrom] = useState(null) // '다른 날로 옮기기' 중인 원래 보강 회차 (새로 저장할 때 지움)
  const [tUnits, setTUnits] = useState(undefined) // 선생님 마감 탭: { ym, rows } · undefined = 불러오는 중 · null = 못 불러옴(SQL 실행 전) → 예전 출결 목록

  // 어느 선생님이 어느 아이를 가르치는지 (수업 추가 창에서 아이 목록을 고르는 데 씁니다)
  // 선생님·아이·요일별 정규 수업 (수업 추가 창에서 시간·수업 종류를 채우는 데 씁니다)
  const teacherKidPairs = useMemo(() => {
    const m = new Map()
    monthSessions.forEach((x) => {
      if (x.status === '취소' || x.status === '보강') return
      if (x.from_template === false) return
      const wd = new Date(x.d + 'T00:00:00').getDay()
      const k = x.staff_id + '|' + x.student_id + '|' + wd
      if (!m.has(k))
        m.set(k, {
          staff_id: x.staff_id,
          student_id: x.student_id,
          weekday: wd,
          start_time: x.start_time,
          program_code: x.program_code,
        })
    })
    return [...m.values()]
  }, [monthSessions])
  const [students, setStudents] = useState([])
  const [templates, setTemplates] = useState([])
  const [programs, setPrograms] = useState([])
  const [leaves, setLeaves] = useState([])
  const [outside, setOutside] = useState([])
  // ★ 상담 일정 — 원장·실장만. 2분마다 · 창으로 돌아올 때 새로 읽음 (설문 쪽에서 날짜를 바꿔도 곧 반영)
  useEffect(() => {
    if (!isAdmin) {
      setConsults([])
      return
    }
    let alive = true
    const load = () =>
      loadConsults().then((list) => {
        if (alive) setConsults(list)
      })
    load()
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, 120000)
    window.addEventListener('focus', load)
    return () => {
      alive = false
      clearInterval(t)
      window.removeEventListener('focus', load)
    }
  }, [isAdmin])
  const consultOut = useMemo(() => consultsAsOutside(consults), [consults])
  // 설문 메뉴를 벗어나면 '바로 띄울 신청서'는 비움 (다음에 메뉴로 들어올 땐 평소 첫 화면)
  useEffect(() => {
    if (tab !== 'survey') setSurveyOpen(null)
  }, [tab])
  const [holidaySeeded, setHolidaySeeded] = useState(false)
  const [manageLoaded, setManageLoaded] = useState(false)

  const toastTimer = useRef(null)
  const say = (msg, tone) => {
    setToast({ msg, tone })
    clearTimeout(toastTimer.current)
    // 오류 알림은 조금 더 오래 보여 줍니다
    // 안내가 여러 줄이면(※ 줄) 읽을 시간을 더 줌
    const long = typeof msg === 'string' && msg.includes('\n')
    toastTimer.current = setTimeout(() => setToast(null), tone === 'err' ? 4500 : long ? 7000 : 2600)
  }
  // DB 가 돌려주는 영어 오류를 알아보기 쉬운 말로 바꿉니다
  const fail = (e) => {
    const raw = e?.message || String(e)
    if (/uq_student_active_name|students_name_key/.test(raw))
      return say('같은 이름의 아동이 이미 다니고 있습니다. 이름 뒤에 구분을 붙여 주세요 (예: 김지환B)', 'err') // ★ [4차 시간표 36]
    if (/uq_holiday|holidays_pkey/.test(raw)) return say('그 날짜는 이미 휴무일로 등록돼 있습니다', 'err')
    if (/uq_makeup_once/.test(raw)) return say('그 결강에는 이미 보강이 잡혀 있습니다', 'err')
    if (/staff_name_key/.test(raw)) return say('같은 이름의 선생님이 이미 있습니다', 'err')
    if (/duplicate key|unique constraint/i.test(raw)) return say('이미 등록된 내용입니다', 'err')
    if (/violates foreign key/i.test(raw)) return say('연결된 기록이 있어 처리할 수 없습니다', 'err')
    return say(koError(raw), 'err')
  }

  // 선생님 색 번호 — DB에 저장된 번호(color_idx)를 씁니다. 없으면 목록 순서.
  // 주간 화면의 주와 앱이 보고 있는 달을 항상 맞춥니다
  const goWeek = (monday) => {
    setWeekStart(monday)
    const m = weekYm(monday)
    if (m !== ym) setYm(m)
  }
  useEffect(() => {
    // 지금 보는 주에 그 달 날짜가 하루도 없을 때만 그 달로 옮깁니다
    const touches = [0, 1, 2, 3, 4, 5].some((i) => {
      const x = new Date(weekStart)
      x.setDate(x.getDate() + i)
      return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` === ym
    })
    if (!touches) setWeekStart(weekOfYm(ym))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ym])

  const colorIdx = useCallback(
    (name) => {
      const i = staff.findIndex((s) => s.name === name)
      if (i < 0) return 0
      const c = staff[i].color_idx
      return (c === null || c === undefined ? i : c) % TEACHER_COLORS.length
    },
    [staff]
  )

  const toneOf = useCallback((name) => TEACHER_TONES[colorIdx(name)], [colorIdx])

  const colorOf = useCallback((name) => TEACHER_COLORS[colorIdx(name)], [colorIdx])

  /* ---- 인증 ---- */
  useEffect(() => {
    getSession()
      .then(setSession)
      .catch(() => setSession(null))
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      // 처음 상태는 위 getSession이 정합니다 (넘겨받는 중에 로그인 화면이 깜빡이지 않게)
      if (e === 'INITIAL_SESSION') return
      // 같은 주소의 다른 창(다른 사람일 수도 있음)에서 온 알림은 무시하고, 이 창 자기 로그인 변화만 반영
      //   (창 저장소를 못 쓰는 브라우저면 비교할 수 없으니 예전처럼 모두 반영)
      if (_tabStorage) {
        const own = ownSession()
        if ((own?.refresh_token || null) !== (s?.refresh_token || null)) return
      }
      // 같은 사람 그대로면(열쇠만 새로 바뀐 경우 — 창을 비웠다 돌아오면 자주 생김) 화면을 처음으로 되돌리지 않도록
      //   기존 상태를 그대로 둡니다 (supabase가 새 열쇠를 알아서 씀)
      setSession((prev) => (prev && s && prev.user?.id === s.user?.id ? prev : s))
      if (e === 'TOKEN_REFRESHED') giveBackHandoff(s)
      if (e === 'SIGNED_OUT') setHandoffUser(null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  // 계정 정보 불러오기 상태: 'loading' | 'ok' | 'error' (선생님 계정이 직원과 연결 안 됐을 때 안내용)
  const [meState, setMeState] = useState('loading')
  const [meTry, setMeTry] = useState(0)
  useEffect(() => {
    if (!session) return
    setMeState('loading')
    loadMe()
      .then(({ isAdmin, staff, me }) => {
        setIsAdmin(isAdmin)
        setStaff(staff)
        setMe(me)
        setMeState('ok')
        // 원장님은 마지막에 보던 메뉴로 (다시 열어도 그 화면부터)
        const saved = isAdmin ? loadLastView(session?.user?.id) : null
        if (saved) {
          if (saved.schedView) setSchedView(saved.schedView)
          if (saved.billGroup) setBillGroup(saved.billGroup)
          if (['day', 'week', 'month'].includes(saved.weekMode)) setWeekMode(saved.weekMode)
        }
        const t0 = isAdmin ? saved?.tab || 'home' : 'tmonth'
        // 돈 화면으로 다시 열면 그 화면에 맞는 달로 (수강료: 20일부터 다음 달, 급여: 10일까지 지난달)
        if (isAdmin && (t0 === 'payment' || (t0 === 'billing' && saved?.billGroup === 'staff'))) setYm(defaultBillingYm())
        else if (isAdmin && t0 === 'billing' && saved?.billGroup === 'payroll') setYm(defaultClosingYm())
        setTab(t0)
      })
      .catch((e) => {
        setMeState('error')
        fail(e)
      })
  }, [session, meTry])

  // 원장님: 보던 메뉴를 기억해 둡니다 (이 컴퓨터 · 이 계정)
  useEffect(() => {
    if (!isAdmin || !tab) return
    saveLastView(session?.user?.id, { tab, schedView, billGroup, weekMode })
  }, [isAdmin, tab, schedView, billGroup, weekMode])

  /* ---- 데이터 ---- */
  // 요청 번호 — 달·주를 빠르게 넘길 때 늦게 도착한 이전 응답이 새 화면을 덮지 않게, 마지막 요청 결과만 씁니다
  const weekSeq = useRef(0)
  const monthSeq = useRef(0)
  const monthSessSeq = useRef(0)
  const allSeq = useRef(0)
  // 청구 목록이 어느 달 것인지 (자동 회차 생성이 아직 안 불러온 빈 목록을 보고 실행되지 않게)
  const [billingYm, setBillingYm] = useState(null)
  // 지금 화면의 달 · 주 — 저장이 끝난 뒤 다시 불러올 때, 그 사이 달을 넘겼어도 지금 보이는 달을 불러오게
  const ymRef = useRef(ym)
  ymRef.current = ym
  const wsRef = useRef(weekStart)
  wsRef.current = weekStart
  const closeYmRef = useRef(closeYm)
  closeYmRef.current = closeYm

  const reloadWeek = useCallback(async () => {
    const weekStart = wsRef.current
    const my = ++weekSeq.current
    const from = isoOf(weekStart)
    const e = new Date(weekStart)
    e.setDate(e.getDate() + 6)
    const [ss, hs] = await Promise.all([loadSessions(from, isoOf(e)), loadHolidays(from, isoOf(e))])
    if (my !== weekSeq.current) return
    setSessions(ss)
    setHolidays(hs)
  }, [weekStart])

  const reloadCommon = useCallback(async () => {
    // 확인 문구를 못 불러와도 오늘 수업 · 보강 목록은 그대로 보여 주고, 보던 문구는 유지
    const [t, u, nt] = await Promise.all([loadToday(), loadUnmadeUp(), loadNotices().catch(() => null)])
    setToday(t)
    setUnmadeUp(u)
    if (nt) setNotices(nt)
  }, [])

  const reloadMonthSessions = useCallback(async () => {
    const ym = ymRef.current
    const [y, m] = ym.split('-').map(Number)
    const last = new Date(y, m, 0).getDate()
    const my = ++monthSessSeq.current
    const list = await loadSessions(`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`)
    if (my !== monthSessSeq.current) return
    setMonthSessions(list)
  }, [ym])

  const reloadMonth = useCallback(async () => {
    const ym = ymRef.current
    const closeYm = closeYmRef.current
    const my = ++monthSeq.current
    const [b, bs, cl, r, pay, rev, pr, mc, rx, ph, ml] = await Promise.all([
      isAdmin ? loadBilling(ym) : Promise.resolve([]),
      isAdmin ? loadBillingByStaff(ym) : Promise.resolve([]),
      loadClosings(ym),
      isAdmin ? loadReceipts(ym) : Promise.resolve([]),
      isAdmin ? loadPayments(ym) : Promise.resolve([]),
      isAdmin ? loadRevenue() : Promise.resolve([]),
      isAdmin ? loadPayroll(ym) : Promise.resolve([]),
      isAdmin ? Promise.resolve(null) : loadMyClosing(closeYm),
      // 서버에 함수가 아직 없으면 예전처럼 빈 목록, 그 밖의 오류(인터넷 등)는 null로 표시
      isAdmin
        ? loadReceiptExtras(ym).catch((e) =>
            /could not find|schema cache|does not exist/i.test(e?.message || '') ? [] : null
          )
        : Promise.resolve([]),
      // 급여 기록은 원장 화면에서만 씀 — 선생님 계정에서는 불러오지 않음 (선생님 화면에는 급여 금액을 보여주지 않음)
      // 못 불러오면 null — 보던 기록을 그대로 둠 ('기록이 없습니다'로 보여 지워진 줄 오해하지 않게)
      isAdmin ? loadPayrollHistory().catch(() => null) : Promise.resolve([]),
      // 못 불러오면 null — 보던 목록을 그대로 두고 '불러오지 못했습니다'로 알림 ('결강 기록 없음'으로 보이지 않게)
      loadMakeupLog(null).catch(() => null),
    ])
    if (my !== monthSeq.current) return
    setBilling(b)
    setBillingYm(ym)
    setReceiptExtras(rx || [])
    setExtrasErr(rx === null)
    if (ph) setPayHistory(ph)
    if (ml) setMakeupLog(ml)
    setMakeupErr(ml === null)
    setByStaff(bs)
    setClosings(cl)
    setReceipts(r)
    setPayments(pay)
    setRevenue(rev)
    setPayroll(pr)
    setMyClose(mc)
  }, [ym, isAdmin, closeYm])
  // 급여 줄의 '보강'은 진짜 보강만 — '이 날만 시간 바꾸기' 칸은 빼서 보여 줌 (합계 회기 · 급여 금액은 그대로)
  //   확인 요청 숫자 · 답 비교도 이 값으로 해서 화면과 문구가 같음
  const payrollPure = useMemo(
    () =>
      (payroll || []).map((p) => {
        const mv = movedUnits(monthSessions.filter((x) => String(x.staff_id) === String(p.staff_id)), monthSessions)
        return mv ? { ...p, makeup_units: Math.max(0, (Number(p.makeup_units) || 0) - mv) } : p
      }),
    [payroll, monthSessions]
  )

  const reloadManage = useCallback(async () => {
    if (!isAdmin) return
    const [st, tp, pg, lv, ev] = await Promise.all([
      loadStudents(),
      loadTemplates(),
      loadPrograms(),
      loadLeaves(),
      loadOutside(),
    ])
    setStudents(st)
    setTemplates(tp)
    setPrograms(pg)
    ;(pg || []).forEach((x) => (PROG_MIN[x.code] = x.minutes))
    setLeaves(lv)
    setOutside(ev)
    setManageLoaded(true)
  }, [isAdmin])

  // 지금 보고 있는 탭 (다시 불러올 때 시간표 짜기 화면을 닫지 않으려고 씀)
  const tabRef = useRef(tab)
  const isAdminRef = useRef(isAdmin)
  isAdminRef.current = isAdmin
  tabRef.current = tab

  // 시간표 화면에서 보던 달·주를 기억해 둡니다 — 돈 화면(다음 달로 열림)에 갔다 와도 보던 주로 돌아오게
  const schedPos = useRef(null)
  useEffect(() => {
    const inSchedNow = (tab === 'month' && (schedView === 'week' || schedView === 'month')) || tab === 'plan' || tab === 'mark'
    if (inSchedNow) schedPos.current = { ym, weekStart }
  }, [tab, schedView, ym, weekStart])
  // 시간표 짜기는 '보던 달의 다음 달'을 짜는 화면이라, 짜기에서 시간표 · 출결로 넘어갈 때는 방금 짠 달을 보여 줌
  //   (예: 11월을 짜고 시간표를 누르면 10월이 아니라 11월 — 이번 달이면 이번 주, 아니면 그 달 첫 주)
  const fromPlanToSched = () => {
    if (tab !== 'plan') return
    const planned = shiftYm(ym, 1)
    setYm(planned)
    const now = new Date()
    setWeekStart(planned === ymOf(now) ? mondayOf(now) : mondayOf(new Date(planned + '-01T00:00:00')))
  }
  const backToSched = () => {
    const p = schedPos.current
    // 시간표를 아직 안 봤으면(돈 화면에서 앱을 연 경우 등) 이번 달 · 이번 주로
    if (!p) {
      setYm(ymOf(new Date()))
      setWeekStart(mondayOf(new Date()))
      return
    }
    setYm(p.ym)
    setWeekStart(p.weekStart)
  }

  // '불러오는 중' 표시: 띄운 불러오기 수를 세어, 모두 끝나야 닫음 (주만 바꾸는 조용한 불러오기와 섞여도 멈추지 않게)
  const spinCount = useRef(0)
  const fullDay = useRef(null) // 마지막으로 전부 불러온 날 (앱을 켜 둔 채 날짜가 바뀌면 오늘 수업 · 퇴소 예정 반영을 다시 하려고)
  const partSeq = useRef(0) // 바뀐 것만 불러오기 — 마지막으로 시작한 것의 오류만 알림
  const spinStart = () => {
    spinCount.current += 1
    setLoading(true)
  }
  const spinEnd = () => {
    spinCount.current = Math.max(0, spinCount.current - 1)
    if (spinCount.current === 0) setLoading(false)
  }

  const reloadAll = useCallback(async (opts = {}) => {
    // 시간표 짜기 화면에서는 화면을 닫지 않고 뒤에서만 다시 불러옴 (적용 전에 고친 줄 유지)
    const quiet = opts.quiet ?? tabRef.current === 'plan'
    const my = ++allSeq.current
    if (!quiet) spinStart()
    // 앞날짜로 저장해 둔 퇴소·휴원은 그날이 되면 반영 — 앱을 처음 열 때와 날짜가 바뀐 뒤 처음 불러올 때 (원장님만, 실패해도 화면은 그대로 엶)
    if (opts.first) fullDay.current = isoOf(new Date())
    if (opts.first && isAdminRef.current) await applyPendingStatus().catch(() => {})
    try {
      await Promise.all([reloadWeek(), reloadCommon(), reloadMonth(), reloadManage(), reloadMonthSessions()])
    } catch (e) {
      if (my === allSeq.current) fail(e)
    }
    // '불러오는 중'을 띄운 불러오기가 모두 끝났을 때 화면을 엽니다
    if (!quiet) spinEnd()
  }, [reloadWeek, reloadCommon, reloadMonth, reloadManage, reloadMonthSessions])

  const firstLoad = useRef(true)
  const lastLoad = useRef(null) // 마지막으로 불러온 달 · 주 · 마감 달 · 로그인
  useEffect(() => {
    if (!(session && staff.length)) return
    // 로그인한 사람 (로그인 정보가 자동으로 새로 고쳐져도 같은 사람이면 다시 불러오지 않음)
    const who = session?.user?.id || session
    const now = { who, admin: isAdmin, ym, week: isoOf(weekStart), closeYm }
    const prev = lastLoad.current
    lastLoad.current = now
    // 처음 열 때(또는 로그인한 사람이 바뀌거나, 앱을 켜 둔 채 날짜가 바뀌면) 전부 불러오고 '불러오는 중'을 보여줌
    if (firstLoad.current || !prev || prev.who !== who || prev.admin !== isAdmin || fullDay.current !== isoOf(new Date())) {
      firstLoad.current = false
      reloadAll({ quiet: false, first: true })
      return
    }
    // 그 뒤로는 바뀐 것만 불러옴
    //   · 주만 바뀜 → 그 주 시간표만 ('불러오는 중' 없이 바로)
    //   · 달이 바뀜 → 그 달 숫자(수강료 · 급여 등)와 그 달 수업 — 다른 달 숫자가 섞여 보이지 않게 '불러오는 중'을 잠깐 띄움
    //   · 선생님 마감 달만 바뀜 → 그 달 마감 정보
    const ymChanged = prev.ym !== now.ym
    const tasks = []
    if (ymChanged) tasks.push(reloadMonth(), reloadMonthSessions())
    else if (prev.closeYm !== now.closeYm) tasks.push(reloadMonth())
    if (prev.week !== now.week) tasks.push(reloadWeek())
    if (!tasks.length) return
    // 달이 바뀔 때, 또는 달 바꾸기를 불러오는 중에 주가 따라 바뀔 때 '불러오는 중'을 띄움 (주 시간표가 늦게 바뀌어 보이지 않게)
    const spin = (ymChanged || spinCount.current > 0) && tabRef.current !== 'plan'
    if (spin) spinStart()
    const my = ++partSeq.current
    // 모두 끝난 뒤에 닫음 (하나가 먼저 실패해도 나머지를 기다림)
    Promise.allSettled(tasks).then((rs) => {
      if (spin) spinEnd()
      const bad = rs.find((r) => r.status === 'rejected')
      if (bad && my === partSeq.current) fail(bad.reason)
    })
  }, [session, staff.length, isAdmin, weekStart, ym, closeYm])

  // 선생님 마감 탭을 열 때: 원장님이 보낸 마감 확인 요청 · 급여 확정 알림 중 가장 최근 달이 기본 달보다 뒤면 그 달로
  //   (예: 11월 6일에 원장님이 11월을 마감 → 기본은 10월이지만 11월을 바로 보여 줌). 화살표로 옮기는 건 그대로
  const prevTab = useRef(tab)
  const closeJump = useRef(null) // '확인하러 가기'처럼 달을 정해서 들어온 경우 그 달 그대로
  useEffect(() => {
    const was = prevTab.current
    prevTab.current = tab
    if (isAdmin || !me || tab !== 'myclose' || was === 'myclose') return
    if (closeJump.current) {
      setCloseYm(closeJump.current)
      closeJump.current = null
      return
    }
    const yms = notices
      .filter((n) => (n.kind === 'close_req' || n.kind === 'close_done') && String(n.to_staff) === String(me.id) && /^\d{4}-\d{2}$/.test(n.payload?.ym || ''))
      .map((n) => n.payload.ym)
    const latest = yms.sort().pop()
    const base = defaultClosingYm()
    if (latest && latest > base) setCloseYm(latest)
    else setCloseYm(base)
  }, [isAdmin, me, tab, notices])

  // 선생님 마감 화면: 아래 출결 목록이 위 마감과 같은 달을 보도록 하고,
  //   시간표로 돌아오면 보던 달로 되돌립니다
  const tYmBack = useRef(null)
  useEffect(() => {
    if (isAdmin) return
    if (tab === 'myclose') {
      if (ym !== closeYm) {
        if (tYmBack.current === null) tYmBack.current = ym
        setYm(closeYm)
      }
    } else if (tYmBack.current !== null) {
      setYm(tYmBack.current)
      tYmBack.current = null
    }
  }, [isAdmin, tab, closeYm])

  // 선생님 마감 탭: 원장님이 마감한 달이면 그 달 본인 급여 기록(금액 · 세금 · 실지급)
  const [tPay, setTPay] = useState(null)
  useEffect(() => {
    if (isAdmin || !session || tab !== 'myclose') return
    let on = true
    loadPayrollHistory(closeYm, closeYm)
      .then((r) => on && setTPay({ ym: closeYm, rec: (r || []).find((h) => h.source !== '엑셀') || (r || [])[0] || null }))
      .catch(() => on && setTPay(null))
    return () => {
      on = false
    }
  }, [isAdmin, session, tab, closeYm, notices])

  // 선생님 마감 탭: 그 달 본인 수업의 급여 회기를 불러옵니다
  useEffect(() => {
    if (isAdmin || !session || tab !== 'myclose') return
    let on = true
    myMonthUnits(closeYm)
      .then((r) => on && setTUnits(r ? { ym: closeYm, rows: r } : null))
      .catch(() => on && setTUnits(null))
    return () => {
      on = false
    }
  }, [isAdmin, session, tab, closeYm, monthSessions])

  // 확인 문구는 1분마다, 그리고 창으로 돌아올 때 새로 불러옵니다 (상대방이 보낸 것이 바로 보이게)
  useEffect(() => {
    if (!session || !staff.length) return
    let on = true
    const pull = async () => {
      let nt
      try {
        nt = await loadNotices()
      } catch (e) {
        return // 연결이 끊긴 동안은 보던 문구를 그대로 둠
      }
      if (on) setNotices(nt)
      // 원장님이 보강을 등록 · 확인하면 선생님 화면의 남은 보강과 시간표도 바뀌도록 같이 새로 불러옴
      if (on) {
        // 앱을 켜 둔 채 날짜가 바뀌었으면 처음 열 때처럼 전부 다시 불러옴 (오늘 수업 · 퇴소 예정 반영)
        if (fullDay.current && fullDay.current !== isoOf(new Date())) {
          reloadAll({ quiet: true, first: true })
          return
        }
        loadUnmadeUp().then((u) => on && setUnmadeUp(u)).catch(() => {})
        reloadMonthSessions().catch(() => {})
      }
    }
    const iv = setInterval(pull, 60000)
    const vis = () => document.visibilityState === 'visible' && pull()
    document.addEventListener('visibilitychange', vis)
    return () => {
      on = false
      clearInterval(iv)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [session, staff.length])

  // 공휴일은 앱이 알아서 채워 둡니다 (2026~2030, 대체공휴일·일요일 제외)
  useEffect(() => {
    // 휴무일 목록을 실제로 한 번 읽은 뒤에 판단합니다.
    if (!isAdmin || loading || holidaySeeded || !staff.length || !manageLoaded) return
    const have = new Set(leaves.filter((l) => !l.staff_id).map((l) => l.d))
    // 공휴일이 하나라도 들어가 있는 해는 이미 채운 해로 봅니다 —
    //   원장님이 지운 공휴일을 다시 넣지 않게 (아직 한 번도 안 채운 해만 채움)
    const pub = new Set(PUBLIC_HOLIDAYS.map(([d]) => d))
    const seededYears = new Set([...have].filter((d) => pub.has(d)).map((d) => d.slice(0, 4)))
    const miss = PUBLIC_HOLIDAYS.filter(([d]) => !have.has(d) && !seededYears.has(d.slice(0, 4)))
    if (!miss.length) {
      setHolidaySeeded(true)
      return
    }
    setHolidaySeeded(true)
    ;(async () => {
      try {
        const n = await seedHolidays(miss)
        if (n > 0) {
          say(`공휴일 ${n}일을 등록했습니다`)
          await reloadAll()
        }
      } catch (e) {
        // 조용히 넘어감 — 다음 접속에 다시 시도
      }
    })()
  }, [isAdmin, loading, leaves.length, staff.length, holidaySeeded, manageLoaded])

  // 월초 결제 대비: 기준월 회차가 비어 있으면 자동으로 만들어 둡니다
  //   · 그 달 청구 목록을 실제로 불러온 뒤(billingYm === ym)에만 판단합니다 — 불러오기 전 빈 목록을 '회차 없음'으로 보지 않게
  //   · 한 달에 한 번만 시도합니다 (만들 수업이 없는 달에 계속 다시 돌지 않게)
  const autoTried = useRef(new Set())
  const mountedRef = useRef(true)
  // 생성이 끝났을 때는 그 순간의 화면(달·주) 기준으로 다시 불러옵니다 (그 사이 달을 넘겼어도 지난 달로 덮지 않게)
  const reloadAllRef = useRef(reloadAll)
  reloadAllRef.current = reloadAll
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  useEffect(() => {
    if (!isAdmin || loading || autoGen || !staff.length) return
    // 자동으로 만드는 것은 이번 달(오늘이 속한 달)만 — 다른 달은 넘겨 보기만 해도 만들어지지 않게.
    //   (다음 달부터는 바로 아래 '뒤 달 시간표' 부분이 채움)
    if (ym !== ymOf(new Date())) return
    if (billingYm !== ym) return
    if (billing.length > 0) return
    if (autoTried.current.has(ym)) return
    autoTried.current.add(ym)
    setAutoGen(true)
    generateMonth(ym)
      .then(async (n) => {
        if (!mountedRef.current) return
        if (n > 0) {
          say(`${ym.replace('-', '년 ')}월 회차 ${n}건을 자동으로 준비했습니다`)
          await reloadAllRef.current()
        }
      })
      .catch(() => {})
      .finally(() => mountedRef.current && setAutoGen(false))
  }, [isAdmin, loading, billing.length, billingYm, ym, staff.length])

  // 뒤 달 시간표: [적용]을 누르지 않아도 앞 달 시간표가 그대로 나오게, 아직 수업이 안 채워진 달을 채웁니다
  //   · 앞으로 여섯 달은 앱을 열 때(네이버 캘린더에도 나오게), 그 뒤 달은 그 달(그 주)을 열어 볼 때 — 1년 뒤까지
  //   · 정규 수업이 하나라도 있는 달은 건드리지 않음 / 휴무일 · 퇴소 · 휴원은 서버가 똑같이 반영
  const fillTried = useRef(new Set())
  const [filled, setFilled] = useState(0) // 채울 때마다 +1 (홈 요약을 다시 읽게)
  const weekIso = isoOf(weekStart)
  useEffect(() => {
    if (!isAdmin || loading || !staff.length) return
    const cur = ymOf(new Date())
    const max = shiftYm(cur, 12)
    const we = new Date(weekStart)
    we.setDate(we.getDate() + 6)
    const want = [...new Set([...[1, 2, 3, 4, 5, 6].map((n) => shiftYm(cur, n)), ym, shiftYm(homeYm, 1), weekIso.slice(0, 7), ymOf(we)])]
      .filter((m) => m > cur && m <= max && !fillTried.current.has(m))
      .sort()
    if (!want.length) return
    want.forEach((m) => fillTried.current.add(m))
    ;(async () => {
      let made = 0
      for (const m of want) {
        try {
          if (await hasRegularSessions(m)) continue
          made += Number(await generateMonth(m)) || 0
        } catch (e) {
          fillTried.current.delete(m) // 인터넷이 끊긴 경우 등 — 다음에 그 달을 열 때 다시
        }
      }
      if (!made || !mountedRef.current) return
      setFilled((n) => n + 1)
      await Promise.all([reloadWeek(), reloadMonth(), reloadMonthSessions()]).catch(() => {})
    })()
  }, [isAdmin, loading, staff.length, ym, homeYm, weekIso])

  /* ---- 동작 ---- */
  // 원장님이 선생님 수업을 바꾸면 그 선생님 화면에 확인 문구를 띄웁니다 (notices.sql 실행 전이면 조용히 넘어감)
  const findSession = (id) => [...sessions, ...monthSessions, ...today].find((x) => x.id === id) || null
  // ★ [3차 A] opt.confirmed: 선생님이 체크한 것을 원장님이 확인한 경우 (kind는 그대로 두고 문구만 바꿈 — 통합본 '내 일정'은 kind와 상관없이 문구를 그대로 보여 줌)
  //   opt.doneMin: 일부 수업 확인 때 한 시간(분) / opt.changed: 보강 확인 때 원장님이 날짜 · 시간 · 선생님을 바꿨는지
  const tellTeacher = async (s, kind, extra = '', opt = {}) => {
    if (!isAdmin || !s || s.staff_id == null) return
    // 원장님 본인 수업도 똑같이 남깁니다 (원장님도 통합본 '내 일정'에서 결강 · 보강 변경을 확인)
    const when = `${mdw(s.d)} ${clock(s.start_time)}~${clock(s.end_time)}`
    const msg = {
      absent: `${when} ${s.student_name} 수업을 결강으로 처리했습니다`,
      undo: `${when} ${s.student_name} 결강 처리를 되돌렸습니다 (정상 수업)`,
      cancel: `${when} ${s.student_name} 수업을 취소했습니다`,
      makeup: opt.confirmed // ★ [3차 A]
        ? `${when} ${s.student_name} 보강을 ${opt.changed ? '확인하고 시간을 바꿨습니다' : '확인했습니다'}${extra}` // ★ [4차 시간표 24·결정 사] 날짜를 앞에, 끝에 '(○/○ 결강분)'
        : `${when} ${s.student_name} 보강을 잡았습니다${extra}`, // ★ [4차 검토] 확인 문구와 같은 모양(날짜를 앞에)
      unmakeup: `${when} ${s.student_name} 보강을 지웠습니다`,
      uncancel: `${when} ${s.student_name} 수업 취소를 되돌렸습니다 (정상 수업)`,
      partial_set: opt.confirmed // ★ [3차 A]
        ? `${when} ${s.student_name} 일부 수업을 확인했습니다${extra}` // ★ [4차 시간표 24] '80분'이 두 번 나오지 않게
        : `${when} ${s.student_name} 수업을 일부 수업으로 기록했습니다${extra}`,
      moved: `${when} ${s.student_name} 수업 시간을 이 날만 바꿨습니다: ${extra}`, // ★ [4차 시간표 25]
    }[kind]
    if (!msg) return
    try {
      await notifyStaff(s.staff_id, kind, msg, s.id ?? null, { d: s.d, start: s.start_time, end: s.end_time, student_name: s.student_name })
    } catch (e) {
      // 문구를 못 보내도 결강 · 보강 처리는 그대로 된 상태
    }
  }
  // 급여 화면 [확인 요청]: 지금 급여 줄의 숫자를 그대로 선생님께 보냅니다
  const requestCloseCheck = async (r) => {
    const mm = Number(ym.slice(5))
    const units = Number(r.units) || 0
    const makeups = Number(r.makeup_units) || 0
    const unmade = unmadeUp.filter((u) => String(u.staff_id) === String(r.staff_id) && String(u.d || '').slice(0, 7) === ym).length
    await notifyStaff(
      r.staff_id,
      'close_req',
      `${mm}월 마감 확인을 요청했습니다 — 합계 ${fmtUnits(units)}회기(보강 ${fmtUnits(makeups)}회기 포함) · 미보강 ${unmade}건. 마감 탭에서 맞는지 확인해 주세요`, // ★ [4차 시간표 15]
      null,
      { ym, units, makeups, unmade }
    )
  }
  const tellMark = async (before, status) => {
    if (!before) return
    if (status === '결강') await tellTeacher(before, 'absent')
    else if (status === '취소') await tellTeacher(before, 'cancel')
    else if (status === '진행' && before.status === '결강') await tellTeacher(before, 'undo')
    else if (status === '진행' && before.status === '취소') await tellTeacher(before, 'uncancel')
  }

  // 처리한 뒤 화면 새로고침 — 처리는 됐는데 새로고침만 실패해도 '실패'로 보이지 않게 (다시 눌러 두 번 처리되지 않게)
  const reloadAfterAction = () =>
    Promise.all([reloadWeek(), reloadCommon(), reloadMonth(), reloadMonthSessions()]).catch(() =>
      say('처리됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err')
    )

  const doMark = async (id, status) => {
    setBusy(true)
    try {
      // 원장님도 선생님과 같은 규칙(정산 잠금·보강 연결 확인)을 거칩니다
      const before = findSession(id)
      await markAttendance(id, status)
      await tellMark(before, status)
      await reloadAfterAction()
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }

  // 이 날만 시간 바꾸기: 원래 수업 결강 + 같은 날 새 시간 보강 (서버에서 한 번에, 막히면 아무것도 안 바뀜)
  const doMoveTime = async (p, start, minutes, end, sameStart, why) => {
    setBusy(true)
    try {
      const msg = await moveLessonOneDay(p.id, start, minutes, why)
      const tot = minutesBetween(hhmm(p.start_time), hhmm(p.end_time))
      const left = tot - minutes > 0 ? ` · 남은 보강 ${tot - minutes}분` : ''
      await tellTeacher(
        p,
        'moved',
        (sameStart
          ? `${clock(start)}~${clock(end)} (${minutes}분, 일부 수업)${left}`
          : `${clock(start)}~${clock(end)} (${minutes}분)${left}`) + (why ? ` · 이유: ${why}` : '')
      )
      say(msg || '이 날만 시간을 바꿨습니다')
      await reloadAfterAction()
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }

  // 일부 수업: 원장님이 바로 기록 (선생님 체크를 확인할 때는 noticeId를 같이 넘김)
  const doPartial = async (p, doneMin, noticeId, why) => {
    setBusy(true)
    try {
      const msg = await markPartial(p.id, doneMin, noticeId, why)
      const tot = minutesBetween(hhmm(p.start_time), hhmm(p.end_time))
      // ★ [3차 A] 선생님이 체크한 걸 확인한 경우도 '확인했습니다' 문구를 보냄 (같은 kind, 문구만 다름)
      await tellTeacher(p, 'partial_set', ` (${tot}분 중 ${doneMin}분 · 보강 ${tot - doneMin}분 남음${why ? ` · 이유: ${why}` : ''})`, noticeId ? { confirmed: true, doneMin } : {})
      say(msg || '일부 수업으로 기록했습니다')
      await reloadAfterAction()
      if (noticeId) await loadNotices().then(setNotices).catch(() => {})
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }

  // 영수증 발행 뒤 취소: 이 달 영수증은 그대로, 다음 영수증에서 차감
  const doCancelCarry = async (p) => {
    const ok = confirm(
      `${p.student_name} ${p.d.slice(5).replace('-', '/')} 수업을 취소합니다.\n\n` +
        `이 달 영수증은 이미 발행돼서 그대로 두고,\n그 수업 수강료를 다음에 발행하는 영수증에서 차감합니다.\n\n` +
        `※ 돈을 바로 돌려드릴 거면 이 방법 대신\n   영수증 잠금을 풀고 → 취소 → 영수증 다시 발행 → 환불 로 해 주세요.` /* ★ [4차 시간표 36] */
    )
    if (!ok) return
    const reasonIn = prompt('취소 사유 (기록용, 비워도 됩니다)', '센터 사정')
    if (reasonIn === null) return // 사유 창에서 '취소'를 누르면 수업 취소도 하지 않음
    const reason = reasonIn
    setBusy(true)
    try {
      const msg = await cancelWithCarry(p.id, reason)
      await tellTeacher(p, 'cancel')
      say(msg || '취소했습니다')
      await reloadAfterAction()
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }
  const doUndoCarry = async (p) => {
    setBusy(true)
    try {
      const msg = await undoCancelCarry(p.id)
      await tellTeacher(p, 'uncancel')
      say(msg || '되돌렸습니다')
      await reloadAfterAction()
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }

  // 직접 추가한 회차를 청구에 넣기 / 빼기
  const doSessionCharge = async (p, charge) => {
    setBusy(true)
    try {
      const msg = await setSessionCharge(p.id, charge)
      say(msg || '바꿨습니다')
      await reloadAfterAction()
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }

  // 직접 추가한 수업·보강 지우기
  const doRemoveSession = async (p) => {
    if (!confirm(`${p.student_name} ${p.d.slice(5).replace('-', '/')} ${clock(p.start_time)} 수업을 지웁니다.\n되돌릴 수 없어요.`)) return false
    setBusy(true)
    let done = false
    try {
      const msg = await removeSession(p.id)
      done = true
      if (p.status === '보강') await tellTeacher(p, 'unmakeup')
      say(msg || '지웠습니다')
      await reloadAfterAction()
      setPick(null)
    } catch (e) {
      fail(e)
    }
    setBusy(false)
    return done
  }

  // target: 회차를 만들 달('2026-11'). 버튼 onClick으로 바로 부르면(클릭 이벤트가 넘어옴) 지금처럼 보던 달 ym
  const doGenerate = async (target) => {
    const gy = typeof target === 'string' ? target : ym
    if (!confirm(`${gy.slice(0, 4)}년 ${Number(gy.slice(5, 7))}월 회차를 다시 만듭니다.\n이미 있는 회차는 그대로 두고, 시간표가 바뀐 부분만 정리됩니다.`)) return // ★ [4차 시간표 21] '2026-11 회차를 생성' → 버튼 이름('다시 만들기')과 맞춤
    setBusy(true)
    try {
      const n = await generateMonth(gy)
      // 만든 달만 목록에서 빼고, 남은 달이 있으면 안내를 계속 보여줍니다
      const rest = regenYms.filter((m) => m !== gy)
      setRegenYms(rest)
      setNeedRegen(rest.length > 0)
      say(`${n}건 생성됐습니다`)
      await reloadAll()
    } catch (e) {
      fail(e)
    }
    setBusy(false)
  }

  const unpaidCount = useMemo(() => payments.filter((p) => p.balance > 0).length, [payments])

  const myClosing = myClose || closings.find((c) => c.staff_name === me?.name)

  const weekMinutes = useMemo(
    () =>
      sessions
        .filter((s) => s.staff_name === me?.name && s.status !== '취소')
        .reduce((a, b) => a + minutesBetween(b.start_time, b.end_time), 0),
    [sessions, me]
  )

  const visible = useMemo(
    () => (isAdmin && filter ? sessions.filter((s) => s.staff_name === filter) : sessions),
    [sessions, isAdmin, filter]
  )

  // 수강료 화면(영수증 + 입금)용: 아동별 영수증 묶음과 인쇄 순서 (선생님 순서대로)
  const billKids = useMemo(() => {
    const m = {}
    ;(billing || []).forEach((l) => {
      if (!m[l.student_id])
        m[l.student_id] = { id: l.student_id, name: l.student_name, label: l.label || l.student_name, lines: [], subtotal: 0, unmade: 0 }
      m[l.student_id].lines.push(l)
      m[l.student_id].subtotal += l.amount
      m[l.student_id].unmade += l.unmade_up
    })
    // 발행해서 잠근 영수증은 발행할 때 저장한 줄 · 금액으로 (다시 열거나 다시 인쇄해도 발행한 그대로)
    //   예: 발행 뒤 '다음 달 차감'으로 취소한 수업이 이 달 영수증에서 또 빠지지 않게
    ;(receipts || []).forEach((r) => {
      if (!r.locked || !Array.isArray(r.lines)) return
      const k = m[r.student_id]
      const lines = r.lines.map((l) => ({ ...l, amount: Number(l.amount) || 0 }))
      if (k) {
        k.lines = lines
        k.subtotal = Number(r.subtotal) || 0
      } else {
        const l0 = lines[0] || {}
        m[r.student_id] = {
          id: r.student_id, name: l0.student_name || r.name_snapshot || '', label: r.name_snapshot || l0.label || l0.student_name || '',
          lines, subtotal: Number(r.subtotal) || 0, unmade: 0,
        }
      }
    })
    return Object.values(m).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  }, [billing, receipts])
  const billPrintOrder = useMemo(() => {
    const order = staff.map((x) => x.name)
    const owner = staff.find((x) => x.role === 'admin')?.name
    const rank = (n) => (n === owner ? -1 : order.indexOf(n) < 0 ? 99 : order.indexOf(n))
    const firstStaff = {}
    ;(byStaff || []).forEach((r) => {
      if (!(r.student_id in firstStaff) || rank(r.staff_name) < rank(firstStaff[r.student_id])) firstStaff[r.student_id] = r.staff_name
    })
    return [...billKids].sort((a, b) => rank(firstStaff[a.id]) - rank(firstStaff[b.id]) || a.name.localeCompare(b.name, 'ko'))
  }, [billKids, byStaff, staff])

  /* ---- 로그인 화면 ---- */
  if (!hasKey) return <SetupNeeded />
  if (session === undefined) return <Loading />
  if (!session)
    return (
      <>
        <Login onDone={() => {}} say={say} />
        <Toast msg={toast?.msg} tone={toast?.tone} />
      </>
    )

  // 선생님 계정인데 직원 명단과 연결이 안 됐거나 계정 정보를 못 불러온 경우 — 빈 화면 대신 안내
  if (!isAdmin && !me && meState !== 'loading') {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: C.bg }}>
        <Card style={{ padding: 26, width: '100%', maxWidth: 380, textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>
            {meState === 'error' ? '계정 정보를 불러오지 못했습니다' : '아직 선생님 명단과 연결되지 않은 계정입니다'}
          </div>
          <div style={{ fontSize: 13, color: C.sub, lineHeight: 1.75, wordBreak: 'keep-all' }}>
            {meState === 'error'
              ? '인터넷 연결을 확인한 뒤 다시 시도를 눌러 주세요.'
              : '원장님께 이 계정을 선생님 명단에 연결해 달라고 요청한 뒤 다시 시도를 눌러 주세요.'}
          </div>
          <div style={{ display: 'flex', gap: 7, marginTop: 18 }}>
            <Btn variant="primary" onClick={() => setMeTry((n) => n + 1)} style={{ flex: 1 }}>다시 시도</Btn>
            <Btn onClick={() => signOut()} style={{ flex: 1 }}>로그아웃</Btn>
          </div>
        </Card>
        <Toast msg={toast?.msg} tone={toast?.tone} />
      </div>
    )
  }

  // 탭을 성격별로 세 묶음으로 나눕니다 (원장님 화면)
  const groups = isAdmin
    ? [
        { key: 'home', label: '홈', items: [['home', '홈']] },
        {
          key: 'sched',
          label: '시간표',
          items: [['month', '시간표']],
        },
        {
          key: 'money',
          label: '정산',
          items: [
            ['billing', '청구'],
            ['payment', `입금${unpaidCount ? ` ${unpaidCount}` : ''}`],
          ],
        },
        {
          key: 'setup',
          label: '설정',
          items: [['plan', '시간표 짜기']],
        },
      ]
    : [
        // 선생님 화면은 두 칸만: 시간표(보는 곳) · 마감 — 결강 · 보강 처리는 원장님이 합니다
        { key: 'sched', label: '시간표', items: [['tmonth', '시간표']] },
        { key: 'money', label: '마감', items: [['myclose', '마감']] },
      ]

  const activeGroup = groups.find((g) => g.items.some(([k]) => k === tab)) || groups[0]

  // 원장님이 확인할 것 (선생님 마감 답 · 보강 체크 · 내 수업 일정 변경) — 홈에서 처리
  const adminTodo = isAdmin
    ? notices.filter(
        (n) =>
          !n.confirmed_at &&
          (n.kind === 'report' || (n.kind === 'partial' && !n.to_staff) || n.kind === 'close_ans' || (me && String(n.to_staff) === String(me.id) && n.kind !== 'close_req'))
      ).length
    : 0
  // 원장님 화면: 왼쪽 메뉴 5개 — 비슷한 화면은 안쪽 버튼으로 묶었습니다
  const inSched = (tab === 'month' && (schedView === 'week' || schedView === 'month')) || tab === 'plan' || tab === 'mark'
  const inMoney = tab === 'payment' || tab === 'billing'
  const side = [
    {
      h: null,
      items: [
        { k: 'home', label: '홈', badge: adminTodo, on: tab === 'home', go: () => setTab('home') },
        { k: 'week', label: '시간표', on: inSched, go: () => { if (!inSched) backToSched(); fromPlanToSched(); setTab('month'); setSchedView('week') } },
        { k: 'mk', label: '보강', badge: unmadeUp.length, on: tab === 'month' && schedView === 'makeup', go: () => { if (!inSched) backToSched(); setTab('month'); setSchedView('makeup') } },
        { k: 'money', label: '돈', badge: unpaidCount, on: inMoney, go: () => { if (!(tab === 'payment' || (tab === 'billing' && billGroup === 'staff'))) setYm(defaultBillingYm()); setTab('payment') } },
        { k: 'staff', label: '관리', on: tab === 'staff', go: () => setTab('staff') },
      ],
    },
    // 설문은 따로 떼어 왼쪽 맨 아래에
    {
      h: null,
      bottom: true,
      items: [{ k: 'survey', label: '📋 설문', badge: surveyNew, on: tab === 'survey', go: () => setTab('survey') }],
    },
  ]
  // 묶은 메뉴 안의 버튼
  const subTabs = !isAdmin
    ? null
    : inSched
      ? [
          { k: 'week', label: '시간표', on: tab === 'month' && schedView === 'week', go: () => { fromPlanToSched(); setTab('month'); setSchedView('week') } },
          { k: 'att', label: '출결', on: (tab === 'month' && schedView === 'month') || tab === 'mark', go: () => { fromPlanToSched(); setTab('month'); setSchedView('month') } },
          { k: 'plan', label: '시간표 짜기', on: tab === 'plan', go: () => setTab('plan') },
        ]
      : inMoney
        ? [
            {
              k: 'pay', label: '수강료', badge: unpaidCount, on: tab === 'payment' || (tab === 'billing' && billGroup === 'staff'),
              // 수강료는 월초에 받으므로 20일부터는 다음 달로 엽니다
              go: () => { if (!(tab === 'payment' || (tab === 'billing' && billGroup === 'staff'))) setYm(defaultBillingYm()); setTab('payment') },
            },
            {
              k: 'pr', label: '급여', on: tab === 'billing' && billGroup === 'payroll',
              // 급여는 수강료 화면에서 보던 달과 상관없이 '급여 달'로 엽니다:
              //   지난달에 아직 마감 안 한 선생님이 있으면 지난달, 모두 마감했으면 이번 달
              go: async () => {
                const already = tab === 'billing' && billGroup === 'payroll'
                if (already || busy) return // 다른 저장 중이면 누르지 않음 (그 저장의 '저장 중' 표시를 풀지 않게)
                // 급여 달을 정하는 동안 다른 달 급여표가 잠깐 보이지 않게, 달을 정한 뒤에 화면을 엽니다
                setBusy(true)
                const cur = ymOf(new Date())
                const prev = shiftYm(cur, -1)
                let target = cur
                try {
                  const [pr, cl, hist] = await Promise.all([loadPayroll(prev), loadClosings(prev), loadPayrollHistory(prev, prev).catch(() => [])])
                  // 마감함 = 마감하기를 눌렀거나(승인) 급여 기록에 그 달 기록이 있음 (엑셀 · 직접 입력 포함)
                  const done = new Set([
                    ...(cl || []).filter((c) => c.status === '승인').map((c) => c.staff_name),
                    ...(hist || []).filter((h) => h.ym === prev && !h.voided).map((h) => h.staff_name),
                  ])
                  if ((pr || []).some((r) => !done.has(r.staff_name))) target = prev
                } catch (e) {
                  target = defaultClosingYm()
                }
                setYm(target)
                setTab('billing')
                setBillGroup('payroll')
                setBusy(false)
              },
            },
            { k: 'cp', label: '연말정산', on: tab === 'billing' && billGroup === 'copay', go: () => { setTab('billing'); setBillGroup('copay') } },
          ]
        : null
  const SIDE_W = 176
  // 시간표(주 · 하루)는 선생님 줄이 많아 칸이 좁으므로 화면 폭을 다 씁니다 (다른 화면은 지금처럼 가운데 1200px)
  const wideMain = isAdmin && tab === 'month' && schedView === 'week'
  const MAIN_W = wideMain ? 'none' : 1200
  const foldNow = phoneW ? !phoneNav : navFold
  const sideW = isAdmin && !foldNow && !phoneW ? SIDE_W : 0

  return (
    <div style={{ minHeight: '100vh', background: C.bg, paddingLeft: sideW }} className={`${printAll ? 'app-hidden-on-print' : ''}${isAdmin ? ' app-with-side' : ''}`}>
      {/* 왼쪽 메뉴를 접었을 때: 왼쪽 위 작은 버튼으로 다시 펼침 */}
      {isAdmin && foldNow && (
        <button
          className="no-print"
          onClick={() => (phoneW ? setPhoneNav(true) : setNavFold(false))}
          title="메뉴 펼치기"
          style={{
            position: 'fixed', left: 8, top: 10, zIndex: 25, border: `1px solid ${C.line}`, background: '#fff', borderRadius: 8,
            padding: '6px 10px', fontSize: 13, fontWeight: 700, color: C.ink, cursor: 'pointer', boxShadow: '0 1px 3px rgba(0,0,0,.08)',
            overflow: 'visible',
          }}
        >
          ☰ 메뉴
          {/* 메뉴를 접어 시간표를 넓게 볼 때도 새 설문 알림이 보이게 — 숫자를 누르면 설문으로 바로 감 */}
          {surveyNew > 0 && tab !== 'survey' && (
            <span
              role="button"
              title="새로 들어온 설문 보기"
              onClick={(e) => {
                e.stopPropagation()
                if (okToDropPlan()) setTab('survey')
              }}
              style={{
                position: 'absolute', top: -9, right: -22, minWidth: 18, height: 18, lineHeight: '18px', padding: '0 5px',
                boxSizing: 'border-box', borderRadius: 99, background: C.pkd, color: '#fff', fontSize: 11, fontWeight: 700,
                textAlign: 'center', boxShadow: '0 0 0 2px #fff',
              }}
            >
              📋{surveyNew}
            </span>
          )}
        </button>
      )}
      {isAdmin && !foldNow && phoneW && (
        <div className="no-print" onClick={() => setPhoneNav(false)} style={{ position: 'fixed', inset: 0, zIndex: 19, background: 'rgba(0,0,0,.25)' }} />
      )}
      {isAdmin && !foldNow && (
        <nav
          className="no-print"
          style={{
            position: 'fixed', left: 0, top: 0, bottom: 0, width: SIDE_W, boxSizing: 'border-box', zIndex: 20,
            background: '#fff', borderRight: `1px solid ${C.line}`, padding: '16px 10px', overflowY: 'auto',
            display: 'flex', flexDirection: 'column',
          }}
        >
          <style>{`@media print { .app-with-side { padding-left: 0 !important; } }`}</style>
          <div style={{ display: 'flex', alignItems: 'center', padding: '2px 4px 14px 8px' }}>
            <div style={{ fontSize: 16, fontWeight: 800 }}>검단ABA 시간표</div>
            {/* 메뉴 접기 — 시간표 칸을 넓게 보고 싶을 때 */}
            <button
              onClick={() => (phoneW ? setPhoneNav(false) : setNavFold(true))}
              title="메뉴 접기 (시간표를 넓게)"
              style={{ marginLeft: 'auto', border: 'none', background: 'transparent', color: C.mut, fontSize: 15, cursor: 'pointer', padding: '2px 6px' }}
            >
              «
            </button>
          </div>
          {side.map((g, gi) => (
            <div key={gi} style={g.bottom ? { marginTop: 'auto', paddingTop: 10, borderTop: `1px solid ${C.line}` } : { marginBottom: 8 }}>
              {g.h && <div style={{ fontSize: 11.5, color: C.mut, fontWeight: 700, padding: '10px 8px 4px' }}>{g.h}</div>}
              {g.items.map((it) => (
                <button
                  key={it.k}
                  onClick={() => {
                    if (!okToDropPlan()) return
                    it.go()
                    if (phoneW) setPhoneNav(false)
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', width: '100%', border: 'none', cursor: 'pointer',
                    padding: '9px 10px', marginBottom: 2, borderRadius: 8, fontSize: 14, textAlign: 'left',
                    fontWeight: it.on ? 800 : 500,
                    background: it.on ? C.pkl : 'transparent',
                    color: it.on ? C.pkd : C.ink,
                  }}
                >
                  <span>{it.label}</span>
                  {it.badge > 0 && (
                    <span style={{ marginLeft: 'auto', fontSize: 11.5, fontWeight: 700, borderRadius: 99, padding: '1px 7px', background: C.pkd, color: '#fff' }}>
                      {it.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
      )}
      <div className="no-print" style={{ background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '12px 16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', maxWidth: MAIN_W, margin: '0 auto', paddingLeft: isAdmin && foldNow ? 76 : 0 }}>
          {!isAdmin && <div style={{ fontSize: 16, fontWeight: 700 }}>검단ABA 시간표</div>}

          {!isAdmin && (
          <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 8 }}>
            {groups.map((g) => {
              const on = activeGroup.key === g.key
              const badge =
                g.key === 'sched' ? unmadeUp.length : g.key === 'money' ? unpaidCount : 0
              return (
                <button
                  key={g.key}
                  onClick={() => !on && setTab(g.items[0][0])}
                  style={{
                    border: 'none', cursor: 'pointer', padding: '7px 16px', borderRadius: 6,
                    fontSize: 13.5, fontWeight: 700, whiteSpace: 'nowrap',
                    background: on ? '#fff' : 'transparent',
                    color: on ? C.ink : C.sub,
                    boxShadow: on ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
                  }}
                >
                  <span>{g.label}</span>
                  {!on && badge > 0 && (
                    <span
                      style={{
                        display: 'inline-block', width: 6, height: 6, borderRadius: 99,
                        background: C.pkd, marginLeft: 5, verticalAlign: 'middle',
                      }}
                    />
                  )}
                </button>
              )
            })}
          </div>
          )}

          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>{me?.name || '—'}</span>
            <Pill tone={isAdmin ? 'pink' : 'gray'}>{isAdmin ? '원장' : '선생님'}</Pill>
            <Btn variant="ghost" onClick={() => signOut()} style={{ padding: '5px 9px', fontSize: 12 }}>
              로그아웃
            </Btn>
          </div>
        </div>
      </div>

      {!isAdmin && activeGroup.items.length > 1 && (
        <div
          className="no-print"
          style={{ background: '#fff', borderBottom: `1px solid ${C.line}`, padding: '0 16px' }}
        >
          <div style={{ display: 'flex', gap: 2, maxWidth: MAIN_W, margin: '0 auto', overflowX: 'auto' }}>
            {activeGroup.items.map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                style={{
                  border: 'none', background: 'none', cursor: 'pointer',
                  padding: '10px 14px', fontSize: 13.5, whiteSpace: 'nowrap',
                  fontWeight: tab === k ? 700 : 500,
                  color: tab === k ? C.pkd : C.sub,
                  borderBottom: `2px solid ${tab === k ? C.pkd : 'transparent'}`,
                  marginBottom: -1,
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ padding: 16, maxWidth: MAIN_W, margin: '0 auto' }}>
        {!loading && isAdmin && (
          <SurveyBar
            hidden={tab === 'survey'}
            onOpen={() => okToDropPlan() && setTab('survey')}
            onCount={(d) => setSurveyNew(Number(d?.new) || 0)}
            consults={consults}
            onConsult={(id) => {
              if (!okToDropPlan()) return
              setSurveyOpen({ id, k: Date.now() })
              setTab('survey')
            }}
          />
        )}
        {!loading && isAdmin && needRegen && (
          <div
            className="no-print"
            style={{
              marginBottom: 14, padding: '12px 15px', borderRadius: 10,
              border: `1px solid ${C.pk}`, background: C.pkl,
              display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: C.pkd }}>
                시간표가 바뀌었습니다
              </div>
              <div style={{ fontSize: 12, color: '#8A3550', marginTop: 2, lineHeight: 1.6 }}>
                수업에 반영하려면 회차를 다시 만들어야 합니다. 이미 출결을 찍은 회차는 그대로 남아요.
              </div>
            </div>
            {(regenYms.length ? regenYms : [ym]).map((m) => (
              <Btn key={m} variant="primary" disabled={busy} onClick={() => doGenerate(m)}>
                {m.replace('-', '년 ')}월 회차 다시 만들기
              </Btn>
            ))}
          </div>
        )}

        {isAdmin && subTabs && (
          <div className="no-print" style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
            {subTabs.map((t) => (
              <button
                key={t.k}
                onClick={() => (t.k === 'plan' || okToDropPlan()) && t.go()}
                style={{
                  border: 'none', cursor: 'pointer', padding: '7px 15px', borderRadius: 99, fontSize: 13.5,
                  fontWeight: t.on ? 800 : 600, background: t.on ? C.ink : '#F0F1F3', color: t.on ? '#fff' : C.sub,
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                {t.label}
                {t.badge > 0 && (
                  <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 99, padding: '0 6px', background: C.pkd, color: '#fff' }}>{t.badge}</span>
                )}
              </button>
            ))}
          </div>
        )}

        {/* 홈이 아닌 화면: 확인할 것은 한 줄로만 (자세한 건 홈에서) */}
        {!loading && isAdmin && tab !== 'home' && adminTodo > 0 && (
          <button
            className="no-print"
            onClick={() => okToDropPlan() && setTab('home')}
            style={{
              width: '100%', display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', textAlign: 'left',
              border: '1px solid #F0D29A', background: '#FFF8EC', borderRadius: 10, padding: '8px 13px',
              fontSize: 13, color: '#7A4B00', marginBottom: 12,
            }}
          >
            🔔 <b>확인할 것 {adminTodo}건</b>
            <span style={{ marginLeft: 'auto', fontSize: 12, border: '1px solid #E8C98A', borderRadius: 7, padding: '3px 9px', background: '#fff' }}>홈에서 보기</span>
          </button>
        )}

        {!loading && isAdmin && tab === 'home' && unmadeUp.length > 0 && (
          <div className="no-print" style={{ marginBottom: 14 }}>
            <button
              onClick={() => {
                // 왼쪽 메뉴의 '보강'과 같이: 돈 화면에서 바뀐 달이 아니라 보던 달·주로 돌아가서 엶
                backToSched()
                setTab('month')
                setSchedView('makeup')
              }}
              style={{
                width: '100%',
                textAlign: 'left',
                cursor: 'pointer',
                border: `1px solid #F0D49B`,
                background: '#FEF6E7',
                borderRadius: 10,
                padding: '12px 15px',
              }}
            >
              <div style={{ fontSize: 14, fontWeight: 700, color: '#8A5A00' }}>
                보강 안 한 수업 {unmadeUp.length}건
              </div>
              <div style={{ fontSize: 12, color: '#8A5A00', opacity: 0.8, marginTop: 2 }}>
                {(() => {
                  const oldest = Math.max(...unmadeUp.map((u) => daysSince(u.d)))
                  return `가장 오래된 건 ${oldest}일 지났습니다`
                })()}
              </div>
            </button>
          </div>
        )}

        {loading && <Loading />}
        {tab === 'survey' && isAdmin && <SurveyFrame openId={surveyOpen?.id} openKey={surveyOpen?.k} />}

        {/* 확인 문구 — 원장님: 선생님이 체크한 보강 / 선생님: 원장님이 바꾼 일정 */}
        {!loading && isAdmin && tab === 'home' && (
          <AdminNotices
            reports={notices.filter((n) => n.kind === 'report' && !n.confirmed_at)}
            partials={notices.filter((n) => n.kind === 'partial' && !n.to_staff && !n.confirmed_at)}
            onPartialOk={(n) => {
              // ★ [3차 A] '확인했습니다' 문구를 받을 선생님 — 그 수업의 담당 선생님 (못 찾으면 체크한 선생님)
              const sess = [...sessions, ...monthSessions, ...today].find((x) => String(x.id) === String(n.session_ref))
              const s = { id: n.session_ref, staff_id: sess?.staff_id ?? n.from_staff ?? null, d: n.payload?.d, start_time: n.payload?.start, end_time: n.payload?.end, student_name: n.payload?.student_name }
              const done = Number(n.payload?.done)
              if (!(done > 0)) return say('체크한 시간이 없습니다. 지우고 다시 체크해 달라고 해 주세요.', 'err')
              doPartial(s, done, n.id, n.payload?.reason || '')
            }}
            // 마감 '다름'을 먼저
            closings={notices
              .filter((n) => n.kind === 'close_ans' && !n.confirmed_at)
              .sort((a, b) => (a.payload?.agree ? 1 : 0) - (b.payload?.agree ? 1 : 0))}
            onOpenClosing={async (n) => {
              if (n.payload?.ym) setYm(n.payload.ym)
              setTab('billing')
              setBillGroup('payroll')
              await confirmNotice(n.id).catch(() => {})
              await loadNotices().then(setNotices).catch(() => {})
            }}
            waiting={notices.filter((n) => n.to_staff && !n.confirmed_at && n.kind !== 'close_req' && !(me && String(n.to_staff) === String(me.id)))}
            nameOf={(id) => staff.find((x) => String(x.id) === String(id))?.name || '?'}
            busy={busy}
            onBook={(n) => {
              const absent = unmadeUp.find((u) => String(u.id) === String(n.session_ref))
              if (!absent) {
                say('이미 보강이 끝났거나 찾을 수 없는 결강입니다. 확인만 눌러 주세요.')
                return
              }
              // ★ [3차 23번] 체크한 선생님(from_staff)도 함께 기억해 둠 — 등록할 때 원장님이 바꿨는지 비교용
              setMakeupPreset({ d: n.payload?.d, start: n.payload?.start, minutes: Number(n.payload?.minutes) || null, noticeId: n.id, fromStaff: n.from_staff ?? null })
              setMakeupFor(absent)
            }}
            onConfirm={async (id) => {
              setBusy(true)
              try {
                await confirmNotice(id)
                await loadNotices().then(setNotices).catch(() => {})
              } catch (e) {
                fail(e)
              }
              setBusy(false)
            }}
            onDrop={async (n) => {
              if (!confirm(n.kind === 'partial' ? '이 일부 수업 체크를 지울까요? 선생님 화면에서도 사라집니다.' : '이 보강 체크를 지울까요? 선생님 화면에서도 사라집니다.')) return
              setBusy(true)
              try {
                await withdrawNotice(n.id)
                await loadNotices().then(setNotices).catch(() => {})
              } catch (e) {
                fail(e)
              }
              setBusy(false)
            }}
          />
        )}
        {/* 원장님 본인 수업의 일정 변경 (선생님 화면과 같은 방식으로 확인) */}
        {!loading && isAdmin && me && tab === 'home' && (
          <TeacherNotices
            title={'내 수업 알림 · 확인해 주세요' /* ★ [4차 결정 마·N2] */}
            items={notices.filter((n) => String(n.to_staff) === String(me.id) && !n.confirmed_at && n.kind !== 'close_req')}
            busy={busy}
            onConfirm={async (id) => {
              setBusy(true)
              try {
                await confirmNotice(id)
                await loadNotices().then(setNotices).catch(() => {})
              } catch (e) {
                fail(e)
              }
              setBusy(false)
            }}
          />
        )}
        {/* 선생님: 원장님의 마감 확인 요청 (답하면 사라짐) */}
        {!loading && !isAdmin && me &&
          notices
            // 마감 탭에서 보고 있는 달의 요청만 숨김 (다른 달 요청은 알려 줌)
            .filter((n) => n.kind === 'close_req' && String(n.to_staff) === String(me.id) && !n.confirmed_at && !(tab === 'myclose' && n.payload?.ym === closeYm))
            .slice(0, 1)
            .map((n) => (
              <Card key={n.id} className="no-print" style={{ padding: '12px 14px', marginBottom: 14, border: '1.5px solid #85B7EB', background: '#F3F8FD', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <NoticeChip kind="close_req" />
                <span style={{ flex: '1 1 200px', fontSize: 14, fontWeight: 700, color: '#0C447C' }}>
                  원장님이 {Number(String(n.payload?.ym || '').slice(5))}월 마감 확인을 요청했습니다
                </span>
                <Btn
                  variant="primary"
                  onClick={() => {
                    if (n.payload?.ym) {
                      setCloseYm(n.payload.ym)
                      closeJump.current = n.payload.ym
                    }
                    setTab('myclose')
                  }}
                  style={{ padding: '6px 12px', fontSize: 13 }}
                >
                  확인하러 가기
                </Btn>
              </Card>
            ))}
        {!loading && !isAdmin && me && (
          <TeacherNotices
            items={notices.filter((n) => String(n.to_staff) === String(me.id) && !n.confirmed_at && n.kind !== 'close_req')}
            busy={busy}
            onConfirm={async (id) => {
              setBusy(true)
              try {
                await confirmNotice(id)
                await loadNotices().then(setNotices).catch(() => {})
              } catch (e) {
                fail(e)
              }
              setBusy(false)
            }}
          />
        )}

        {!loading && tab === 'tmonth' && !isAdmin && me && (
          <>
            <TeacherMakeupCheck
              unmade={unmadeUp.filter((u) => String(u.staff_id) === String(me.id) || u.staff_name === me.name)}
              reports={notices.filter((n) => n.kind === 'report' && String(n.from_staff) === String(me.id))}
              busy={busy}
              onReport={async (u, msg, payload) => {
                setBusy(true)
                try {
                  await reportMakeup(u.id, msg, payload)
                  say('원장님께 보냈습니다')
                  await loadNotices().then(setNotices).catch(() => {})
                  setBusy(false)
                  return true
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
              }}
              onWithdraw={async (id) => {
                setBusy(true)
                try {
                  await withdrawNotice(id)
                  await loadNotices().then(setNotices).catch(() => {})
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
            />
            <TeacherPartialCheck
              ym={ym}
              lessons={monthSessions.filter((s) => (String(s.staff_id) === String(me.id) || s.staff_name === me.name))}
              reports={notices.filter((n) => n.kind === 'partial' && String(n.from_staff) === String(me.id))}
              busy={busy}
              onReport={async (s, doneMin, msg, payload) => {
                setBusy(true)
                try {
                  await reportPartial(s.id, doneMin, msg, payload)
                  say('원장님께 보냈습니다')
                  await loadNotices().then(setNotices).catch(() => {})
                  setBusy(false)
                  return true
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
              }}
              onWithdraw={async (id) => {
                setBusy(true)
                try {
                  await withdrawNotice(id)
                  await loadNotices().then(setNotices).catch(() => {})
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
            />
            <TeacherMonth
              ym={ym}
              me={me}
              staff={staff}
              sessions={monthSessions.filter((s) => s.staff_name === me.name && s.status !== '취소')}
              unmade={unmadeUp.filter((u) => String(u.staff_id) === String(me.id) || u.staff_name === me.name)}
              loadHolidays={loadHolidays}
              toneOf={toneOf}
              colorOf={colorOf}
              onPrevYm={() => setYm(shiftYm(ym, -1))}
              onNextYm={() => setYm(shiftYm(ym, 1))}
            />
          </>
        )}

        {!loading && tab === 'today' && (
          <TodayView today={today} weekMinutes={weekMinutes} onMark={doMark} busy={busy} />
        )}

        {!loading && tab === 'home' && isAdmin && (
          <HomeView
            key={'home' + filled}
            ym={homeYm}
            busy={busy}
            onPrevYm={() => setHomeYm(shiftYm(homeYm, -1))}
            onNextYm={() => setHomeYm(shiftYm(homeYm, 1))}
            onLoad={loadHome}
            onGo={(where, targetYm) => {
              // 홈에서 고른 달 기준으로 그 화면을 엽니다 (월초 마감 · 급여는 지난달로 — targetYm)
              if (where !== 'billing-next') setYm(targetYm || homeYm)
              if (where === 'plan') {
                setTab('plan')
              } else if (where === 'billing-next') {
                setYm(shiftYm(homeYm, 1))
                setTab('billing')
                setBillGroup('staff')
              } else if (where === 'makeup') {
                setTab('month')
                setSchedView('makeup')
              } else if (where === 'week') {
                setTab('month')
                setSchedView('week')
              } else if (where === 'mark') {
                setTab('mark')
              } else if (where === 'students') {
                setTab('plan')
              } else if (where === 'closing' || where === 'payroll') {
                setTab('billing')
                setBillGroup('payroll')
              } else {
                setTab(where)
              }
            }}
          />
        )}

        {!loading && tab === 'mark' && (
          <MarkView
            busy={busy}
            say={say}
            onLoad={loadRecentSessions}
            onMark={async (id, status, row) => {
              setBusy(true)
              try {
                // 출결 체크 목록 줄에 담당 선생님 정보가 없으면 화면에 불러 둔 수업에서 찾습니다
                const before = row?.staff_id != null ? row : findSession(id) || row
                await markAttendance(id, status)
                await tellMark(before, status)
                say(status === '결강' ? '결강으로 표시했습니다' : '정상 수업으로 되돌렸습니다') // ★ [4차 시간표 14]
                await reloadAll({ quiet: true })
              } catch (e) {
                fail(e)
              }
              setBusy(false)
            }}
          />
        )}

        {!loading && tab === 'month' && (
          <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          {!isAdmin && (
          <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 9, width: 'fit-content' }}>
            {[
              ['month', '월'],
              ['week', '주'],
              ...(isAdmin ? [['makeup', `보강${unmadeUp.length ? ` ${unmadeUp.length}` : ''}`]] : []),
            ].map(([k, label]) => (
              <button
                key={k}
                onClick={() => setSchedView(k)}
                style={{
                  border: 'none', cursor: 'pointer', padding: '6px 18px', borderRadius: 7,
                  fontSize: 13, fontWeight: 700,
                  background: schedView === k ? '#fff' : 'transparent',
                  color: schedView === k ? C.ink : C.sub,
                  boxShadow: schedView === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          )}
          {/* 정규 시간표에 없는 수업을 한 번만 넣기 (시간표 화면에서만) */}
          {isAdmin && schedView === 'week' && (
            <Btn onClick={() => setAddOpen(true)} style={{ marginLeft: 'auto', padding: '6px 13px', fontSize: 12.5 }}>
              + 수업 추가
            </Btn>
          )}
          {isAdmin && (
            <Btn onClick={() => setTtPrint(true)} style={{ marginLeft: schedView === 'week' ? 0 : 'auto', padding: '6px 13px', fontSize: 12.5 }}>
              시간표 인쇄
            </Btn>
          )}
          {isAdmin && (
            <Btn onClick={() => setCalLink(true)} style={{ padding: '6px 13px', fontSize: 12.5 }}>
              네이버 캘린더
            </Btn>
          )}
          </div>
        )}

        {!loading && tab === 'month' && schedView === 'month' && (
          <MonthView
            ym={ym}
            staff={isAdmin ? staff : null}
            filter={filter}
            onFilter={setFilter}
            colorOf={colorOf}
            sessions={isAdmin && filter ? monthSessions.filter((x) => x.staff_name === filter) : monthSessions}
            allSessions={monthSessions}
            busy={busy}
            isAdmin={isAdmin}
            onPrevYm={() => setYm(shiftYm(ym, -1))}
            onNextYm={() => setYm(shiftYm(ym, 1))}
            onMark={null}
          />
        )}

        {/* 선생님 마감: 원장님이 급여 화면에서 [확인 요청]을 하면 숫자가 뜨고 '맞아요 / 달라요'로 답합니다 */}
        {!loading && tab === 'myclose' && !isAdmin && me && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, maxWidth: 560, margin: '0 auto 12px' }}>
              <Btn onClick={() => setCloseYm(shiftYm(closeYm, -1))} style={{ padding: '6px 11px' }}>←</Btn>
              <div style={{ flex: 1, textAlign: 'center', fontSize: 15, fontWeight: 700 }}>{closeYm.replace('-', '년 ')}월</div>
              <Btn onClick={() => setCloseYm(shiftYm(closeYm, 1))} style={{ padding: '6px 11px' }}>→</Btn>
            </div>
            {tPay && tPay.ym === closeYm && tPay.rec && <TeacherPayCard ym={closeYm} rec={tPay.rec} />}
            {/* 마감된 달(급여 카드가 있는 달)은 확인 요청 칸을 띄우지 않음 — 급여 카드의 숫자가 마감한 숫자
                (마감할 때 답 안 한 요청이 지워져 예전 요청 숫자가 '마감한 숫자'로 보이는 일이 없게) */}
            {!(tPay && tPay.ym === closeYm && tPay.rec && !tPay.rec.voided && (closeStateOf(notices, me.id, closeYm, null).st === 'none' || (myClose && myClose.ym === closeYm && myClose.status === '승인'))) && (
            <TeacherCloseCheck
              key={closeYm + ':' + (closeStateOf(notices, me.id, closeYm, null).req?.id ?? '')}
              ym={closeYm}
              state={closeStateOf(notices, me.id, closeYm, null)}
              unmadeNow={unmadeUp.filter((u) => (String(u.staff_id) === String(me.id) || u.staff_name === me.name) && String(u.d || '').slice(0, 7) === closeYm).length}
              closed={myClose && myClose.ym === closeYm ? myClose.status === '승인' : !!(tPay && tPay.ym === closeYm && tPay.rec && tPay.rec.source !== '엑셀' && !tPay.rec.voided)}
              busy={busy}
              onAnswer={async (agree, reason) => {
                setBusy(true)
                try {
                  const st = closeStateOf(notices, me.id, closeYm, null)
                  await answerClosing(closeYm, agree, reason, st.req?.payload || null)
                  say(agree ? '맞다고 보냈습니다' : '다르다고 보냈습니다')
                  await loadNotices().then(setNotices).catch(() => {})
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
            />
            )}
          </>
        )}
        {/* 선생님 마감: 아래에 아이별 날짜와 급여 회기 (보기만 — 결강 처리는 원장님) */}
        {!loading && tab === 'myclose' && !isAdmin && me && (
          <div style={{ marginTop: 18 }}>
            {tUnits && tUnits.ym === closeYm ? (
              <TeacherCloseList
                ym={closeYm}
                rows={tUnits.rows}
                snap={
                  myClose && myClose.ym === closeYm && myClose.status === '승인'
                    ? null // 마감한 달은 예전 확인 요청 숫자와 비교하지 않음
                    : closeStateOf(notices, me.id, closeYm, null).req?.payload || null
                }
              />
            ) : tUnits === undefined || (tUnits && tUnits.ym !== closeYm) ? (
              <Loading />
            ) : (
              ym === closeYm && (
                <>
                  <div style={{ maxWidth: 560, margin: '0 auto 8px', fontSize: 14.5, fontWeight: 800, color: C.ink }}>
                    {Number(ym.slice(5))}월 출결
                  </div>
                  <MonthView
                    ym={ym}
                    staff={null}
                    filter={null}
                    onFilter={() => {}}
                    colorOf={colorOf}
                    sessions={monthSessions.filter((s) => s.staff_name === me.name)}
                    busy={busy}
                    isAdmin={false}
                    onPrevYm={null}
                    onNextYm={null}
                    onMark={null}
                    hideTotals
                  />
                </>
              )
            )}
          </div>
        )}

        {!loading && tab === 'month' && schedView === 'week' && (
          <>
            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12, flexWrap: 'wrap' }}>
              {isAdmin && (
                <div style={{ display: 'flex', gap: 3, background: '#F2F3F5', padding: 3, borderRadius: 9 }}>
                  {[['day', '하루'], ['week', '이번 주'], ['month', '한 달']].map(([k, l]) => (
                    <button
                      key={k}
                      onClick={() => setWeekMode(k)}
                      style={{
                        border: 'none', cursor: 'pointer', padding: '6px 14px', borderRadius: 7, fontSize: 13, fontWeight: 700,
                        background: weekMode === k ? '#fff' : 'transparent', color: weekMode === k ? C.ink : C.sub,
                        boxShadow: weekMode === k ? '0 1px 2px rgba(0,0,0,.06)' : 'none',
                      }}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              )}
              {isAdmin && weekMode === 'month' ? (
                <>
                  <Btn onClick={() => setYm(shiftYm(ym, -1))} style={{ padding: '6px 11px' }}>←</Btn>
                  <div style={{ fontSize: 14.5, fontWeight: 700, minWidth: 96, textAlign: 'center' }}>{ym.replace('-', '년 ')}월</div>
                  <Btn onClick={() => setYm(shiftYm(ym, 1))} style={{ padding: '6px 11px' }}>→</Btn>
                </>
              ) : isAdmin && weekMode === 'day' ? (
                (() => {
                  const cur = dayOf(dayIso, weekStart)
                  const move = (n) => {
                    const d = new Date(cur)
                    do d.setDate(d.getDate() + n)
                    while (d.getDay() === 0) // 일요일은 건너뜀
                    setDayIso(isoOf(d))
                    // 같은 주 안에서 움직이면 다시 불러오지 않음 (깜빡임 없이)
                    if (isoOf(mondayOf(d)) !== isoOf(weekStart)) goWeek(mondayOf(d))
                  }
                  return (
                    <>
                      <Btn onClick={() => move(-1)} style={{ padding: '6px 11px' }}>←</Btn>
                      <div style={{ fontSize: 14.5, fontWeight: 700, minWidth: 118, textAlign: 'center' }}>
                        {cur.getMonth() + 1}월 {cur.getDate()}일 ({'일월화수목금토'[cur.getDay()]})
                      </div>
                      <Btn onClick={() => move(1)} style={{ padding: '6px 11px' }}>→</Btn>
                      <Btn
                        onClick={() => {
                          const t = new Date()
                          if (t.getDay() === 0) t.setDate(t.getDate() + 1)
                          setDayIso(isoOf(t))
                          if (isoOf(mondayOf(t)) !== isoOf(weekStart)) goWeek(mondayOf(t))
                        }}
                        style={{ padding: '6px 11px' }}
                      >
                        오늘
                      </Btn>
                    </>
                  )
                })()
              ) : (
              <>
              <Btn
                onClick={() => {
                  const d = new Date(weekStart)
                  d.setDate(d.getDate() - 7)
                  goWeek(d)
                }}
                style={{ padding: '6px 11px' }}
              >
                ←
              </Btn>
              <div style={{ fontSize: 14.5, fontWeight: 700, minWidth: 118 }}>
                {weekStart.getMonth() + 1}월 {weekStart.getDate()}일 주
              </div>
              <Btn
                onClick={() => {
                  const d = new Date(weekStart)
                  d.setDate(d.getDate() + 7)
                  goWeek(d)
                }}
                style={{ padding: '6px 11px' }}
              >
                →
              </Btn>
              <Btn onClick={() => goWeek(mondayOf(new Date()))} style={{ padding: '6px 11px' }}>
                오늘
              </Btn>

              </>
              )}

              {isAdmin && (
                <div style={{ display: 'flex', gap: 5, marginLeft: 8, flexWrap: 'wrap' }}>
                  <Btn
                    variant={!filter ? 'primary' : 'default'}
                    onClick={() => setFilter(null)}
                    style={{ padding: '5px 11px', fontSize: 12.5, borderRadius: 99 }}
                  >
                    전체
                  </Btn>
                  {staff
                    .filter((s) => s.active)
                    .map((s) => (
                      <Btn
                        key={s.id}
                        onClick={() => setFilter(filter === s.name ? null : s.name)}
                        style={{
                          padding: '5px 11px',
                          fontSize: 12.5,
                          borderRadius: 99,
                          background: filter === s.name ? colorOf(s.name) : '#fff',
                          color: filter === s.name ? '#fff' : C.sub,
                          borderColor: filter === s.name ? colorOf(s.name) : '#E3E5E8',
                        }}
                      >
                        {s.name}
                      </Btn>
                    ))}
                </div>
              )}
            </div>

            {isAdmin && weekMode === 'month' ? (
              <TimetablePrint
                key={(filter || 'all') + ym}
                inline
                ym={ym}
                staff={staff}
                sessions={monthSessions}
                outside={outside}
                consults={consultOut}
                ownerName={staff.find((x) => x.role === 'admin')?.name}
                loadHolidays={loadHolidays}
                toneOf={toneOf}
                colorOf={colorOf}
                onlyTeacher={filter}
                unmade={unmadeUp}
                say={say}
                onClose={() => {}}
                onPick={setPick}
                onConsult={(id) => {
                  if (!okToDropPlan()) return
                  setSurveyOpen({ id, k: Date.now() })
                  setTab('survey')
                }}
              />
            ) : (
            <>
            {isAdmin && (() => {
              // 이번 주(또는 그날) 한 줄 요약 — 손볼 것(결강 · 보강 · 미보강)이 먼저 보이게
              const dIso = weekMode === 'day' ? isoOf(dayOf(dayIso, weekStart)) : null
              const list = dIso ? visible.filter((x) => x.d === dIso) : visible
              const cnt = (st) => list.filter((x) => x.status === st).length
              // '수업'은 정규 수업만 (보강은 옆 '보강'에 따로 셈)
              const lessons = list.filter((x) => x.status !== '취소' && x.status !== '결강' && x.status !== '보강').length
              // 미보강도 이번 주(그날) 결강 가운데 아직 보강이 안 잡힌 것만
              const um = list.filter((x) => x.status === '결강' && x.needs_makeup).length
              const pill = (bg, fg, t, onClick) => (
                <span
                  onClick={onClick}
                  style={{ fontSize: 12.5, fontWeight: 700, borderRadius: 99, padding: '3px 10px', background: bg, color: fg, cursor: onClick ? 'pointer' : 'default' }}
                >
                  {t}
                </span>
              )
              return (
                <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', marginBottom: 10, padding: '8px 12px', background: '#fff', border: `1px solid ${C.line}`, borderRadius: 10 }}>
                  <b style={{ fontSize: 13 }}>{dIso ? '이날' : '이번 주'}</b>
                  {pill('#F2F3F5', C.ink, `수업 ${lessons}`)}
                  {pill('#FDECEF', '#B04A60', `결강 ${cnt('결강')}`)}
                  {pill('#FFF1DF', '#A35A00', `보강 ${cnt('보강')}`)}
                  {pill('#FDECEF', '#C0394F', `미보강 ${um}`, um ? () => setSchedView('makeup') : null)}
                </div>
              )
            })()}
            <WeekGrid
              weekStart={weekStart}
              sessions={visible}
              holidays={holidays}
              colorOf={colorOf}
              toneOf={toneOf}
              staffOrder={staff.map((x) => x.name)}
              outside={!filter || filter === staff.find((x) => x.role === 'admin')?.name ? (isAdmin ? [...outside, ...consultOut] : outside) : []}
              ownerName={staff.find((x) => x.role === 'admin')?.name}
              onPick={setPick}
              today={isoOf(new Date())}
              dayOnly={isAdmin && weekMode === 'day' ? dayOf(dayIso, weekStart) : null}
              onConsult={
                isAdmin
                  ? (id) => {
                      if (!okToDropPlan()) return
                      setSurveyOpen({ id, k: Date.now() })
                      setTab('survey')
                    }
                  : undefined
              }
            />

            {/* 휴대폰 목록 보기에서는 색 칸이 없어서 아래 색 안내를 숨깁니다 */}
            <style>{'@media (max-width: 639px) { .wk-legend { display: none !important; } }'}</style>
            <div className="wk-legend" style={{ display: 'flex', gap: 14, marginTop: 11, flexWrap: 'wrap', fontSize: 11.5, color: C.sub }}>
              {staff
                .filter((x) => x.active)
                .map((x) => {
                  const t = toneOf(x.name)
                  return (
                    <span key={x.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <span
                        style={{
                          width: 12, height: 12, borderRadius: 3,
                          background: t.bg, border: `1px solid ${t.bd}`,
                          borderLeft: `3px solid ${colorOf(x.name)}`,
                        }}
                      />
                      {x.name}
                    </span>
                  )
                })}
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginLeft: 6 }}>
                <span
                  style={{
                    width: 12, height: 12, borderRadius: 3, border: `1px solid ${C.line}`,
                    background:
                      'repeating-linear-gradient(135deg, #EFEFF1, #EFEFF1 3px, #FFFFFF 3px, #FFFFFF 6px)',
                  }}
                />
                <span style={{ textDecoration: 'line-through' }}>취소</span>
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, border: '1.5px dashed #E39AAB', background: '#fff' }} />
                결강
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, border: `2px solid ${MAKEUP}`, background: '#FFF4E5' }} />
                보강
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, border: `1px solid ${OUTSIDE.bd}`, borderLeft: `4px solid ${OUTSIDE.bar}`, background: OUTSIDE.bg, boxSizing: 'border-box' }} />
                외부 일정
              </span>
            </div>
            </>
            )}
          </>
        )}

        {!loading && tab === 'month' && schedView === 'makeup' && (
          <MakeupLog
            rows={makeupLog}
            loadErr={makeupErr}
            staffOrder={staff.map((x) => x.name)}
            activeNames={staff.filter((x) => x.active).map((x) => x.name)}
            ownerName={staff.find((x) => x.role === 'admin')?.name}
            toneOf={toneOf}
            busy={busy}
            isAdmin={isAdmin}
            unmade={unmadeUp}
            onMakeup={(r) => {
              const hit = unmadeUp.find((x) => x.id === r.absent_id)
              if (hit) setMakeupFor(hit)
            }}
            onAdd={() => setAddOpen(true)}
            onFix={(r) => setFixMk(r)}
          />
        )}

        {!loading && tab === 'billing' && billGroup !== 'staff' && isAdmin && (
          <>
            {billGroup !== 'copay' && (
            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12, flexWrap: 'wrap' }}>
              <Btn onClick={() => setYm(shiftYm(ym, -1))} style={{ padding: '6px 11px' }}>
                ←
              </Btn>
              <div style={{ fontSize: 15, fontWeight: 700, minWidth: 96, textAlign: 'center' }}>
                {ym.replace('-', '년 ')}월
              </div>
              <Btn onClick={() => setYm(shiftYm(ym, 1))} style={{ padding: '6px 11px' }}>
                →
              </Btn>
              {ym !== ymOf(new Date()) && (
                <Btn onClick={() => setYm(ymOf(new Date()))} style={{ padding: '6px 11px' }}>
                  이번 달
                </Btn>
              )}
            </div>
            )}
            <BillingView
              ym={ym}
              unmadeAll={unmadeUp}
              monthSessions={monthSessions}
              closeCheck={{
                stateOf: (r) => (me && String(r.staff_id) === String(me.id) ? { st: 'own' } : closeStateOf(notices, r.staff_id, ym, r)),
                onRequest: async (r) => {
                  setBusy(true)
                  try {
                    await requestCloseCheck(r)
                    say(`${r.staff_name} 선생님께 확인을 요청했습니다`)
                    await loadNotices().then(setNotices).catch(() => {})
                  } catch (e) {
                    fail(e)
                  }
                  setBusy(false)
                },
                onCancel: async (r) => {
                  // 답 안 한 그 달 요청만 거둠 — 마감할 때 남은 요청을 거두는 것과 같은 방식
                  const open = notices.filter((n) => n.kind === 'close_req' && !n.confirmed_at && String(n.to_staff) === String(r.staff_id) && n.payload?.ym === ym)
                  if (!open.length) return
                  if (!confirm(`${r.staff_name} 선생님께 보낸 ${Number(ym.slice(5))}월 마감 확인 요청을 거둘까요?\n선생님 화면에서도 요청이 사라집니다.`)) return
                  setBusy(true)
                  try {
                    for (const n of open) await withdrawNotice(n.id)
                    say(`${r.staff_name} 선생님께 보낸 확인 요청을 거뒀습니다`)
                    await loadNotices().then(setNotices).catch(() => {})
                  } catch (e) {
                    fail(e)
                  }
                  setBusy(false)
                },
                onRequestAll: async (rows) => {
                  // 원장님 본인 · 이미 마감한 선생님 · 이미 요청해 답을 기다리는 중이거나 '같음'이라고 답한 선생님은 빼고 보냅니다
                  const list = rows.filter((r) => {
                    if (me && String(r.staff_id) === String(me.id)) return false
                    if (closings.some((c) => c.status === '승인' && c.staff_name === r.staff_name)) return false
                    const st = closeStateOf(notices, r.staff_id, ym, r).st
                    return st === 'none' || st === 'changed' || st === 'disagree'
                  })
                  if (!list.length) {
                    say('지금 확인을 요청할 선생님이 없습니다 (이미 요청했거나 같다고 답함)')
                    return
                  }
                  if (!confirm(`${list.map((r) => r.staff_name).join(', ')} 선생님께 ${Number(ym.slice(5))}월 마감 확인을 요청할까요?`)) return
                  setBusy(true)
                  try {
                    for (const r of list) await requestCloseCheck(r)
                    say(`${list.length}명에게 확인을 요청했습니다`)
                    await loadNotices().then(setNotices).catch(() => {})
                  } catch (e) {
                    fail(e)
                  }
                  setBusy(false)
                },
              }}
              group={billGroup}
              onGroup={setBillGroup}
              staffOrder={staff.map((x) => x.name)}
              toneOf={toneOf}
              closings={closings}
              onClose={async (sid, undo) => {
                const t = staff.find((x) => x.id === sid)?.name || '선생님'
                // 비율이 없어 급여가 비어 있으면 한 번 더 알려 줍니다
                const prRow = payroll.find((p) => String(p.staff_id) === String(sid))
                const warn =
                  (!undo && prRow && prRow.pay == null ? '\n\n⚠ 급여 비율이 없어 급여 금액이 비어 있습니다. 비율을 먼저 넣는 편이 좋습니다.' : '')
                const ok2 = confirm(
                  (undo
                    ? /* ★ [4차 시간표 20] '09월' → '9월' */ `${t} ${Number(ym.slice(5))}월 마감을 취소합니다.\n출결을 다시 고칠 수 있게 됩니다. (급여 기록은 '마감 취소됨'으로 남고, 다시 마감하면 새로 저장됩니다)`
                    : `${t} ${Number(ym.slice(5))}월을 마감합니다.\n\n· 이 달 급여가 세금(소득세·지방세)까지 계산돼 기록에 저장됩니다\n· 그 달 출결이 잠겨서 더 이상 안 바뀝니다\n\n나중에 취소할 수 있어요.`) + warn
                )
                if (!ok2) return
                setBusy(true)
                try {
                  const msg = await closeMonth(ym, sid, undo)
                  // 마감을 취소하면 선생님께 보낸 '급여가 확정됐습니다' 알림도 거둠 (아직 확인 안 한 것만 거둘 수 있음)
                  if (undo) {
                    const done = notices.filter((n) => n.kind === 'close_done' && !n.confirmed_at && String(n.to_staff) === String(sid) && n.payload?.ym === ym)
                    for (const n of done) await withdrawNotice(n.id).catch(() => {})
                  }
                  // 마감하면 그 선생님에게 남아 있는 '답 안 한 마감 확인 요청'은 지웁니다 (선생님 화면 배너가 계속 남지 않게)
                  if (!undo) {
                    const open = notices.filter((n) => n.kind === 'close_req' && !n.confirmed_at && String(n.to_staff) === String(sid) && n.payload?.ym === ym)
                    for (const n of open) await withdrawNotice(n.id).catch(() => {})
                    // 선생님이 보낸 마감 답도 확인 처리 (마감한 뒤 '확인할 것'에 계속 남지 않게)
                    const ans = notices.filter((n) => n.kind === 'close_ans' && !n.confirmed_at && String(n.from_staff) === String(sid) && n.payload?.ym === ym)
                    for (const n of ans) await confirmNotice(n.id).catch(() => {})
                    // 마감하면 저장된 급여 기록(금액 · 소득세 · 지방세 · 실지급)을 선생님께 보냄 — 선생님 마감 탭에도 뜸
                    try {
                      const rec = (await loadPayrollHistory(ym, ym)).find((h) => String(h.staff_id) === String(sid))
                      if (rec && !(me && String(sid) === String(me.id))) {
                        const n = recNums(rec)
                        const taxTxt = rec.tax_method === '3.3%' ? `세금 3.3% ${won(n.tax)}원` : `소득세 ${won(n.it)}원 · 지방세 ${won(n.lt)}원`
                        // 인상 전 결강분 보강(예전 금액으로 계산된 보강)이 있으면 알림 아래 한 줄 — 못 구하면 그냥 뺌
                        let oldNote = ''
                        try {
                          if (ym >= PRICE_UP_YM) {
                            const mvMk = movePairs(monthSessions).mk
                            const mks = monthSessions.filter((x) => String(x.staff_id) === String(sid) && x.status === '보강' && x.makeup_for && !mvMk.has(String(x.id)))
                            const need = [...new Set(mks.map((x) => String(x.makeup_for)))].filter((id) => !monthSessions.some((y) => String(y.id) === id))
                            const all = [...(await loadSessionsByIds(need)), ...monthSessions]
                            const origOf = (m) => all.find((y) => String(y.id) === String(m.makeup_for))
                            const olds = mks.filter((m) => { const o = origOf(m); return o && String(o.d).slice(0, 7) < PRICE_UP_YM })
                            if (olds.length) {
                              const units = olds.reduce((a, m) => a + makeupUnits(m, all), 0)
                              let amt = 0
                              try {
                                for (const m of olds) {
                                  const o = origOf(m)
                                  amt += (Number(await loadPayPrice(m.id)) || 0) * makeupUnits(m, all) / unitsOf(o)
                                }
                                amt = Math.round(amt)
                              } catch (e2) {
                                amt = null
                              }
                              const pm = Number(PRICE_UP_YM.slice(5)) === 1 ? 12 : Number(PRICE_UP_YM.slice(5)) - 1
                              oldNote = `${pm}월 이전 결강분 보강 ${olds.length}번(${fmtUnits(units)}회기)은 예전 금액${amt ? `(${olds.length > 1 ? '합계 ' : ''}${won(amt)}원)` : ''}으로 계산했습니다`
                            }
                          }
                        } catch (e1) {
                          oldNote = ''
                        }
                        await notifyStaff(
                          sid,
                          'close_done',
                          `${Number(ym.slice(5))}월 급여가 확정됐습니다 — 금액 ${won(n.gross)}원 · ${taxTxt}${n.ded ? ` · 공제 ${won(n.ded)}원` : ''} · 실지급 ${won(n.net)}원. 마감 탭에서 자세히 볼 수 있어요`,
                          null,
                          { ym, gross: n.gross, income_tax: n.it, local_tax: n.lt, tax: n.tax, deduct: n.ded, net: n.net, ...(oldNote ? { old_note: oldNote } : {}) }
                        )
                      }
                    } catch (e) {
                      // 문구를 못 보내도 마감은 된 상태
                    }
                    await loadNotices().then(setNotices).catch(() => {})
                  }
                  say(msg || (undo ? '마감을 취소했습니다' : '마감했습니다'))
                  await Promise.all([reloadMonth(), reloadMonthSessions(), reloadWeek()]).catch(() =>
                    say('처리됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err')
                  )
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
              payHistory={payHistory}
              loadCopay={loadCopayYear}
              loadRevenueList={loadRevenueByMonth}
              say={say}
              allStaff={staff.filter((x) => x.role !== 'admin')}
              onSaveExtras={async (sid, items) => {
                setBusy(true)
                try {
                  const msg = await setPayrollExtras(ym, sid, items)
                  say(msg || '저장했습니다')
                  await reloadMonth().catch(() => say('처리됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                  setBusy(false)
                  return true
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
              }}
              onSaveManual={async ({ ym: m, staffId, pay, items, memo }) => {
                setBusy(true)
                try {
                  const msg = await savePayrollManual(m, staffId, pay, items, memo)
                  say(msg || '저장했습니다')
                  await reloadMonth().catch(() => say('처리됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                  setBusy(false)
                  return true
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
              }}
              onDeleteManual={async (rec) => {
                if (!confirm(`${rec.staff_name} ${rec.ym.replace('-', '년 ')}월 급여 기록을 지웁니다.\n되돌릴 수 없어요.`)) return false
                setBusy(true)
                try {
                  const msg = await deletePayrollManual(rec.ym, rec.staff_id)
                  say(msg || '지웠습니다')
                  await reloadMonth().catch(() => say('처리됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                  setBusy(false)
                  return true
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
              }}
              onPayrollPaid={async (m, sid, clear) => {
                setBusy(true)
                try {
                  const msg = await markPayrollPaid(m, sid, clear === null ? null : isoOf(new Date()))
                  say(msg || '표시했습니다')
                  await reloadMonth()
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
              ownerName={staff.find((x) => x.role === 'admin')?.name}
              lines={billing}
              byStaff={byStaff}
              payroll={payrollPure}
              receipts={receipts}
              busy={busy}
              onOpenReceipt={setReceiptFor}
              onPrintAll={setPrintAll}
              onDetail={(sid) => loadPayrollDetail(ym, sid)}
              closing={
                <ClosingView
                  ym={ym}
                  embedded
                  rows={closings}
                  staff={staff}
                  busy={busy}
                  onRequest={async (sid) => {
                    setBusy(true)
                    try {
                      const n = await requestClosing(ym, sid)
                      say(`${n}명을 마감 대상으로 표시했습니다. 단톡방 문구를 복사해 보내주세요`)
                      await reloadMonth()
                    } catch (e) {
                      fail(e)
                    }
                    setBusy(false)
                  }}
                  onReview={async (sid, approve, reason) => {
                    setBusy(true)
                    try {
                      await reviewClosing(ym, sid, approve, reason)
                      say(approve ? '승인했습니다' : '반려했습니다')
                      await reloadMonth()
                    } catch (e) {
                      fail(e)
                    }
                    setBusy(false)
                  }}
                />
              }
              onSetRate={async (sid, rate, name, fromPct, toPct) => {
                const from = await askRateFrom(sid, name || '', fromPct, toPct, ym)
                if (!from) return false
                setBusy(true)
                let saved = false
                try {
                  await setPayRate(sid, rate, from)
                  saved = true
                  say(
                    from > ym
                      ? `${Number(from.slice(5, 7))}월부터 ${toPct == null ? '비율 없음' : toPct + '%'}로 바꿨습니다.` +
                        (shiftYm(from, -1) === ym ? ` ${Number(ym.slice(5, 7))}월은 ${fromPct == null ? '비율 없음' : fromPct + '%'} 그대로입니다.` : '')
                      : `급여 비율을 저장했습니다 (${Number(from.slice(5, 7))}월부터)`
                  )
                  // 선생님 관리 화면의 비율도 새 값으로 (옛 값이 남아 있으면 되돌려 넣을 때 저장이 안 됨)
                  await Promise.all([reloadMonth(), loadStaffList().then(setStaff).catch(() => {})])
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
                // 보고 있는 달보다 뒤 달부터 바꿨으면 이 달 칸은 예전 값으로 되돌려 보이게
                return saved && from <= ym
              }}
            />
          </>
        )}

        {!loading && (tab === 'payment' || (tab === 'billing' && billGroup === 'staff')) && isAdmin && (
          <>
            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12, flexWrap: 'wrap' }}>
              <Btn onClick={() => setYm(shiftYm(ym, -1))} style={{ padding: '6px 11px' }}>←</Btn>
              <div style={{ fontSize: 15, fontWeight: 700, minWidth: 96, textAlign: 'center' }}>
                {ym.replace('-', '년 ')}월
              </div>
              <Btn onClick={() => setYm(shiftYm(ym, 1))} style={{ padding: '6px 11px' }}>→</Btn>
            </div>
            <PaymentView
              ym={ym}
              rows={payments}
              byStaff={byStaff}
              staffOrder={staff.map((x) => x.name)}
              ownerName={staff.find((x) => x.role === 'admin')?.name}
              toneOf={toneOf}
              revenue={revenue}
              busy={busy}
              say={say}
              loadHistory={depositHistory}
              loadMonthDeposits={loadDepositsInMonth}
              receipts={receipts}
              kids={billKids}
              printOrder={billPrintOrder}
              onOpenReceipt={setReceiptFor}
              onPrintAll={setPrintAll}
              loadRevenueList={loadRevenueByMonth}
              onIssueAll={async (ids) => {
                // 한 명씩 차례로 발행 — 아이 창에서 발행하던 것과 같게 (적어 둔 감액·사유 그대로 저장 후 발행)
                setBusy(true)
                let done = 0
                for (const sid of ids) {
                  const r = receipts.find((x) => x.student_id === sid)
                  try {
                    await saveAdjust(ym, sid, Number(r?.adjustment) || 0, String(r?.adjust_reason || '').trim() || null)
                    await issueReceipt(ym, sid)
                    done++
                  } catch (e) {
                    fail(e)
                    break
                  }
                }
                if (done === ids.length) say(`${done}명 발행했습니다`)
                else say(`${done}명까지 발행하고 멈췄습니다. 버튼을 다시 누르면 남은 아이만 발행됩니다`, 'err')
                await reloadMonth().catch(() => say('발행됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                setBusy(false)
              }}
              onDeposit={async (sid, v) => {
                // 기록과 화면 새로고침을 나눕니다 — 기록은 됐는데 새로고침만 실패해도 '실패'로 보여 두 번 입력하지 않게
                setBusy(true)
                try {
                  await addDeposit(sid, v)
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
                say('입금을 기록했습니다')
                await reloadMonth().catch(() => say('입금은 기록됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                setBusy(false)
                return true
              }}
              onRefund={async (sid, v) => {
                setBusy(true)
                const lessons = v.lessons || []
                let msg = '환불을 기록했습니다'
                try {
                  // 빠지는 수업을 체크했으면 환불 + 취소(+ 영수증 다시 발행)를 한 번에, 아니면 예전처럼 돈만
                  if (lessons.length) msg = await refundWithCancel(sid, ym, lessons.map((l) => l.id), v)
                  else await addRefund(sid, v)
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return false
                }
                say(msg || '환불을 기록했습니다')
                // 취소한 수업은 그 선생님 화면에도 알림 (결강 · 취소 때와 같은 문구)
                const kid = payments.find((r) => String(r.student_id) === String(sid))
                for (const l of lessons) await tellTeacher({ ...l, student_name: kid?.student_name || kid?.label || '' }, 'cancel')
                await reloadMonth().catch(() => say('환불은 기록됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                if (lessons.length) await reloadAfterAction()
                setBusy(false)
                return true
              }}
              onRemoveDeposit={async (id) => {
                // 지워졌는지(true/false)를 돌려줍니다 — 내역 창은 성공했을 때만 목록에서 뺌
                setBusy(true)
                let done = false
                // 환불+수업취소 기록이면 되살아날 수업 (못 불러와도 지우기는 그대로 진행)
                let back = []
                try {
                  back = await loadDepositCancelSessions(id)
                } catch {
                  back = []
                }
                try {
                  const msg = await removeDeposit(id)
                  done = true
                  say(typeof msg === 'string' && msg ? msg : '입금 기록을 지웠습니다')
                  // 되살아난 수업은 그 선생님 화면에도 알림 (취소 되돌리기와 같은 문구)
                  for (const l of back || []) await tellTeacher(l, l.prev_status === '결강' ? 'absent' : 'uncancel')
                  await reloadMonth()
                  if ((back || []).length) await reloadAfterAction()
                } catch (e) {
                  if (done) say('지웠습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err')
                  else fail(e)
                }
                setBusy(false)
                return done
              }}
            />
          </>
        )}


        {!loading && tab === 'staff' && isAdmin && (
          <StaffManage
            staff={staff}
            busy={busy}
            say={say}
            toneOf={toneOf}
            onChanged={async () => {
              setStaff(await loadStaffList())
              // 급여 비율을 바꿨을 수 있으니 급여도 다시 불러옵니다 (급여 화면이 옛 금액을 보여주지 않게)
              await reloadMonth().catch(() => {})
            }}
          />
        )}
        {/* 방 배정표 — 선생님 관리 표 바로 아래 (정리용, 수업 · 급여와 연결 안 됨) */}
        {!loading && tab === 'staff' && isAdmin && <RoomBoard staff={staff} toneOf={toneOf} say={say} />}
        {!loading && tab === 'staff' && isAdmin && <PriceTable say={say} students={students} />}

        {!loading && tab === 'plan' && isAdmin && (
          <>
            <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 12 }}>
              <Btn onClick={() => okToDropPlan() && setYm(shiftYm(ym, -1))} style={{ padding: '6px 11px' }}>←</Btn>
              <div style={{ fontSize: 15, fontWeight: 700, minWidth: 96, textAlign: 'center' }}>
                {shiftYm(ym, 1).replace('-', '년 ')}월
              </div>
              <Btn onClick={() => okToDropPlan() && setYm(shiftYm(ym, 1))} style={{ padding: '6px 11px' }}>→</Btn>
            </div>
            <PlanView
              key={shiftYm(ym, 1) + ':' + planReload}
              onDirty={(n) => {
                planDirty.current = n
              }}
              ym={shiftYm(ym, 1)}
              students={students}
              staff={staff}
              programs={programs}
              busy={busy}
              say={say}
              onLoadPlan={loadMonthPlan}
              onLoadLocked={loadPlanLocked}
              onLoadBackups={loadPlanBackups}
              onCheck={checkMonthPlan}
              toneOf={toneOf}
              onEditStudent={(s) => setEditStudent(s)}
              onNewStudent={(staffId) => setEditStudent({ __new: true, main_staff_id: staffId })}
              leaves={leaves}
              outside={outside}
              onAddLeave={async (v) => {
                setBusy(true)
                try {
                  const msg = await addLeave(v)
                  setNeedRegen(true)
                  addRegenYm(String(v.d || '').slice(0, 7) || shiftYm(ym, 1)) // 휴무일 날짜가 속한 달
                  say(msg || '등록했습니다')
                  await reloadAll()
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
              onRemoveLeave={async (id, what) => {
                // 이 휴무 때문에 취소·결강으로 바뀐 수업이 있으면 되살릴지 묻고, 없으면 그냥 지울지만 확인
                let n = 0
                try {
                  n = await leaveAffected(id)
                } catch (e) {
                  say('바뀐 수업을 확인하지 못했습니다. 잠시 뒤 다시 해 주세요', 'err')
                  return
                }
                let restore = false
                if (n > 0) {
                  const pick = await askChoice({
                    title: `${what || '휴무일'} 지우기`,
                    body: `이 날 휴무 때문에 바뀐 수업 ${n}건을 원래대로 되살릴까요?`,
                    buttons: [
                      { label: '지우기만', value: 'only' },
                      { label: '지우고 되살리기', value: 'restore', primary: true },
                    ],
                  })
                  if (!pick) return
                  restore = pick === 'restore'
                } else if (!confirm(`${what || "'휴무일'"}${eulReul(what || '휴무일')} 지울까요?`)) return // ★ [4차 시간표 22] ★ [4차 검토] 조사
                setBusy(true)
                try {
                  // 지우기 전에 그 휴무일 날짜를 찾아 둠 (그 달로 회차를 다시 만들게)
                  const gone = leaves.find((l) => l.id === id)
                  const msg = await removeLeave(id, restore)
                  setNeedRegen(true)
                  addRegenYm(gone?.d ? gone.d.slice(0, 7) : shiftYm(ym, 1))
                  say(typeof msg === 'string' && msg ? msg : '삭제했습니다')
                  await reloadAll()
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
              onAddOutside={async (v) => {
                setBusy(true)
                try {
                  await addOutside(v)
                } catch (e) {
                  fail(e)
                  setBusy(false)
                  return
                }
                say('일정을 등록했습니다')
                await reloadManage().catch(() => say('등록됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                setBusy(false)
              }}
              onEditOutside={async (id, v) => {
                // 고치기: 새 내용으로 먼저 등록한 뒤 원래 일정을 지웁니다 (등록이 안 되면 원래 일정은 그대로 남음)
                setBusy(true)
                try {
                  await addOutside(v)
                  try {
                    await removeOutside(id)
                    say('외부 일정을 고쳤습니다')
                  } catch (e2) {
                    say('새 일정은 등록됐지만 원래 일정을 지우지 못했습니다. 목록에서 원래 일정을 지워 주세요', 'err')
                  }
                  await reloadManage().catch(() => say('고쳤습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
                } catch (e) {
                  fail(e)
                  await reloadManage().catch(() => {})
                }
                setBusy(false)
              }}
              onRemoveOutside={async (id) => {
                setBusy(true)
                try {
                  await removeOutside(id)
                  say('삭제했습니다')
                  await reloadManage()
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
              onRestore={async (id) => {
                setBusy(true)
                try {
                  const msg = await restorePlanBackup(id)
                  say(msg || '되돌렸습니다')
                  {
                    const rest = regenYms.filter((m) => m !== shiftYm(ym, 1))
                    setRegenYms(rest)
                    setNeedRegen(rest.length > 0)
                  }
                  await reloadAll({ quiet: false })
                  setPlanReload((n) => n + 1) // 시간표 짜기 화면을 되돌린 시간표로 다시 불러옴
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
              onApply={async (rows, carry = []) => {
                setBusy(true)
                try {
                  let msg = (await applyMonthPlan(shiftYm(ym, 1), rows)) || '적용했습니다'
                  // 이미 따로 적용해 둔 뒤 달에도 바뀐 수업을 차례로 이어 줌
                  const done = []
                  let carryErr = null
                  for (const c of carry) {
                    try {
                      await applyMonthPlan(c.ym, c.rows)
                      done.push(c.ym)
                    } catch (e) {
                      carryErr = { ym: c.ym, msg: koError(e?.message || String(e)) }
                      break
                    }
                  }
                  if (done.length)
                    msg =
                      msg.split('\n').filter((l) => !/이미 짜둔 .*그대로 쓰입니다/.test(l)).join('\n') +
                      `\n${done.map((m) => `${Number(m.slice(5))}월`).join(' · ')}에도 바뀐 시간을 이었습니다`
                  if (carryErr) say(`${Number(shiftYm(ym, 1).slice(5))}월은 적용했지만 ${Number(carryErr.ym.slice(5))}월에는 이어지지 않았습니다. ${Number(carryErr.ym.slice(5))}월 시간표 짜기에서 확인해 주세요 (${carryErr.msg})`, 'err')
                  else say(msg)
                  // 적용한 달은 회차가 새로 만들어졌으니 목록에서 빼고, 다른 달이 남아 있으면 안내 유지
                  {
                    const rest = regenYms.filter((m) => m !== shiftYm(ym, 1))
                    setRegenYms(rest)
                    setNeedRegen(rest.length > 0)
                  }
                  await reloadAll({ quiet: false })
                  setPlanReload((n) => n + 1) // 적용한 시간표 기준으로 다시 불러옴 (바뀐 곳 · 되돌리기 기준도 새로)
                } catch (e) {
                  fail(e)
                }
                setBusy(false)
              }}
            />
          </>
        )}

      </div>

      {calLink && isAdmin && <CalendarLinkModal onClose={() => setCalLink(false)} say={say} colorOf={colorOf} />}

      {fixMk && isAdmin && (
        <MakeupFixModal
          row={fixMk}
          busy={busy}
          onClose={() => setFixMk(null)}
          onMove={(part, absent, parts) => {
            // 보강 등록 창을 그 보강의 날짜·시간·길이로 채워서 엽니다 (이 보강을 뺀 나머지만큼 '이미 함'으로)
            const mins = minutesBetween(hhmm(part.start_time), hhmm(part.end_time))
            const others = parts.filter((x) => x.id !== part.id).reduce((t, x) => t + minutesBetween(hhmm(x.start_time), hhmm(x.end_time)), 0)
            setFixMk(null)
            setMoveFrom(part)
            setMakeupPreset({ d: part.d, start: part.start_time, minutes: mins, moving: true })
            // 선생님·프로그램은 원래 그 보강의 것 그대로 (다른 선생님이 한 보강이면 그 선생님 급여로 남게)
            //   일부 수업이면 그날 한 시간도 '이미 함'에 넣음
            setMakeupFor({ ...absent, staff_id: part.staff_id, staff_name: part.staff_name, program_code: part.program_code ?? absent.program_code, made_min: others + (Number(absent.done_min) || 0) })
          }}
          onRemove={async (part) => {
            // 확인 창에서 취소하면 고치기 창은 그대로 둡니다
            if (await doRemoveSession(part)) setFixMk(null)
          }}
        />
      )}

      {(makeupFor || addOpen) && (
        <AddSessionModal
          absent={makeupFor}
          preset={makeupPreset}
          students={students.filter((x) => x.status === '재원')}
          staff={staff.filter((x) => x.active)}
          pairs={teacherKidPairs}
          programs={programs}
          busy={busy}
          onClose={() => {
            setMakeupFor(null)
            setAddOpen(false)
            setMakeupPreset(null)
            setMoveFrom(null)
          }}
          onSave={async (v) => {
            setBusy(true)
            try {
              if (moveFrom) {
                // 다른 날로 옮기기: 원래 보강을 지우고 새로 잡습니다 (새로 잡다 실패하면 원래 보강을 되살림)
                await removeSession(moveFrom.id)
                try {
                  await addSession(v)
                } catch (err) {
                  let back = true
                  await addSession({
                    student_id: moveFrom.student_id, staff_id: moveFrom.staff_id, program_code: moveFrom.program_code,
                    d: moveFrom.d, start_time: hhmm(moveFrom.start_time), end_time: hhmm(moveFrom.end_time),
                    status: '보강', makeup_for: moveFrom.makeup_for, note: moveFrom.note ?? null,
                  }).catch(() => { back = false })
                  await reloadAll().catch(() => {})
                  // 원래 보강 id가 바뀌었거나 없어졌으니 창을 닫음 (같은 창에서 다시 저장해 보강이 겹치지 않게)
                  setMakeupFor(null)
                  setAddOpen(false)
                  setMakeupPreset(null)
                  setMoveFrom(null)
                  if (!back) {
                    setBusy(false)
                    return say(
                      `새 날짜로 옮기지 못했고, 원래 보강(${moveFrom.d.slice(5).replace('-', '/')} ${clock(moveFrom.start_time)})도 지워졌습니다. 보강 화면에서 다시 잡아 주세요`,
                      'err'
                    )
                  }
                  setBusy(false)
                  return say(`새 날짜로 옮기지 못해서 원래 보강을 그대로 두었습니다 (${koError(err?.message || err)})`, 'err')
                }
                await tellTeacher(moveFrom, 'unmakeup').catch(() => {})
              } else {
                await addSession(v)
              }
              // ★ [2차 16번] 선생님이 체크한 보강을 확인해 등록한 경우는 선생님이 이미 알고 있으므로 따로 문구를 보내지 않음 (일부 수업과 같은 방식)
              // ★ [3차 23번] 단, 원장님이 날짜 · 시간 · 담당 선생님을 바꿔서 등록했으면 선생님이 모르는 내용이므로 문구를 보냄
              const presetChanged = (() => {
                const p = makeupPreset
                if (!p?.noticeId) return true
                if (p.d && v.d !== p.d) return true
                if (p.start && hhmm(v.start_time) !== hhmm(p.start)) return true
                if (p.minutes) {
                  // 보강 창은 체크한 분이 남은 시간보다 길면 남은 시간으로 맞춰 채우므로, 그 값과 비교함
                  const left = makeupFor ? Math.max(minutesBetween(hhmm(makeupFor.start_time), hhmm(makeupFor.end_time)) - (Number(makeupFor.made_min) || 0), 0) : 0
                  const expect = left && Number(p.minutes) >= left ? left : Number(p.minutes)
                  if (minutesBetween(hhmm(v.start_time), hhmm(v.end_time)) !== expect) return true
                }
                if (p.fromStaff != null && String(v.staff_id) !== String(p.fromStaff)) return true
                return false
              })()
              // ★ [3차 A] 선생님이 체크한 보강을 확인한 경우도 문구를 보냄 — 그대로면 '확인했습니다', 바꿨으면 '확인하고 시간을 바꿨습니다' (같은 kind 'makeup')
              if (v.status === '보강') {
                const kid = students.find((k) => String(k.id) === String(v.student_id))
                await tellTeacher(
                  { staff_id: v.staff_id, d: v.d, start_time: v.start_time, end_time: v.end_time, student_name: kid?.name || makeupFor?.student_name || '' },
                  'makeup',
                  makeupFor ? ` (${mdw(makeupFor.d)} ${Number(makeupFor.done_min) > 0 ? '일부 수업 남은 시간' : '결강분'})` : '', // ★ [4차 시간표 17·결정 사]
                  makeupPreset?.noticeId ? { confirmed: true, changed: presetChanged } : {}
                )
              }
              // 선생님이 체크한 보강을 등록한 거면 그 문구는 확인 처리
              if (makeupPreset?.noticeId) await confirmNotice(makeupPreset.noticeId).catch(() => {})
              say(moveFrom ? '보강을 옮겼습니다' : v.status === '보강' ? '보강을 등록했습니다' : '수업을 추가했습니다')
              await reloadAll()
              setMakeupFor(null)
              setAddOpen(false)
              setMakeupPreset(null)
              setMoveFrom(null)
            } catch (e) {
              // 영수증 발행·마감한 달처럼 서버가 막은 이유는 창 안에 빨갛게 보여 줌 (창은 그대로)
              setBusy(false)
              return koError(e?.message || String(e))
            }
            setBusy(false)
          }}
        />
      )}

      {/* 출결 입력 */}
      {pick && (
        <Modal onClose={() => setPick(null)} max={380}>
          <div style={{ padding: '16px 18px', borderBottom: `1px solid ${C.line2}` }}>
            <div style={{ fontSize: 19, fontWeight: 700 }}>{pick.student_name}</div>
            <div style={{ fontSize: 12.5, color: C.sub, marginTop: 3 }}>
              {pick.d.slice(5).replace('-', '월 ')}일 ({pick.weekday}) · {clock(pick.start_time)}–
              {clock(pick.end_time)} · {pick.staff_name}
            </div>
            <div style={{ fontSize: 12.5, color: C.sub }}>{pick.program_label}</div>
            {(() => {
              // 시간표 짜기에서 이 요일만 길이를 조정한 수업이면 한 줄 안내
              const pm = progMinOfSession(pick)
              const len = ttMin(pick.end_time) - ttMin(pick.start_time)
              if (!pm || !pick.from_template || pick.makeup_for || len === pm || isPartial(pick)) return null
              const dd = len - pm
              return (
                <div style={{ marginTop: 7, fontSize: 12.5, color: '#4B5057', background: '#F3F4F6', borderRadius: 7, padding: '6px 9px', lineHeight: 1.5 }}>
                  시간표에서 이 요일만 <b>{len}분</b>으로 조정한 수업이에요 ({dd > 0 ? `+${dd}분 — 다른 날 줄인 만큼 붙임` : `−${-dd}분 — 다른 날에 붙임`})
                </div>
              )
            })()}
          </div>
          <div style={{ padding: 18 }}>
            <div style={{ fontSize: 12, color: C.sub, marginBottom: 8 }}>
              출결 · 지금 <b style={{ color: C.ink }}>{isPartial(pick) ? `일부 수업 (${pick.done_min}분 함)` : pick.status === '진행' ? '수업함' : pick.status}</b>
            </div>
            {(isPartial(pick) || isMoveMakeup(pick)) && reasonOf(pick) && (
              <div style={{ fontSize: 12.5, color: C.sub, margin: '-4px 0 8px' }}>
                이유: <b style={{ color: C.ink }}>{reasonOf(pick)}</b>
              </div>
            )}
            {(() => {
              const cur = pick.status
              // 선생님: 결강 / 되돌리기만. 원장님: 결강 · 취소 / 되돌리기
              if (cur === '보강')
                return (
                  <div>
                    <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6 }}>
                      {isMoveMakeup(pick)
                        ? '이 날만 시간을 옮긴 수업입니다. 원래 시간으로 되돌리려면 이 수업을 지운 뒤, 원래 칸(회색)을 눌러 되돌리기를 누르세요.'
                        : '보강 수업입니다.'}
                      {!isAdmin && ' 바꾸려면 원장님께 말씀해주세요.'}
                    </div>
                    {isAdmin && (
                      <Btn
                        disabled={busy}
                        onClick={() => doRemoveSession(pick)}
                        style={{ width: '100%', padding: '11px 0', fontSize: 14, marginTop: 10, color: C.danger }}
                      >
                        이 수업 지우기
                      </Btn>
                    )}
                  </div>
                )
              if (!isAdmin && cur === '취소')
                return (
                  <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6 }}>
                    원장님이 취소한 수업이라 바꿀 수 없어요.
                  </div>
                )
              const locked = !!pick.billing_locked
              // 영수증 발행 뒤 '다음 달 차감'으로 취소한 수업
              if (locked && cur === '취소')
                return isAdmin ? (
                  <div>
                    <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6, marginBottom: 8 }}>
                      영수증 발행 뒤 취소한 수업입니다. 수강료는 다음 영수증에서 차감돼요.
                    </div>
                    <Btn disabled={busy} onClick={() => doUndoCarry(pick)} style={{ width: '100%', padding: '11px 0', fontSize: 14 }}>
                      취소 되돌리기
                    </Btn>
                  </div>
                ) : (
                  <div style={{ fontSize: 12.5, color: C.sub, lineHeight: 1.6 }}>원장님이 취소한 수업이라 바꿀 수 없어요.</div>
                )
              const btns = []
              const pt = isPartial(pick)
              if (cur !== '진행') btns.push(['진행', pt ? '되돌리기 (다 수업함)' : '되돌리기'])
              // 보강이 잡힌 일부 수업은 '전부 결강'으로 못 바꿈 (서버도 막음)
              const ptBooked = pt && (Number(pick.made_min) || 0) > (Number(pick.done_min) || 0)
              if (cur !== '결강' || (pt && !ptBooked)) btns.push(['결강', pt ? '결강 (전부 못 함)' : '결강'])
              // 일부 수업: 원장님만, 보강이 아직 안 잡힌 수업만 (보강이 있으면 서버도 막음)
              const canPartial =
                isAdmin && (cur === '진행' || cur === '결강') && !((Number(pick.made_min) || 0) > (Number(pick.done_min) || 0))
              // 일부 수업한 날은 '다음 달 차감'으로 취소하지 않음 (서버도 막음) — 남은 시간은 보강으로
              const noCarry = locked && pt
              if (isAdmin && cur !== '취소' && !noCarry) btns.push(locked ? ['carry', '취소 (다음 달 차감)'] : ['취소', '취소'])
              return (
                <div>
                <div style={{ display: 'flex', gap: 6 }}>
                  {btns.map(([st, label]) => (
                    <Btn
                      key={st}
                      variant={st === '진행' ? 'default' : st === '결강' ? 'danger' : 'default'}
                      disabled={busy}
                      onClick={() => (st === 'carry' ? doCancelCarry(pick) : doMark(pick.id, st))}
                      style={{ flex: 1, padding: '11px 0', fontSize: st === 'carry' ? 13 : 14 }}
                    >
                      {label}
                    </Btn>
                  ))}
                </div>
                {isAdmin && noCarry && (
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 8, lineHeight: 1.6 }}>
                    일부 수업({pick.done_min}분)한 날이라 다음 달 차감으로 취소할 수 없습니다. 남은 시간은 보강으로 잡아 주세요.
                  </div>
                )}
                {canPartial && <PartialBox key={pick.id + (pick.done_min || '')} s={pick} busy={busy} onSave={(m, why) => doPartial(pick, m, null, why)} />}
                {/* 이 날만 시간 바꾸기: 원장님만, 보강이 아직 안 잡힌 수업(진행 · 결강)만 — 일부 수업한 날은 제외 */}
                {isAdmin && (cur === '진행' || cur === '결강') && !pt && !((Number(pick.made_min) || 0) > 0) && (
                  <MoveTimeBox key={'mv' + pick.id} s={pick} busy={busy} onSave={(st, m, en, ss, why) => doMoveTime(pick, st, m, en, ss, why)} />
                )}
                {/* 영수증이 이미 발행된 달이면 청구 넣기/빼기 · 지우기를 막습니다 (발행한 금액이 바뀌지 않게) */}
                {isAdmin && pick.from_template === false && locked && (
                  <div style={{ fontSize: 12, color: C.sub, marginTop: 10, lineHeight: 1.6 }}>
                    영수증이 발행된 수업이라 청구 넣기/빼기 · 지우기는 영수증 잠금을 푼 뒤에 할 수 있습니다.
                  </div>
                )}
                {isAdmin && pick.from_template === false && !locked && (
                  <>
                    {/* ★ [4차 결정 라] [청구에서 빼기] 버튼 없앰(추가한 수업은 언제나 청구). 예전에 '청구 안 함'으로 저장된 수업만 [청구에 넣기]가 보임 — 데이터·계산은 그대로 */}
                    {!!pick.no_charge && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 12.5, color: C.sub }}>
                      <span>수강료</span>
                      <Btn
                        disabled={busy}
                        onClick={() => doSessionCharge(pick, !!pick.no_charge)}
                        style={{ padding: '5px 11px', fontSize: 12 }}
                      >
                        {pick.no_charge ? '청구 안 함 → 청구에 넣기' : '청구함 → 청구에서 빼기'}
                      </Btn>
                    </div>
                    )}
                    <Btn
                      disabled={busy}
                      onClick={() => doRemoveSession(pick)}
                      style={{ width: '100%', padding: '9px 0', fontSize: 12.5, marginTop: 8, color: C.danger }}
                    >
                      이 수업 지우기 (직접 추가한 수업)
                    </Btn>
                  </>
                )}
                </div>
              )
            })()}
            {pick.status === '결강' && (
              <div style={{ marginTop: 14, padding: 12, background: C.pkl, borderRadius: 9, fontSize: 12.5, lineHeight: 1.6 }}>
                {pick.needs_makeup ? (
                  <>
                    아직 보강이 잡히지 않았습니다.
                    {isAdmin && (
                      <Btn
                        variant="primary"
                        disabled={busy}
                        onClick={() => {
                          // 보강 목록 줄(나눠 보강한 시간 made_min 포함)로 엽니다 — 남은 시간이 맞게 나오도록
                          setMakeupFor(unmadeUp.find((u) => String(u.id) === String(pick.id)) || pick)
                          setPick(null)
                        }}
                        style={{ width: '100%', marginTop: 9, padding: '10px 0' }}
                      >
                        보강 날짜 잡기
                      </Btn>
                    )}
                  </>
                ) : (
                  '보강이 연결되어 있습니다.'
                )}
              </div>
            )}
            <Btn onClick={() => setPick(null)} style={{ width: '100%', marginTop: 14, padding: '11px 0' }}>
              닫기
            </Btn>
          </div>
        </Modal>
      )}

      {ttPrint && isAdmin && (
        <TimetablePrint
          ym={ym}
          staff={staff}
          sessions={monthSessions}
          outside={outside}
          consults={consultOut}
          ownerName={staff.find((x) => x.role === 'admin')?.name}
          loadHolidays={loadHolidays}
          toneOf={toneOf}
          colorOf={colorOf}
          onlyTeacher={filter}
          unmade={unmadeUp}
          say={say}
          onClose={() => setTtPrint(false)}
        />
      )}

      {editStudent && isAdmin && (
        <StudentModal
          student={editStudent === 'new' || editStudent?.__new ? null : editStudent}
          defaultMain={editStudent?.__new ? editStudent.main_staff_id : null}
          staff={staff}
          busy={busy}
          onClose={() => setEditStudent(null)}
          onRemove={async (id) => {
            if (!okToDropPlan()) return
            setEditStudent(null)
            setBusy(true)
            try {
              const msg = await removeStudent(id)
              say(msg || '삭제했습니다')
              setPlanReload((n) => n + 1) // 퇴소로 처리된 경우에도 시간표 짜기 화면에 예전 줄이 남지 않게
              await reloadAll()
            } catch (e) {
              fail(e)
            }
            setBusy(false)
          }}
          onCancelPending={async (id) => {
            if (!okToDropPlan()) return
            setEditStudent(null)
            setBusy(true)
            try {
              const msg = await setStudentStatus(id, '재원', null)
              say(msg || '예정을 취소했습니다')
              setPlanReload((n) => n + 1)
              await reloadAll()
            } catch (e) {
              fail(e)
            }
            setBusy(false)
          }}
          onSave={async (v, leaveFrom) => {
            const id = editStudent === 'new' || editStudent?.__new ? null : editStudent.id
            if (id && leaveFrom && !okToDropPlan()) return
            setEditStudent(null)
            setBusy(true)
            try {
              if (id && leaveFrom) {
                // 퇴소·휴원: 그날부터의 시간표·회차만 정리 (그 전 기록은 그대로)
                const { status, ...rest } = v
                await saveStudent(id, rest)
                let msg
                try {
                  msg = await setStudentStatus(id, status, leaveFrom)
                } catch (err) {
                  const m = String(err?.message || err)
                  if (/set_student_status|function|찾을 수 없|not exist|schema cache/i.test(m)) {
                    throw new Error(
                      '원장님께 알려 주세요 — 퇴소·휴원 처리 기능이 DB에 아직 없습니다.\n' + // ★ [4차 시간표 33·36] 글만 바꿈
                        'Supabase SQL Editor에서 schema_v2.sql을 먼저 실행한 뒤 다시 해 주세요.\n' +
                        '(아동 이름·담당 등 나머지 수정은 저장됐습니다)'
                    )
                  }
                  throw err
                }
                say(msg || '바꿨습니다')
                setPlanReload((n) => n + 1)
              } else {
                await saveStudent(id, v)
                say(id ? '수정했습니다' : '등록했습니다')
              }
              await reloadAll()
            } catch (e) {
              fail(e)
            }
            setBusy(false)
          }}
        />
      )}

      {receiptFor && (
        <ReceiptModal
          ym={ym}
          // 잠금을 풀거나 다시 발행하면 지금 수업 기록으로 다시 보여 줌 (열 때 받은 옛 줄 · 금액이 남지 않게)
          student={billKids.find((k) => k.id === receiptFor.id) || receiptFor}
          receipt={receipts.find((r) => r.student_id === receiptFor.id)}
          extra={receiptExtras.find((x) => x.student_id === receiptFor.id)}
          extrasErr={extrasErr}
          busy={busy}
          onClose={() => setReceiptFor(null)}
          onSaveAdjust={async (sid, amount, reason) => {
            setBusy(true)
            try {
              await saveAdjust(ym, sid, Number(amount) || 0, String(reason || '').trim() || null)
            } catch (e) {
              fail(e)
              setBusy(false)
              return false
            }
            await reloadMonth().catch(() => {})
            setBusy(false)
            return true
          }}
          onIssue={async (sid, amount, reason) => {
            setBusy(true)
            try {
              // 감액을 먼저 저장하고 발행합니다 (0원·빈 사유도 저장 — 지운 감액이 남지 않게).
              //   발행하면 그 순간 감액을 넣어 선입금 사용액을 계산하고 잠그므로, 발행 뒤에는 저장하지 않습니다
              //   (감액 저장에 실패하면 발행하지 않음)
              const adj = Number(amount) || 0
              const why = String(reason || '').trim() || null
              await saveAdjust(ym, sid, adj, why)
              await issueReceipt(ym, sid)
            } catch (e) {
              fail(e)
              setBusy(false)
              return
            }
            // 발행은 끝났으니 창을 닫습니다 (새로고침만 실패해도 '실패'로 보여 다시 발행하지 않게)
            say('발행했습니다')
            setReceiptFor(null)
            await reloadMonth().catch(() => say('처리됐습니다. 화면이 안 바뀌었으면 새로고침해 주세요', 'err'))
            setBusy(false)
          }}
          onUnlock={async (sid) => {
            setBusy(true)
            try {
              await unlockReceipt(ym, sid)
              say('잠금을 해제했습니다')
              await reloadMonth()
            } catch (e) {
              fail(e)
            }
            setBusy(false)
          }}
        />
      )}

      {printAll && (
        <PrintAll ym={ym} students={printAll} receipts={receipts} extras={receiptExtras} extrasErr={extrasErr} say={say} onClose={() => setPrintAll(null)} />
      )}

      <ChoiceHost />
      <Toast msg={toast?.msg} tone={toast?.tone} />
    </div>
  )
}

/* ---------------- 설정 누락 안내 ---------------- */
function SetupNeeded() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: C.bg }}>
      <Card style={{ padding: 26, maxWidth: 400 }}>
        <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 10 }}>설정이 하나 빠졌습니다</div>
        <div style={{ fontSize: 13.5, color: C.sub, lineHeight: 1.75 }}>
          Supabase 연결 키가 등록되지 않았습니다. GitHub 저장소에서 아래를 추가한 뒤 다시 배포해 주세요.
          <div style={{ marginTop: 12, padding: 12, background: '#F7F8F9', borderRadius: 8, fontSize: 12.5, color: C.ink, lineHeight: 1.8 }}>
            Settings › Secrets and variables › Actions › New repository secret
            <div style={{ marginTop: 6, fontWeight: 700 }}>이름: VITE_SUPABASE_ANON_KEY</div>
            <div style={{ fontWeight: 700 }}>값: Supabase anon public key</div>
          </div>
        </div>
      </Card>
    </div>
  )
}

/* ---------------- 로그인 ---------------- */
function Login({ say }) {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false) // 엔터를 여러 번 눌러도 한 번만 보내도록

  const go = async () => {
    if (sending.current || !email || !pw) return
    sending.current = true
    setBusy(true)
    try {
      await signIn(email.trim(), pw)
    } catch (e) {
      say(koError(e?.message || e), 'err')
    }
    sending.current = false
    setBusy(false)
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: C.bg }}>
      <Card style={{ padding: 28, width: '100%', maxWidth: 340 }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: C.pkd, textAlign: 'center' }}>검단ABA</div>
        <div style={{ fontSize: 13, color: C.sub, textAlign: 'center', marginTop: 4, marginBottom: 22 }}>
          수업 시간표
        </div>
        {/* 크롬이 저장된 (관리자) 계정을 자동으로 채우지 않도록 — 통합본과 같은 방식.
            맨 앞의 숨은 칸은 크롬의 자동 채우기를 받아내는 가짜 칸입니다. */}
        <input type="text" name="username" tabIndex={-1} aria-hidden="true" autoComplete="username" readOnly
          style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} />
        <input type="password" name="password" tabIndex={-1} aria-hidden="true" autoComplete="current-password" readOnly
          style={{ position: 'absolute', left: -9999, width: 1, height: 1, opacity: 0 }} />
        <input
          placeholder="이메일"
          type="email"
          name="sched-login-id"
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={{ width: '100%', fontSize: 14, padding: '11px 12px', border: '1px solid #DEE0E3', borderRadius: 8, marginBottom: 8 }}
        />
        <input
          placeholder="비밀번호"
          type="password"
          name="sched-login-pw"
          autoComplete="new-password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          style={{ width: '100%', fontSize: 14, padding: '11px 12px', border: '1px solid #DEE0E3', borderRadius: 8, marginBottom: 14 }}
        />
        <Btn variant="primary" disabled={busy || !email || !pw} onClick={go} style={{ width: '100%', padding: '12px 0', fontSize: 15 }}>
          {busy ? '로그인 중…' : '로그인'}
        </Btn>
        {handoffNote && (
          <div style={{ fontSize: 11, color: C.mut, marginTop: 12, lineHeight: 1.5, textAlign: 'center', wordBreak: 'keep-all' }}>
            {handoffNote}
          </div>
        )}
      </Card>
    </div>
  )
}

domainGuard()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
