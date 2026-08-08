import { useState, useCallback, useMemo, useRef } from 'react'
import { useQuery, useMutation } from 'urql'
import { format, parseISO, isToday, startOfDay, endOfDay } from 'date-fns'
import {
  PillIcon, PlusIcon, CameraIcon, Trash2Icon, PencilIcon,
  ClockIcon, CheckCircle2Icon, AlertCircleIcon, ActivityIcon,
  ChevronDownIcon, ChevronUpIcon, ScaleIcon, RulerIcon, ThermometerIcon,
  ScanBarcodeIcon,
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
import { BarcodeScanner } from '@/components/barcode-scanner'
import {
  HEALTH_FAMILY_QUERY, FAMILY_MEDICATIONS_QUERY, MEMBER_HEALTH_METRICS_QUERY,
  CREATE_MEDICATION_MUTATION, UPDATE_MEDICATION_MUTATION, DELETE_MEDICATION_MUTATION,
  REQUEST_MEDICATION_PHOTO_UPLOAD_MUTATION,
  ASSIGN_MEDICATION_MUTATION, UPDATE_MEDICATION_ASSIGNMENT_MUTATION, DELETE_MEDICATION_ASSIGNMENT_MUTATION,
  LOG_MEDICATION_DOSE_MUTATION, DELETE_MEDICATION_LOG_MUTATION,
  LOG_HEALTH_METRIC_MUTATION, DELETE_HEALTH_METRIC_MUTATION,
  type GqlMedication, type GqlMedicationAssignment, type GqlMedicationLog, type GqlHealthMetric,
} from '@/lib/gql'

const API_BASE = import.meta.env.VITE_API_URL?.replace('/graphql', '') ?? ''

function medicationPhotoUrl(med: GqlMedication): string | null {
  return med.photoUrl ? `${API_BASE}${med.photoUrl}` : null
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function nowIso() {
  return new Date().toISOString().slice(0, 16) // "YYYY-MM-DDTHH:mm"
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
  const logsToday = asgn.logs.filter((l) => isToday(parseISO(l.givenAt)))
  return logsToday.length < asgn.scheduleTimes.length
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

// ─── Open Food Facts lookup ───────────────────────────────────────────────────

interface OFFProduct {
  product_name?: string
  brands?: string
  generic_name?: string
}

interface OFFSearchItem {
  value: string
  label: string
  manufacturer: string
  barcode: string
}

async function lookupBarcode(barcode: string): Promise<OFFProduct | null> {
  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v0/product/${barcode}.json`)
    const data = await res.json() as { status: number; product?: OFFProduct }
    return data.status === 1 ? (data.product ?? null) : null
  } catch {
    return null
  }
}

async function searchProducts(query: string): Promise<OFFSearchItem[]> {
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(query)}&action=process&json=1&page_size=8&fields=product_name,brands,code`
    )
    const data = await res.json() as { products?: Array<{ product_name?: string; brands?: string; code?: string }> }
    return (data.products ?? [])
      .filter((p) => p.product_name)
      .map((p) => ({
        value: p.code ?? p.product_name!,
        label: p.product_name!,
        manufacturer: p.brands ?? '',
        barcode: p.code ?? '',
      }))
  } catch {
    return []
  }
}

// ─── Medication form dialog ───────────────────────────────────────────────────

function MedicationFormDialog({
  open, onClose, familyId, existing, onSaved,
}: {
  open: boolean
  onClose: () => void
  familyId: string
  existing?: GqlMedication
  onSaved: () => void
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
    setScanning(false)
    setBarcode(code)
    setLookingUp(true)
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
      setSearchResults(results)
      setIsSearching(false)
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
          await fetch(uploadRes.data.requestMedicationPhotoUpload.uploadUrl, {
            method: 'PUT',
            body: photoFile,
            headers: { 'Content-Type': photoFile.type },
          })
        }
      }

      onSaved()
      onClose()
    } finally {
      setBusy(false)
    }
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
                  <Combobox
                    items={searchResults}
                    filter={() => true}
                    inputValue={name}
                    onInputValueChange={handleNameInput}
                    onValueChange={handleProductSelect}
                  >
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
                  <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Optional notes about this medication" />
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
                    {existing?.photoUrl && !photoFile && (
                      <img src={`${API_BASE}${existing.photoUrl}`} alt="Current" className="size-12 rounded object-cover border" />
                    )}
                    {photoFile && (
                      <img src={URL.createObjectURL(photoFile)} alt="Preview" className="size-12 rounded object-cover border" />
                    )}
                    <Button type="button" variant="outline" size="sm" onClick={() => document.getElementById('med-photo-input')?.click()}>
                      <CameraIcon className="size-3.5" /> {existing?.photoUrl || photoFile ? 'Change photo' : 'Add photo'}
                    </Button>
                    <input
                      id="med-photo-input"
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)}
                    />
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

