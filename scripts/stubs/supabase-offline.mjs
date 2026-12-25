// Stands in for @supabase/supabase-js in offline iOS builds, so they ship no
// account, network or encryption code. getSupabaseClient() never calls this.
export function createClient() {
  throw new Error('Accounts are not part of the offline build.');
}
