// Typed GraphQL operation strings shared across the app

export const ME_QUERY = `
  query Me {
    me {
      id
      email
      displayName
      avatarUrl
      accentColor
      pinSet
      timezone
      memberships {
        id
        role
        points
        alias
        family {
          id
          name
        }
      }
    }
  }
`

const USER_FIELDS = `
  id
  email
  displayName
  avatarUrl
  accentColor
  pinSet
  timezone
  memberships {
    id
    role
    points
    alias
    family {
      id
      name
    }
  }
`

export const LOGIN_MUTATION = `
  mutation Login($email: String!, $password: String!) {
    login(input: { email: $email, password: $password }) {
      accessToken
      user { ${USER_FIELDS} }
    }
  }
`

export const REGISTER_MUTATION = `
  mutation Register($email: String!, $password: String!, $displayName: String!) {
    register(input: { email: $email, password: $password, displayName: $displayName }) {
      accessToken
      user { ${USER_FIELDS} }
    }
  }
`

export const REFRESH_TOKEN_MUTATION = `
  mutation RefreshToken {
    refreshToken {
      accessToken
      user { ${USER_FIELDS} }
    }
  }
`

export const LOGIN_BY_ID_MUTATION = `
  mutation LoginById($userId: ID!, $password: String!) {
    loginById(userId: $userId, password: $password) {
      accessToken
      user { ${USER_FIELDS} }
    }
  }
`

export const LOGIN_WITH_PIN_MUTATION = `
  mutation LoginWithPin($userId: ID!, $pin: String!) {
    loginWithPin(userId: $userId, pin: $pin) {
      accessToken
      user { ${USER_FIELDS} }
    }
  }
`

export const IS_SETUP_QUERY = `
  query IsSetup {
    isSetup
  }
`

export const PUBLIC_MEMBERS_QUERY = `
  query PublicMembers {
    publicMembers {
      id
      displayName
      avatarUrl
      accentColor
      pinSet
    }
  }
`

export const SET_PIN_MUTATION = `
  mutation SetPin($pin: String) {
    setPin(pin: $pin)
  }
`

export const UPDATE_PROFILE_MUTATION = `
  mutation UpdateProfile($displayName: String, $accentColor: String, $avatarUrl: String, $timezone: String) {
    updateProfile(displayName: $displayName, accentColor: $accentColor, avatarUrl: $avatarUrl, timezone: $timezone) {
      id
      email
      displayName
      avatarUrl
      accentColor
      pinSet
      timezone
    }
  }
`

export const FAMILY_MEMBERS_QUERY = `
  query FamilyMembers($familyId: ID!) {
    family(id: $familyId) {
      id
      name
      members {
        id
        role
        points
        alias
        immichPersonId
        user {
          id
          displayName
          email
          avatarUrl
          accentColor
          pinSet
          birthday
        }
      }
    }
  }
`

export const CREATE_FAMILY_MEMBER_MUTATION = `
  mutation CreateFamilyMember(
    $familyId: ID!
    $displayName: String!
    $email: String
    $pin: String!
    $role: MemberRole
    $accentColor: String
    $birthday: String
  ) {
    createFamilyMember(
      familyId: $familyId
      displayName: $displayName
      email: $email
      pin: $pin
      role: $role
      accentColor: $accentColor
      birthday: $birthday
    ) {
      id
      role
      user {
        id
        displayName
        email
        avatarUrl
        accentColor
        pinSet
        birthday
      }
    }
  }
`

export const ADMIN_UPDATE_USER_MUTATION = `
  mutation AdminUpdateUser($userId: ID!, $displayName: String, $email: String, $accentColor: String, $birthday: String) {
    adminUpdateUser(userId: $userId, displayName: $displayName, email: $email, accentColor: $accentColor, birthday: $birthday) {
      id
      displayName
      email
      avatarUrl
      accentColor
      pinSet
      birthday
    }
  }
`

export const ADMIN_RESET_PASSWORD_MUTATION = `
  mutation AdminResetPassword($userId: ID!, $password: String!) {
    adminResetPassword(userId: $userId, password: $password)
  }
`

export const ADMIN_RESET_PIN_MUTATION = `
  mutation AdminResetPin($userId: ID!, $pin: String) {
    adminResetPin(userId: $userId, pin: $pin)
  }
`

export const UPDATE_MEMBER_ALIAS_MUTATION = `
  mutation UpdateMemberAlias($memberId: ID!, $alias: String) {
    updateMemberAlias(memberId: $memberId, alias: $alias) {
      id
      alias
    }
  }
`

export const REMOVE_MEMBER_MUTATION = `
  mutation RemoveMember($memberId: ID!) {
    removeMember(memberId: $memberId)
  }
`

export const REQUEST_AVATAR_UPLOAD_MUTATION = `
  mutation RequestAvatarUpload($mimeType: String) {
    requestAvatarUpload(mimeType: $mimeType) {
      file { downloadUrl }
      uploadUrl
    }
  }
`

export const ADMIN_REQUEST_AVATAR_UPLOAD_MUTATION = `
  mutation AdminRequestAvatarUpload($userId: ID!, $mimeType: String) {
    adminRequestAvatarUpload(userId: $userId, mimeType: $mimeType) {
      file { downloadUrl }
      uploadUrl
    }
  }
`

export const LOGOUT_MUTATION = `
  mutation Logout {
    logout
  }
`

