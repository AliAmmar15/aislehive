import { NextResponse } from 'next/server'
import { isId, problem, signedIn } from '@/lib/api'
import { asSession } from '@/lib/db'
import { unseal } from '@/lib/photo-keys'

export async function GET(_: Request, { params }: RouteContext<'/api/photos/[id]'>) {
  const session = await signedIn()
  if (session instanceof NextResponse) return session
  const { id } = await params
  const file = isId(id) && await asSession(session.tokenHash, async (db) =>
    (await db.query(
      `select key_id as "keyId", locked_key as "lockedKey", iv, sealed from delivery_photo_files where photo_id = $1`,
      [id],
    )).rows[0])
  if (!file) return problem(404, 'This photo isn’t available with this sign-in.')
  const photo = unseal(file, id)?.content
  if (!photo || photo[0] !== 0xff || photo[1] !== 0xd8) return problem(500, 'This photo couldn’t be opened.')
  return new NextResponse(new Uint8Array(photo), {
    headers: {
      'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store',
      'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'same-origin',
    },
  })
}
