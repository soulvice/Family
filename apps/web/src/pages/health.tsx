import { useState, useCallback, useMemo, useRef, useEffect } from 'react'
import { useQuery, useMutation } from 'urql'
import { format, parseISO, isToday, isYesterday } from 'date-fns'
import { TZDate } from '@date-fns/tz'
import {
  PillIcon, PlusIcon, CameraIcon, Trash2Icon, PencilIcon,
  ClockIcon, AlertCircleIcon, ActivityIcon, CheckIcon,
  ChevronDownIcon, ChevronUpIcon, ScaleIcon, RulerIcon, ThermometerIcon,
  ScanBarcodeIcon, GlassWaterIcon, CoffeeIcon, UsersIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { Empty, EmptyDescription } from '@/components/ui/empty'
import { toastManager } from '@/components/ui/toast'
import { Dialog, DialogClose, DialogFooter, DialogHeader, DialogPanel, DialogPopup, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Field, FieldLabel } from '@/components/ui/field'
import { Form } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectTrigger, SelectValue, SelectPopup, SelectItem } from '@/components/ui/select'
import {
  Combobox, ComboboxInput, ComboboxPopup, ComboboxItem, ComboboxList,
  ComboboxEmpty, ComboboxStatus,
} from '@/components/ui/combobox'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { useAuth } from '@/contexts/auth-context'
import { useTimezone } from '@/contexts/timezone-context'
import { BarcodeScanner } from '@/components/barcode-scanner'
import { DateTimePicker } from '@/components/ui/date-picker'
import { cn } from '@/lib/utils'
import {
  HEALTH_FAMILY_QUERY, FAMILY_MEDICATIONS_QUERY, MEMBER_HEALTH_METRICS_QUERY,
  CREATE_MEDICATION_MUTATION, UPDATE_MEDICATION_MUTATION, DELETE_MEDICATION_MUTATION,
  REQUEST_MEDICATION_PHOTO_UPLOAD_MUTATION,
  ASSIGN_MEDICATION_MUTATION, UPDATE_MEDICATION_ASSIGNMENT_MUTATION, DELETE_MEDICATION_ASSIGNMENT_MUTATION,
  LOG_MEDICATION_DOSE_MUTATION, DELETE_MEDICATION_LOG_MUTATION,
  LOG_HEALTH_METRIC_MUTATION, DELETE_HEALTH_METRIC_MUTATION,
  LOG_AD_HOC_DOSE_MUTATION, DELETE_AD_HOC_DOSE_MUTATION,
  FAMILY_INTAKE_LOGS_QUERY, LOG_INTAKE_MUTATION, DELETE_INTAKE_LOG_MUTATION,
  FAMILY_HEALTH_TIMELINE_QUERY,
  type GqlMedication, type GqlMedicationAssignment, type GqlHealthMetric,
  type GqlAdHocDoseLog, type GqlIntakeLog, type GqlHealthTimelineEntry,
} from '@/lib/gql'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/graphql', '') ?? ''

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Returns "YYYY-MM-DDTHH:mm" in the given timezone (for DateTimePicker initial value)
function nowIsoInTz(tz: string): string {
  return format(new TZDate(new Date(), tz), "yyyy-MM-dd'T'HH:mm")
}

// datetime-local inputs give "YYYY-MM-DDTHH:mm" with no timezone suffix.
// Interpret the string as wall-clock time in the given IANA timezone and
// return a UTC ISO string. TZDate.toISOString() returns a ±HH:MM local
// representation, so we force UTC by going through Date.getTime().
function tzInputToUtcIso(localStr: string, tz: string): string {
  const [datePart, timePart] = localStr.split('T')
  const [y, m, d] = datePart!.split('-').map(Number)
  const [h, min] = timePart!.split(':').map(Number)
  return new Date(new TZDate(y!, m! - 1, d!, h!, min!, tz).getTime()).toISOString()
}

function formatGivenAt(iso: string) {
  try {
    const d = parseISO(iso)
    return isToday(d) ? `Today ${format(d, 'h:mm a')}` : format(d, 'MMM d, h:mm a')
  } catch { return iso }
}

function scheduleLabel(asgn: GqlMedicationAssignment) {
  if (asgn.scheduleType === 'PRN') return 'As needed'
  const days = asgn.scheduleDays ?? 'daily'
  const times = asgn.scheduleTimes?.join(', ') ?? ''
  return `${days} at ${times}`
}

function isDueToday(asgn: GqlMedicationAssignment): boolean {
  if (asgn.scheduleType !== 'SCHEDULED' || !asgn.scheduleTimes?.length) return false
  return asgn.logs.filter((l) => isToday(parseISO(l.givenAt))).length < asgn.scheduleTimes.length
}

function metricIcon(type: string) {
  if (type === 'WEIGHT') return ScaleIcon
  if (type === 'HEIGHT') return RulerIcon
  return ThermometerIcon
}

function metricLabel(type: string) {
  if (type === 'WEIGHT') return 'Weight'
  if (type === 'HEIGHT') return 'Height'
  return 'Temperature'
}

function defaultUnit(type: string) {
  if (type === 'WEIGHT') return 'kg'
  if (type === 'HEIGHT') return 'cm'
  return '°C'
}

// ─── Types ────────────────────────────────────────────────────────────────────

type FamilyMember = { id: string; displayName: string; avatarUrl: string | null; accentColor: string; alias: string | null }

// ─── Open Food Facts lookup ───────────────────────────────────────────────────

interface OFFProduct { product_name?: string; brands?: string; generic_name?: string }
interface OFFSearchItem { value: string; label: string; manufacturer: string; barcode: string }

async function lookupBarcode(barcode: string): Promise<OFFProduct | null> {
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json`)
    const data = await res.json() as { status: number; product?: OFFProduct }
    return data.status === 1 ? (data.product ?? null) : null
  } catch { return null }
}

async function searchProducts(query: string): Promise<OFFSearchItem[]> {
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&action=process&json=1&page_size=8&fields=product_name,brands,code`
    )
    const data = await res.json() as { products?: Array<{ product_name?: string; brands?: string; code?: string }> }
    return (data.products ?? [])
      .filter((p) => p.product_name)
      .map((p) => ({ value: p.code ?? p.product_name!, label: p.product_name!, manufacturer: p.brands ?? '', barcode: p.code ?? '' }))
  } catch { return [] }
}

// ─── Medication form dialog ───────────────────────────────────────────────────

