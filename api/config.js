/**
 * Vercel Serverless Function: /api/config
 * Exposes public Supabase project URL and publishable/anon key from Vercel env vars.
 * Never reads or exposes service_role / secret keys.
 */
module.exports = function handler(req, res) {
  const supabaseUrl =
    process.env.SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    '';

  const supabaseKey =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    '';

  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).json({
    supabaseEnabled: Boolean(supabaseUrl && supabaseKey),
    supabaseUrl,
    supabaseKey,
  });
};