export const CREATE_FAMILY_MUTATION = `
  mutation CreateFamily($name: String!) {
    createFamily(name: $name) {
      id
      name
    }
  }
`

export const INVITE_MEMBER_MUTATION = `
  mutation InviteMember($familyId: ID!, $email: String!, $role: MemberRole!) {
    inviteMember(familyId: $familyId, email: $email, role: $role)
  }
`

export const MY_FAMILIES_QUERY = `
  query MyFamilies {
    myFamilies {
      id
      name
      members {
        id
        role
        points
        alias
        user {
          id
          displayName
          avatarUrl
        }
      }
      leaderboard {
        rank
        points
        member {
          alias
          user {
            id
            displayName
            avatarUrl
          }
        }
      }
    }
  }
`

export const DASHBOARD_QUERY = `
  query Dashboard {
    myFamilies {
      id
      name
      calendars {
        id
        name
        color
        owner {
          id
          displayName
        }
        events {
          id
          title
          start
          end
          allDay
          recurrence
          exceptions
          color
        }
      }
      members {
        id
        role
        alias
        user { id displayName avatarUrl accentColor birthday }
      }
      leaderboard {
        rank
        points
        member {
          alias
          user {
            id
            displayName
            avatarUrl
          }
        }
      }
      chores {
        id
        title
        assignments {
          id
          status
          assignee {
            id
          }
        }
      }
    }
  }
`

export const FAMILY_CALENDARS_QUERY = `
  query FamilyCalendars($familyId: ID!, $from: DateTime!, $to: DateTime!) {
    family(id: $familyId) {
      id
      name
      calendars {
        id
        name
        color
        events(from: $from, to: $to) {
          id
          title
          description
          location
          start
          end
          allDay
          recurrence
          exceptions
          color
        }
      }
    }
  }
`

export const ALL_FAMILY_CALENDARS_QUERY = `
  query AllFamilyCalendars($familyId: ID!) {
    family(id: $familyId) {
      id
      name
      members {
        alias
        user { id displayName avatarUrl accentColor birthday }
      }
      calendars {
        id
        name
        color
        owner {
          id
          displayName
          accentColor
        }
        events {
          id
          title
          description
          location
          start
          end
          allDay
          recurrence
          exceptions
          color
        }
      }
    }
  }
`

export const REMINDERS_QUERY = `
  query Reminders($done: Boolean) {
    reminders(done: $done) {
      id
      title
      notes
      dueAt
      done
      doneAt
      createdAt
    }
  }
`

export const FAMILY_REMINDERS_QUERY = `
  query FamilyReminders($familyId: ID!) {
    familyReminders(familyId: $familyId) {
      id
      title
      notes
      dueAt
      done
      doneAt
      createdAt
      owner {
        id
        displayName
        avatarUrl
        accentColor
      }
    }
  }
`

export const CREATE_REMINDER_MUTATION = `
  mutation CreateReminder($input: CreateReminderInput!) {
    createReminder(input: $input) {
      id
      title
      notes
      dueAt
      done
      doneAt
      createdAt
    }
  }
`

export const UPDATE_REMINDER_MUTATION = `
  mutation UpdateReminder($id: ID!, $title: String, $notes: String, $dueAt: DateTime) {
    updateReminder(id: $id, title: $title, notes: $notes, dueAt: $dueAt) {
      id
      title
      notes
      dueAt
      done
      doneAt
      createdAt
    }
  }
`

export const TOGGLE_REMINDER_MUTATION = `
  mutation ToggleReminder($id: ID!) {
    toggleReminder(id: $id) {
      id
      done
      doneAt
    }
  }
`

export const DELETE_REMINDER_MUTATION = `
  mutation DeleteReminder($id: ID!) {
    deleteReminder(id: $id)
  }
`

export const CREATE_EVENT_MUTATION = `
  mutation CreateEvent($input: CreateEventInput!) {
    createEvent(input: $input) {
      id
      title
      description
      location
      start
      end
      allDay
      recurrence
      exceptions
      color
    }
  }
`

export const UPDATE_EVENT_MUTATION = `
  mutation UpdateEvent($id: ID!, $input: UpdateEventInput!) {
    updateEvent(id: $id, input: $input) {
      id
      calendarId
      title
      description
      location
      start
      end
      allDay
      recurrence
      exceptions
      color
    }
  }
`

export const DELETE_EVENT_MUTATION = `
  mutation DeleteEvent($id: ID!) {
    deleteEvent(id: $id)
  }
`

export const DELETE_OCCURRENCE_MUTATION = `
  mutation DeleteOccurrence($id: ID!, $date: String!) {
    deleteOccurrence(id: $id, date: $date) {
      id
      calendarId
      title
      description
      location
      start
      end
      allDay
      recurrence
      exceptions
      color
    }
  }
`

export const FAMILY_CALENDARS_SETTINGS_QUERY = `
  query FamilyCalendarsSettings($familyId: ID!) {
    family(id: $familyId) {
      id
      name
      members {
        id
        alias
        user { id displayName accentColor }
      }
      calendars {
        id
        name
        color
        owner { id displayName accentColor }
      }
    }
  }
`

export const CREATE_CALENDAR_MUTATION = `
  mutation CreateCalendar($familyId: ID!, $name: String!, $color: String) {
    createCalendar(familyId: $familyId, name: $name, color: $color) {
      id
      name
      color
      owner { id displayName accentColor }
    }
  }
`

