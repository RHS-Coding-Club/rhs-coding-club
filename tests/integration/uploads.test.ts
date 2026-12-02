import { beforeAll, describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { eq } from 'drizzle-orm'
import { getDb, schema } from '#/db'
import {
  DAILY_UPLOADS,
  UNUSED_UPLOAD_TTL,
  cleanUpUploads,
  storeUpload,
} from '#/services/uploads'

const db = getDb()
const guest = { id: 'g1', role: 'guest' as const }
const officer = { id: 'o1', role: 'officer' as const }
const image = () => new File([new Uint8Array([1, 2, 3])], 'a.png', { type: 'image/png' })
const HOUR = 60 * 60 * 1000

beforeAll(async () => {
  await db.insert(schema.user).values([
    { id: 'g1', name: 'Gus', email: 'gus@test.local', role: 'guest' },
    { id: 'o1', name: 'Olive', email: 'olive@test.local', role: 'officer' },
  ])
})

describe('storeUpload', () => {
  it('caps uploads per day by role, and frees the slot a day later', async () => {
    const day = new Date('2026-03-02T12:00:00Z')
    const cap = DAILY_UPLOADS.guest ?? 0
    const keys = await Promise.all(
      Array.from({ length: cap }, () =>
        storeUpload(db, env.FILES, guest, 'avatar', image(), day),
      ),
    )
    expect(new Set(keys).size).toBe(cap)
    expect(await env.FILES.head(keys[0] ?? '')).not.toBeNull()
    await expect(
      storeUpload(db, env.FILES, guest, 'avatar', image(), day),
    ).rejects.toThrow(/a day/)

    const nextDay = new Date(day.getTime() + 25 * HOUR)
    await expect(
      storeUpload(db, env.FILES, guest, 'avatar', image(), nextDay),
    ).resolves.toMatch(/^avatar\//)
  })

  it("doesn't cap officers", async () => {
    const now = new Date('2026-03-05T12:00:00Z')
    for (let i = 0; i < (DAILY_UPLOADS.member ?? 0) + 1; i++)
      await storeUpload(db, env.FILES, officer, 'post', image(), now)
  })

  it('refuses a bad file before claiming a slot', async () => {
    const svg = new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' })
    const before = await db.$count(schema.upload)
    await expect(
      storeUpload(db, env.FILES, guest, 'avatar', svg, new Date()),
    ).rejects.toThrow(/PNG/)
    expect(await db.$count(schema.upload)).toBe(before)
  })
})

describe('cleanUpUploads', () => {
  it('deletes old uploads nothing uses, keeps used ones, and forgets both', async () => {
    const then = new Date('2026-04-01T12:00:00Z')
    const used = await storeUpload(db, env.FILES, guest, 'avatar', image(), then)
    const unused = await storeUpload(db, env.FILES, guest, 'avatar', image(), then)
    await db.update(schema.user).set({ avatarKey: used }).where(eq(schema.user.id, 'g1'))

    // Too soon: nothing is touched.
    await cleanUpUploads(db, env.FILES, new Date(then.getTime() + HOUR))
    expect(await env.FILES.head(unused)).not.toBeNull()

    const later = new Date(then.getTime() + UNUSED_UPLOAD_TTL + HOUR)
    const first = await cleanUpUploads(db, env.FILES, later)
    expect(first.deleted).toBeGreaterThanOrEqual(1)
    expect(await env.FILES.head(unused)).toBeNull()
    expect(await env.FILES.head(used)).not.toBeNull()
    const rows = await db.select().from(schema.upload).where(eq(schema.upload.key, used))
    expect(rows).toHaveLength(0)

    // Running again is a no-op.
    await cleanUpUploads(db, env.FILES, later)
    expect(await env.FILES.head(used)).not.toBeNull()
  })
})
