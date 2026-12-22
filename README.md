# MASJID-E-BILAL (مسجدِ بلال) | Prayer Timetable & Islamic Information Platform

Bilingual (English and Urdu) daily prayer timetable, centralized Hijri calendar management system, TV Display Mode, and mosque administration platform for **Masjid-e-Bilal**.

Production URL: https://masjidebilal.vercel.app/

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite 8, `vite-plugin-pwa`
- **Backend**: Express 4 shared between Node.js (`server.ts`) and Vercel serverless (`api/index.ts`)
- **Database**: PostgreSQL (`pg`) for persistent production storage, with local SQLite (`node:sqlite`) fallback for local development
- **External Prayer/Calendar API**: AlAdhan Prayer Times API (Method 1, University of Islamic Sciences, Karachi)

## Project Architecture

```text
├── api/
│   └── index.ts                      # Vercel serverless Express entry point
├── public/
│   ├── assets/                       # Optimized mosque logo marks and watermark
│   ├── fonts/                        # Self-hosted UthmanicHafs.woff2 font
│   ├── robots.txt                    # Search crawler directives
│   ├── sitemap.xml                   # Public sitemap (/, /ramadan, /community, /privacy, /terms)
│   └── *.png / icon.svg              # Favicon, Apple touch icon, PWA launcher icons
├── server/
│   ├── aladhan.ts                    # AlAdhan API client and caching
│   ├── app.ts                        # Express routes, security headers, cron endpoint
│   ├── auth.ts                       # HMAC session cookies, CORS, auth middleware
│   ├── db.ts                         # PostgreSQL pool + SQLite fallback and schema migrations
│   ├── hijriService.ts               # Centralized Hijri date engine and scheduler
│   ├── pdfSchedule.ts                # Annual timetable helpers
│   ├── scheduleSpreadsheet.ts        # CSV / XLSX import & export
│   └── timetableService.ts           # Daily timetable payload assembly
├── src/
│   ├── atmosphere/                   # Live time-of-day sky atmosphere engine
│   ├── components/
│   │   ├── common/                   # ErrorBoundary, MosqueEmblem, NotFoundPage, SmartSearchModal
│   │   └── layout/                   # AtmosphericSky layout wrapper
│   ├── config/
│   │   ├── app-config.ts             # Shared non-sensitive app, route, and timezone constants
│   │   └── islamic-date-config.ts    # Centralized Hijri defaults & country profiles (shared client + server)
│   ├── constants/
│   │   └── legalContent.ts           # Shared Privacy Policy and Terms copy (EN + UR)
│   ├── features/
│   │   ├── admin/                    # AdminPanel, AdminPlatformTabs, AnnualScheduleManager
│   │   ├── community/                # CommunityPage, ShareCardModal, LegalPage, LegalModal
│   │   ├── islamic-date/             # IslamicDateManager
│   │   ├── prayer-times/             # PublicTimetable, PrayerCard, KarachiClockDisplay, modals
│   │   ├── ramadan/                  # RamadanSection
│   │   └── tv-display/               # DigitalDisplay (Pakistan-locked TV layout)
│   ├── hooks/                        # useOnlineStatus, usePWAInstall, usePrayerAtmosphere
│   ├── services/                     # Client-side auth & admin API client
│   ├── types/                        # Shared TypeScript interfaces and route types
│   ├── utils/                        # Annual data, cache versioning, fallback, i18n, clock helpers
│   ├── App.tsx                       # Route composition, SEO meta sync, background polling
│   ├── index.css                     # Tailwind v4 + Liquid Glass design tokens
│   └── main.tsx                      # React mount and service worker registration
├── server.ts                         # Local/production Node.js HTTP entry point
├── vercel.json                       # Vercel headers, rewrites, and daily Hobby-compatible cron
└── vite.config.ts                    # Vite + PWA manifest and Workbox caching rules
```

## Core Systems

- **Prayer Timing System**:
  - **Fajr, Asr, Isha**: Managed via the annual schedule (`prayer_schedule` table) with carry-forward resolution, backup snapshots, modification history, and CSV/XLSX import/export.
  - **Zuhr**: Fixed at **1:30 PM** year-round unless explicitly overridden by an administrator.
  - **Maghrib**: Automatic daily Karachi sunset from AlAdhan API (Method 1) with a configurable congregation offset, cached fallback, and manual override.
  - **Prayer Ends & Qaza**: Calculated from daily Karachi astronomical boundaries with Hanafi defaults and optional overrides.
- **Centralized Islamic (Hijri) Date System**:
  - Supports Pakistan (Ruet-e-Hilal Committee), Saudi Arabia (Umm al-Qura), India, UAE, UK, US, and Other regions.
  - Three modes: Automatic, Manual Adjustment (`-30` to `+30` days), and Manual Date Lock.
  - Supports scheduled future date changes and temporary adjustments evaluated both on demand and via `/api/cron/hijri-schedule`.
  - Priority order: Admin Panel database settings > Scheduled changes > `src/config/islamic-date-config.ts` defaults > Automatic API fallback.
  - TV Display Mode always stays locked to Pakistan (`Asia/Karachi`).
- **Admin Panel**: Protected by `HttpOnly` HMAC-signed session cookies and `scrypt` password hashing. All global settings persist in the database (never localStorage).
- **PWA**: Installable via `vite-plugin-pwa` with `autoUpdate`, build-ID cache busting, offline timetable fallback, separate `any`/`maskable` icons, and iOS install guide.

## Environment Variables

Configure these in `.env` (local) or Vercel Project Settings (production). Never commit secrets or passwords.

- `DATABASE_URL`: PostgreSQL connection string for persistent storage.
- `ADMIN_SESSION_SECRET`: Random secret for signing admin session cookies.
- `CRON_SECRET`: Bearer secret protecting `/api/cron/hijri-schedule` on Vercel.
- `ADMIN_INITIAL_EMAIL`: Optional email for initial admin account seeding.
- `ADMIN_INITIAL_USERNAME`: Optional username for initial admin account seeding.
- `ADMIN_INITIAL_PASSWORD`: Optional password for initial admin account seeding (otherwise complete first-run setup in `/admin`).
- `VITE_APP_URL`: Optional public canonical app URL.
- `PORT`: Local server port (defaults to `3000`).

## Scripts

```bash
npm install      # Install dependencies
npm run dev      # Start Express + Vite dev server on port 3000
npm run lint     # Run TypeScript type check (tsc --noEmit)
npm run build    # Build production frontend bundle into dist/
npm start        # Run production Node server (node server.ts)
```

## Vercel Deployment Notes

- `vercel.json` configures SPA/API rewrites, security headers, `no-store` cache headers for `/api/*`, and a daily UTC cron job (`0 0 * * *`) on `/api/cron/hijri-schedule` compatible with the Vercel Hobby plan.
- Set `CRON_SECRET` and `DATABASE_URL` in Vercel Dashboard Environment Variables so scheduled Hijri jobs authenticate cleanly and admin settings persist across deployments.
- Ensure `npm run lint` and `npm run build` pass before pushing to the production branch.