export const UPDATE_CALENDAR_MUTATION = `
  mutation UpdateCalendar($id: ID!, $name: String, $color: String) {
    updateCalendar(id: $id, name: $name, color: $color) {
      id
      name
      color
      owner { id displayName accentColor }
    }
  }
`

export const DELETE_CALENDAR_MUTATION = `
  mutation DeleteCalendar($id: ID!) {
    deleteCalendar(id: $id)
  }
`

export const CLEAR_CALENDAR_MUTATION = `
  mutation ClearCalendar($id: ID!) {
    clearCalendar(id: $id)
  }
`

export const S3_CONFIG_QUERY = `
  query S3Config {
    s3Config {
      endpoint
      bucket
      region
      accessKeyId
      secretAccessKeySet
    }
  }
`

export const UPDATE_S3_CONFIG_MUTATION = `
  mutation UpdateS3Config($input: S3ConfigInput!) {
    updateS3Config(input: $input) {
      endpoint
      bucket
      region
      accessKeyId
      secretAccessKeySet
    }
  }
`

export const TEST_S3_CONNECTION_MUTATION = `
  mutation TestS3Connection {
    testS3Connection
  }
`

export const IMMICH_CONFIG_QUERY = `
  query ImmichConfig {
    immichConfig { url apiKeySet }
  }
`

export const UPDATE_IMMICH_CONFIG_MUTATION = `
  mutation UpdateImmichConfig($input: ImmichConfigInput!) {
    updateImmichConfig(input: $input) { url apiKeySet }
  }
`

export const IMMICH_ALBUMS_QUERY = `
  query ImmichAlbums {
    immichAlbums {
      id albumName description albumThumbnailAssetId assetCount
    }
  }
`

export const IMMICH_ALBUM_QUERY = `
  query ImmichAlbum($id: ID!) {
    immichAlbum(id: $id) {
      id albumName description albumThumbnailAssetId
      assets { id originalFileName type localDateTime }
    }
  }
`

export interface GqlImmichConfig {
  url: string | null
  apiKeySet: boolean
}

export interface GqlImmichAlbum {
  id: string
  albumName: string
  description: string | null
  albumThumbnailAssetId: string | null
  assetCount: number
}

export interface GqlImmichAsset {
  id: string
  originalFileName: string
  type: string
  localDateTime: string | null
}

export const IMMICH_BASE_URL_QUERY = `
  query ImmichBaseUrl {
    immichBaseUrl
  }
`

export interface GqlImmichAlbumDetail extends Omit<GqlImmichAlbum, 'assetCount'> {
  assets: GqlImmichAsset[]
}

export interface GqlS3Config {
  endpoint: string | null
  bucket: string
  region: string
  accessKeyId: string | null
  secretAccessKeySet: boolean
}

export const ACCEPT_INVITE_MUTATION = `
  mutation AcceptInvite($token: String!) {
    acceptInvite(token: $token) {
      id
      role
      family {
        id
        name
      }
    }
  }
`

export const EVENT_CHANGED_SUBSCRIPTION = `
  subscription EventChanged($calendarId: ID!) {
    eventChanged(calendarId: $calendarId) {
      action
      event {
        id
        title
        description
        location
        start
        end
        allDay
        recurrence
        exceptions
        color
      }
    }
  }
`

// TypeScript types matching the API schema
export interface GqlUser {
  id: string
  email: string | null
  displayName: string
  avatarUrl: string | null
  accentColor: string
  pinSet: boolean
  timezone: string | null
  memberships?: Array<{
    id: string
    role: 'OWNER' | 'PARENT' | 'GUARDIAN' | 'CHILD'
    points: number
    alias: string | null
    family: { id: string; name: string }
  }>
}

export interface GqlFamilyMemberWithUser {
  id: string
  role: 'OWNER' | 'PARENT' | 'GUARDIAN' | 'CHILD'
  points: number
  alias: string | null
  immichPersonId: string | null
  user: {
    id: string
    displayName: string
    email: string | null
    avatarUrl: string | null
    accentColor: string
    pinSet: boolean
    birthday: string | null
  }
}

export interface GqlCalendarInfo {
  id: string
  name: string
  color: string
  owner: { id: string; displayName: string; accentColor: string } | null
}

export interface GqlPublicMember {
  id: string
  displayName: string
  avatarUrl: string | null
  accentColor: string
  pinSet: boolean
}

export interface GqlMembership {
  id: string
  role: 'OWNER' | 'PARENT' | 'GUARDIAN' | 'CHILD'
  points: number
  family: { id: string; name: string }
}

export interface GqlFamily {
  id: string
  name: string
  members: GqlFamilyMember[]
  leaderboard: GqlLeaderboardEntry[]
  chores: GqlChore[]
}

export interface GqlFamilyMember {
  id: string
  role: 'OWNER' | 'PARENT' | 'GUARDIAN' | 'CHILD'
  points: number
  alias: string | null
  user: GqlUser
}

export interface GqlLeaderboardEntry {
  rank: number
  points: number
  member: { alias: string | null; user: GqlUser }
}

export interface GqlCalendar {
  id: string
  name: string
  color: string
  owner: { id: string; displayName: string; accentColor: string } | null
  events: GqlEvent[]
}

export interface GqlEvent {
  id: string
  calendarId?: string
  title: string
  description: string | null
  location: string | null
  start: string
  end: string
  allDay: boolean
  recurrence: string | null
  exceptions: string | null
  color: string | null
}

