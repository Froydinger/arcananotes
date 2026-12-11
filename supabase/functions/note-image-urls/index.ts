import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'

// Hands out short-lived image links for notes the caller can still open.
// Losing access to a note (share removed) means no fresh links for its images.
const TTL_SECONDS = 60 * 60
const PATH_RE = /note-images\/([^"'\s?)&<>]+)/g

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
  const { data: { user } } = await admin.auth.getUser(token)
  if (!user) return json({ error: 'Unauthorized' }, 401)

  let body: any
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  const noteIds = Array.isArray(body?.noteIds)
    ? [...new Set(body.noteIds.filter((id: unknown) => typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 500) as string[]
    : []
  if (noteIds.length === 0) return json({ urls: {} })

  const { data: notes, error } = await admin
    .from('notes').select('id, user_id, content, featured_image').in('id', noteIds).is('deleted_at', null)
  if (error) return json({ error: 'Could not load notes' }, 500)

  const { data: shares } = await admin
    .from('shared_notes').select('note_id').in('note_id', noteIds).eq('shared_with_user_id', user.id)
  const sharedIds = new Set((shares || []).map((s) => s.note_id))

  const paths = new Set<string>()
  for (const n of notes || []) {
    if (n.user_id !== user.id && !sharedIds.has(n.id)) continue
    const hay = `${n.content || ''} ${n.featured_image || ''}`
    for (const m of hay.matchAll(PATH_RE)) {
      try {
        const path = decodeURIComponent(m[1])
        // Only sign files stored in the note owner's own folder.
        if (path.split('/')[0] === n.user_id && !path.includes('..')) paths.add(path)
      } catch { /* skip malformed */ }
    }
  }
  if (paths.size === 0) return json({ urls: {} })

  const list = [...paths].slice(0, 1000)
  const { data: signed, error: signError } = await admin.storage.from('note-images').createSignedUrls(list, TTL_SECONDS)
  if (signError) return json({ error: 'Could not sign images' }, 500)

  const urls: Record<string, string> = {}
  for (const s of signed || []) if (s.path && s.signedUrl) urls[s.path] = s.signedUrl
  return json({ urls })
})
