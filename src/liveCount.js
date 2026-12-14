// Today's count, shared by every device through the Google Sheet.
//
// Each request sends this device's unsaved entries (often none) and gets back
// today's total for everyone. Only one request runs at a time, so an older
// answer can never overwrite a newer one.
import { useSyncExternalStore } from 'react'
import { SHEET_URL } from './config.js'

const REFRESH_MS = 5_000
const REQUEST_TIMEOUT_MS = 20_000
const MAX_ENTRIES_PER_REQUEST = 200
const DAY_MS = 24 * 60 * 60 * 1000
const STORAGE_KEY = 'people-counter-v2'

// total: today's total in the sheet, or null until it is first loaded
// dayStart: when the day that `total` belongs to began
// pending: entries from this device that the sheet has not confirmed yet
let state = { total: null, dayStart: 0, pending: [], failed: false, ...load() }
let syncing = false
let timer
const listeners = new Set()

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (Array.isArray(saved?.pending)) {
      return {
        total: saved.total ?? null,
        dayStart: saved.dayStart ?? 0,
        pending: saved.pending,
      }
    }
  } catch {
    // Storage is unavailable or unreadable: the sheet still has the count.
  }
  return {}
}

function update(changes) {
  state = { ...state, ...changes }
  try {
    const { total, dayStart, pending } = state
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ total, dayStart, pending }))
  } catch {
    // Still works, but unsaved entries won't survive closing the app.
  }
  listeners.forEach((listener) => listener())
}

async function send(entries) {
  // A plain string body keeps this a "simple" request. Apps Script can't answer
  // the CORS preflight that a JSON content type would trigger.
  const response = await fetch(SHEET_URL, {
    method: 'POST',
    body: JSON.stringify({ entries }),
    keepalive: true,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  // Apps Script reports its own crashes as an HTML page, which fails here too.
  const result = await response.json()
  if (!result.ok) throw new Error(result.error)
  if (!Number.isFinite(result.total)) {
    throw new Error('The Apps Script is an older version. Deploy the new Code.gs.')
  }
  return result
}

async function sync() {
  if (syncing) return
  syncing = true
  clearTimeout(timer)

  const batch = state.pending.slice(0, MAX_ENTRIES_PER_REQUEST)
  try {
    const { total, dayStart } = await send(batch)
    const savedIds = new Set(batch.map((entry) => entry.id))
    update({
      total,
      dayStart,
      pending: state.pending.filter((entry) => !savedIds.has(entry.id)),
      failed: false,
    })
  } catch (error) {
    console.warn('Could not reach Google Sheets, will retry.', error)
    update({ failed: true })
  }

  syncing = false
  const hasMore = state.pending.length > 0
  // Nothing to refresh while the app is in the background.
  if (document.hidden && !hasMore) return
  timer = setTimeout(sync, hasMore && !state.failed ? 0 : REFRESH_MS)
}

// crypto.randomUUID is missing on http:// addresses, such as a phone opening
// the dev server over Wi-Fi.
function createId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function addPeople(added) {
  const entry = { id: createId(), time: Date.now(), added }
  update({ pending: [...state.pending, entry] })
  sync()
}

// What to show now: the shared total plus this device's unsaved entries.
// If the saved total is from an earlier day, today starts from 0.
function getCount({ total, dayStart, pending }) {
  if (total === null) return null
  const daysPassed = Math.max(0, Math.floor((Date.now() - dayStart) / DAY_MS))
  const todayStart = dayStart + daysPassed * DAY_MS
  return pending
    .filter((entry) => entry.time >= todayStart)
    .reduce((sum, entry) => sum + entry.added, daysPassed === 0 ? total : 0)
}

function getStatus({ total, pending, failed }) {
  if (failed) return 'failed'
  if (total === null) return 'loading'
  return pending.length > 0 ? 'saving' : 'live'
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useLiveCount() {
  const current = useSyncExternalStore(subscribe, () => state)
  return {
    count: getCount(current),
    status: getStatus(current),
    waiting: current.pending.length,
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    sync()
  } else if (state.pending.length > 0) {
    // The phone may freeze the app now, so don't wait for a turn. The sheet
    // ignores entries it already has, so sending them twice is safe.
    send(state.pending.slice(0, MAX_ENTRIES_PER_REQUEST)).catch(() => {})
  }
})
window.addEventListener('online', sync)
sync()