export interface GqlChore {
  id: string
  title: string
  assignments: { id: string; status: string; assignee: { id: string } }[]
}

export interface GqlEventChangedPayload {
  action: 'CREATED' | 'UPDATED' | 'DELETED'
  event: GqlEvent
}

export interface GqlReminder {
  id: string
  title: string
  notes: string | null
  dueAt: string | null
  done: boolean
  doneAt: string | null
  createdAt: string
}

export interface GqlReminderWithOwner extends GqlReminder {
  owner: {
    id: string
    displayName: string
    avatarUrl: string | null
    accentColor: string
  }
}

// ─── Chore types ──────────────────────────────────────────────────────────────

export interface GqlChoreAssignmentDetail {
  id: string
  status: 'PENDING' | 'COMPLETED' | 'APPROVED' | 'REJECTED'
  dueAt: string | null
  completedAt: string | null
  approvedAt: string | null
  pointsAwarded: number | null
  assignee: {
    id: string
    displayName: string
    avatarUrl: string | null
    accentColor: string
  }
}

export interface GqlChoreDetail {
  id: string
  title: string
  description: string | null
  pointValue: number
  recurrence: string | null
  isCore: boolean
  isMulti: boolean
  createdAt: string
  assignments: GqlChoreAssignmentDetail[]
}

export interface GqlFamilyForChores {
  id: string
  name: string
  members: {
    id: string
    role: 'OWNER' | 'PARENT' | 'GUARDIAN' | 'CHILD'
    points: number
    alias: string | null
    user: {
      id: string
      displayName: string
      avatarUrl: string | null
      accentColor: string
    }
  }[]
  chores: GqlChoreDetail[]
}

export const FAMILY_CHORES_QUERY = `
  query FamilyChores($familyId: ID!) {
    family(id: $familyId) {
      id
      name
      members {
        id
        role
        points
        alias
        user {
          id
          displayName
          avatarUrl
          accentColor
        }
      }
      chores {
        id
        title
        description
        pointValue
        recurrence
        isCore
        isMulti
        createdAt
        assignments {
          id
          status
          dueAt
          completedAt
          approvedAt
          pointsAwarded
          assignee {
            id
            displayName
            avatarUrl
            accentColor
          }
        }
      }
    }
  }
`

export const CREATE_CHORE_MUTATION = `
  mutation CreateChore($familyId: ID!, $title: String!, $description: String, $pointValue: Int, $isCore: Boolean, $isMulti: Boolean) {
    createChore(familyId: $familyId, title: $title, description: $description, pointValue: $pointValue, isCore: $isCore, isMulti: $isMulti) {
      id
      title
      description
      pointValue
      isCore
      isMulti
      createdAt
    }
  }
`

export const UPDATE_CHORE_MUTATION = `
  mutation UpdateChore($id: ID!, $title: String, $description: String, $pointValue: Int, $isCore: Boolean, $isMulti: Boolean) {
    updateChore(id: $id, title: $title, description: $description, pointValue: $pointValue, isCore: $isCore, isMulti: $isMulti) {
      id
      title
      description
      pointValue
      isCore
      isMulti
    }
  }
`

export const CLEAR_COMPLETED_ASSIGNMENTS_MUTATION = `
  mutation ClearCompletedAssignments($familyId: ID!) {
    clearCompletedAssignments(familyId: $familyId)
  }
`

export const REVOKE_CHORE_APPROVAL_MUTATION = `
  mutation RevokeChoreApproval($assignmentId: ID!) {
    revokeChoreApproval(assignmentId: $assignmentId) {
      id
      status
      approvedAt
      pointsAwarded
    }
  }
`

export const ADJUST_POINTS_MUTATION = `
  mutation AdjustPoints($memberId: ID!, $delta: Int!) {
    adjustPoints(memberId: $memberId, delta: $delta) {
      id
      points
    }
  }
`

export const RESET_POINTS_MUTATION = `
  mutation ResetPoints($memberId: ID!) {
    resetPoints(memberId: $memberId) {
      id
      points
    }
  }
`

export const DELETE_CHORE_MUTATION = `
  mutation DeleteChore($id: ID!) {
    deleteChore(id: $id)
  }
`

export const ASSIGN_CHORE_MUTATION = `
  mutation AssignChore($choreId: ID!, $assigneeId: ID!, $dueAt: DateTime) {
    assignChore(choreId: $choreId, assigneeId: $assigneeId, dueAt: $dueAt) {
      id
      status
      dueAt
      assignee { id displayName }
    }
  }
`

export const REASSIGN_CHORE_MUTATION = `
  mutation ReassignChore($assignmentId: ID!, $assigneeId: ID!) {
    reassignChore(assignmentId: $assignmentId, assigneeId: $assigneeId) {
      id
      status
      assignee { id displayName }
    }
  }
`

export const UNASSIGN_CHORE_MUTATION = `
  mutation UnassignChore($assignmentId: ID!) {
    unassignChore(assignmentId: $assignmentId)
  }
`

export const COMPLETE_CHORE_MUTATION = `
  mutation CompleteChore($assignmentId: ID!) {
    completeChore(assignmentId: $assignmentId) {
      id
      status
      completedAt
    }
  }
`

export const APPROVE_CHORE_MUTATION = `
  mutation ApproveChore($assignmentId: ID!) {
    approveChore(assignmentId: $assignmentId) {
      id
      status
      approvedAt
      pointsAwarded
    }
  }
`