function MedicationFormDialog({ open, onClose, familyId, existing, onSaved }: {
  open: boolean; onClose: () => void; familyId: string; existing?: GqlMedication; onSaved: () => void
}) {
  const [name, setName] = useState(existing?.name ?? '')
  const [description, setDescription] = useState(existing?.description ?? '')
  const [manufacturer, setManufacturer] = useState(existing?.manufacturer ?? '')
  const [barcode, setBarcode] = useState(existing?.barcode ?? '')
  const [scanning, setScanning] = useState(false)
  const [lookingUp, setLookingUp] = useState(false)
  const [busy, setBusy] = useState(false)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [searchResults, setSearchResults] = useState<OFFSearchItem[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const justSelectedRef = useRef<string | null>(null)
  const [, createMedication] = useMutation(CREATE_MEDICATION_MUTATION)
  const [, updateMedication] = useMutation(UPDATE_MEDICATION_MUTATION)
  const [, requestPhotoUpload] = useMutation(REQUEST_MEDICATION_PHOTO_UPLOAD_MUTATION)

  async function handleBarcode(code: string) {
    setScanning(false); setBarcode(code); setLookingUp(true)
    const product = await lookupBarcode(code)
    setLookingUp(false)
    if (product) {
      if (product.product_name && !name) setName(product.product_name)
      if (product.brands && !manufacturer) setManufacturer(product.brands)
      toastManager.add({ title: 'Medication info found!' })
    } else {
      toastManager.add({ title: 'No product info found for that barcode.' })
    }
  }

  function handleNameInput(value: string) {
    setName(value)
    if (justSelectedRef.current === value) { justSelectedRef.current = null; return }
    justSelectedRef.current = null
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    if (!value.trim() || value.length < 2) { setSearchResults([]); setIsSearching(false); return }
    setIsSearching(true)
    searchTimerRef.current = setTimeout(async () => {
      const results = await searchProducts(value)
      setSearchResults(results); setIsSearching(false)
    }, 400)
  }

  function handleProductSelect(product: OFFSearchItem | null) {
    if (!product) return
    justSelectedRef.current = product.label
    setName(product.label)
    if (product.barcode) setBarcode(product.barcode)
    if (product.manufacturer) setManufacturer(product.manufacturer)
    setSearchResults([])
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    try {
      let medId: string
      if (existing) {
        const res = await updateMedication({ id: existing.id, name: name.trim(), description: description || null, manufacturer: manufacturer || null, barcode: barcode || null })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Save failed' }); return }
        medId = existing.id
      } else {
        const res = await createMedication({ familyId, name: name.trim(), description: description || null, manufacturer: manufacturer || null, barcode: barcode || null })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Save failed' }); return }
        medId = res.data?.createMedication?.id
      }
      if (photoFile && medId) {
        const uploadRes = await requestPhotoUpload({ medicationId: medId, mimeType: photoFile.type })
        if (uploadRes.data?.requestMedicationPhotoUpload?.uploadUrl) {
          await fetch(uploadRes.data.requestMedicationPhotoUpload.uploadUrl, { method: 'PUT', body: photoFile, headers: { 'Content-Type': photoFile.type } })
        }
      }
      onSaved(); onClose()
    } finally { setBusy(false) }
  }

  return (
    <>
      <BarcodeScanner open={scanning} onClose={() => setScanning(false)} onDetected={handleBarcode} />
      <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
        <DialogPopup className="w-full max-w-md">
          <Form onSubmit={handleSave} className="contents">
            <DialogHeader>
              <DialogTitle>{existing ? 'Edit medication' : 'Add medication'}</DialogTitle>
              <DialogDescription className="sr-only">Enter medication details</DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <div className="flex flex-col gap-3">
                <Field>
                  <FieldLabel>Name *</FieldLabel>
                  <Combobox items={searchResults} filter={() => true} inputValue={name} onInputValueChange={handleNameInput} onValueChange={handleProductSelect}>
                    <ComboboxInput placeholder="Search or type medication name" showTrigger={false} />
                    <ComboboxPopup>
                      <ComboboxStatus>{isSearching ? 'Searching…' : null}</ComboboxStatus>
                      <ComboboxEmpty>{!isSearching && name.length >= 2 ? 'No products found.' : null}</ComboboxEmpty>
                      <ComboboxList>
                        {(item: OFFSearchItem) => (
                          <ComboboxItem key={item.value} value={item}>
                            <span className="font-medium">{item.label}</span>
                            {item.manufacturer && <span className="text-xs text-muted-foreground ml-1">· {item.manufacturer}</span>}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxPopup>
                  </Combobox>
                </Field>
                <Field>
                  <FieldLabel>Description</FieldLabel>
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional notes" />
                </Field>
                <Field>
                  <FieldLabel>Manufacturer</FieldLabel>
                  <Input value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} placeholder="e.g. Pfizer" />
                </Field>
                <Field>
                  <FieldLabel>Barcode</FieldLabel>
                  <div className="flex gap-2">
                    <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Scan or type barcode" className="flex-1" />
                    <Button type="button" variant="outline" size="icon" onClick={() => setScanning(true)} title="Scan barcode">
                      <ScanBarcodeIcon className="size-4" />
                    </Button>
                  </div>
                  {lookingUp && <p className="text-xs text-muted-foreground mt-1">Looking up product info…</p>}
                </Field>
                <Field>
                  <FieldLabel>Photo</FieldLabel>
                  <div className="flex items-center gap-2">
                    {existing?.photoUrl && !photoFile && <img src={`${API_BASE}${existing.photoUrl}`} alt="Current" className="size-12 rounded object-cover border" />}
                    {photoFile && <img src={URL.createObjectURL(photoFile)} alt="Preview" className="size-12 rounded object-cover border" />}
                    <Button type="button" variant="outline" size="sm" onClick={() => document.getElementById('med-photo-input')?.click()}>
                      <CameraIcon className="size-3.5" /> {existing?.photoUrl || photoFile ? 'Change photo' : 'Add photo'}
                    </Button>
                    <input id="med-photo-input" type="file" accept="image/*" className="hidden" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
                  </div>
                </Field>
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
              <Button type="submit" loading={busy}>{existing ? 'Save changes' : 'Add medication'}</Button>
            </DialogFooter>
          </Form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

// ─── Assign medication dialog ─────────────────────────────────────────────────

function AssignMedicationDialog({ open, onClose, familyId, medication, members, existing, defaultMemberId, onSaved }: {
  open: boolean; onClose: () => void; familyId: string; medication: GqlMedication
  members: FamilyMember[]; existing?: GqlMedicationAssignment; defaultMemberId?: string; onSaved: () => void
}) {
  const [memberId, setMemberId] = useState(existing?.member.id ?? defaultMemberId ?? '')
  const [dosageAmount, setDosageAmount] = useState(existing?.dosageAmount ?? '')
  const [scheduleType, setScheduleType] = useState<'SCHEDULED' | 'PRN'>(existing?.scheduleType ?? 'PRN')
  const [scheduleTimes, setScheduleTimes] = useState(existing?.scheduleTimes?.join(', ') ?? '')
  const [scheduleDays, setScheduleDays] = useState(existing?.scheduleDays ?? 'daily')
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [active, setActive] = useState(existing?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [, assignMedication] = useMutation(ASSIGN_MEDICATION_MUTATION)
  const [, updateAssignment] = useMutation(UPDATE_MEDICATION_ASSIGNMENT_MUTATION)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (!dosageAmount.trim() || (!existing && !memberId)) return
    setBusy(true)
    try {
      const times = scheduleType === 'SCHEDULED' && scheduleTimes.trim()
        ? scheduleTimes.split(',').map(s => s.trim()).filter(Boolean) : undefined
      if (existing) {
        const res = await updateAssignment({ id: existing.id, dosageAmount: dosageAmount.trim(), scheduleType, scheduleTimes: times, scheduleDays: scheduleType === 'SCHEDULED' ? scheduleDays || 'daily' : undefined, notes: notes || null, active })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Save failed' }); return }
      } else {
        const res = await assignMedication({ medicationId: medication.id, memberId, familyId, dosageAmount: dosageAmount.trim(), scheduleType, scheduleTimes: times, scheduleDays: scheduleType === 'SCHEDULED' ? scheduleDays || 'daily' : undefined, notes: notes || null })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Save failed' }); return }
      }
      onSaved(); onClose()
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-md">
        <Form onSubmit={handleSave} className="contents">
          <DialogHeader>
            <DialogTitle>{existing ? 'Edit assignment' : `Assign ${medication.name}`}</DialogTitle>
            <DialogDescription className="sr-only">Configure dosage and schedule</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              {!existing && !defaultMemberId && (
                <Field>
                  <FieldLabel>Member *</FieldLabel>
                  <Select value={memberId} onValueChange={(v) => setMemberId(v ?? '')} items={members.map(m => ({ label: m.alias ?? m.displayName, value: m.id }))}>
                    <SelectTrigger><SelectValue placeholder="Select a member…" /></SelectTrigger>
                    <SelectPopup>{members.map(m => <SelectItem key={m.id} value={m.id}>{m.alias ?? m.displayName}</SelectItem>)}</SelectPopup>
                  </Select>
                </Field>
              )}
              <Field>
                <FieldLabel>Dosage *</FieldLabel>
                <Input value={dosageAmount} onChange={(e) => setDosageAmount(e.target.value)} placeholder="e.g. 5ml, 1 tablet" required />
              </Field>
              <Field>
                <FieldLabel>Schedule type</FieldLabel>
                <Select value={scheduleType} onValueChange={(v) => setScheduleType((v ?? 'PRN') as 'SCHEDULED' | 'PRN')} items={[{ label: 'As needed (PRN)', value: 'PRN' }, { label: 'Scheduled', value: 'SCHEDULED' }]}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectPopup>
                    <SelectItem value="PRN">As needed (PRN)</SelectItem>
                    <SelectItem value="SCHEDULED">Scheduled</SelectItem>
                  </SelectPopup>
                </Select>
              </Field>
              {scheduleType === 'SCHEDULED' && (
                <>
                  <Field>
                    <FieldLabel>Times (comma-separated, 24h)</FieldLabel>
                    <Input value={scheduleTimes} onChange={(e) => setScheduleTimes(e.target.value)} placeholder="e.g. 08:00, 20:00" />
                  </Field>
                  <Field>
                    <FieldLabel>Days</FieldLabel>
                    <Select value={scheduleDays} onValueChange={(v) => setScheduleDays(v ?? 'daily')} items={[{ label: 'Every day', value: 'daily' }, { label: 'Weekdays', value: 'weekdays' }, { label: 'Weekends', value: 'weekends' }]}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectPopup>
                        <SelectItem value="daily">Every day</SelectItem>
                        <SelectItem value="weekdays">Weekdays</SelectItem>
                        <SelectItem value="weekends">Weekends</SelectItem>
                      </SelectPopup>
                    </Select>
                  </Field>
                </>
              )}
              <Field>
                <FieldLabel>Notes</FieldLabel>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional instructions" />
              </Field>
              {existing && (
                <div className="flex items-center gap-3">
                  <Switch checked={active} onCheckedChange={setActive} id="asgn-active" />
                  <label htmlFor="asgn-active" className="text-sm">Active</label>
                </div>
              )}
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy}>{existing ? 'Save changes' : 'Assign'}</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Log metric dialog ────────────────────────────────────────────────────────

function LogMetricDialog({ open, onClose, memberId, familyId, metricType, onLogged }: {
  open: boolean; onClose: () => void; memberId: string; familyId: string
  metricType: 'WEIGHT' | 'HEIGHT' | 'TEMPERATURE'; onLogged: () => void
}) {
  const tz = useTimezone()
  const [value, setValue] = useState('')
  const [unit, setUnit] = useState(defaultUnit(metricType))
  const [measuredAt, setMeasuredAt] = useState(() => nowIsoInTz(tz))
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [, logMetric] = useMutation(LOG_HEALTH_METRIC_MUTATION)
  const unitOptions: Record<string, string[]> = { WEIGHT: ['kg', 'lbs'], HEIGHT: ['cm', 'in'], TEMPERATURE: ['°C', '°F'] }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    const num = parseFloat(value)
    if (isNaN(num)) return
    setBusy(true)
    try {
      const res = await logMetric({ memberId, familyId, type: metricType, value: num, unit, measuredAt: tzInputToUtcIso(measuredAt, tz), notes: notes || null })
      if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Log failed' }); return }
      toastManager.add({ title: `${metricLabel(metricType)} logged.` }); onLogged(); onClose()
    } finally { setBusy(false) }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSave} className="contents">
          <DialogHeader>
            <DialogTitle>Log {metricLabel(metricType).toLowerCase()}</DialogTitle>
            <DialogDescription className="sr-only">Record a measurement</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              <Field>
                <FieldLabel>Value</FieldLabel>
                <div className="flex gap-2">
                  <Input type="number" step="0.1" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.0" required className="flex-1" />
                  <Select value={unit} onValueChange={(v) => setUnit(v ?? defaultUnit(metricType))} items={unitOptions[metricType].map(u => ({ label: u, value: u }))}>
                    <SelectTrigger className="w-24"><SelectValue /></SelectTrigger>
                    <SelectPopup>{unitOptions[metricType].map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectPopup>
                  </Select>
                </div>
              </Field>
              <Field>
                <FieldLabel>Date & time</FieldLabel>
                <DateTimePicker value={measuredAt} onChange={setMeasuredAt} />
              </Field>
              <Field>
                <FieldLabel>Notes</FieldLabel>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
              </Field>
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy}>Log</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Record dose dialog ───────────────────────────────────────────────────────

function RecordDoseDialog({ open, onClose, familyId, members, medications, onLogged }: {
  open: boolean; onClose: () => void; familyId: string
  members: FamilyMember[]; medications: GqlMedication[]; onLogged: () => void
}) {
  const tz = useTimezone()
  const [memberId, setMemberId] = useState('')
  const [assignmentId, setAssignmentId] = useState('')
  const [adHocMedId, setAdHocMedId] = useState('')
  const [amount, setAmount] = useState('')
  const [givenAt, setGivenAt] = useState(() => nowIsoInTz(tz))
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [assignMed, setAssignMed] = useState<GqlMedication | null>(null)
  const [, logDose] = useMutation(LOG_MEDICATION_DOSE_MUTATION)
  const [, logAdHocDose] = useMutation(LOG_AD_HOC_DOSE_MUTATION)

  function reset() {
    setMemberId(''); setAssignmentId(''); setAdHocMedId(''); setAmount('')
    setGivenAt(nowIsoInTz(tz)); setNotes('')
  }

  function handleClose() { reset(); onClose() }

  const memberAssignments = useMemo(() =>
    memberId ? medications.flatMap(m => m.assignments).filter(a => a.member.id === memberId && a.active) : []
  , [memberId, medications])

  // Medications from the library not yet actively assigned to this member
  const unassigned = useMemo(() =>
    memberId ? medications.filter(m => !m.assignments.some(a => a.member.id === memberId && a.active)) : []
  , [memberId, medications])

  // All medications (for ad-hoc: no member selection required)
  const isAdHoc = !!adHocMedId && !assignmentId

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if ((!assignmentId && !adHocMedId) || !amount.trim()) return
    setBusy(true)
    try {
      if (adHocMedId && !assignmentId) {
        const res = await logAdHocDose({
          medicationId: adHocMedId,
          memberId: memberId || null,
          amount: amount.trim(),
          givenAt: tzInputToUtcIso(givenAt, tz),
          notes: notes || null,
        })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Log failed' }); return }
      } else {
        const res = await logDose({ assignmentId, amount: amount.trim(), givenAt: tzInputToUtcIso(givenAt, tz), notes: notes || null })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Log failed' }); return }
      }
      toastManager.add({ title: 'Dose recorded!' }); onLogged(); handleClose()
    } finally { setBusy(false) }
  }

  return (
    <>
      {assignMed && (
        <AssignMedicationDialog
          open
          familyId={familyId}
          medication={assignMed}
          members={members}
          defaultMemberId={memberId}
          onClose={() => setAssignMed(null)}
          onSaved={() => { onLogged(); setAssignMed(null) }}
        />
      )}
      <Dialog open={open} onOpenChange={(v) => { if (!v) handleClose() }}>
        <DialogPopup className="w-full max-w-sm">
          <Form onSubmit={handleSave} className="contents">
            <DialogHeader>
              <DialogTitle>Record dose</DialogTitle>
              <DialogDescription className="sr-only">Record a medication dose for a family member</DialogDescription>
            </DialogHeader>
            <DialogPanel>
              <div className="flex flex-col gap-5">
                {/* Step 1: member (optional for ad-hoc) */}
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Who took it? <span className="font-normal normal-case opacity-60">(optional for ad-hoc)</span></p>
                  <div className="grid grid-cols-5 gap-1">
                    {members.map((member) => {
                      const name = member.alias ?? member.displayName
                      const firstName = name.split(' ')[0]!
                      const inits = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
                      const isSelected = memberId === member.id
                      return (
                        <button
                          key={member.id} type="button"
                          onClick={() => { setMemberId(prev => prev === member.id ? '' : member.id); setAssignmentId(''); setAdHocMedId(''); setAmount('') }}
                          className="flex flex-col items-center gap-1 rounded-xl p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Avatar className="size-10 border-2 transition-all" style={{ borderColor: isSelected ? member.accentColor : 'transparent' }}>
                            {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={name} />}
                            <AvatarFallback className="text-xs font-semibold" style={{ backgroundColor: `${member.accentColor}22`, color: member.accentColor }}>{inits}</AvatarFallback>
                          </Avatar>
                          <span className={cn('text-[10px] font-medium leading-tight', isSelected ? 'text-foreground' : 'text-muted-foreground')}>{firstName}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Step 2: medication */}
                <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Which medication?</p>
                    <div className={cn(
                      'flex flex-col gap-1.5',
                      medications.length > 4 && 'max-h-[17rem] overflow-y-auto pr-1',
                    )}>
                      {/* Assigned medications (if member selected) */}
                      {memberId && memberAssignments.map((asgn) => {
                        const photo = asgn.medication.photoUrl ? `${API_BASE}${asgn.medication.photoUrl}` : null
                        const isSelected = assignmentId === asgn.id
                        return (
                          <button
                            key={asgn.id} type="button"
                            onClick={() => { setAssignmentId(asgn.id); setAdHocMedId(''); setAmount(asgn.dosageAmount) }}
                            className={cn(
                              'flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 transition-colors text-left',
                              isSelected ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/40',
                            )}
                          >
                            {photo ? (
                              <img src={photo} alt={asgn.medication.name} className="size-8 rounded object-cover shrink-0" />
                            ) : (
                              <div className="size-8 rounded bg-muted flex items-center justify-center shrink-0">
                                <PillIcon className="size-4 text-muted-foreground/60" />
                              </div>
                            )}
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium truncate">{asgn.medication.name}</p>
                              <p className="text-xs text-muted-foreground">{asgn.dosageAmount} · {scheduleLabel(asgn)}</p>
                            </div>
                            {isSelected && <CheckIcon className="size-4 text-primary shrink-0" />}
                          </button>
                        )
                      })}

                      {/* Unassigned / ad-hoc medications */}
                      {(memberId ? unassigned : medications).length > 0 && (
                        <>
                          {memberId && memberAssignments.length > 0 && (
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 mt-1">Not yet assigned</p>
                          )}
                          {(memberId ? unassigned : medications).map((med) => {
                            const photo = med.photoUrl ? `${API_BASE}${med.photoUrl}` : null
                            const isAdHocSelected = adHocMedId === med.id
                            return (
                              <div key={med.id} className={cn(
                                'flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 transition-colors',
                                isAdHocSelected ? 'border-primary bg-primary/5' : 'border-dashed border-border',
                              )}>
                                {photo ? (
                                  <img src={photo} alt={med.name} className="size-8 rounded object-cover shrink-0" />
                                ) : (
                                  <div className="size-8 rounded bg-muted flex items-center justify-center shrink-0">
                                    <PillIcon className="size-4 text-muted-foreground/60" />
                                  </div>
                                )}
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium truncate">{med.name}</p>
                                  {med.manufacturer && <p className="text-xs text-muted-foreground/60">{med.manufacturer}</p>}
                                </div>
                                <div className="flex gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => { setAdHocMedId(isAdHocSelected ? '' : med.id); setAssignmentId(''); if (!isAdHocSelected) setAmount('') }}
                                    className="text-xs font-medium text-primary hover:underline"
                                  >
                                    {isAdHocSelected ? 'Selected' : 'Ad-hoc'}
                                  </button>
                                  {memberId && (
                                    <button
                                      type="button"
                                      onClick={() => setAssignMed(med)}
                                      className="text-xs font-medium text-muted-foreground hover:underline ml-1"
                                    >
                                      Assign
                                    </button>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </>
                      )}

                      {medications.length === 0 && (
                        <p className="text-sm text-muted-foreground py-1">No medications in the library yet. Add one in the Medications tab first.</p>
                      )}
                    </div>
                  </div>

                {/* Step 3: details */}
                {(assignmentId || adHocMedId) && (
                  <div className="flex flex-col gap-3">
                    {isAdHoc && (
                      <p className="text-[11px] text-muted-foreground bg-muted/50 rounded-lg px-3 py-2">
                        Ad-hoc dose — not linked to any assignment
                      </p>
                    )}
                    <Field>
                      <FieldLabel>Amount given</FieldLabel>
                      <Input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="e.g. 500mg" required />
                    </Field>
                    <Field>
                      <FieldLabel>Date & time</FieldLabel>
                      <DateTimePicker value={givenAt} onChange={setGivenAt} />
                    </Field>
                    <Field>
                      <FieldLabel>Notes</FieldLabel>
                      <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
                    </Field>
                  </div>
                )}
              </div>
            </DialogPanel>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
              <Button type="submit" loading={busy} disabled={!assignmentId && !adHocMedId}>Record</Button>
            </DialogFooter>
          </Form>
        </DialogPopup>
      </Dialog>
    </>
  )
}

// ─── Medication library card ──────────────────────────────────────────────────

function MedicationLibraryCard({ medication, members, familyId, refetch }: {
  medication: GqlMedication; members: FamilyMember[]; familyId: string; refetch: () => void
}) {
  const [editOpen, setEditOpen] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const [, deleteMedication] = useMutation(DELETE_MEDICATION_MUTATION)
  const photo = medication.photoUrl ? `${API_BASE}${medication.photoUrl}` : null

  async function handleDelete() {
    if (!confirm(`Delete "${medication.name}"? This will also remove all assignments and logs.`)) return
    const res = await deleteMedication({ id: medication.id })
    if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Delete failed' })
    else refetch()
  }

  return (
    <>
      {editOpen && <MedicationFormDialog open familyId={familyId} existing={medication} onClose={() => setEditOpen(false)} onSaved={refetch} />}
      {assignOpen && <AssignMedicationDialog open familyId={familyId} medication={medication} members={members} onClose={() => setAssignOpen(false)} onSaved={refetch} />}
      <div className="rounded-xl border bg-card overflow-hidden flex flex-col">
        {photo ? (
          <img src={photo} alt={medication.name} className="w-full h-28 object-cover" />
        ) : (
          <div className="w-full h-28 bg-muted flex items-center justify-center">
            <PillIcon className="size-10 text-muted-foreground/40" />
          </div>
        )}
        <div className="p-3 flex-1 flex flex-col gap-1">
          <p className="font-semibold text-sm">{medication.name}</p>
          {medication.manufacturer && <p className="text-xs text-muted-foreground">{medication.manufacturer}</p>}
          {medication.description && <p className="text-xs text-muted-foreground line-clamp-2">{medication.description}</p>}
          <div className="flex flex-wrap gap-1 mt-1">
            {medication.assignments.filter(a => a.active).map(a => (
              <Badge key={a.id} variant="secondary" className="text-xs">{a.member.displayName}</Badge>
            ))}
          </div>
        </div>
        <div className="px-3 pb-3 flex gap-1.5">
          <Button type="button" variant="outline" size="sm" className="flex-1 text-xs" onClick={() => setAssignOpen(true)}>
            <PlusIcon className="size-3" /> Assign
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" onClick={() => setEditOpen(true)}>
            <PencilIcon className="size-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" className="text-destructive hover:text-destructive" onClick={handleDelete}>
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      </div>
    </>
  )
}

// ─── Biometrics section ───────────────────────────────────────────────────────

function MemberBiometricsSection({ member, familyId }: { member: FamilyMember; familyId: string }) {
  const [logOpen, setLogOpen] = useState(false)
  const [logType, setLogType] = useState<'WEIGHT' | 'HEIGHT' | 'TEMPERATURE'>('WEIGHT')
  const [expanded, setExpanded] = useState(false)
  const [{ data, fetching }, refetch] = useQuery({
    query: MEMBER_HEALTH_METRICS_QUERY,
    variables: { memberId: member.id, familyId, limit: 20 },
    pause: !expanded,
  })
  const [, deleteMetric] = useMutation(DELETE_HEALTH_METRIC_MUTATION)
  const metrics: GqlHealthMetric[] = data?.memberHealthMetrics ?? []
  const byType = useMemo(() => {
    const m: Record<string, GqlHealthMetric[]> = { WEIGHT: [], HEIGHT: [], TEMPERATURE: [] }
    for (const metric of metrics) m[metric.type]?.push(metric)
    return m
  }, [metrics])
  const name = member.alias ?? member.displayName
  const inits = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)

  async function handleDelete(id: string) {
    if (!confirm('Delete this measurement?')) return
    const res = await deleteMetric({ id })
    if (res.error) toastManager.add({ title: 'Failed to delete' })
    else refetch({ requestPolicy: 'network-only' })
  }

  return (
    <>
      {logOpen && (
        <LogMetricDialog open onClose={() => setLogOpen(false)} memberId={member.id} familyId={familyId} metricType={logType} onLogged={() => refetch({ requestPolicy: 'network-only' })} />
      )}
      <div className="rounded-xl border bg-card overflow-hidden">
        <button type="button" onClick={() => setExpanded(e => !e)} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors">
          <Avatar className="size-7 shrink-0">
            {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={name} />}
            <AvatarFallback className="text-xs text-white font-bold" style={{ backgroundColor: member.accentColor }}>{inits}</AvatarFallback>
          </Avatar>
          <span className="font-semibold text-sm flex-1 text-left">{name}</span>
          {expanded ? <ChevronUpIcon className="size-4 text-muted-foreground shrink-0" /> : <ChevronDownIcon className="size-4 text-muted-foreground shrink-0" />}
        </button>
        {expanded && (
          <div className="border-t p-4 flex flex-col gap-4">
            <div className="flex gap-2 flex-wrap">
              {(['WEIGHT', 'HEIGHT', 'TEMPERATURE'] as const).map(type => {
                const Icon = metricIcon(type)
                return (
                  <Button key={type} type="button" variant="outline" size="sm" onClick={() => { setLogType(type); setLogOpen(true) }}>
                    <Icon className="size-3.5" /> Log {metricLabel(type).toLowerCase()}
                  </Button>
                )
              })}
            </div>
            {fetching ? (
              <div className="flex flex-col gap-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-16 w-full" /></div>
            ) : metrics.length === 0 ? (
              <p className="text-sm text-muted-foreground">No measurements recorded yet.</p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-3">
                {(['WEIGHT', 'HEIGHT', 'TEMPERATURE'] as const).map(type => {
                  const entries = byType[type]
                  if (!entries.length) return null
                  const Icon = metricIcon(type)
                  const latest = entries[0]
                  return (
                    <div key={type} className="rounded-lg border p-3 flex flex-col gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                        <Icon className="size-3.5" /> {metricLabel(type)}
                      </div>
                      <p className="text-2xl font-bold">{latest.value}<span className="text-sm font-normal text-muted-foreground ml-1">{latest.unit}</span></p>
                      <p className="text-xs text-muted-foreground">{format(parseISO(latest.measuredAt), 'MMM d, yyyy')}</p>
                      <details>
                        <summary className="text-xs text-muted-foreground cursor-pointer">History ({entries.length})</summary>
                        <div className="mt-1 flex flex-col gap-0.5">
                          {entries.map(m => (
                            <div key={m.id} className="text-xs flex items-center gap-1 text-muted-foreground">
                              <span className="shrink-0">{format(parseISO(m.measuredAt), 'MMM d')}</span>
                              <span className="font-medium text-foreground">{m.value}{m.unit}</span>
                              <span>by {m.loggedBy.displayName}</span>
                              <button type="button" className="ml-auto text-destructive" onClick={() => handleDelete(m.id)}><Trash2Icon className="size-3" /></button>
                            </div>
                          ))}
                        </div>
                      </details>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}

// ─── Unified timeline ─────────────────────────────────────────────────────────

const PAGE_SIZE = 50

function entryIcon(entry: GqlHealthTimelineEntry) {
  if (entry.type === 'medication_log' || entry.type === 'ad_hoc_dose') return PillIcon
  if (entry.type === 'intake') {
    return entry.intakeType === 'COFFEE' ? CoffeeIcon : GlassWaterIcon
  }
  if (entry.metricType === 'WEIGHT') return ScaleIcon
  if (entry.metricType === 'HEIGHT') return RulerIcon
  return ThermometerIcon
}

function entryNodeColor(entry: GqlHealthTimelineEntry) {
  if (entry.type === 'medication_log' || entry.type === 'ad_hoc_dose') return 'text-violet-500'
  if (entry.type === 'intake') {
    return entry.intakeType === 'COFFEE' ? 'text-amber-600' : 'text-blue-500'
  }
  return 'text-green-600'
}

function entryTitle(entry: GqlHealthTimelineEntry) {
  if (entry.type === 'medication_log' || entry.type === 'ad_hoc_dose') return entry.medicationName ?? 'Medication'
  if (entry.type === 'intake') return entry.intakeType === 'COFFEE' ? 'Coffee' : 'Water'
  if (entry.metricType === 'WEIGHT') return 'Weight'
  if (entry.metricType === 'HEIGHT') return 'Height'
  return 'Temperature'
}

function entrySubtitle(entry: GqlHealthTimelineEntry) {
  if (entry.type === 'medication_log' || entry.type === 'ad_hoc_dose') return entry.dosageAmount ?? null
  if (entry.type === 'intake' && entry.intakeAmountMl != null) {
    return entry.intakeAmountMl >= 1000
      ? `${(entry.intakeAmountMl / 1000).toFixed(1)} L`
      : `${entry.intakeAmountMl} mL`
  }
  if (entry.metricValue != null) return `${entry.metricValue}${entry.metricUnit ? ` ${entry.metricUnit}` : ''}`
  return null
}

function UnifiedTimeline({ familyId, members, refetchToken }: {
  familyId: string; members: FamilyMember[]; refetchToken: number
}) {
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const [allEntries, setAllEntries] = useState<GqlHealthTimelineEntry[]>([])
  const loaderRef = useRef<HTMLDivElement>(null)
  const prevTokenRef = useRef(refetchToken)

  const [{ data, fetching }, refetch] = useQuery({
    query: FAMILY_HEALTH_TIMELINE_QUERY,
    variables: { familyId, memberId: selectedMemberId, limit: PAGE_SIZE, offset },
  })

  // Reset on member filter change or external refetch token
  useEffect(() => {
    if (prevTokenRef.current !== refetchToken) {
      prevTokenRef.current = refetchToken
      setOffset(0)
      setAllEntries([])
      refetch({ requestPolicy: 'network-only' })
    }
  }, [refetchToken, refetch])

  useEffect(() => {
    setOffset(0)
    setAllEntries([])
  }, [selectedMemberId])

  useEffect(() => {
    const incoming: GqlHealthTimelineEntry[] = data?.familyHealthTimeline ?? []
    if (incoming.length === 0) return
    setAllEntries((prev) => {
      const ids = new Set(prev.map((e) => e.id))
      return [...prev, ...incoming.filter((e) => !ids.has(e.id))]
    })
  }, [data])

  const [, deleteMedLog] = useMutation(DELETE_MEDICATION_LOG_MUTATION)
  const [, deleteAdHoc] = useMutation(DELETE_AD_HOC_DOSE_MUTATION)
  const [, deleteMetric] = useMutation(DELETE_HEALTH_METRIC_MUTATION)
  const [, deleteIntake] = useMutation(DELETE_INTAKE_LOG_MUTATION)

  async function handleDelete(entry: GqlHealthTimelineEntry) {
    if (!confirm('Delete this entry?')) return
    let res
    if (entry.type === 'medication_log') res = await deleteMedLog({ id: entry.id })
    else if (entry.type === 'ad_hoc_dose') res = await deleteAdHoc({ id: entry.id })
    else if (entry.type === 'health_metric') res = await deleteMetric({ id: entry.id })
    else res = await deleteIntake({ id: entry.id })
    if (res?.error) { toastManager.add({ title: 'Failed to delete' }); return }
    setAllEntries((prev) => prev.filter((e) => e.id !== entry.id))
  }

  const hasMore = (data?.familyHealthTimeline?.length ?? 0) === PAGE_SIZE

  useEffect(() => {
    const el = loaderRef.current
    if (!el || !hasMore) return
    const observer = new IntersectionObserver(
      ([ent]) => { if (ent?.isIntersecting && !fetching) setOffset((o) => o + PAGE_SIZE) },
      { rootMargin: '200px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasMore, fetching])

  const groups = useMemo(() => {
    const result: Array<{ label: string; entries: GqlHealthTimelineEntry[] }> = []
    for (const entry of allEntries) {
      let d: Date
      try { d = parseISO(entry.timestamp) } catch { continue }
      const label = isToday(d) ? 'Today' : isYesterday(d) ? 'Yesterday' : format(d, 'MMMM d, yyyy')
      const last = result[result.length - 1]
      if (last?.label === label) last.entries.push(entry)
      else result.push({ label, entries: [entry] })
    }
    return result
  }, [allEntries])

  return (
    <div className="flex flex-col gap-4">
      {/* Member picker */}
      {members.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSelectedMemberId(null)}
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
              selectedMemberId === null
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-background text-muted-foreground hover:bg-muted',
            )}
          >
            <UsersIcon className="size-3.5" />
            All
          </button>
          {members.map((m) => {
            const initials = (m.alias ?? m.displayName).split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
            const selected = selectedMemberId === m.id
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMemberId(m.id)}
                className={cn(
                  'flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  selected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-background text-muted-foreground hover:bg-muted',
                )}
              >
                <Avatar className="size-4 shrink-0">
                  {m.avatarUrl && <AvatarImage src={m.avatarUrl} alt={m.alias ?? m.displayName} />}
                  <AvatarFallback className="text-[8px] font-semibold" style={{ backgroundColor: `${m.accentColor}22`, color: m.accentColor }}>
                    {initials}
                  </AvatarFallback>
                </Avatar>
                {m.alias ?? m.displayName}
              </button>
            )
          })}
        </div>
      )}

      {/* Timeline */}
      {fetching && allEntries.length === 0 ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="relative pl-8">
              <div className="absolute left-[11px] top-0 bottom-0 w-px bg-border" />
              <Skeleton className="h-[68px] w-full rounded-xl" />
            </div>
          ))}
        </div>
      ) : allEntries.length === 0 ? (
        <Empty className="py-16">
          <ActivityIcon className="size-10 text-muted-foreground/30" />
          <EmptyDescription>No activity recorded yet.</EmptyDescription>
        </Empty>
      ) : (
        <div>
          {groups.map((group, gi) => (
            <div key={group.label}>
              <div className={cn('flex items-center gap-3 mb-4', gi > 0 && 'mt-8')}>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground whitespace-nowrap">{group.label}</span>
                <div className="flex-1 h-px bg-border" />
              </div>

              <div className="relative pl-8">
                <div className="absolute left-[11px] top-0 bottom-0 w-px bg-border" />
                <div className="flex flex-col gap-3">
                  {group.entries.map((entry) => {
                    const Icon = entryIcon(entry)
                    const iconColor = entryNodeColor(entry)
                    const memberInitials = (entry.memberName ?? '?').split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
                    const d = parseISO(entry.timestamp)
                    const timeStr = isToday(d) ? `Today ${format(d, 'h:mm a')}` : format(d, 'h:mm a')

                    return (
                      <div key={entry.id} className="relative">
                        <div className="absolute -left-8 top-3.5 size-[22px] rounded-full bg-background border-2 border-border flex items-center justify-center z-10">
                          <Icon className={cn('size-3', iconColor)} />
                        </div>

                        <div className="group flex items-start gap-3 rounded-xl border bg-card px-3 py-3 hover:bg-muted/20 transition-colors">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-2">
                              <p className="text-sm font-semibold">{entryTitle(entry)}</p>
                              {entrySubtitle(entry) && <span className="text-xs text-muted-foreground">{entrySubtitle(entry)}</span>}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1">
                              {entry.memberName && (
                                <div className="flex items-center gap-1">
                                  <Avatar className="size-4 shrink-0">
                                    {entry.memberAvatarUrl && <AvatarImage src={entry.memberAvatarUrl} alt={entry.memberName} />}
                                    <AvatarFallback className="text-[8px] font-semibold" style={{ backgroundColor: `${entry.memberAccentColor ?? '#888'}22`, color: entry.memberAccentColor ?? '#888' }}>
                                      {memberInitials}
                                    </AvatarFallback>
                                  </Avatar>
                                  <span className="text-xs text-muted-foreground">{entry.memberName}</span>
                                </div>
                              )}
                              <div className="flex items-center gap-1">
                                <ClockIcon className="size-3 text-muted-foreground/60" />
                                <span className="text-xs text-muted-foreground">{timeStr}</span>
                              </div>
                              {entry.loggedBy && entry.loggedBy !== entry.memberName && (
                                <span className="text-xs text-muted-foreground/60">by {entry.loggedBy}</span>
                              )}
                            </div>
                            {entry.notes && <p className="text-xs text-muted-foreground italic mt-1">{entry.notes}</p>}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleDelete(entry)}
                            className="opacity-100 md:opacity-0 md:group-hover:opacity-100 shrink-0 p-1.5 rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive transition-all"
                            title="Delete entry"
                          >
                            <Trash2Icon className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          ))}

          <div ref={loaderRef} className="h-1 mt-6" />
          {!hasMore && allEntries.length >= PAGE_SIZE && (
            <p className="text-center text-xs text-muted-foreground py-4">All {allEntries.length} entries shown</p>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Intake chart ─────────────────────────────────────────────────────────────

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function mlLabel(ml: number): string {
  if (ml === 0) return ''
  if (ml >= 1000) return `${(ml / 1000).toFixed(1).replace(/\.0$/, '')}L`
  return `${Math.round(ml)}ml`
}

function IntakeChart({ waterLogs, coffeeLogs, tz }: {
  waterLogs: GqlIntakeLog[]; coffeeLogs: GqlIntakeLog[]; tz: string
}) {
  // Generate the last 7 calendar days in the family's timezone
  const days = useMemo(() => {
    const now = new Date()
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(now.getTime() - (6 - i) * 86400_000)
      return format(new TZDate(d, tz), 'yyyy-MM-dd')
    })
  }, [tz])

  const today = format(new TZDate(new Date(), tz), 'yyyy-MM-dd')

  const waterByDay = useMemo(() => {
    const m: Record<string, number> = {}
    for (const l of waterLogs) {
      const day = format(new TZDate(parseISO(l.loggedAt), tz), 'yyyy-MM-dd')
      if (days.includes(day)) m[day] = (m[day] ?? 0) + l.amountMl
    }
    return m
  }, [waterLogs, days, tz])

  const coffeeByDay = useMemo(() => {
    const m: Record<string, number> = {}
    for (const l of coffeeLogs) {
      const day = format(new TZDate(parseISO(l.loggedAt), tz), 'yyyy-MM-dd')
      if (days.includes(day)) m[day] = (m[day] ?? 0) + l.amountMl
    }
    return m
  }, [coffeeLogs, days, tz])

  const maxVal = Math.max(
    1000, // minimum scale: 1L so empty chart still looks proportional
    ...days.map((d) => (waterByDay[d] ?? 0) + (coffeeByDay[d] ?? 0)),
  )

  // SVG layout
  const W = 460, H = 200, PL = 46, PR = 12, PT = 28, PB = 32
  const cW = W - PL - PR
  const cH = H - PT - PB
  const slotW = cW / 7
  const barW = Math.max(20, Math.floor(slotW * 0.62))
  const BAR_RADIUS = 5

  function yOf(ml: number) { return PT + cH * (1 - ml / maxVal) }
  const bottom = PT + cH

  // Nice round Y ticks
  const tickStep = maxVal > 3000 ? 1000 : maxVal > 1500 ? 500 : 250
  const ticks = Array.from({ length: Math.floor(maxVal / tickStep) + 1 }, (_, i) => i * tickStep)

  return (
    <div className="rounded-xl border bg-card p-4 flex flex-col gap-3">
      {/* Header row */}
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Intake — last 7 days</p>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="inline-block size-2.5 rounded-sm bg-blue-500 dark:bg-blue-400 opacity-90" />
            Water
          </span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="inline-block size-2.5 rounded-sm bg-amber-500 dark:bg-amber-400 opacity-90" />
            Coffee
          </span>
        </div>
      </div>

      {/* Chart */}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible" style={{ height: H }}>
        <defs>
          {/* Water gradient */}
          <linearGradient id="waterGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(59,130,246)" stopOpacity="1" />
            <stop offset="100%" stopColor="rgb(96,165,250)" stopOpacity="0.85" />
          </linearGradient>
          {/* Coffee gradient */}
          <linearGradient id="coffeeGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="rgb(245,158,11)" stopOpacity="1" />
            <stop offset="100%" stopColor="rgb(251,191,36)" stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {ticks.map((val) => {
          const y = yOf(val)
          return (
            <g key={val}>
              <line x1={PL} x2={W - PR} y1={y} y2={y}
                stroke="currentColor" strokeOpacity={val === 0 ? 0.15 : 0.07} strokeWidth={1}
              />
              <text x={PL - 6} y={y + 4} textAnchor="end" fontSize={10} fill="currentColor" fillOpacity={0.4}>
                {mlLabel(val) || '0'}
              </text>
            </g>
          )
        })}

        {/* Bars */}
        {days.map((day, i) => {
          const w = waterByDay[day] ?? 0
          const c = coffeeByDay[day] ?? 0
          const total = w + c
          const isT = day === today
          const cx = PL + i * slotW + slotW / 2
          const x = cx - barW / 2
          const isEmpty = total === 0

          const wH = (w / maxVal) * cH
          const cH2 = (c / maxVal) * cH
          const totalH = wH + cH2

          const [dY, dM, dD] = day.split('-').map(Number)
          const label = isT ? 'Today' : DAY_LABELS[new Date(dY!, dM! - 1, dD!, 12).getDay()]!
          const alpha = isT ? 1 : isEmpty ? 0.2 : 0.72

          // SVG path helpers — produce bars with selectively rounded corners
          // topRounded: rounded top corners, square bottom
          function topRounded(bx: number, by: number, bw: number, bh: number, r: number) {
            const ar = Math.min(r, bh / 2, bw / 2)
            return `M${bx+ar},${by} L${bx+bw-ar},${by} Q${bx+bw},${by} ${bx+bw},${by+ar} L${bx+bw},${by+bh} L${bx},${by+bh} L${bx},${by+ar} Q${bx},${by} ${bx+ar},${by}Z`
          }
          // fullRounded: all corners rounded
          function fullRounded(bx: number, by: number, bw: number, bh: number, r: number) {
            const ar = Math.min(r, bh / 2, bw / 2)
            return `M${bx+ar},${by} L${bx+bw-ar},${by} Q${bx+bw},${by} ${bx+bw},${by+ar} L${bx+bw},${by+bh-ar} Q${bx+bw},${by+bh} ${bx+bw-ar},${by+bh} L${bx+ar},${by+bh} Q${bx},${by+bh} ${bx},${by+bh-ar} L${bx},${by+ar} Q${bx},${by} ${bx+ar},${by}Z`
          }

          const TOP_Y = bottom - totalH
          const MID_Y = bottom - wH  // water/coffee boundary

          return (
            <g key={day}>
              {/* Column highlight for today */}
              {isT && (
                <rect x={cx - slotW/2 + 3} y={PT - 10} width={slotW - 6} height={cH + 10}
                  rx={8} fill="currentColor" fillOpacity={0.04} />
              )}

              {/* Empty-day tick */}
              {isEmpty && (
                <rect x={x} y={bottom - 3} width={barW} height={3} rx={1.5}
                  fill="currentColor" fillOpacity={0.1} />
              )}

              {/* Water segment */}
              {wH > 0 && (
                <path
                  d={cH2 > 0
                    // has coffee on top → water has flat top, rounded bottom
                    ? `M${x},${MID_Y} L${x+barW},${MID_Y} L${x+barW},${bottom-BAR_RADIUS} Q${x+barW},${bottom} ${x+barW-BAR_RADIUS},${bottom} L${x+BAR_RADIUS},${bottom} Q${x},${bottom} ${x},${bottom-BAR_RADIUS}Z`
                    // water only → fully rounded
                    : fullRounded(x, TOP_Y, barW, wH, BAR_RADIUS)
                  }
                  fill="url(#waterGrad)"
                  fillOpacity={alpha}
                />
              )}

              {/* Coffee segment (always on top, rounded top) */}
              {cH2 > 0 && (
                <path
                  d={wH > 0
                    // has water below → coffee has rounded top, flat bottom
                    ? topRounded(x, TOP_Y, barW, cH2, BAR_RADIUS)
                    // coffee only → fully rounded
                    : fullRounded(x, TOP_Y, barW, cH2, BAR_RADIUS)
                  }
                  fill="url(#coffeeGrad)"
                  fillOpacity={alpha}
                />
              )}

              {/* Total label above bar */}
              {total > 0 && totalH > 12 && (
                <text x={cx} y={TOP_Y - 5} textAnchor="middle"
                  fontSize={9} fontWeight="600" fill="currentColor" fillOpacity={isT ? 0.75 : 0.45}>
                  {mlLabel(total)}
                </text>
              )}

              {/* Day label */}
              <text x={cx} y={H - 8} textAnchor="middle"
                fontSize={10} fill="currentColor"
                fillOpacity={isT ? 1 : 0.45}
                fontWeight={isT ? '700' : '400'}>
                {label}
              </text>

              {/* Today dot under label */}
              {isT && <circle cx={cx} cy={H - 21} r={2} fill="currentColor" fillOpacity={0.35} />}
            </g>
          )
        })}
      </svg>

      {/* Weekly totals row */}
      <div className="flex items-center gap-4 border-t pt-3">
        <div className="flex-1">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Week total</p>
          <p className="text-sm font-bold text-blue-500 dark:text-blue-400 mt-0.5">
            {mlLabel(Object.values(waterByDay).reduce((s, v) => s + v, 0)) || '—'}
            <span className="font-normal text-muted-foreground text-xs ml-1">water</span>
          </p>
        </div>
        <div className="flex-1">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">&nbsp;</p>
          <p className="text-sm font-bold text-amber-500 dark:text-amber-400 mt-0.5">
            {mlLabel(Object.values(coffeeByDay).reduce((s, v) => s + v, 0)) || '—'}
            <span className="font-normal text-muted-foreground text-xs ml-1">coffee</span>
          </p>
        </div>
        <div className="flex-1 text-right">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Today</p>
          <p className="text-sm font-bold mt-0.5">
            {mlLabel((waterByDay[today] ?? 0) + (coffeeByDay[today] ?? 0)) || '—'}
          </p>
        </div>
      </div>
    </div>
  )
}

// ─── Intake section ───────────────────────────────────────────────────────────

const WATER_PRESETS = [
  { label: 'Small cup', ml: 150 },
  { label: 'Cup', ml: 250 },
  { label: 'Large cup', ml: 350 },
  { label: 'Bottle (500ml)', ml: 500 },
  { label: 'Large bottle', ml: 750 },
]

const COFFEE_PRESETS = [
  { label: 'Espresso', ml: 60 },
  { label: 'Small cup', ml: 100 },
  { label: 'Standard cup', ml: 150 },
  { label: 'Large cup', ml: 250 },
]

function LogIntakeDialog({ type, familyId, members, onClose, onLogged }: {
  type: 'WATER' | 'COFFEE'; familyId: string; members: FamilyMember[]
  onClose: () => void; onLogged: () => void
}) {
  const tz = useTimezone()
  const presets = type === 'WATER' ? WATER_PRESETS : COFFEE_PRESETS
  const [amountMl, setAmountMl] = useState<number>(presets[1]!.ml)
  const [customMl, setCustomMl] = useState('')
  const [useCustom, setUseCustom] = useState(false)
  const [memberId, setMemberId] = useState('')
  const [loggedAt, setLoggedAt] = useState(() => nowIsoInTz(tz))
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [, logIntake] = useMutation(LOG_INTAKE_MUTATION)

  const finalMl = useCustom ? (parseFloat(customMl) || 0) : amountMl

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    if (finalMl <= 0) return
    setBusy(true)
    try {
      const res = await logIntake({
        familyId,
        type,
        amountMl: finalMl,
        loggedAt: tzInputToUtcIso(loggedAt, tz),
        memberId: memberId || null,
        notes: notes || null,
      })
      if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Log failed' }); return }
      toastManager.add({ title: `${type === 'WATER' ? 'Water' : 'Coffee'} logged!` })
      onLogged(); onClose()
    } finally { setBusy(false) }
  }

  const Icon = type === 'WATER' ? GlassWaterIcon : CoffeeIcon
  const label = type === 'WATER' ? 'water' : 'coffee'

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSave} className="contents">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Icon className="size-4" /> Log {label}
            </DialogTitle>
            <DialogDescription className="sr-only">Log {label} intake</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-4">
              {/* Presets */}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Amount</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {presets.map((p) => (
                    <button
                      key={p.ml}
                      type="button"
                      onClick={() => { setAmountMl(p.ml); setUseCustom(false); setCustomMl('') }}
                      className={cn(
                        'flex flex-col items-start px-3 py-2 rounded-xl border-2 text-left transition-colors',
                        !useCustom && amountMl === p.ml ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/40',
                      )}
                    >
                      <span className="text-sm font-medium">{p.label}</span>
                      <span className="text-xs text-muted-foreground">{p.ml} ml</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setUseCustom(true)}
                    className={cn(
                      'flex flex-col items-start px-3 py-2 rounded-xl border-2 text-left transition-colors',
                      useCustom ? 'border-primary bg-primary/5' : 'border-dashed border-border hover:bg-muted/40',
                    )}
                  >
                    <span className="text-sm font-medium">Custom</span>
                    <span className="text-xs text-muted-foreground">Enter ml</span>
                  </button>
                </div>
                {useCustom && (
                  <div className="mt-2">
                    <Input
                      type="number"
                      min={1}
                      placeholder="ml"
                      value={customMl}
                      onChange={(e) => setCustomMl(e.target.value)}
                      autoFocus
                    />
                  </div>
                )}
              </div>

              {/* Who (optional) */}
              {members.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">For <span className="font-normal normal-case opacity-60">(optional)</span></p>
                  <div className="grid grid-cols-5 gap-1">
                    {members.map((member) => {
                      const name = member.alias ?? member.displayName
                      const firstName = name.split(' ')[0]!
                      const inits = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
                      const isSelected = memberId === member.id
                      return (
                        <button
                          key={member.id} type="button"
                          onClick={() => setMemberId(prev => prev === member.id ? '' : member.id)}
                          className="flex flex-col items-center gap-1 rounded-xl p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Avatar className="size-9 border-2 transition-all" style={{ borderColor: isSelected ? member.accentColor : 'transparent' }}>
                            {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={name} />}
                            <AvatarFallback className="text-xs font-semibold" style={{ backgroundColor: `${member.accentColor}22`, color: member.accentColor }}>{inits}</AvatarFallback>
                          </Avatar>
                          <span className={cn('text-[10px] font-medium leading-tight', isSelected ? 'text-foreground' : 'text-muted-foreground')}>{firstName}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-3">
                <Field>
                  <FieldLabel>Date & time</FieldLabel>
                  <DateTimePicker value={loggedAt} onChange={setLoggedAt} />
                </Field>
                <Field>
                  <FieldLabel>Notes</FieldLabel>
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
                </Field>
              </div>
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy} disabled={finalMl <= 0}>Log {finalMl > 0 ? `${finalMl} ml` : label}</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

function IntakeSection({ familyId, members }: { familyId: string; members: FamilyMember[] }) {
  const tz = useTimezone()
  // Compute UTC bounds for "today" in the family's timezone so the query
  // returns the correct logs regardless of the server's UTC-based date().
  const [todayStartUtc, tomorrowStartUtc] = useMemo(() => {
    const now = new Date()
    const todayStr = format(new TZDate(now, tz), 'yyyy-MM-dd')
    const [ty, tm, td] = todayStr.split('-').map(Number)
    const nextDay = new Date(now.getTime() + 86400_000)
    const tomorrowStr = format(new TZDate(nextDay, tz), 'yyyy-MM-dd')
    const [ny, nm, nd] = tomorrowStr.split('-').map(Number)
    return [
      new Date(new TZDate(ty!, tm! - 1, td!, 0, 0, 0, 0, tz).getTime()).toISOString(),
      new Date(new TZDate(ny!, nm! - 1, nd!, 0, 0, 0, 0, tz).getTime()).toISOString(),
    ]
  }, [tz])
  const [logType, setLogType] = useState<'WATER' | 'COFFEE' | null>(null)
  const [, deleteIntakeLog] = useMutation(DELETE_INTAKE_LOG_MUTATION)

  const [{ data: waterData, fetching: waterFetching }, refetchWater] = useQuery({
    query: FAMILY_INTAKE_LOGS_QUERY,
    variables: { familyId, type: 'WATER', dateStart: todayStartUtc, dateEnd: tomorrowStartUtc },
    pause: !familyId,
  })
  const [{ data: coffeeData, fetching: coffeeFetching }, refetchCoffee] = useQuery({
    query: FAMILY_INTAKE_LOGS_QUERY,
    variables: { familyId, type: 'COFFEE', dateStart: todayStartUtc, dateEnd: tomorrowStartUtc },
    pause: !familyId,
  })

  // 7-day history for the chart (no date filter, most recent 200)
  const [{ data: waterHistory }] = useQuery({
    query: FAMILY_INTAKE_LOGS_QUERY,
    variables: { familyId, type: 'WATER', limit: 200 },
    pause: !familyId,
  })
  const [{ data: coffeeHistory }] = useQuery({
    query: FAMILY_INTAKE_LOGS_QUERY,
    variables: { familyId, type: 'COFFEE', limit: 200 },
    pause: !familyId,
  })

  const waterLogs: GqlIntakeLog[] = waterData?.familyIntakeLogs ?? []
  const coffeeLogs: GqlIntakeLog[] = coffeeData?.familyIntakeLogs ?? []

  const totalWater = waterLogs.reduce((s, l) => s + l.amountMl, 0)
  const totalCoffee = coffeeLogs.reduce((s, l) => s + l.amountMl, 0)

  function doRefetch() {
    refetchWater({ requestPolicy: 'network-only' })
    refetchCoffee({ requestPolicy: 'network-only' })
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this log entry?')) return
    const res = await deleteIntakeLog({ id })
    if (res.error) toastManager.add({ title: 'Failed to delete' })
    else doRefetch()
  }

  function formatMl(ml: number) {
    return ml >= 1000 ? `${(ml / 1000).toFixed(1).replace(/\.0$/, '')} L` : `${Math.round(ml)} ml`
  }

  return (
    <div className="flex flex-col gap-6">
      {logType && (
        <LogIntakeDialog
          type={logType}
          familyId={familyId}
          members={members}
          onClose={() => setLogType(null)}
          onLogged={() => { doRefetch(); setLogType(null) }}
        />
      )}

      {/* Weekly chart */}
      <IntakeChart
        waterLogs={waterHistory?.familyIntakeLogs ?? []}
        coffeeLogs={coffeeHistory?.familyIntakeLogs ?? []}
        tz={tz}
      />

      {/* Summary cards */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border bg-card p-4 flex flex-col gap-1">
          <div className="flex items-center gap-2 text-blue-500 dark:text-blue-400">
            <GlassWaterIcon className="size-4 shrink-0" />
            <span className="text-sm font-medium">Water today</span>
          </div>
          <p className="text-2xl font-bold mt-1">{waterFetching ? '–' : formatMl(totalWater)}</p>
          <p className="text-xs text-muted-foreground">{waterLogs.length} log{waterLogs.length !== 1 ? 's' : ''}</p>
          <Button type="button" size="sm" className="mt-2" onClick={() => setLogType('WATER')}>
            <PlusIcon className="size-3.5" /> Log water
          </Button>
        </div>
        <div className="rounded-xl border bg-card p-4 flex flex-col gap-1">
          <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
            <CoffeeIcon className="size-4 shrink-0" />
            <span className="text-sm font-medium">Coffee today</span>
          </div>
          <p className="text-2xl font-bold mt-1">{coffeeFetching ? '–' : formatMl(totalCoffee)}</p>
          <p className="text-xs text-muted-foreground">{coffeeLogs.length} log{coffeeLogs.length !== 1 ? 's' : ''}</p>
          <Button type="button" size="sm" className="mt-2" onClick={() => setLogType('COFFEE')}>
            <PlusIcon className="size-3.5" /> Log coffee
          </Button>
        </div>
      </div>

      {/* Today's log */}
      {(waterLogs.length > 0 || coffeeLogs.length > 0) && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">Today's log</p>
          <div className="flex flex-col divide-y rounded-xl border overflow-hidden">
            {[...waterLogs, ...coffeeLogs]
              .sort((a, b) => b.loggedAt.localeCompare(a.loggedAt))
              .map((log) => (
                <div key={log.id} className="flex items-center gap-3 px-3 py-2.5 group">
                  <div className={cn(
                    'flex size-7 items-center justify-center rounded-full shrink-0',
                    log.type === 'WATER' ? 'bg-blue-100 dark:bg-blue-900/30 text-blue-500' : 'bg-amber-100 dark:bg-amber-900/30 text-amber-600',
                  )}>
                    {log.type === 'WATER' ? <GlassWaterIcon className="size-3.5" /> : <CoffeeIcon className="size-3.5" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-medium">{formatMl(log.amountMl)}</span>
                      <span className="text-xs text-muted-foreground">{log.type === 'WATER' ? 'water' : 'coffee'}</span>
                      {log.member && <span className="text-xs text-muted-foreground">· {log.member.displayName}</span>}
                    </div>
                    <div className="flex items-center gap-1">
                      <ClockIcon className="size-3 text-muted-foreground/50" />
                      <span className="text-xs text-muted-foreground">{formatGivenAt(log.loggedAt)}</span>
                      {log.notes && <span className="text-xs text-muted-foreground italic ml-1">{log.notes}</span>}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(log.id)}
                    className="opacity-0 group-hover:opacity-100 p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted transition-all"
                  >
                    <Trash2Icon className="size-3.5" />
                  </button>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export function HealthPage() {
  const { user } = useAuth()
  const membership = (user as any)?.memberships?.[0]
  const familyId: string = membership?.family?.id ?? ''
  const role: string = membership?.role ?? 'CHILD'
  const isPrivileged = role === 'OWNER' || role === 'PARENT' || role === 'GUARDIAN'

  const [{ data: familyData }] = useQuery({
    query: HEALTH_FAMILY_QUERY, variables: { familyId },
    pause: !familyId || !isPrivileged,
  })

  const [{ data, fetching }, refetch] = useQuery({
    query: FAMILY_MEDICATIONS_QUERY, variables: { familyId },
    pause: !familyId || !isPrivileged,
  })

  const [addMedOpen, setAddMedOpen] = useState(false)
  const [recordDoseOpen, setRecordDoseOpen] = useState(false)
  const [timelineRefetchToken, setTimelineRefetchToken] = useState(0)
  const doRefetch = useCallback(() => {
    refetch({ requestPolicy: 'network-only' })
    setTimelineRefetchToken((t) => t + 1)
  }, [refetch])

  const medications: GqlMedication[] = data?.familyMedications ?? []

  const members = useMemo<FamilyMember[]>(() =>
    (familyData?.family?.members ?? []).map((m: any) => ({
      id: m.user.id, displayName: m.user.displayName,
      avatarUrl: m.user.avatarUrl, accentColor: m.user.accentColor, alias: m.alias,
    }))
  , [familyData])

  const totalDue = useMemo(() => {
    let count = 0
    for (const med of medications) for (const asgn of med.assignments) if (asgn.active && isDueToday(asgn)) count++
    return count
  }, [medications])

  if (!familyId) return null

  if (!isPrivileged) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
        <ActivityIcon className="size-12 text-muted-foreground/40" />
        <p className="text-sm text-muted-foreground">Health data is only visible to parents and guardians.</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4 max-w-3xl">
      <Tabs defaultValue="timeline">
        {/* Tab bar + Record dose always visible */}
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <TabsList>
            <TabsTrigger value="timeline">
              <ClockIcon className="size-3.5" /> Timeline
            </TabsTrigger>
            <TabsTrigger value="medications">
              <PillIcon className="size-3.5" /> Medications
            </TabsTrigger>
            <TabsTrigger value="intake">
              <GlassWaterIcon className="size-3.5" /> Intake
            </TabsTrigger>
            <TabsTrigger value="biometrics">
              <ActivityIcon className="size-3.5" /> Biometrics
            </TabsTrigger>
          </TabsList>
          <Button type="button" size="sm" onClick={() => setRecordDoseOpen(true)}>
            <PlusIcon className="size-4" /> Record dose
          </Button>
        </div>

        {/* Timeline */}
        <TabsContent value="timeline" className="mt-4">
          {totalDue > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-orange-200 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/20 px-3 py-2 mb-4 text-sm text-orange-700 dark:text-orange-300">
              <AlertCircleIcon className="size-4 shrink-0" />
              {totalDue} scheduled dose{totalDue !== 1 ? 's' : ''} due today
            </div>
          )}
          <UnifiedTimeline familyId={familyId} members={members} refetchToken={timelineRefetchToken} />
        </TabsContent>

        {/* Medications library */}
        <TabsContent value="medications" className="mt-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Library</span>
            <Button type="button" size="sm" onClick={() => setAddMedOpen(true)}>
              <PlusIcon className="size-4" /> Add medication
            </Button>
          </div>
          {fetching && !data ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-xl" />)}
            </div>
          ) : medications.length === 0 ? (
            <Empty>
              <PillIcon className="size-10 text-muted-foreground/40" />
              <EmptyDescription>No medications yet. Add one to get started.</EmptyDescription>
            </Empty>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {medications.map(med => (
                <MedicationLibraryCard key={med.id} medication={med} members={members} familyId={familyId} refetch={doRefetch} />
              ))}
            </div>
          )}
        </TabsContent>

        {/* Intake */}
        <TabsContent value="intake" className="mt-4">
          <IntakeSection familyId={familyId} members={members} />
        </TabsContent>

        {/* Biometrics */}
        <TabsContent value="biometrics" className="mt-4 flex flex-col gap-4">
          {members.length === 0 ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : (
            members.map(member => <MemberBiometricsSection key={member.id} member={member} familyId={familyId} />)
          )}
        </TabsContent>
      </Tabs>

      {addMedOpen && (
        <MedicationFormDialog open familyId={familyId} onClose={() => setAddMedOpen(false)} onSaved={doRefetch} />
      )}
      <RecordDoseDialog
        open={recordDoseOpen}
        onClose={() => setRecordDoseOpen(false)}
        familyId={familyId}
        members={members}
        medications={medications}
        onLogged={doRefetch}
      />
    </div>
  )
}
