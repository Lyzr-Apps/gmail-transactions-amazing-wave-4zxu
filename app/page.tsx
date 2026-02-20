'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import { listSchedules, getScheduleLogs, pauseSchedule, resumeSchedule, cronToHuman, useScheduler, triggerScheduleNow } from '@/lib/scheduler'
import type { Schedule, ExecutionLog } from '@/lib/scheduler'
import { FiMail, FiDollarSign, FiClock, FiSearch, FiSettings, FiX, FiPlay, FiPause, FiActivity, FiChevronDown, FiChevronUp, FiExternalLink, FiCheckCircle, FiAlertCircle, FiRefreshCw, FiCalendar, FiTag, FiCreditCard, FiArrowUp, FiArrowDown } from 'react-icons/fi'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MANAGER_AGENT_ID = '6998cd84dfb56bc22e407ef8'
const SCHEDULE_ID = '6998cd89399dfadeac37d5c1'

const STORAGE_KEY_TRANSACTIONS = 'transacttrack_transactions'
const STORAGE_KEY_METRICS = 'transacttrack_metrics'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Transaction {
  paid_to: string
  amount: string
  date: string
  category: string
  payment_method: string
  source_email_subject: string
}

interface ScanResult {
  scan_status: string
  emails_scanned: number
  transactions_found: number
  transactions: Transaction[]
  monthly_sheet: string
  last_scan_time: string
  summary: string
}

interface StoredMetrics {
  emailsScanned: number
  transactionsFound: number
  lastScanTime: string
}

interface Notification {
  id: string
  type: 'success' | 'error' | 'info'
  message: string
}

type SortField = 'date' | 'paid_to' | 'amount' | 'category' | 'payment_method'
type SortDirection = 'asc' | 'desc'

// ---------------------------------------------------------------------------
// Sample Data
// ---------------------------------------------------------------------------

const SAMPLE_TRANSACTIONS: Transaction[] = [
  { paid_to: 'Amazon.com', amount: '$29.99', date: '2026-02-20', category: 'Shopping', payment_method: 'Credit Card (Visa ending 4242)', source_email_subject: 'Your Amazon.com order has shipped' },
  { paid_to: 'Netflix', amount: '$15.49', date: '2026-02-19', category: 'Subscriptions', payment_method: 'Credit Card (Visa ending 4242)', source_email_subject: 'Payment Receipt - Netflix' },
  { paid_to: 'Uber', amount: '$34.50', date: '2026-02-18', category: 'Transportation', payment_method: 'Credit Card (Mastercard ending 8888)', source_email_subject: 'Uber Receipt for your trip' },
  { paid_to: 'Spotify', amount: '$9.99', date: '2026-02-17', category: 'Subscriptions', payment_method: 'PayPal', source_email_subject: 'Your Spotify Premium receipt' },
  { paid_to: 'Con Edison', amount: '$127.43', date: '2026-02-15', category: 'Utilities', payment_method: 'Bank Account (checking ending 5555)', source_email_subject: 'Electric Bill - February 2026' },
]

const SAMPLE_METRICS: StoredMetrics = {
  emailsScanned: 47,
  transactionsFound: 5,
  lastScanTime: '2026-02-20T09:00:00-05:00',
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getCategoryColor(category: string): string {
  const lower = (category ?? '').toLowerCase()
  if (lower.includes('shopping')) return 'bg-emerald-100 text-emerald-800 border-emerald-200'
  if (lower.includes('subscription')) return 'bg-purple-100 text-purple-800 border-purple-200'
  if (lower.includes('transport')) return 'bg-blue-100 text-blue-800 border-blue-200'
  if (lower.includes('food') || lower.includes('dining')) return 'bg-amber-100 text-amber-800 border-amber-200'
  if (lower.includes('utilit')) return 'bg-orange-100 text-orange-800 border-orange-200'
  if (lower.includes('health')) return 'bg-red-100 text-red-800 border-red-200'
  if (lower.includes('entertainment')) return 'bg-pink-100 text-pink-800 border-pink-200'
  if (lower.includes('travel')) return 'bg-cyan-100 text-cyan-800 border-cyan-200'
  if (lower.includes('finance')) return 'bg-indigo-100 text-indigo-800 border-indigo-200'
  return 'bg-gray-100 text-gray-800 border-gray-200'
}

function formatTimestamp(ts: string): string {
  if (!ts) return '--'
  try {
    const d = new Date(ts)
    if (isNaN(d.getTime())) return ts
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    })
  } catch {
    return ts
  }
}

