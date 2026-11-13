# Redesign Lab

Screening-level life cycle assessment plus a perceived-value redesign engine for physical products:
apparel, home textiles, footwear, bags & accessories, furniture, and packaged goods.

Enter a product (or upload a spec sheet, bill of materials or LCA report and let Claude fill the form,
with every value quoted from the file) → see its impact across the 16 EF 3.1 categories and every life cycle stage, with the
source behind each factor → see every redesign lever scored as perceived benefit − perceived sacrifice →
get a recommended bundle with the full equation → stress-test it with a panel of customer and business
personas (Claude, or an offline critic) → save, compare and export the result.

## Run it

Needs Node 20+.

```bash
npm install
cp .env.example .env      # optional: add ANTHROPIC_API_KEY for Claude features
npm run dev               # open http://localhost:5173
npm test
```

Without an API key everything works except brainstorming and cited-value proposals; the critique loop
uses the built-in offline critic.

### Optional features

| Feature | What to do |
| --- | --- |
| Claude critic, brainstorming, cited values | `ANTHROPIC_API_KEY` in `.env` |
| JND research citations | Put PDFs in `research/`, run `npm run research:index` |
| Save to Supabase instead of a local file | Run `supabase/schema.sql`, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` |
| Gate Claude and saved designs behind a code | `ACCESS_CODE` |

## Deploy to Vercel

The front end is built to `dist/` as static files; every `/api/*` request goes to one serverless
function (`api/index.ts`) running the same Express app as `npm run dev`. Config is in `vercel.json`.

1. Import the repository in Vercel (framework: Vite; build and output settings come from `vercel.json`).
2. In **Project → Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY`: needed for Claude features.
   - `ACCESS_CODE`: strongly recommended. Without it anyone with the URL can spend your API credits.
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: needed to save designs (the serverless file system
     is read-only, so local-file saving is off there).
3. Deploy. The page footer reads "Screening-level LCA, not verified."

On Vercel, research PDFs and their index are not deployed (they're gitignored) and new citations can't
be saved; cite locally, commit `research/citations.json`, and the deployment uses those citations.

## Status

Prototype. Many impact factors and all noticeability scores are placeholders or assumptions, flagged as
such in the UI, so results are not verified and must not be used for public comparative claims. See
`docs/ROADMAP.md` and the "Current placeholders" section of `CLAUDE.md`.
