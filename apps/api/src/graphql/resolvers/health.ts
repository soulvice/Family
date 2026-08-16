import { GraphQLError } from 'graphql'
import type { Context } from '../../context.js'
import type { DbUser, DbMedication, DbMedicationAssignment, DbMedicationLog, DbHealthMetric, DbAdHocDoseLog, DbIntakeLog } from '@family/db'
import { presignedPutUrl, getBucket, s3Key } from '../../s3/index.js'

function requireAuth(ctx: Context): DbUser {
  if (!ctx.user) throw new GraphQLError('Unauthorized', { extensions: { code: 'UNAUTHORIZED' } })
  return ctx.user
}

function requireFamilyRole(ctx: Context, familyId: string, roles: string[]) {
  const user = requireAuth(ctx)
  const member = ctx.db
    .prepare('SELECT * FROM family_members WHERE family_id = ? AND user_id = ?')
    .get(familyId, user.id) as unknown as { role: string } | null
  if (!member || !roles.includes(member.role)) {
    throw new GraphQLError('Forbidden', { extensions: { code: 'FORBIDDEN' } })
  }
}

const PRIVILEGED = ['OWNER', 'PARENT', 'GUARDIAN']

export const healthResolvers = {
  Medication: {
    familyId: (r: DbMedication) => r.family_id,
    photoUrl: (r: DbMedication) => r.photo_s3_key ? `/asset/medication/${r.id}` : null,
    createdBy: (r: DbMedication, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.created_by),
    assignments: (r: DbMedication, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM medication_assignments WHERE medication_id = ?').all(r.id),
    adHocLogs: (r: DbMedication, { limit }: { limit?: number }, ctx: Context) => {
      const q = limit
        ? 'SELECT * FROM ad_hoc_dose_logs WHERE medication_id = ? ORDER BY given_at DESC LIMIT ?'
        : 'SELECT * FROM ad_hoc_dose_logs WHERE medication_id = ? ORDER BY given_at DESC'
      return limit ? ctx.db.prepare(q).all(r.id, limit) : ctx.db.prepare(q).all(r.id)
    },
    createdAt: (r: DbMedication) => r.created_at,
    updatedAt: (r: DbMedication) => r.updated_at,
  },

  AdHocDoseLog: {
    medication: (r: DbAdHocDoseLog, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(r.medication_id),
    member: (r: DbAdHocDoseLog, _: unknown, ctx: Context) =>
      r.member_id ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.member_id) : null,
    loggedBy: (r: DbAdHocDoseLog, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.logged_by),
    givenAt: (r: DbAdHocDoseLog) => r.given_at,
    createdAt: (r: DbAdHocDoseLog) => r.created_at,
  },

  IntakeLog: {
    familyId: (r: DbIntakeLog) => r.family_id,
    amountMl: (r: DbIntakeLog) => r.amount_ml,
    loggedAt: (r: DbIntakeLog) => r.logged_at,
    member: (r: DbIntakeLog, _: unknown, ctx: Context) =>
      r.member_id ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.member_id) : null,
    loggedBy: (r: DbIntakeLog, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.logged_by),
    createdAt: (r: DbIntakeLog) => r.created_at,
  },

  MedicationAssignment: {
    medication: (r: DbMedicationAssignment, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(r.medication_id),
    member: (r: DbMedicationAssignment, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.member_id),
    familyId: (r: DbMedicationAssignment) => r.family_id,
    dosageAmount: (r: DbMedicationAssignment) => r.dosage_amount,
    scheduleType: (r: DbMedicationAssignment) => r.schedule_type,
    scheduleTimes: (r: DbMedicationAssignment) =>
      r.schedule_times ? JSON.parse(r.schedule_times) as string[] : null,
    scheduleDays: (r: DbMedicationAssignment) => r.schedule_days,
    active: (r: DbMedicationAssignment) => Boolean(r.active),
    logs: (r: DbMedicationAssignment, { limit }: { limit?: number }, ctx: Context) => {
      const q = limit
        ? 'SELECT * FROM medication_logs WHERE assignment_id = ? ORDER BY given_at DESC LIMIT ?'
        : 'SELECT * FROM medication_logs WHERE assignment_id = ? ORDER BY given_at DESC'
      return limit
        ? ctx.db.prepare(q).all(r.id, limit)
        : ctx.db.prepare(q).all(r.id)
    },
    createdAt: (r: DbMedicationAssignment) => r.created_at,
    updatedAt: (r: DbMedicationAssignment) => r.updated_at,
  },

  MedicationLog: {
    assignmentId: (r: DbMedicationLog) => r.assignment_id,
    loggedBy: (r: DbMedicationLog, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.logged_by),
    givenAt: (r: DbMedicationLog) => r.given_at,
    createdAt: (r: DbMedicationLog) => r.created_at,
  },

  HealthMetric: {
    memberId: (r: DbHealthMetric) => r.member_id,
    familyId: (r: DbHealthMetric) => r.family_id,
    measuredAt: (r: DbHealthMetric) => r.measured_at,
    loggedBy: (r: DbHealthMetric, _: unknown, ctx: Context) =>
      ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(r.logged_by),
    createdAt: (r: DbHealthMetric) => r.created_at,
  },

  Query: {
    familyHealthTimeline: (
      _: unknown,
      { familyId, memberId, limit = 100, offset = 0 }:
        { familyId: string; memberId?: string | null; limit?: number; offset?: number },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      const mId = memberId ?? null
      const rows = ctx.db.prepare(`
        SELECT ml.id, 'medication_log' AS type, ml.given_at AS timestamp,
          ma.member_id, u.display_name AS member_name, u.avatar_url AS member_avatar, u.accent_color AS member_accent,
          m.name AS med_name, m.id AS med_id, ml.amount AS dose_amount,
          NULL AS metric_type, NULL AS metric_value, NULL AS metric_unit,
          NULL AS intake_type, NULL AS intake_ml,
          ml.notes, lu.display_name AS logged_by
        FROM medication_logs ml
        JOIN medication_assignments ma ON ml.assignment_id = ma.id
        JOIN medications m ON ma.medication_id = m.id
        JOIN users u ON ma.member_id = u.id
        JOIN users lu ON ml.logged_by = lu.id
        WHERE m.family_id = ? AND (? IS NULL OR ma.member_id = ?)

        UNION ALL

        SELECT adl.id, 'ad_hoc_dose' AS type, adl.given_at AS timestamp,
          adl.member_id, u.display_name, u.avatar_url, u.accent_color,
          m.name, m.id, adl.amount,
          NULL, NULL, NULL, NULL, NULL,
          adl.notes, lu.display_name
        FROM ad_hoc_dose_logs adl
        JOIN medications m ON adl.medication_id = m.id
        LEFT JOIN users u ON adl.member_id = u.id
        JOIN users lu ON adl.logged_by = lu.id
        WHERE m.family_id = ? AND (? IS NULL OR adl.member_id = ?)

        UNION ALL

        SELECT hm.id, 'health_metric' AS type, hm.measured_at AS timestamp,
          hm.member_id, u.display_name, u.avatar_url, u.accent_color,
          NULL, NULL, NULL,
          hm.type, hm.value, hm.unit, NULL, NULL,
          hm.notes, lu.display_name
        FROM health_metrics hm
        JOIN users u ON hm.member_id = u.id
        JOIN users lu ON hm.logged_by = lu.id
        WHERE hm.family_id = ? AND (? IS NULL OR hm.member_id = ?)

        UNION ALL

        SELECT il.id, 'intake' AS type, il.logged_at AS timestamp,
          il.member_id, u.display_name, u.avatar_url, u.accent_color,
          NULL, NULL, NULL, NULL, NULL, NULL,
          il.type, il.amount_ml,
          il.notes, lu.display_name
        FROM intake_logs il
        LEFT JOIN users u ON il.member_id = u.id
        JOIN users lu ON il.logged_by = lu.id
        WHERE il.family_id = ? AND (? IS NULL OR il.member_id = ?)

        ORDER BY timestamp DESC
        LIMIT ? OFFSET ?
      `).all(
        familyId, mId, mId,
        familyId, mId, mId,
        familyId, mId, mId,
        familyId, mId, mId,
        Math.min(limit, 200), offset,
      ) as Array<Record<string, unknown>>

      return rows.map((r) => ({
        id: r.id,
        type: r.type,
        timestamp: r.timestamp,
        memberId: r.member_id ?? null,
        memberName: r.member_name ?? null,
        memberAvatarUrl: r.member_avatar ?? null,
        memberAccentColor: r.member_accent ?? null,
        medicationName: r.med_name ?? null,
        medicationId: r.med_id ?? null,
        dosageAmount: r.dose_amount ?? null,
        metricType: r.metric_type ?? null,
        metricValue: r.metric_value ?? null,
        metricUnit: r.metric_unit ?? null,
        intakeType: r.intake_type ?? null,
        intakeAmountMl: r.intake_ml ?? null,
        notes: r.notes ?? null,
        loggedBy: r.logged_by ?? null,
      }))
    },

    familyMedications: (_: unknown, { familyId }: { familyId: string }, ctx: Context) => {
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      return ctx.db.prepare('SELECT * FROM medications WHERE family_id = ? ORDER BY name').all(familyId)
    },

    memberHealthMetrics: (
      _: unknown,
      { memberId, familyId, type, limit }: { memberId: string; familyId: string; type?: string; limit?: number },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      if (type) {
        const q = limit
          ? 'SELECT * FROM health_metrics WHERE member_id = ? AND family_id = ? AND type = ? ORDER BY measured_at DESC LIMIT ?'
          : 'SELECT * FROM health_metrics WHERE member_id = ? AND family_id = ? AND type = ? ORDER BY measured_at DESC'
        return limit
          ? ctx.db.prepare(q).all(memberId, familyId, type, limit)
          : ctx.db.prepare(q).all(memberId, familyId, type)
      }
      const q = limit
        ? 'SELECT * FROM health_metrics WHERE member_id = ? AND family_id = ? ORDER BY measured_at DESC LIMIT ?'
        : 'SELECT * FROM health_metrics WHERE member_id = ? AND family_id = ? ORDER BY measured_at DESC'
      return limit
        ? ctx.db.prepare(q).all(memberId, familyId, limit)
        : ctx.db.prepare(q).all(memberId, familyId)
    },

    familyIntakeLogs: (
      _: unknown,
      { familyId, type, date, dateStart, dateEnd, limit }: {
        familyId: string; type: string; date?: string; dateStart?: string; dateEnd?: string; limit?: number
      },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      if (dateStart && dateEnd) {
        const q = limit
          ? "SELECT * FROM intake_logs WHERE family_id = ? AND type = ? AND logged_at >= ? AND logged_at < ? ORDER BY logged_at DESC LIMIT ?"
          : "SELECT * FROM intake_logs WHERE family_id = ? AND type = ? AND logged_at >= ? AND logged_at < ? ORDER BY logged_at DESC"
        return limit
          ? ctx.db.prepare(q).all(familyId, type, dateStart, dateEnd, limit)
          : ctx.db.prepare(q).all(familyId, type, dateStart, dateEnd)
      }
      if (date) {
        const q = limit
          ? "SELECT * FROM intake_logs WHERE family_id = ? AND type = ? AND date(logged_at) = ? ORDER BY logged_at DESC LIMIT ?"
          : "SELECT * FROM intake_logs WHERE family_id = ? AND type = ? AND date(logged_at) = ? ORDER BY logged_at DESC"
        return limit
          ? ctx.db.prepare(q).all(familyId, type, date, limit)
          : ctx.db.prepare(q).all(familyId, type, date)
      }
      const q = limit
        ? 'SELECT * FROM intake_logs WHERE family_id = ? AND type = ? ORDER BY logged_at DESC LIMIT ?'
        : 'SELECT * FROM intake_logs WHERE family_id = ? AND type = ? ORDER BY logged_at DESC'
      return limit
        ? ctx.db.prepare(q).all(familyId, type, limit)
        : ctx.db.prepare(q).all(familyId, type)
    },
  },

  Mutation: {
    createMedication: (
      _: unknown,
      { familyId, name, description, manufacturer, barcode }: {
        familyId: string; name: string; description?: string; manufacturer?: string; barcode?: string
      },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO medications (id, family_id, name, description, manufacturer, barcode, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, familyId, name, description ?? null, manufacturer ?? null, barcode ?? null, user.id)
      return ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(id)
    },

    updateMedication: (
      _: unknown,
      { id, name, description, manufacturer, barcode }: {
        id: string; name?: string; description?: string; manufacturer?: string; barcode?: string
      },
      ctx: Context,
    ) => {
      const med = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(id) as unknown as DbMedication | null
      if (!med) throw new GraphQLError('Medication not found')
      requireFamilyRole(ctx, med.family_id, PRIVILEGED)

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | null)[] = []
      if (name !== undefined) { fields.push('name = ?'); vals.push(name) }
      if (description !== undefined) { fields.push('description = ?'); vals.push(description) }
      if (manufacturer !== undefined) { fields.push('manufacturer = ?'); vals.push(manufacturer) }
      if (barcode !== undefined) { fields.push('barcode = ?'); vals.push(barcode) }
      vals.push(id)
      ctx.db.prepare(`UPDATE medications SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      return ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(id)
    },

    deleteMedication: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const med = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(id) as unknown as DbMedication | null
      if (!med) throw new GraphQLError('Medication not found')
      requireFamilyRole(ctx, med.family_id, PRIVILEGED)
      ctx.db.prepare('DELETE FROM medications WHERE id = ?').run(id)
      return true
    },

    requestMedicationPhotoUpload: async (
      _: unknown,
      { medicationId, mimeType }: { medicationId: string; mimeType: string },
      ctx: Context,
    ) => {
      const med = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(medicationId) as unknown as DbMedication | null
      if (!med) throw new GraphQLError('Medication not found')
      requireFamilyRole(ctx, med.family_id, PRIVILEGED)

      const key = s3Key(med.family_id, 'medications', medicationId, 'photo')
      ctx.db
        .prepare("UPDATE medications SET photo_s3_key = ?, photo_bucket = ?, updated_at = datetime('now') WHERE id = ?")
        .run(key, getBucket(), medicationId)

      const uploadUrl = await presignedPutUrl(key, mimeType)
      const updated = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(medicationId)
      return { medication: updated, uploadUrl }
    },

    assignMedication: (
      _: unknown,
      { medicationId, memberId, familyId, dosageAmount, scheduleType, scheduleTimes, scheduleDays, notes }: {
        medicationId: string; memberId: string; familyId: string; dosageAmount: string
        scheduleType: string; scheduleTimes?: string[]; scheduleDays?: string; notes?: string
      },
      ctx: Context,
    ) => {
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      const med = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(medicationId) as unknown as DbMedication | null
      if (!med || med.family_id !== familyId) throw new GraphQLError('Medication not found')

      const id = crypto.randomUUID()
      ctx.db
        .prepare(`INSERT INTO medication_assignments
          (id, medication_id, member_id, family_id, dosage_amount, schedule_type, schedule_times, schedule_days, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          id, medicationId, memberId, familyId, dosageAmount, scheduleType,
          scheduleTimes ? JSON.stringify(scheduleTimes) : null,
          scheduleDays ?? null, notes ?? null,
        )
      return ctx.db.prepare('SELECT * FROM medication_assignments WHERE id = ?').get(id)
    },

    updateMedicationAssignment: (
      _: unknown,
      { id, dosageAmount, scheduleType, scheduleTimes, scheduleDays, notes, active }: {
        id: string; dosageAmount?: string; scheduleType?: string; scheduleTimes?: string[]
        scheduleDays?: string; notes?: string; active?: boolean
      },
      ctx: Context,
    ) => {
      const asgn = ctx.db.prepare('SELECT * FROM medication_assignments WHERE id = ?').get(id) as unknown as DbMedicationAssignment | null
      if (!asgn) throw new GraphQLError('Assignment not found')
      requireFamilyRole(ctx, asgn.family_id, PRIVILEGED)

      const fields: string[] = ["updated_at = datetime('now')"]
      const vals: (string | number | null)[] = []
      if (dosageAmount !== undefined) { fields.push('dosage_amount = ?'); vals.push(dosageAmount) }
      if (scheduleType !== undefined) { fields.push('schedule_type = ?'); vals.push(scheduleType) }
      if (scheduleTimes !== undefined) { fields.push('schedule_times = ?'); vals.push(JSON.stringify(scheduleTimes)) }
      if (scheduleDays !== undefined) { fields.push('schedule_days = ?'); vals.push(scheduleDays) }
      if (notes !== undefined) { fields.push('notes = ?'); vals.push(notes) }
      if (active !== undefined) { fields.push('active = ?'); vals.push(active ? 1 : 0) }
      vals.push(id)
      ctx.db.prepare(`UPDATE medication_assignments SET ${fields.join(', ')} WHERE id = ?`).run(...vals)
      return ctx.db.prepare('SELECT * FROM medication_assignments WHERE id = ?').get(id)
    },

    deleteMedicationAssignment: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const asgn = ctx.db.prepare('SELECT * FROM medication_assignments WHERE id = ?').get(id) as unknown as DbMedicationAssignment | null
      if (!asgn) throw new GraphQLError('Assignment not found')
      requireFamilyRole(ctx, asgn.family_id, PRIVILEGED)
      ctx.db.prepare('DELETE FROM medication_assignments WHERE id = ?').run(id)
      return true
    },

    logMedicationDose: (
      _: unknown,
      { assignmentId, amount, givenAt, notes }: { assignmentId: string; amount: string; givenAt: string; notes?: string },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const asgn = ctx.db.prepare('SELECT * FROM medication_assignments WHERE id = ?').get(assignmentId) as unknown as DbMedicationAssignment | null
      if (!asgn) throw new GraphQLError('Assignment not found')
      requireFamilyRole(ctx, asgn.family_id, PRIVILEGED)

      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO medication_logs (id, assignment_id, logged_by, amount, given_at, notes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, assignmentId, user.id, amount, givenAt, notes ?? null)
      return ctx.db.prepare('SELECT * FROM medication_logs WHERE id = ?').get(id)
    },

    deleteMedicationLog: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const log = ctx.db.prepare('SELECT * FROM medication_logs WHERE id = ?').get(id) as unknown as DbMedicationLog | null
      if (!log) throw new GraphQLError('Log entry not found')
      const asgn = ctx.db.prepare('SELECT * FROM medication_assignments WHERE id = ?').get(log.assignment_id) as unknown as DbMedicationAssignment
      requireFamilyRole(ctx, asgn.family_id, PRIVILEGED)
      ctx.db.prepare('DELETE FROM medication_logs WHERE id = ?').run(id)
      return true
    },

    logHealthMetric: (
      _: unknown,
      { memberId, familyId, type, value, unit, measuredAt, notes }: {
        memberId: string; familyId: string; type: string; value: number; unit: string; measuredAt: string; notes?: string
      },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO health_metrics (id, member_id, family_id, type, value, unit, measured_at, logged_by, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, memberId, familyId, type, value, unit, measuredAt, user.id, notes ?? null)
      return ctx.db.prepare('SELECT * FROM health_metrics WHERE id = ?').get(id)
    },

    deleteHealthMetric: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const metric = ctx.db.prepare('SELECT * FROM health_metrics WHERE id = ?').get(id) as unknown as DbHealthMetric | null
      if (!metric) throw new GraphQLError('Metric not found')
      requireFamilyRole(ctx, metric.family_id, PRIVILEGED)
      ctx.db.prepare('DELETE FROM health_metrics WHERE id = ?').run(id)
      return true
    },

    logAdHocDose: (
      _: unknown,
      { medicationId, memberId, amount, givenAt, notes }: {
        medicationId: string; memberId?: string; amount: string; givenAt: string; notes?: string
      },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      const med = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(medicationId) as unknown as DbMedication | null
      if (!med) throw new GraphQLError('Medication not found')
      requireFamilyRole(ctx, med.family_id, PRIVILEGED)
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO ad_hoc_dose_logs (id, medication_id, member_id, logged_by, amount, given_at, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, medicationId, memberId ?? null, user.id, amount, givenAt, notes ?? null)
      return ctx.db.prepare('SELECT * FROM ad_hoc_dose_logs WHERE id = ?').get(id)
    },

    deleteAdHocDoseLog: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const log = ctx.db.prepare('SELECT * FROM ad_hoc_dose_logs WHERE id = ?').get(id) as unknown as DbAdHocDoseLog | null
      if (!log) throw new GraphQLError('Log entry not found')
      const med = ctx.db.prepare('SELECT * FROM medications WHERE id = ?').get(log.medication_id) as unknown as DbMedication
      requireFamilyRole(ctx, med.family_id, PRIVILEGED)
      ctx.db.prepare('DELETE FROM ad_hoc_dose_logs WHERE id = ?').run(id)
      return true
    },

    logIntake: (
      _: unknown,
      { familyId, type, amountMl, loggedAt, memberId, notes }: {
        familyId: string; type: string; amountMl: number; loggedAt: string; memberId?: string; notes?: string
      },
      ctx: Context,
    ) => {
      const user = requireAuth(ctx)
      requireFamilyRole(ctx, familyId, PRIVILEGED)
      const id = crypto.randomUUID()
      ctx.db
        .prepare('INSERT INTO intake_logs (id, family_id, logged_by, member_id, type, amount_ml, logged_at, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, familyId, user.id, memberId ?? null, type, amountMl, loggedAt, notes ?? null)
      return ctx.db.prepare('SELECT * FROM intake_logs WHERE id = ?').get(id)
    },

    deleteIntakeLog: (_: unknown, { id }: { id: string }, ctx: Context) => {
      const log = ctx.db.prepare('SELECT * FROM intake_logs WHERE id = ?').get(id) as unknown as DbIntakeLog | null
      if (!log) throw new GraphQLError('Log entry not found')
      requireFamilyRole(ctx, log.family_id, PRIVILEGED)
      ctx.db.prepare('DELETE FROM intake_logs WHERE id = ?').run(id)
      return true
    },
  },
}
