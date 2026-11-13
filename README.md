# Redesign Lab

Screening-level life cycle assessment plus a perceived-value redesign engine for physical products.

Enter a product → see its impact across 6 categories and 7 life cycle stages → see every redesign
lever scored as perceived benefit − perceived sacrifice → get a recommended bundle with the full
equation → stress-test it with a critique loop of customer personas (Claude, or an offline critic).

## Run it

Needs Node 20+.

```bash
npm install
cp .env.example .env      # optional: add ANTHROPIC_API_KEY for the Claude critic
npm run dev               # open http://localhost:5173
npm test
```

Without an API key everything works; the critique loop uses the built-in offline critic.

## Status

Prototype. Impact factors and noticeability scores are placeholders, so results are not verified and
should not be used for public comparative claims. See `docs/ROADMAP.md`.