export const REJECT_CHORE_MUTATION = `
  mutation RejectChore($assignmentId: ID!) {
    rejectChore(assignmentId: $assignmentId) {
      id
      status
    }
  }
`

export const RETRY_CHORE_MUTATION = `
  mutation RetryChore($assignmentId: ID!) {
    retryChore(assignmentId: $assignmentId) {
      id
      status
    }
  }
`

export const IMMICH_PEOPLE_QUERY = `
  query ImmichPeople {
    immichPeople { id name isHidden }
  }
`

export const LINK_MEMBER_TO_IMMICH_MUTATION = `
  mutation LinkMemberToImmich($memberId: ID!, $immichPersonId: String) {
    linkMemberToImmich(memberId: $memberId, immichPersonId: $immichPersonId) {
      id
      immichPersonId
    }
  }
`

export const MEMBER_PHOTOS_QUERY = `
  query MemberPhotos($memberId: ID!) {
    memberPhotos(memberId: $memberId) { id originalFileName type localDateTime }
  }
`

export const MEMBER_PROFILE_QUERY = `
  query MemberProfile($familyId: ID!) {
    family(id: $familyId) {
      id
      members {
        id
        alias
        role
        points
        immichPersonId
        user { id displayName avatarUrl accentColor birthday }
      }
      leaderboard {
        rank
        member { alias user { id } }
      }
      calendars {
        id
        name
        color
        owner { id displayName accentColor }
        events {
          id title start end allDay recurrence exceptions color
        }
      }
    }
  }
`

export interface GqlImmichPerson {
  id: string
  name: string
  isHidden: boolean
}

// ─── Health types ─────────────────────────────────────────────────────────────

export interface GqlAdHocDoseLog {
  id: string
  medication: { id: string; name: string; photoUrl: string | null }
  member: { id: string; displayName: string } | null
  loggedBy: { id: string; displayName: string }
  amount: string
  givenAt: string
  notes: string | null
  createdAt: string
}

export interface GqlIntakeLog {
  id: string
  familyId: string
  type: 'WATER' | 'COFFEE'
  amountMl: number
  loggedAt: string
  member: { id: string; displayName: string } | null
  loggedBy: { id: string; displayName: string }
  notes: string | null
  createdAt: string
}

export interface GqlMedicationLog {
  id: string
  assignmentId: string
  loggedBy: { id: string; displayName: string }
  amount: string
  givenAt: string
  notes: string | null
  createdAt: string
}

export interface GqlMedicationAssignment {
  id: string
  medication: { id: string; name: string; photoUrl: string | null; description: string | null }
  member: { id: string; displayName: string; avatarUrl: string | null; accentColor: string }
  familyId: string
  dosageAmount: string
  scheduleType: 'SCHEDULED' | 'PRN'
  scheduleTimes: string[] | null
  scheduleDays: string | null
  notes: string | null
  active: boolean
  logs: GqlMedicationLog[]
}

export interface GqlMedication {
  id: string
  familyId: string
  name: string
  description: string | null
  manufacturer: string | null
  barcode: string | null
  photoUrl: string | null
  createdBy: { id: string; displayName: string }
  assignments: GqlMedicationAssignment[]
  adHocLogs: GqlAdHocDoseLog[]
  createdAt: string
  updatedAt: string
}

export interface GqlHealthMetric {
  id: string
  memberId: string
  familyId: string
  type: 'WEIGHT' | 'HEIGHT' | 'TEMPERATURE'
  value: number
  unit: string
  measuredAt: string
  loggedBy: { id: string; displayName: string }
  notes: string | null
  createdAt: string
}

// ─── Health queries ───────────────────────────────────────────────────────────

const MEDICATION_ASSIGNMENT_FRAGMENT = `
  id
  medication { id name photoUrl description }
  member { id displayName avatarUrl accentColor }
  familyId
  dosageAmount
  scheduleType
  scheduleTimes
  scheduleDays
  notes
  active
  logs(limit: 10) {
    id assignmentId loggedBy { id displayName } amount givenAt notes createdAt
  }
`

export const HEALTH_FAMILY_QUERY = `
  query HealthFamily($familyId: ID!) {
    family(id: $familyId) {
      id
      members {
        id alias role
        user { id displayName avatarUrl accentColor }
      }
    }
  }
`

export const FAMILY_MEDICATIONS_QUERY = `
  query FamilyMedications($familyId: ID!) {
    familyMedications(familyId: $familyId) {
      id familyId name description manufacturer barcode photoUrl
      createdBy { id displayName }
      assignments {
        ${MEDICATION_ASSIGNMENT_FRAGMENT}
      }
      adHocLogs(limit: 10) {
        id medication { id name photoUrl } member { id displayName } loggedBy { id displayName } amount givenAt notes createdAt
      }
      createdAt updatedAt
    }
  }
`

export const MEMBER_HEALTH_METRICS_QUERY = `
  query MemberHealthMetrics($memberId: ID!, $familyId: ID!, $type: HealthMetricType, $limit: Int) {
    memberHealthMetrics(memberId: $memberId, familyId: $familyId, type: $type, limit: $limit) {
      id memberId familyId type value unit measuredAt
      loggedBy { id displayName }
      notes createdAt
    }
  }
`

// ─── Health mutations ─────────────────────────────────────────────────────────