type FamilyMember = { id: string; displayName: string; avatarUrl: string | null; accentColor: string; alias: string | null }

function AssignMedicationDialog({
  open, onClose, familyId, medication, members, existing, onSaved,
}: {
  open: boolean
  onClose: () => void
  familyId: string
  medication: GqlMedication
  members: FamilyMember[]
  existing?: GqlMedicationAssignment
  onSaved: () => void
}) {
  const [memberId, setMemberId] = useState(existing?.member.id ?? '')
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
        ? scheduleTimes.split(',').map(s => s.trim()).filter(Boolean)
        : undefined

      if (existing) {
        const res = await updateAssignment({
          id: existing.id,
          dosageAmount: dosageAmount.trim(),
          scheduleType,
          scheduleTimes: times,
          scheduleDays: scheduleType === 'SCHEDULED' ? scheduleDays || 'daily' : undefined,
          notes: notes || null,
          active,
        })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Save failed' }); return }
      } else {
        const res = await assignMedication({
          medicationId: medication.id,
          memberId,
          familyId,
          dosageAmount: dosageAmount.trim(),
          scheduleType,
          scheduleTimes: times,
          scheduleDays: scheduleType === 'SCHEDULED' ? scheduleDays || 'daily' : undefined,
          notes: notes || null,
        })
        if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Save failed' }); return }
      }

      onSaved()
      onClose()
    } finally {
      setBusy(false)
    }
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
              {!existing && (
                <Field>
                  <FieldLabel>Member *</FieldLabel>
                  <Select value={memberId} onValueChange={(v) => setMemberId(v ?? '')} items={members.map(m => ({ label: m.alias ?? m.displayName, value: m.id }))}>
                    <SelectTrigger><SelectValue placeholder="Select a member…" /></SelectTrigger>
                    <SelectPopup>
                      {members.map(m => <SelectItem key={m.id} value={m.id}>{m.alias ?? m.displayName}</SelectItem>)}
                    </SelectPopup>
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

// ─── Log dose dialog ──────────────────────────────────────────────────────────

function LogDoseDialog({
  open, onClose, assignment, onLogged,
}: {
  open: boolean
  onClose: () => void
  assignment: GqlMedicationAssignment
  onLogged: () => void
}) {
  const [amount, setAmount] = useState(assignment.dosageAmount)
  const [givenAt, setGivenAt] = useState(nowIso())
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [, logDose] = useMutation(LOG_MEDICATION_DOSE_MUTATION)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await logDose({ assignmentId: assignment.id, amount: amount.trim(), givenAt: new Date(givenAt).toISOString(), notes: notes || null })
      if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Log failed' }); return }
      toastManager.add({ title: 'Dose logged.' })
      onLogged()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose() }}>
      <DialogPopup className="w-full max-w-sm">
        <Form onSubmit={handleSave} className="contents">
          <DialogHeader>
            <DialogTitle>Log dose — {assignment.medication.name}</DialogTitle>
            <DialogDescription className="sr-only">Record when a dose was given</DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3">
              <Field>
                <FieldLabel>Amount given</FieldLabel>
                <Input value={amount} onChange={(e) => setAmount(e.target.value)} required />
              </Field>
              <Field>
                <FieldLabel>Date & time</FieldLabel>
                <Input type="datetime-local" value={givenAt} onChange={(e) => setGivenAt(e.target.value)} required />
              </Field>
              <Field>
                <FieldLabel>Notes</FieldLabel>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
              </Field>
            </div>
          </DialogPanel>
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="ghost" />}>Cancel</DialogClose>
            <Button type="submit" loading={busy}>Log dose</Button>
          </DialogFooter>
        </Form>
      </DialogPopup>
    </Dialog>
  )
}

