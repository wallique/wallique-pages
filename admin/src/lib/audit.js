import { supabase } from '../supabase'

// Best-effort audit trail: never blocks the real action if logging fails.
export async function audit(action, targetType, targetId, details) {
  try {
    const { data } = await supabase.auth.getUser()
    const uid = data.user?.id
    if (!uid) return
    await supabase.from('admin_audit_log').insert({
      admin_id: uid, action, target_type: targetType || null,
      target_id: targetId ? String(targetId) : null, details: details || null
    })
  } catch { /* ignore */ }
}
