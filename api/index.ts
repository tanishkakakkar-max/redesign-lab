// Vercel serverless entry: every /api/* request is rewritten here (vercel.json) and handled by the
// same Express app the local server uses. Set ANTHROPIC_API_KEY (and ideally ACCESS_CODE, plus
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY to enable saving) in the Vercel project settings.

import { createApp } from "../server/app.js";

export default createApp();
