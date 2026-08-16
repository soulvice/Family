// Raw row types as returned by node:sqlite (snake_case columns)

export interface DbUser {
  id: string
  email: string | null
  password_hash: string
  display_name: string
  avatar_url: string | null
  accent_color: string
  pin_hash: string | null
  timezone: string | null
  birthday: string | null
  created_at: string
  updated_at: string
}

export interface DbRefreshToken {
  id: string
  token: string
  user_id: string
  expires_at: string
  created_at: string
}

export interface DbFamily {
  id: string
  name: string
  address: string | null
  lat: number | null
  lng: number | null
  created_at: string
  updated_at: string
}

export interface DbFamilyMember {
  id: string
  family_id: string
  user_id: string
  role: 'OWNER' | 'PARENT' | 'GUARDIAN' | 'CHILD'
  points: number
  alias: string | null
  immich_person_id: string | null
  joined_at: string
}

export interface DbInviteToken {
  id: string
  family_id: string
  email: string
  token: string
  role: string
  expires_at: string
  used_at: string | null
  created_at: string
}

export interface DbCalendar {
  id: string
  family_id: string
  owner_id: string | null
  name: string
  color: string
  cal_dav_uid: string
  created_at: string
  updated_at: string
}

export interface DbCalendarEvent {
  id: string
  calendar_id: string
  title: string
  description: string | null
  location: string | null
  start: string
  end: string
  all_day: number // 0 | 1
  recurrence: string | null
  exceptions: string | null
  color: string | null
  ical_uid: string
  created_at: string
  updated_at: string
}

export interface DbReminder {
  id: string
  owner_id: string
  title: string
  notes: string | null
  due_at: string | null
  done: number // 0 | 1
  done_at: string | null
  ical_uid: string
  created_at: string
  updated_at: string
}

export interface DbChore {
  id: string
  family_id: string
  title: string
  description: string | null
  point_value: number
  recurrence: string | null
  is_core: number // 0 | 1
  is_multi: number // 0 | 1
  created_at: string
  updated_at: string
}

export interface DbChoreAssignment {
  id: string
  chore_id: string
  assignee_id: string
  status: 'PENDING' | 'COMPLETED' | 'APPROVED' | 'REJECTED'
  due_at: string | null
  completed_at: string | null
  approved_at: string | null
  approved_by: string | null
  points_awarded: number | null
  created_at: string
  updated_at: string
}

export interface DbPrize {
  id: string
  family_id: string
  title: string
  description: string | null
  point_cost: number
  claimed_by: string | null
  claimed_at: string | null
  created_at: string
  updated_at: string
}

export interface DbFolder {
  id: string
  family_id: string
  name: string
  parent_id: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface DbFile {
  id: string
  family_id: string
  folder_id: string | null
  uploaded_by: string
  name: string
  s3_key: string
  bucket: string
  size: number
  mime_type: string
  created_at: string
  updated_at: string
  expires_at: string | null
  deleted_at: string | null
  password_hash: string | null
  restricted_to_user_id: string | null
}

export interface DbFileShare {
  id: string
  file_id: string
  shared_with_id: string | null
  can_write: number // 0 | 1
  created_at: string
}

export interface DbMedication {
  id: string
  family_id: string
  name: string
  description: string | null
  manufacturer: string | null
  barcode: string | null
  photo_s3_key: string | null
  photo_bucket: string | null
  created_by: string
  created_at: string
  updated_at: string
}

export interface DbMedicationAssignment {
  id: string
  medication_id: string
  member_id: string
  family_id: string
  dosage_amount: string
  schedule_type: 'SCHEDULED' | 'PRN'
  schedule_times: string | null // JSON array of "HH:MM"
  schedule_days: string | null  // "daily", "weekdays", "weekends", or JSON array
  notes: string | null
  active: number // 0 | 1
  created_at: string
  updated_at: string
}

export interface DbMedicationLog {
  id: string
  assignment_id: string
  logged_by: string
  amount: string
  given_at: string
  notes: string | null
  created_at: string
}

export interface DbFileLink {
  id: string
  file_id: string
  created_by: string
  created_at: string
  expires_at: string | null
}

export interface DbEmailIngestLog {
  id: string
  message_uid: string
  mailbox: string
  subject: string | null
  from_address: string | null
  processed_at: string
  result: string
  detail: string | null
}

export interface DbHealthMetric {
  id: string
  member_id: string
  family_id: string
  type: 'WEIGHT' | 'HEIGHT' | 'TEMPERATURE'
  value: number
  unit: string
  measured_at: string
  logged_by: string
  notes: string | null
  created_at: string
}

export interface DbAdHocDoseLog {
  id: string
  medication_id: string
  member_id: string | null
  logged_by: string
  amount: string
  given_at: string
  notes: string | null
  created_at: string
}

export interface DbIntakeLog {
  id: string
  family_id: string
  logged_by: string
  member_id: string | null
  type: 'WATER' | 'COFFEE'
  amount_ml: number
  logged_at: string
  notes: string | null
  created_at: string
}

export interface DbNote {
  id: string
  family_id: string
  created_by: string
  title: string | null
  content: string | null
  type: 'NOTE' | 'LIST'
  visibility: 'PRIVATE' | 'PARENTS' | 'MEMBER' | 'CHILDREN' | 'FAMILY'
  target_user_id: string | null
  color: string | null
  pinned: number // 0 | 1
  created_at: string
  updated_at: string
}

export interface DbNoteItem {
  id: string
  note_id: string
  content: string
  checked: number // 0 | 1
  checked_by: string | null
  checked_at: string | null
  position: number
  created_at: string
}
