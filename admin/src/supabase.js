import { createClient } from '@supabase/supabase-js'

// The URL and *publishable* key are public by design (they are already inside the Android app).
// Real security comes from Row Level Security + public.is_admin() in the database.
// To point the admin at another project, copy .env.example to .env and edit it.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://peebheatrozhkuqcfdye.supabase.co'
export const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_hrk165GsPO9TumVbB6hzzw_NEEMOxNL'
export const BUCKET = 'wallpapers'
export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY)
