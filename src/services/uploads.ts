import { and, inArray, lt, sql } from 'drizzle-orm'
import type { Db } from '#/db'
import { schema } from '#/db'
import type { Role } from '#/lib/roles'
import { unreferencedKeys } from './file-refs'
import { UploadError, deleteFile, imageKeyFor, putImage } from './files'
import type { UploadPurpose } from './files'

const HOUR = 60 * 60 * 1000

/**
 * Uploads one person can make in a day. Without a cap, anyone who signs in
 * could fill the free R2 storage and resizing allowance the club runs on.
 * Officers aren't capped.
 */
export const DAILY_UPLOADS: Partial<Record<Role, number>> = { guest: 5, member: 30 }

/** How long an upload may sit unused (a form left open) before cleanup deletes it. */
export const UNUSED_UPLOAD_TTL = 48 * HOUR

/** Rows the cleanup checks per run, so one cron tick stays small. */
const CLEANUP_BATCH = 200

/**
 * Stores an upload and records who made it. The row is claimed first, in one
 * statement that also checks the daily cap, so parallel requests can't slip
 * past it; a failed write gives the slot back.
 */
export async function storeUpload(
  db: Db,
  bucket: R2Bucket,
  user: { id: string; role: Role },
  purpose: UploadPurpose,
  file: File,
  now = new Date(),
) {
  const key = imageKeyFor(purpose, file)
  const cap = DAILY_UPLOADS[user.role]
  const t = schema.upload
  if (cap === undefined) {
    await db.insert(t).values({ key, userId: user.id, createdAt: now })
  } else {
    const since = now.getTime() - 24 * HOUR
    const claimed = await db.run(sql`
      INSERT INTO upload (key, user_id, created_at)
      SELECT ${key}, ${user.id}, ${now.getTime()}
      WHERE (SELECT count(*) FROM upload WHERE user_id = ${user.id} AND created_at > ${since}) < ${cap}
    `)
    if (claimed.meta.changes === 0)
      throw new UploadError(
        `You can upload ${cap} images a day. Try again tomorrow, or ask an officer.`,
      )
  }
  try {
    return await putImage(bucket, purpose, file, key)
  } catch (error) {
    await db.delete(t).where(inArray(t.key, [key]))
    throw error
  }
}

/**
 * Deletes uploads nothing came to use (a form abandoned after uploading) and
 * forgets the rest. Idempotent: rows go once checked, and a key that is in use
 * is never deleted.
 */
export async function cleanUpUploads(db: Db, bucket: R2Bucket, now = new Date()) {
  const t = schema.upload
  const rows = await db
    .select({ key: t.key })
    .from(t)
    .where(and(lt(t.createdAt, new Date(now.getTime() - UNUSED_UPLOAD_TTL))))
    .limit(CLEANUP_BATCH)
  if (rows.length === 0) return { checked: 0, deleted: 0 }
  const keys = rows.map((r) => r.key)
  const unused = await unreferencedKeys(db, keys)
  for (const key of unused) await deleteFile(bucket, key)
  await db.delete(t).where(inArray(t.key, keys))
  return { checked: keys.length, deleted: unused.length }
}
