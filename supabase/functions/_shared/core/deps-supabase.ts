// supabase-js, apart from deps.ts: the auth-verify-claims hook reaches
// PostgREST over plain fetch (rest-rpc.ts) and never builds it.
export { createClient } from "npm:@supabase/supabase-js@2";
export type { SupabaseClient } from "npm:@supabase/supabase-js@2";