export const CREATE_MEDICATION_MUTATION = `
  mutation CreateMedication($familyId: ID!, $name: String!, $description: String, $manufacturer: String, $barcode: String) {
    createMedication(familyId: $familyId, name: $name, description: $description, manufacturer: $manufacturer, barcode: $barcode) {
      id familyId name description manufacturer barcode photoUrl createdAt updatedAt
      createdBy { id displayName }
      assignments { ${MEDICATION_ASSIGNMENT_FRAGMENT} }
    }
  }
`

export const UPDATE_MEDICATION_MUTATION = `
  mutation UpdateMedication($id: ID!, $name: String, $description: String, $manufacturer: String, $barcode: String) {
    updateMedication(id: $id, name: $name, description: $description, manufacturer: $manufacturer, barcode: $barcode) {
      id name description manufacturer barcode updatedAt
    }
  }
`

export const DELETE_MEDICATION_MUTATION = `
  mutation DeleteMedication($id: ID!) {
    deleteMedication(id: $id)
  }
`

export const REQUEST_MEDICATION_PHOTO_UPLOAD_MUTATION = `
  mutation RequestMedicationPhotoUpload($medicationId: ID!, $mimeType: String!) {
    requestMedicationPhotoUpload(medicationId: $medicationId, mimeType: $mimeType) {
      medication { id photoUrl }
      uploadUrl
    }
  }
`

export const ASSIGN_MEDICATION_MUTATION = `
  mutation AssignMedication($medicationId: ID!, $memberId: ID!, $familyId: ID!, $dosageAmount: String!, $scheduleType: MedicationScheduleType!, $scheduleTimes: [String!], $scheduleDays: String, $notes: String) {
    assignMedication(medicationId: $medicationId, memberId: $memberId, familyId: $familyId, dosageAmount: $dosageAmount, scheduleType: $scheduleType, scheduleTimes: $scheduleTimes, scheduleDays: $scheduleDays, notes: $notes) {
      ${MEDICATION_ASSIGNMENT_FRAGMENT}
    }
  }
`

export const UPDATE_MEDICATION_ASSIGNMENT_MUTATION = `
  mutation UpdateMedicationAssignment($id: ID!, $dosageAmount: String, $scheduleType: MedicationScheduleType, $scheduleTimes: [String!], $scheduleDays: String, $notes: String, $active: Boolean) {
    updateMedicationAssignment(id: $id, dosageAmount: $dosageAmount, scheduleType: $scheduleType, scheduleTimes: $scheduleTimes, scheduleDays: $scheduleDays, notes: $notes, active: $active) {
      ${MEDICATION_ASSIGNMENT_FRAGMENT}
    }
  }
`

export const DELETE_MEDICATION_ASSIGNMENT_MUTATION = `
  mutation DeleteMedicationAssignment($id: ID!) {
    deleteMedicationAssignment(id: $id)
  }
`

export const LOG_MEDICATION_DOSE_MUTATION = `
  mutation LogMedicationDose($assignmentId: ID!, $amount: String!, $givenAt: DateTime!, $notes: String) {
    logMedicationDose(assignmentId: $assignmentId, amount: $amount, givenAt: $givenAt, notes: $notes) {
      id assignmentId loggedBy { id displayName } amount givenAt notes createdAt
    }
  }
`

export const DELETE_MEDICATION_LOG_MUTATION = `
  mutation DeleteMedicationLog($id: ID!) {
    deleteMedicationLog(id: $id)
  }
`

export const LOG_HEALTH_METRIC_MUTATION = `
  mutation LogHealthMetric($memberId: ID!, $familyId: ID!, $type: HealthMetricType!, $value: Float!, $unit: String!, $measuredAt: DateTime!, $notes: String) {
    logHealthMetric(memberId: $memberId, familyId: $familyId, type: $type, value: $value, unit: $unit, measuredAt: $measuredAt, notes: $notes) {
      id memberId familyId type value unit measuredAt loggedBy { id displayName } notes createdAt
    }
  }
`

export const DELETE_HEALTH_METRIC_MUTATION = `
  mutation DeleteHealthMetric($id: ID!) {
    deleteHealthMetric(id: $id)
  }
`

export const LOG_AD_HOC_DOSE_MUTATION = `
  mutation LogAdHocDose($medicationId: ID!, $memberId: ID, $amount: String!, $givenAt: DateTime!, $notes: String) {
    logAdHocDose(medicationId: $medicationId, memberId: $memberId, amount: $amount, givenAt: $givenAt, notes: $notes) {
      id medication { id name photoUrl } member { id displayName } loggedBy { id displayName } amount givenAt notes createdAt
    }
  }
`

export const DELETE_AD_HOC_DOSE_MUTATION = `
  mutation DeleteAdHocDoseLog($id: ID!) {
    deleteAdHocDoseLog(id: $id)
  }
`

export const FAMILY_INTAKE_LOGS_QUERY = `
  query FamilyIntakeLogs($familyId: ID!, $type: IntakeType!, $date: String, $dateStart: DateTime, $dateEnd: DateTime, $limit: Int) {
    familyIntakeLogs(familyId: $familyId, type: $type, date: $date, dateStart: $dateStart, dateEnd: $dateEnd, limit: $limit) {
      id familyId type amountMl loggedAt member { id displayName } loggedBy { id displayName } notes createdAt
    }
  }
`