function formatShortDate(ts: string): string {
  if (!ts) return '--'
  try {
    const d = new Date(ts)
    if (isNaN(d.getTime())) return ts
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  } catch {
    return ts
  }
}

function parseAgentData(data: unknown): ScanResult | null {
  let parsed: unknown = data
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      return null
    }
  }
  if (!parsed || typeof parsed !== 'object') return null
  return parsed as ScanResult
}

function loadFromStorage<T>(key: string): T | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

function saveToStorage<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore quota errors
  }
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### ')) return <h4 key={i} className="font-semibold text-sm mt-3 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## ')) return <h3 key={i} className="font-semibold text-base mt-3 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# ')) return <h2 key={i} className="font-bold text-lg mt-4 mb-2">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* ')) return <li key={i} className="ml-4 list-disc text-sm">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line)) return <li key={i} className="ml-4 list-decimal text-sm">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm">{formatInline(line)}</p>
      })}
    </div>
  )
}

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? <strong key={i} className="font-semibold">{part}</strong> : part
  )
}

// ---------------------------------------------------------------------------
// ErrorBoundary
// ---------------------------------------------------------------------------

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button onClick={() => this.setState({ hasError: false, error: '' })} className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm">Try again</button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function GlassCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={`backdrop-blur-[16px] bg-white/75 border border-white/[0.18] rounded-[0.875rem] shadow-md ${className}`}>
      {children}
    </div>
  )
}

