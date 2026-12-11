import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { EmailAPIError } from 'npm:@lovable.dev/email-js@0.1.0'
import { sendTemplateEmail } from '../_shared/transactional-email-templates/send-email.ts'

// Sends the fixed set of note-sharing emails. Only signed-in users can call it,
// and only these four templates are allowed.
const ALLOWED = new Set(['note-shared', 'note-shared-invite', 'note-access-revoked', 'shared-note-deleted'])

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const supabase = createClient(supabaseUrl, serviceKey)

  const token = (req.headers.get('Authorization') || '').replace('Bearer ', '')
  const { data: { user } } = await supabase.auth.getUser(token)
  if (!user) return json({ error: 'Unauthorized' }, 401)

  let body: any
  try { body = await req.json() } catch { return json({ error: 'Invalid JSON' }, 400) }
  const templateName = String(body?.templateName || '')
  const recipientEmail = String(body?.recipientEmail || '').trim()
  const noteId = String(body?.noteId || '')
  const rawData = body?.templateData && typeof body.templateData === 'object' ? body.templateData : {}
  if (!ALLOWED.has(templateName)) return json({ error: 'Unknown template' }, 400)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 255) {
    return json({ error: 'Invalid recipient' }, 400)
  }
  if (!/^[0-9a-f-]{36}$/i.test(noteId)) return json({ error: 'Invalid note' }, 400)

  // Only the note's owner may email, and only someone the note is shared with.
  const { data: note } = await supabase.from('notes').select('id, title, user_id').eq('id', noteId).maybeSingle()
  if (!note || note.user_id !== user.id) return json({ error: 'Forbidden' }, 403)
  const { data: share } = await supabase.from('shared_notes').select('id, permission, shared_with_user_id')
    .eq('note_id', noteId).eq('owner_id', user.id).ilike('shared_with_email', recipientEmail).maybeSingle()
  if (!share) return json({ error: 'Recipient is not shared on this note' }, 403)
  // Template must match the share's real state.
  if (templateName === 'note-shared' && !share.shared_with_user_id) return json({ error: 'Template mismatch' }, 400)
  if (templateName === 'note-shared-invite' && share.shared_with_user_id) return json({ error: 'Template mismatch' }, 400)
  // One email per template per share, whatever the caller sends.
  const serverKey = `${templateName}-${share.id}`

  // Note details come from the server, not the caller.
  const meta = user.user_metadata || {}
  const origin = 'https://notiv.pro'
  const templateData: Record<string, string> = {
    ownerName: String(meta.full_name || meta.name || meta.username || user.email || 'Someone').slice(0, 200),
    noteTitle: String(note.title || 'a note').slice(0, 300),
    permission: share.permission,
    noteUrl: `${origin}/note/${noteId}`,
    signupUrl: origin,
    recipient: recipientEmail,
  }
  void rawData

  const log = async (status: string, error_message?: string) => {
    const { error } = await supabase.from('email_send_log').insert({
      message_id: null, template_name: templateName, recipient_email: recipientEmail, status,
      ...(error_message ? { error_message } : {}),
    })
    if (error) console.error('email_send_log insert failed', { code: error.code, message: error.message })
  }

  try {
    const result = await sendTemplateEmail(templateName, recipientEmail, { templateData, idempotencyKey: serverKey })
    if (result.sent) { await log('sent'); return json({ success: true }) }
    await log('suppressed')
    return json({ success: false, reason: 'email_suppressed' })
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await log('failed', msg)
    const status = e instanceof EmailAPIError && e.status === 429 ? 429 : 500
    return json({ error: 'Failed to send email' }, status)
  }
})