export const LOG_INTAKE_MUTATION = `
  mutation LogIntake($familyId: ID!, $type: IntakeType!, $amountMl: Float!, $loggedAt: DateTime!, $memberId: ID, $notes: String) {
    logIntake(familyId: $familyId, type: $type, amountMl: $amountMl, loggedAt: $loggedAt, memberId: $memberId, notes: $notes) {
      id familyId type amountMl loggedAt member { id displayName } loggedBy { id displayName } notes createdAt
    }
  }
`

export const DELETE_INTAKE_LOG_MUTATION = `
  mutation DeleteIntakeLog($id: ID!) {
    deleteIntakeLog(id: $id)
  }
`

// ─── File storage types ────────────────────────────────────────────────────────

export interface GqlFileLink {
  id: string
  url: string
  createdAt: string
  expiresAt: string | null
  createdBy: { id: string; displayName: string; avatarUrl: string | null }
}

export interface GqlFile {
  id: string
  name: string
  size: number
  mimeType: string
  downloadUrl: string
  createdAt: string
  expiresAt: string | null
  deletedAt: string | null
  hasPassword: boolean
  uploadedBy: { id: string; displayName: string; avatarUrl: string | null }
  folder: { id: string; name: string } | null
  restrictedToMember: { id: string; displayName: string; avatarUrl: string | null; accentColor: string | null } | null
  links: GqlFileLink[]
}

export interface GqlFolderChild {
  id: string
  name: string
  createdAt: string
}

export interface GqlFolder {
  id: string
  name: string
  parent: { id: string; name: string } | null
  children: GqlFolderChild[]
  files: GqlFile[]
  createdAt: string
}

const FILE_FIELDS = `
  id name size mimeType downloadUrl createdAt expiresAt deletedAt hasPassword
  uploadedBy { id displayName avatarUrl }
  folder { id name }
  restrictedToMember { id displayName avatarUrl accentColor }
  links { id url createdAt expiresAt createdBy { id displayName avatarUrl } }
`

export const FOLDER_QUERY = `
  query Folder($familyId: ID!, $id: ID) {
    folder(familyId: $familyId, id: $id) {
      id name createdAt
      parent { id name }
      children { id name createdAt }
      files { ${FILE_FIELDS} }
    }
  }
`

export const TRASHED_FILES_QUERY = `
  query TrashedFiles($familyId: ID!) {
    trashedFiles(familyId: $familyId) { ${FILE_FIELDS} }
  }
`

export const REQUEST_UPLOAD_MUTATION = `
  mutation RequestUpload($familyId: ID!, $name: String!, $mimeType: String!, $size: Int!, $folderId: ID) {
    requestUpload(familyId: $familyId, name: $name, mimeType: $mimeType, size: $size, folderId: $folderId) {
      file { ${FILE_FIELDS} }
      uploadUrl
    }
  }
`

export const TRASH_FILE_MUTATION = `
  mutation TrashFile($id: ID!) {
    trashFile(id: $id) { ${FILE_FIELDS} }
  }
`

export const RESTORE_FILE_MUTATION = `
  mutation RestoreFile($id: ID!) {
    restoreFile(id: $id) { ${FILE_FIELDS} }
  }
`

export const PERMANENT_DELETE_FILE_MUTATION = `
  mutation PermanentDeleteFile($id: ID!) {
    permanentDeleteFile(id: $id)
  }
`

export const CREATE_FOLDER_MUTATION = `
  mutation CreateFolder($familyId: ID!, $name: String!, $parentId: ID) {
    createFolder(familyId: $familyId, name: $name, parentId: $parentId) {
      id name createdAt
    }
  }
`

export const DELETE_FOLDER_MUTATION = `
  mutation DeleteFolder($id: ID!) {
    deleteFolder(id: $id)
  }
`

export const SET_FILE_PASSWORD_MUTATION = `
  mutation SetFilePassword($id: ID!, $password: String) {
    setFilePassword(id: $id, password: $password) { ${FILE_FIELDS} }
  }
`

export const SET_FILE_RESTRICTION_MUTATION = `
  mutation SetFileRestriction($id: ID!, $userId: ID) {
    setFileRestriction(id: $id, userId: $userId) { ${FILE_FIELDS} }
  }
`

export const RENAME_FILE_MUTATION = `
  mutation RenameFile($id: ID!, $name: String!) {
    renameFile(id: $id, name: $name) { ${FILE_FIELDS} }
  }
`

export const MOVE_FILE_MUTATION = `
  mutation MoveFile($id: ID!, $folderId: ID) {
    moveFile(id: $id, folderId: $folderId) { ${FILE_FIELDS} }
  }
`

export const REQUEST_FILE_DOWNLOAD_MUTATION = `
  mutation RequestFileDownload($id: ID!, $password: String) {
    requestFileDownload(id: $id, password: $password)
  }
`

export const CREATE_FILE_LINK_MUTATION = `
  mutation CreateFileLink($fileId: ID!, $expiresIn: Int) {
    createFileLink(fileId: $fileId, expiresIn: $expiresIn) {
      id url createdAt expiresAt createdBy { id displayName avatarUrl }
    }
  }
`

export const DELETE_FILE_LINK_MUTATION = `
  mutation DeleteFileLink($id: ID!) {
    deleteFileLink(id: $id)
  }
`

// ─── Email Ingest ─────────────────────────────────────────────────────────────

export const IMAP_CONFIG_QUERY = `
  query ImapConfig {
    imapConfig {
      host port user passwordSet mailbox pollIntervalMinutes enabled targetCalendarId
    }
    allCalendars {
      id name color
      family { id name }
    }
  }
`