// ─── Log metric dialog ────────────────────────────────────────────────────────

function LogMetricDialog({
  open, onClose, memberId, familyId, metricType, onLogged,
}: {
  open: boolean
  onClose: () => void
  memberId: string
  familyId: string
  metricType: 'WEIGHT' | 'HEIGHT' | 'TEMPERATURE'
  onLogged: () => void
}) {
  const [value, setValue] = useState('')
  const [unit, setUnit] = useState(defaultUnit(metricType))
  const [measuredAt, setMeasuredAt] = useState(nowIso())
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [, logMetric] = useMutation(LOG_HEALTH_METRIC_MUTATION)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    const num = parseFloat(value)
    if (isNaN(num)) return
    setBusy(true)
    try {
      const res = await logMetric({
        memberId, familyId, type: metricType,
        value: num, unit,
        measuredAt: new Date(measuredAt).toISOString(),
        notes: notes || null,
      })
      if (res.error) { toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Log failed' }); return }
      toastManager.add({ title: `${metricLabel(metricType)} logged.` })
      onLogged()
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const unitOptions: Record<string, string[]> = {
    WEIGHT: ['kg', 'lbs'],
    HEIGHT: ['cm', 'in'],
    TEMPERATURE: ['°C', '°F'],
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
                    <SelectPopup>
                      {unitOptions[metricType].map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}
                    </SelectPopup>
                  </Select>
                </div>
              </Field>
              <Field>
                <FieldLabel>Date & time</FieldLabel>
                <Input type="datetime-local" value={measuredAt} onChange={(e) => setMeasuredAt(e.target.value)} required />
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

// ─── Member medication card ───────────────────────────────────────────────────

function MemberMedicationSection({
  member, assignments, familyId, medications, refetch,
}: {
  member: FamilyMember
  assignments: GqlMedicationAssignment[]
  familyId: string
  medications: GqlMedication[]
  refetch: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const [loggingAssignment, setLoggingAssignment] = useState<GqlMedicationAssignment | null>(null)
  const [editingAssignment, setEditingAssignment] = useState<GqlMedicationAssignment | null>(null)
  const [addAssignOpen, setAddAssignOpen] = useState(false)
  const [addAssignMed, setAddAssignMed] = useState<GqlMedication | null>(null)

  const [, deleteAssignment] = useMutation(DELETE_MEDICATION_ASSIGNMENT_MUTATION)
  const [, deleteLog] = useMutation(DELETE_MEDICATION_LOG_MUTATION)

  const name = member.alias ?? member.displayName
  const initials = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
  const dueCount = assignments.filter(a => a.active && isDueToday(a)).length

  async function handleDeleteAssignment(id: string) {
    if (!confirm('Remove this medication assignment?')) return
    const res = await deleteAssignment({ id })
    if (res.error) toastManager.add({ title: 'Failed to remove' })
    else refetch()
  }

  async function handleDeleteLog(id: string) {
    if (!confirm('Delete this log entry?')) return
    const res = await deleteLog({ id })
    if (res.error) toastManager.add({ title: 'Failed to delete' })
    else refetch()
  }

  return (
    <>
      {loggingAssignment && (
        <LogDoseDialog
          open
          onClose={() => setLoggingAssignment(null)}
          assignment={loggingAssignment}
          onLogged={refetch}
        />
      )}
      {editingAssignment && (
        <AssignMedicationDialog
          open
          onClose={() => setEditingAssignment(null)}
          familyId={familyId}
          medication={medications.find(m => m.id === editingAssignment.medication.id)!}
          members={[member]}
          existing={editingAssignment}
          onSaved={refetch}
        />
      )}
      {addAssignOpen && addAssignMed && (
        <AssignMedicationDialog
          open
          onClose={() => { setAddAssignOpen(false); setAddAssignMed(null) }}
          familyId={familyId}
          medication={addAssignMed}
          members={[member]}
          onSaved={refetch}
        />
      )}

      <div className="rounded-xl border bg-card overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors"
        >
          <Avatar className="size-7 shrink-0">
            {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={name} />}
            <AvatarFallback className="text-xs text-white font-bold" style={{ backgroundColor: member.accentColor }}>
              {initials}
            </AvatarFallback>
          </Avatar>
          <span className="font-semibold text-sm flex-1 text-left">{name}</span>
          {dueCount > 0 && (
            <Badge variant="destructive" className="text-xs">{dueCount} due today</Badge>
          )}
          <span className="text-xs text-muted-foreground">{assignments.length} med{assignments.length !== 1 ? 's' : ''}</span>
          {expanded ? <ChevronUpIcon className="size-4 text-muted-foreground shrink-0" /> : <ChevronDownIcon className="size-4 text-muted-foreground shrink-0" />}
        </button>

        {expanded && (
          <div className="border-t divide-y">
            {assignments.length === 0 ? (
              <p className="text-sm text-muted-foreground px-4 py-3">No medications assigned.</p>
            ) : assignments.map((asgn) => {
              const due = asgn.active && isDueToday(asgn)
              const photo = asgn.medication.photoUrl ? `${API_BASE}${asgn.medication.photoUrl}` : null
              const lastLog = asgn.logs[0]

              return (
                <div key={asgn.id} className={`px-4 py-3 flex gap-3 ${!asgn.active ? 'opacity-50' : ''}`}>
                  {photo ? (
                    <img src={photo} alt={asgn.medication.name} className="size-10 rounded-lg object-cover border shrink-0" />
                  ) : (
                    <div className="size-10 rounded-lg bg-muted flex items-center justify-center shrink-0">
                      <PillIcon className="size-5 text-muted-foreground" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{asgn.medication.name}</p>
                        <p className="text-xs text-muted-foreground">{asgn.dosageAmount} · {scheduleLabel(asgn)}</p>
                        {asgn.notes && <p className="text-xs text-muted-foreground italic">{asgn.notes}</p>}
                        {lastLog && (
                          <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                            <CheckCircle2Icon className="size-3 text-green-500" />
                            Last: {formatGivenAt(lastLog.givenAt)} by {lastLog.loggedBy.displayName}
                          </p>
                        )}
                        {due && (
                          <p className="text-xs text-orange-600 dark:text-orange-400 flex items-center gap-1 mt-0.5">
                            <AlertCircleIcon className="size-3" /> Due today
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button type="button" size="sm" variant="outline" className="text-xs h-7" onClick={() => setLoggingAssignment(asgn)}>
                          <ClockIcon className="size-3" /> Log dose
                        </Button>
                        <Button type="button" size="icon-sm" variant="ghost" onClick={() => setEditingAssignment(asgn)}>
                          <PencilIcon className="size-3.5" />
                        </Button>
                        <Button type="button" size="icon-sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => handleDeleteAssignment(asgn.id)}>
                          <Trash2Icon className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    {asgn.logs.length > 0 && (
                      <details className="mt-2">
                        <summary className="text-xs text-muted-foreground cursor-pointer select-none">
                          Recent doses ({asgn.logs.length})
                        </summary>
                        <div className="mt-1 flex flex-col gap-1">
                          {asgn.logs.map(log => (
                            <div key={log.id} className="text-xs flex items-center gap-2 text-muted-foreground">
                              <span className="shrink-0">{formatGivenAt(log.givenAt)}</span>
                              <span>{log.amount}</span>
                              <span>by {log.loggedBy.displayName}</span>
                              {log.notes && <span className="italic">{log.notes}</span>}
                              <button
                                type="button"
                                className="ml-auto text-destructive hover:text-destructive/80"
                                onClick={() => handleDeleteLog(log.id)}
                                title="Delete log entry"
                              >
                                <Trash2Icon className="size-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                </div>
              )
            })}

            <div className="px-4 py-2 flex flex-wrap gap-2">
              {medications.map(med => {
                const alreadyAssigned = assignments.some(a => a.medication.id === med.id && a.active)
                if (alreadyAssigned) return null
                return (
                  <Button key={med.id} type="button" variant="outline" size="sm" className="text-xs h-7"
                    onClick={() => { setAddAssignMed(med); setAddAssignOpen(true) }}>
                    <PlusIcon className="size-3" /> {med.name}
                  </Button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

// ─── Biometrics section ───────────────────────────────────────────────────────

function MemberBiometricsSection({
  member, familyId,
}: {
  member: FamilyMember
  familyId: string
}) {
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
  const initials = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)

  async function handleDelete(id: string) {
    if (!confirm('Delete this measurement?')) return
    const res = await deleteMetric({ id })
    if (res.error) toastManager.add({ title: 'Failed to delete' })
    else refetch({ requestPolicy: 'network-only' })
  }

  return (
    <>
      {logOpen && (
        <LogMetricDialog
          open
          onClose={() => setLogOpen(false)}
          memberId={member.id}
          familyId={familyId}
          metricType={logType}
          onLogged={() => refetch({ requestPolicy: 'network-only' })}
        />
      )}

      <div className="rounded-xl border bg-card overflow-hidden">
        <button
          type="button"
          onClick={() => setExpanded(e => !e)}
          className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors"
        >
          <Avatar className="size-7 shrink-0">
            {member.avatarUrl && <AvatarImage src={member.avatarUrl} alt={name} />}
            <AvatarFallback className="text-xs text-white font-bold" style={{ backgroundColor: member.accentColor }}>
              {initials}
            </AvatarFallback>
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
              <div className="flex flex-col gap-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-16 w-full" />
              </div>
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
                              <button type="button" className="ml-auto text-destructive" onClick={() => handleDelete(m.id)}>
                                <Trash2Icon className="size-3" />
                              </button>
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

// ─── Medication library card ──────────────────────────────────────────────────

function MedicationLibraryCard({
  medication, members, familyId, refetch,
}: {
  medication: GqlMedication
  members: FamilyMember[]
  familyId: string
  refetch: () => void
}) {
  const [editOpen, setEditOpen] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  const [, deleteMedication] = useMutation(DELETE_MEDICATION_MUTATION)
  const photo = medicationPhotoUrl(medication)

  async function handleDelete() {
    if (!confirm(`Delete "${medication.name}"? This will also remove all assignments and logs.`)) return
    const res = await deleteMedication({ id: medication.id })
    if (res.error) toastManager.add({ title: res.error.graphQLErrors[0]?.message ?? 'Delete failed' })
    else refetch()
  }

  return (
    <>
      {editOpen && (
        <MedicationFormDialog open familyId={familyId} existing={medication} onClose={() => setEditOpen(false)} onSaved={refetch} />
      )}
      {assignOpen && (
        <AssignMedicationDialog open familyId={familyId} medication={medication} members={members} onClose={() => setAssignOpen(false)} onSaved={refetch} />
      )}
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
          {medication.barcode && <p className="text-xs text-muted-foreground font-mono">{medication.barcode}</p>}
          {medication.description && <p className="text-xs text-muted-foreground line-clamp-2">{medication.description}</p>}
          <div className="flex flex-wrap gap-1 mt-1">
            {medication.assignments.filter(a => a.active).map(a => (
              <Badge key={a.id} variant="secondary" className="text-xs">
                {a.member.displayName}
              </Badge>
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

// ─── Main page ────────────────────────────────────────────────────────────────

export function HealthPage() {
  const { user } = useAuth()
  const membership = (user as any)?.memberships?.[0]
  const familyId: string = membership?.family?.id ?? ''
  const role: string = membership?.role ?? 'CHILD'
  const isPrivileged = role === 'OWNER' || role === 'PARENT' || role === 'GUARDIAN'

  const [{ data: familyData }] = useQuery({
    query: HEALTH_FAMILY_QUERY,
    variables: { familyId },
    pause: !familyId || !isPrivileged,
  })

  const [{ data, fetching }, refetch] = useQuery({
    query: FAMILY_MEDICATIONS_QUERY,
    variables: { familyId },
    pause: !familyId || !isPrivileged,
  })

  const [addMedOpen, setAddMedOpen] = useState(false)

  const doRefetch = useCallback(() => refetch({ requestPolicy: 'network-only' }), [refetch])

  const medications: GqlMedication[] = data?.familyMedications ?? []

  // All family members from the family query
  const members = useMemo<FamilyMember[]>(() => {
    return (familyData?.family?.members ?? []).map((m: any) => ({
      id: m.user.id,
      displayName: m.user.displayName,
      avatarUrl: m.user.avatarUrl,
      accentColor: m.user.accentColor,
      alias: m.alias,
    }))
  }, [familyData])

  // Per-member assignments map
  const assignmentsByMember = useMemo(() => {
    const map = new Map<string, GqlMedicationAssignment[]>()
    for (const med of medications) {
      for (const asgn of med.assignments) {
        const existing = map.get(asgn.member.id) ?? []
        map.set(asgn.member.id, [...existing, asgn])
      }
    }
    return map
  }, [medications])

  const totalDue = useMemo(() => {
    let count = 0
    for (const med of medications) {
      for (const asgn of med.assignments) {
        if (asgn.active && isDueToday(asgn)) count++
      }
    }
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
    <div className="flex flex-col gap-6 max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ActivityIcon className="size-6 text-primary" /> Health
          </h1>
          {totalDue > 0 && (
            <p className="text-sm text-orange-600 dark:text-orange-400 flex items-center gap-1.5 mt-1">
              <AlertCircleIcon className="size-4" />
              {totalDue} scheduled dose{totalDue !== 1 ? 's' : ''} due today
            </p>
          )}
        </div>
      </div>

      <Tabs defaultValue="medications">
        <TabsList>
          <TabsTrigger value="medications">
            <PillIcon className="size-4" /> Medications
          </TabsTrigger>
          <TabsTrigger value="biometrics">
            <ActivityIcon className="size-4" /> Biometrics
          </TabsTrigger>
        </TabsList>

        {/* ── Medications tab ── */}
        <TabsContent value="medications" className="flex flex-col gap-6 mt-4">
          {/* Library */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-base font-semibold">Medication library</h2>
              <Button type="button" size="sm" onClick={() => setAddMedOpen(true)}>
                <PlusIcon className="size-4" /> Add medication
              </Button>
            </div>

            {addMedOpen && (
              <MedicationFormDialog open familyId={familyId} onClose={() => setAddMedOpen(false)} onSaved={doRefetch} />
            )}

            {fetching ? (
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
          </section>

          {/* Per-member sections */}
          {members.length > 0 && (
            <section>
              <h2 className="text-base font-semibold mb-3">By member</h2>
              <div className="flex flex-col gap-3">
                {members.map(member => (
                  <MemberMedicationSection
                    key={member.id}
                    member={member}
                    assignments={assignmentsByMember.get(member.id) ?? []}
                    familyId={familyId}
                    medications={medications}
                    refetch={doRefetch}
                  />
                ))}
              </div>
            </section>
          )}
        </TabsContent>

        {/* ── Biometrics tab ── */}
        <TabsContent value="biometrics" className="flex flex-col gap-4 mt-4">
          {members.length === 0 ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : (
            members.map(member => (
              <MemberBiometricsSection key={member.id} member={member} familyId={familyId} />
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