function MetricCard({ icon, label, value, subtitle }: { icon: React.ReactNode; label: string; value: string | number; subtitle?: string }) {
  return (
    <GlassCard className="p-6">
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <p className="text-sm font-medium text-muted-foreground tracking-tight">{label}</p>
          <p className="text-3xl font-semibold tracking-tight mt-1 text-foreground">{value}</p>
          {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
        </div>
        <div className="flex items-center justify-center w-10 h-10 rounded-[0.875rem] bg-primary/10 text-primary">
          {icon}
        </div>
      </div>
    </GlassCard>
  )
}

function CategoryBadge({ category }: { category: string }) {
  const colors = getCategoryColor(category)
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium border ${colors}`}>
      <FiTag className="w-3 h-3" />
      {category ?? 'Other'}
    </span>
  )
}

function NotificationBar({ notification, onDismiss }: { notification: Notification; onDismiss: () => void }) {
  const bgMap = {
    success: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    error: 'bg-red-50 border-red-200 text-red-800',
    info: 'bg-blue-50 border-blue-200 text-blue-800',
  }
  const iconMap = {
    success: <FiCheckCircle className="w-4 h-4 text-emerald-600 flex-shrink-0" />,
    error: <FiAlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />,
    info: <FiActivity className="w-4 h-4 text-blue-600 flex-shrink-0" />,
  }
  return (
    <div className={`flex items-center gap-3 px-4 py-3 rounded-[0.875rem] border ${bgMap[notification.type]}`}>
      {iconMap[notification.type]}
      <span className="text-sm flex-1">{notification.message}</span>
      <button onClick={onDismiss} className="p-1 hover:opacity-70 transition-opacity flex-shrink-0" aria-label="Dismiss">
        <FiX className="w-4 h-4" />
      </button>
    </div>
  )
}

function ScheduleSection({
  schedules,
  logs,
  logsLoading,
  schedulerLoading,
  schedulerError,
  onToggle,
  onTrigger,
  onRefreshLogs,
}: {
  schedules: Schedule[]
  logs: ExecutionLog[]
  logsLoading: boolean
  schedulerLoading: boolean
  schedulerError: string | null
  onToggle: (s: Schedule) => void
  onTrigger: (id: string) => void
  onRefreshLogs: () => void
}) {
  const schedule = Array.isArray(schedules) ? schedules.find(s => s?.id === SCHEDULE_ID) : undefined

  return (
    <GlassCard className="p-6">
      <div className="flex items-center justify-between mb-5">
        <h2 className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
          <FiCalendar className="w-5 h-5 text-primary" />
          Schedule Management
        </h2>
        <button onClick={onRefreshLogs} disabled={logsLoading} className="p-2 rounded-lg hover:bg-secondary transition-colors disabled:opacity-50" aria-label="Refresh logs">
          <FiRefreshCw className={`w-4 h-4 text-muted-foreground ${logsLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {schedulerError && (
        <div className="mb-4 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
          <FiAlertCircle className="w-4 h-4 flex-shrink-0" />
          {schedulerError}
        </div>
      )}

      {schedule ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3 rounded-lg bg-secondary/50">
              <p className="text-xs text-muted-foreground mb-1">Status</p>
              <div className="flex items-center gap-2">
                <span className={`w-2.5 h-2.5 rounded-full ${schedule.is_active ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                <span className="text-sm font-medium">{schedule.is_active ? 'Active' : 'Paused'}</span>
              </div>
            </div>
            <div className="p-3 rounded-lg bg-secondary/50">
              <p className="text-xs text-muted-foreground mb-1">Schedule</p>
              <p className="text-sm font-medium">{schedule?.cron_expression ? cronToHuman(schedule.cron_expression) : '--'}</p>
            </div>
            <div className="p-3 rounded-lg bg-secondary/50">
              <p className="text-xs text-muted-foreground mb-1">Timezone</p>
              <p className="text-sm font-medium">{schedule?.timezone ?? 'America/New_York'}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => onToggle(schedule)}
              disabled={schedulerLoading}
              className={`flex items-center gap-2 px-4 py-2 rounded-[0.875rem] text-sm font-medium transition-colors disabled:opacity-50 ${schedule.is_active ? 'bg-amber-100 text-amber-800 hover:bg-amber-200' : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'}`}
            >
              {schedule.is_active ? <><FiPause className="w-4 h-4" /> Pause Schedule</> : <><FiPlay className="w-4 h-4" /> Resume Schedule</>}
            </button>
            <button
              onClick={() => onTrigger(schedule.id)}
              disabled={schedulerLoading}
              className="flex items-center gap-2 px-4 py-2 rounded-[0.875rem] text-sm font-medium bg-primary text-primary-foreground hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              <FiPlay className="w-4 h-4" /> Run Now
            </button>
          </div>

          <div>
            <h3 className="text-sm font-medium text-foreground mb-3">Recent Executions</h3>
            {logsLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                <FiRefreshCw className="w-4 h-4 animate-spin" /> Loading logs...
              </div>
            ) : (Array.isArray(logs) && logs.length > 0) ? (
              <div className="space-y-2">
                {logs.slice(0, 5).map((log) => (
                  <div key={log?.id ?? Math.random().toString()} className="flex items-center justify-between p-3 rounded-lg bg-secondary/30 text-sm">
                    <div className="flex items-center gap-2">
                      {log?.success ? <FiCheckCircle className="w-4 h-4 text-emerald-600" /> : <FiAlertCircle className="w-4 h-4 text-red-500" />}
                      <span className="font-medium">{log?.success ? 'Success' : 'Failed'}</span>
                    </div>
                    <span className="text-muted-foreground text-xs">{formatTimestamp(log?.executed_at ?? '')}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground py-4">No execution logs yet.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="text-sm text-muted-foreground py-4">
          {schedulerLoading ? (
            <span className="flex items-center gap-2"><FiRefreshCw className="w-4 h-4 animate-spin" /> Loading schedule...</span>
          ) : 'No schedule found.'}
        </div>
      )}
    </GlassCard>
  )
}

function SettingsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [sheetUrl, setSheetUrl] = useState('')
  const [frequency, setFrequency] = useState('daily')
  const [categoryRules, setCategoryRules] = useState([
    { keyword: 'Amazon', category: 'Shopping' },
    { keyword: 'Netflix', category: 'Subscriptions' },
    { keyword: 'Uber', category: 'Transportation' },
    { keyword: 'Spotify', category: 'Subscriptions' },
    { keyword: 'Con Edison', category: 'Utilities' },
  ])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-background border-l border-border shadow-2xl overflow-y-auto">
        <div className="p-6">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold tracking-tight">Settings</h2>
            <button onClick={onClose} className="p-2 rounded-lg hover:bg-secondary transition-colors" aria-label="Close settings">
              <FiX className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-6">
            {/* Connected Accounts */}
            <div>
              <h3 className="text-sm font-medium text-foreground mb-3">Connected Accounts</h3>
              <div className="flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-sm">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  Gmail (Primary)
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-2">Agents handle OAuth automatically. No manual sign-in required.</p>
            </div>

            {/* Google Sheet Config */}
            <div>
              <h3 className="text-sm font-medium text-foreground mb-3">Google Sheet</h3>
              <div className="space-y-2">
                <label className="text-xs text-muted-foreground">Sheet URL or ID</label>
                <input
                  type="text"
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="w-full px-3 py-2 rounded-[0.875rem] border border-border bg-background text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </div>
            </div>

            {/* Scan Frequency */}
            <div>
              <h3 className="text-sm font-medium text-foreground mb-3">Scan Frequency</h3>
              <div className="relative">
                <select
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value)}
                  className="w-full px-3 py-2 rounded-[0.875rem] border border-border bg-background text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-ring cursor-pointer"
                >
                  <option value="manual">Manual</option>
                  <option value="daily">Daily (9:00 AM)</option>
                  <option value="twice">Twice Daily (9 AM, 5 PM)</option>
                </select>
                <FiChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
              </div>
            </div>

            {/* Category Mapping */}
            <div>
              <h3 className="text-sm font-medium text-foreground mb-3">Category Mapping</h3>
              <div className="space-y-2">
                {categoryRules.map((rule, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={rule.keyword}
                      onChange={(e) => {
                        setCategoryRules(prev => prev.map((r, i) => i === idx ? { ...r, keyword: e.target.value } : r))
                      }}
                      className="flex-1 px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <span className="text-xs text-muted-foreground flex-shrink-0">-&gt;</span>
                    <input
                      type="text"
                      value={rule.category}
                      onChange={(e) => {
                        setCategoryRules(prev => prev.map((r, i) => i === idx ? { ...r, category: e.target.value } : r))
                      }}
                      className="flex-1 px-3 py-1.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                    />
                    <button
                      onClick={() => setCategoryRules(prev => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-muted-foreground hover:text-destructive transition-colors"
                      aria-label="Remove rule"
                    >
                      <FiX className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => setCategoryRules(prev => [...prev, { keyword: '', category: '' }])}
                  className="text-sm text-primary font-medium hover:underline"
                >
                  + Add Rule
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function AgentInfoSection({ activeAgentId }: { activeAgentId: string | null }) {
  const agents = [
    { id: MANAGER_AGENT_ID, name: 'Transaction Manager', role: 'Coordinates scanning and logging workflow' },
    { id: '6998cd5fdfb56bc22e407ef4', name: 'Email Scanner', role: 'Scans Gmail for transaction emails' },
    { id: '6998cd72344803d1bba89567', name: 'Transaction Logger', role: 'Extracts and logs transactions to Google Sheets' },
  ]

  return (
    <GlassCard className="p-6">
      <h2 className="text-lg font-semibold tracking-tight text-foreground mb-4 flex items-center gap-2">
        <FiActivity className="w-5 h-5 text-primary" />
        Agent Status
      </h2>
      <div className="space-y-3">
        {agents.map((agent) => (
          <div key={agent.id} className="flex items-center gap-3 p-3 rounded-lg bg-secondary/30">
            <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${activeAgentId === agent.id ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{agent.name}</p>
              <p className="text-xs text-muted-foreground truncate">{agent.role}</p>
            </div>
            {activeAgentId === agent.id && (
              <span className="text-xs text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full font-medium flex-shrink-0">Active</span>
            )}
          </div>
        ))}
      </div>
    </GlassCard>
  )
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function Page() {
  // Scan state
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [metrics, setMetrics] = useState<StoredMetrics>({ emailsScanned: 0, transactionsFound: 0, lastScanTime: '' })
  const [scanning, setScanning] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const [scanSummary, setScanSummary] = useState('')

  // Notification
  const [notification, setNotification] = useState<Notification | null>(null)
  const notificationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Sample data toggle
  const [showSample, setShowSample] = useState(false)

  // Settings panel
  const [settingsOpen, setSettingsOpen] = useState(false)

  // Table sorting
  const [sortField, setSortField] = useState<SortField>('date')
  const [sortDir, setSortDir] = useState<SortDirection>('desc')

  // Schedule state
  const { schedules, loading: schedulerLoading, error: schedulerError, fetchSchedules, toggleSchedule, trigger } = useScheduler()
  const [scheduleLogs, setScheduleLogs] = useState<ExecutionLog[]>([])
  const [logsLoading, setLogsLoading] = useState(false)

  // ---------------------------------------------------------------------------
  // Load persisted data on mount
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const storedTx = loadFromStorage<Transaction[]>(STORAGE_KEY_TRANSACTIONS)
    if (Array.isArray(storedTx) && storedTx.length > 0) {
      setTransactions(storedTx)
    }
    const storedMetrics = loadFromStorage<StoredMetrics>(STORAGE_KEY_METRICS)
    if (storedMetrics) {
      setMetrics(storedMetrics)
    }
  }, [])

  // Load schedules on mount
  useEffect(() => {
    fetchSchedules()
    loadLogs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---------------------------------------------------------------------------
  // Show notification
  // ---------------------------------------------------------------------------
  const showNotification = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    if (notificationTimerRef.current) clearTimeout(notificationTimerRef.current)
    const id = Date.now().toString()
    setNotification({ id, type, message })
    notificationTimerRef.current = setTimeout(() => {
      setNotification(null)
    }, 5000)
  }, [])

  const dismissNotification = useCallback(() => {
    if (notificationTimerRef.current) clearTimeout(notificationTimerRef.current)
    setNotification(null)
  }, [])

  // ---------------------------------------------------------------------------
  // Load schedule logs
  // ---------------------------------------------------------------------------
  const loadLogs = useCallback(async () => {
    setLogsLoading(true)
    try {
      const result = await getScheduleLogs(SCHEDULE_ID, { limit: 5 })
      if (result.success && Array.isArray(result.executions)) {
        setScheduleLogs(result.executions)
      }
    } catch {
      // silently fail
    }
    setLogsLoading(false)
  }, [])

  // ---------------------------------------------------------------------------
  // Scan emails
  // ---------------------------------------------------------------------------
  const handleScan = useCallback(async () => {
    setScanning(true)
    setActiveAgentId(MANAGER_AGENT_ID)
    setScanSummary('')

    try {
      const result = await callAIAgent('Scan my emails for new transactions and log them', MANAGER_AGENT_ID)

      if (result.success) {
        const data = parseAgentData(result?.response?.result)
        if (data) {
          const newTx = Array.isArray(data.transactions) ? data.transactions : []
          const emailsScanned = typeof data.emails_scanned === 'number' ? data.emails_scanned : 0
          const txFound = typeof data.transactions_found === 'number' ? data.transactions_found : 0
          const lastScan = typeof data.last_scan_time === 'string' ? data.last_scan_time : new Date().toISOString()

          // Append new transactions (avoiding duplicates by checking paid_to + date + amount)
          setTransactions(prev => {
            const existing = new Set(prev.map(t => `${t.paid_to}_${t.date}_${t.amount}`))
            const unique = newTx.filter(t => !existing.has(`${t?.paid_to}_${t?.date}_${t?.amount}`))
            const merged = [...unique, ...prev]
            saveToStorage(STORAGE_KEY_TRANSACTIONS, merged)
            return merged
          })

          const newMetrics: StoredMetrics = {
            emailsScanned,
            transactionsFound: txFound,
            lastScanTime: lastScan,
          }
          setMetrics(newMetrics)
          saveToStorage(STORAGE_KEY_METRICS, newMetrics)

          setScanSummary(data.summary ?? '')
          showNotification('success', `Found ${txFound} transaction${txFound === 1 ? '' : 's'} from ${emailsScanned} emails`)
        } else {
          showNotification('info', 'Scan completed but no structured data returned.')
        }
      } else {
        showNotification('error', result?.error ?? 'Scan failed. Please try again.')
      }
    } catch (err) {
      showNotification('error', 'An unexpected error occurred while scanning.')
    }

    setScanning(false)
    setActiveAgentId(null)
  }, [showNotification])

  // ---------------------------------------------------------------------------
  // Toggle schedule
  // ---------------------------------------------------------------------------
  const handleToggleSchedule = useCallback(async (schedule: Schedule) => {
    if (schedule.is_active) {
      await pauseSchedule(schedule.id)
    } else {
      await resumeSchedule(schedule.id)
    }
    await fetchSchedules()
    showNotification('success', schedule.is_active ? 'Schedule paused' : 'Schedule resumed')
  }, [fetchSchedules, showNotification])

  // ---------------------------------------------------------------------------
  // Trigger now
  // ---------------------------------------------------------------------------
  const handleTriggerNow = useCallback(async (scheduleId: string) => {
    const result = await triggerScheduleNow(scheduleId)
    if (result.success) {
      showNotification('success', 'Schedule triggered. Results will appear shortly.')
    } else {
      showNotification('error', result?.error ?? 'Failed to trigger schedule.')
    }
    await fetchSchedules()
    await loadLogs()
  }, [fetchSchedules, loadLogs, showNotification])

  // ---------------------------------------------------------------------------
  // Sorting
  // ---------------------------------------------------------------------------
  const handleSort = useCallback((field: SortField) => {
    setSortDir(prev => (sortField === field ? (prev === 'asc' ? 'desc' : 'asc') : 'desc'))
    setSortField(field)
  }, [sortField])

  // ---------------------------------------------------------------------------
  // Determine displayed data
  // ---------------------------------------------------------------------------
  const displayTransactions = showSample ? SAMPLE_TRANSACTIONS : transactions
  const displayMetrics = showSample ? SAMPLE_METRICS : metrics

  const sortedTransactions = [...displayTransactions].sort((a, b) => {
    let va = ''
    let vb = ''
    switch (sortField) {
      case 'date': va = a?.date ?? ''; vb = b?.date ?? ''; break
      case 'paid_to': va = a?.paid_to ?? ''; vb = b?.paid_to ?? ''; break
      case 'amount': va = a?.amount ?? ''; vb = b?.amount ?? ''; break
      case 'category': va = a?.category ?? ''; vb = b?.category ?? ''; break
      case 'payment_method': va = a?.payment_method ?? ''; vb = b?.payment_method ?? ''; break
    }
    if (sortField === 'amount') {
      const numA = parseFloat(va.replace(/[^0-9.-]/g, '')) || 0
      const numB = parseFloat(vb.replace(/[^0-9.-]/g, '')) || 0
      return sortDir === 'asc' ? numA - numB : numB - numA
    }
    const cmp = va.localeCompare(vb)
    return sortDir === 'asc' ? cmp : -cmp
  })

  const limitedTransactions = sortedTransactions.slice(0, 10)

  // ---------------------------------------------------------------------------
  // Column header helper
  // ---------------------------------------------------------------------------
  function SortableHeader({ field, label }: { field: SortField; label: string }) {
    const isActive = sortField === field
    return (
      <button onClick={() => handleSort(field)} className="flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground transition-colors group text-left">
        {label}
        <span className="inline-flex flex-col">
          {isActive ? (
            sortDir === 'asc' ? <FiArrowUp className="w-3 h-3" /> : <FiArrowDown className="w-3 h-3" />
          ) : (
            <FiChevronDown className="w-3 h-3 opacity-0 group-hover:opacity-50 transition-opacity" />
          )}
        </span>
      </button>
    )
  }

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-gradient-to-br from-[hsl(160,40%,94%)] via-[hsl(180,35%,93%)] to-[hsl(140,40%,94%)] text-foreground font-sans">
        {/* Header */}
        <header className="sticky top-0 z-40 backdrop-blur-[16px] bg-white/60 border-b border-white/[0.18]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-9 h-9 rounded-[0.875rem] bg-primary text-primary-foreground">
                <FiActivity className="w-5 h-5" />
              </div>
              <h1 className="text-xl font-semibold tracking-tight">TransactTrack</h1>
            </div>

            <div className="flex items-center gap-3">
              {/* Sample Data Toggle */}
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <span className="text-sm text-muted-foreground">Sample Data</span>
                <div className="relative">
                  <input type="checkbox" checked={showSample} onChange={(e) => setShowSample(e.target.checked)} className="sr-only peer" />
                  <div className="w-9 h-5 bg-muted rounded-full peer-checked:bg-primary transition-colors" />
                  <div className="absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform peer-checked:translate-x-4" />
                </div>
              </label>

              <button onClick={() => setSettingsOpen(true)} className="p-2 rounded-lg hover:bg-white/40 transition-colors" aria-label="Settings">
                <FiSettings className="w-5 h-5 text-muted-foreground" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
          {/* Notification */}
          {notification && (
            <NotificationBar notification={notification} onDismiss={dismissNotification} />
          )}

          {/* Metric Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            <MetricCard
              icon={<FiMail className="w-5 h-5" />}
              label="Emails Scanned"
              value={displayMetrics.emailsScanned}
              subtitle="From last scan"
            />
            <MetricCard
              icon={<FiDollarSign className="w-5 h-5" />}
              label="Transactions Found"
              value={displayMetrics.transactionsFound}
              subtitle="Most recent scan"
            />
            <MetricCard
              icon={<FiClock className="w-5 h-5" />}
              label="Last Scan"
              value={displayMetrics.lastScanTime ? formatShortDate(displayMetrics.lastScanTime) : '--'}
              subtitle={displayMetrics.lastScanTime ? formatTimestamp(displayMetrics.lastScanTime) : 'No scans yet'}
            />
          </div>

          {/* Scan Button Section */}
          <GlassCard className="p-6">
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <div className="flex-1">
                <h2 className="text-lg font-semibold tracking-tight text-foreground">Scan Emails</h2>
                <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
                  Analyze your inbox for new transaction receipts and log them automatically.
                </p>
              </div>
              <button
                onClick={handleScan}
                disabled={scanning}
                className="flex items-center gap-2 px-6 py-3 rounded-[0.875rem] bg-primary text-primary-foreground font-medium text-sm hover:opacity-90 transition-opacity disabled:opacity-50 shadow-md flex-shrink-0"
              >
                {scanning ? (
                  <>
                    <FiRefreshCw className="w-4 h-4 animate-spin" />
                    Analyzing emails...
                  </>
                ) : (
                  <>
                    <FiSearch className="w-4 h-4" />
                    Scan Emails
                  </>
                )}
              </button>
            </div>

            {/* Scan summary */}
            {scanSummary && (
              <div className="mt-4 p-4 rounded-lg bg-secondary/50 border border-border">
                <h3 className="text-sm font-medium text-foreground mb-2">Scan Summary</h3>
                {renderMarkdown(scanSummary)}
              </div>
            )}
          </GlassCard>

          {/* Recent Transactions Table */}
          <GlassCard className="overflow-hidden">
            <div className="p-6 pb-0">
              <h2 className="text-lg font-semibold tracking-tight text-foreground flex items-center gap-2">
                <FiCreditCard className="w-5 h-5 text-primary" />
                Recent Transactions
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {(displayTransactions?.length ?? 0) > 0
                  ? `Showing ${Math.min(limitedTransactions.length, 10)} of ${displayTransactions.length} transactions`
                  : 'No transactions yet. Click Scan Emails to get started.'}
              </p>
            </div>

            {(displayTransactions?.length ?? 0) > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="text-left px-6 py-3"><SortableHeader field="date" label="Date" /></th>
                      <th className="text-left px-6 py-3"><SortableHeader field="paid_to" label="Paid To" /></th>
                      <th className="text-left px-6 py-3"><SortableHeader field="amount" label="Amount" /></th>
                      <th className="text-left px-6 py-3"><SortableHeader field="category" label="Category" /></th>
                      <th className="text-left px-6 py-3 hidden lg:table-cell"><SortableHeader field="payment_method" label="Payment Method" /></th>
                    </tr>
                  </thead>
                  <tbody>
                    {limitedTransactions.map((tx, idx) => (
                      <tr key={`${tx?.paid_to ?? ''}_${tx?.date ?? ''}_${idx}`} className="border-b border-border/50 hover:bg-white/40 transition-colors">
                        <td className="px-6 py-4 text-muted-foreground">{formatShortDate(tx?.date ?? '')}</td>
                        <td className="px-6 py-4">
                          <div>
                            <p className="font-medium text-foreground">{tx?.paid_to ?? '--'}</p>
                            <p className="text-xs text-muted-foreground truncate max-w-[200px]">{tx?.source_email_subject ?? ''}</p>
                          </div>
                        </td>
                        <td className="px-6 py-4 font-semibold text-foreground">{tx?.amount ?? '--'}</td>
                        <td className="px-6 py-4"><CategoryBadge category={tx?.category ?? 'Other'} /></td>
                        <td className="px-6 py-4 text-muted-foreground hidden lg:table-cell">{tx?.payment_method ?? '--'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-12 text-center">
                <FiDollarSign className="w-10 h-10 text-muted-foreground/40 mx-auto mb-3" />
                <p className="text-muted-foreground text-sm">No transactions yet. Click Scan Emails to get started.</p>
              </div>
            )}
          </GlassCard>

          {/* Schedule Management */}
          <ScheduleSection
            schedules={schedules}
            logs={scheduleLogs}
            logsLoading={logsLoading}
            schedulerLoading={schedulerLoading}
            schedulerError={schedulerError}
            onToggle={handleToggleSchedule}
            onTrigger={handleTriggerNow}
            onRefreshLogs={loadLogs}
          />

          {/* Agent Status */}
          <AgentInfoSection activeAgentId={activeAgentId} />
        </main>

        {/* Settings Panel */}
        <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      </div>
    </ErrorBoundary>
  )
}