export const UPDATE_IMAP_CONFIG_MUTATION = `
  mutation UpdateImapConfig($input: ImapConfigInput!) {
    updateImapConfig(input: $input) {
      host port user passwordSet mailbox pollIntervalMinutes enabled targetCalendarId
    }
  }
`

export const TEST_IMAP_CONNECTION_MUTATION = `
  mutation TestImapConnection {
    testImapConnection
  }
`

export const TRIGGER_EMAIL_POLL_MUTATION = `
  mutation TriggerEmailPoll {
    triggerEmailPoll
  }
`

export const EMAIL_INGEST_LOG_QUERY = `
  query EmailIngestLog($limit: Int) {
    emailIngestLog(limit: $limit) {
      id messageUid mailbox subject fromAddress processedAt result detail
    }
  }
`

export interface GqlImapConfig {
  host: string | null
  port: number
  user: string | null
  passwordSet: boolean
  mailbox: string
  pollIntervalMinutes: number
  enabled: boolean
  targetCalendarId: string | null
}

export interface GqlEmailIngestEntry {
  id: string
  messageUid: string
  mailbox: string
  subject: string | null
  fromAddress: string | null
  processedAt: string
  result: string
  detail: string | null
}

export interface GqlCalendarForPicker {
  id: string
  name: string
  color: string
  family: { id: string; name: string }
}

// ─── Health unified timeline ───────────────────────────────────────────────────

export const FAMILY_HEALTH_TIMELINE_QUERY = `
  query FamilyHealthTimeline($familyId: ID!, $memberId: ID, $limit: Int, $offset: Int) {
    familyHealthTimeline(familyId: $familyId, memberId: $memberId, limit: $limit, offset: $offset) {
      id type timestamp
      memberId memberName memberAvatarUrl memberAccentColor
      medicationName medicationId dosageAmount
      metricType metricValue metricUnit
      intakeType intakeAmountMl
      notes loggedBy
    }
  }
`

export interface GqlHealthTimelineEntry {
  id: string
  type: string
  timestamp: string
  memberId: string | null
  memberName: string | null
  memberAvatarUrl: string | null
  memberAccentColor: string | null
  medicationName: string | null
  medicationId: string | null
  dosageAmount: string | null
  metricType: string | null
  metricValue: number | null
  metricUnit: string | null
  intakeType: string | null
  intakeAmountMl: number | null
  notes: string | null
  loggedBy: string | null
}

// ─── Notes ────────────────────────────────────────────────────────────────────

export type NoteType = 'NOTE' | 'LIST'
export type NoteVisibility = 'PRIVATE' | 'PARENTS' | 'MEMBER' | 'CHILDREN' | 'FAMILY'

export interface GqlNoteItem {
  id: string
  noteId: string
  content: string
  checked: boolean
  checkedBy: { id: string; displayName: string; avatarUrl: string | null; accentColor: string } | null
  checkedAt: string | null
  position: number
  createdAt: string
}

export interface GqlNote {
  id: string
  familyId: string
  createdBy: { id: string; displayName: string; avatarUrl: string | null; accentColor: string }
  title: string | null
  content: string | null
  type: NoteType
  visibility: NoteVisibility
  targetUser: { id: string; displayName: string; avatarUrl: string | null; accentColor: string } | null
  color: string | null
  pinned: boolean
  items: GqlNoteItem[]
  createdAt: string
  updatedAt: string
}

const NOTE_FIELDS = `
  id familyId
  createdBy { id displayName avatarUrl accentColor }
  title content type visibility
  targetUser { id displayName avatarUrl accentColor }
  color pinned
  items { id noteId content checked checkedBy { id displayName avatarUrl accentColor } checkedAt position createdAt }
  createdAt updatedAt
`

export const NOTES_QUERY = `
  query Notes($familyId: ID!) {
    notes(familyId: $familyId) { ${NOTE_FIELDS} }
  }
`

export const CREATE_NOTE_MUTATION = `
  mutation CreateNote($input: CreateNoteInput!) {
    createNote(input: $input) { ${NOTE_FIELDS} }
  }
`

export const UPDATE_NOTE_MUTATION = `
  mutation UpdateNote($id: ID!, $input: UpdateNoteInput!) {
    updateNote(id: $id, input: $input) { ${NOTE_FIELDS} }
  }
`

export const DELETE_NOTE_MUTATION = `
  mutation DeleteNote($id: ID!) {
    deleteNote(id: $id)
  }
`

export const ADD_NOTE_ITEM_MUTATION = `
  mutation AddNoteItem($noteId: ID!, $content: String!, $position: Int) {
    addNoteItem(noteId: $noteId, content: $content, position: $position) {
      id noteId content checked checkedBy { id displayName avatarUrl accentColor } checkedAt position createdAt
    }
  }
`

export const UPDATE_NOTE_ITEM_MUTATION = `
  mutation UpdateNoteItem($id: ID!, $content: String, $checked: Boolean, $position: Int) {
    updateNoteItem(id: $id, content: $content, checked: $checked, position: $position) {
      id noteId content checked checkedBy { id displayName avatarUrl accentColor } checkedAt position createdAt
    }
  }
`

export const DELETE_NOTE_ITEM_MUTATION = `
  mutation DeleteNoteItem($id: ID!) {
    deleteNoteItem(id: $id)
  }
`
