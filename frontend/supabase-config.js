/**
 * Optional Supabase Cloud Leaderboard Configuration (Team SIRIUS)
 *
 * By default this is null, so Farm with NASA runs 100% client-side with zero login wall
 * (using localStorage + NASA Benchmarks + 1-click Export/Import Sync Code).
 *
 * To enable a shared multi-device Global Leaderboard:
 *  1. Create a free project at https://supabase.com
 *  2. Run docs/SUPABASE_LEADERBOARD_SETUP.sql in the Supabase SQL Editor
 *  3. Uncomment and paste your Project URL & Publishable (anon) Key below:
 */

window.SIRIUS_SUPABASE_CONFIG = null;
// window.SIRIUS_SUPABASE_CONFIG = {
//   url: 'https://YOUR-PROJECT-ID.supabase.co',
//   anonKey: 'YOUR-SUPABASE-ANON-PUBLIC-KEY',
// };
