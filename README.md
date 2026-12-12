# Community Food Donation and Distribution System

A full-stack web platform that reduces food wastage by connecting people and organizations
with surplus food to NGOs and volunteers who collect and distribute it to people in need.

Built as a B.Tech Computer Science Engineering **Community Service Project (CSP)**.

**Core workflow:**
Food Donor → Donation Registration → Verification → NGO Acceptance → Volunteer Assignment →
Food Pickup → Distribution → Status Updates → Completion

---

## 1. Technology Stack

| Layer     | Technology |
|-----------|------------|
| Frontend  | React 18 + Vite, JavaScript, Tailwind CSS, React Router DOM, Axios, Recharts, Lucide React |
| Backend   | Node.js + Express (REST API), JWT auth (httpOnly cookies + Bearer), bcryptjs, express-validator, express-rate-limit, Multer |
| Database  | MongoDB + Mongoose ODM (falls back to a temporary **in-memory MongoDB** when `MONGODB_URI` is empty — ideal for demos without installing MongoDB) |
| Realtime  | Socket.IO 4 (authenticated, server-authorized rooms) |
| Maps      | Google Maps JavaScript API (optional key) with a dependency-free schematic fallback |
| Push      | Firebase Cloud Messaging HTTP v1 (optional service account) |
| Testing   | Node.js built-in test runner (78 API + dispatch tests) + two live smoke scripts |

Everything is free and open-source. No paid services are used.

---

## 2. Project Structure

```
.
├── client/                     # React frontend (Vite)
│   ├── index.html
│   ├── vite.config.js          # dev proxy: /api and /uploads -> http://localhost:5000
│   ├── .env.example
│   └── src/
│       ├── main.jsx            # entry point
│       ├── App.jsx             # all routes for the four roles
│       ├── index.css           # design system (Tailwind + theme tokens)
│       ├── components/         # Navbar, Footer, cards, badges, dialogs, tables…
│       ├── contexts/           # AuthContext, ToastContext
│       ├── layouts/            # PublicLayout, DashboardLayout (sidebar shell)
│       ├── pages/
│       │   ├── Home.jsx  About.jsx  HowItWorks.jsx
│       │   ├── AvailableDonations.jsx  DonationDetail.jsx
│       │   ├── Login.jsx  Register.jsx
│       │   ├── donor/          # dashboard, add/edit donation, list, history
│       │   ├── ngo/            # dashboard (base GPS), browse, accepted, history
│       │   ├── volunteer/      # live dispatch, history, profile, classic tasks
│       │   └── admin/          # dashboard, live dispatch, users, reports…
│       ├── components/map/     # Google Maps + schematic fallback map
│       ├── services/api.js     # Axios instance + typed API helpers
│       ├── services/dispatchApi.js  # volunteer / NGO / admin dispatch helpers
│       ├── services/socket.js  # authenticated Socket.IO client + hooks
│       └── utils/
│
└── server/                     # Express backend
    ├── server.js               # HTTP server, Socket.IO, DB connect, auto-seed
    ├── realtime.js             # Socket.IO auth + private rooms
    ├── .env.example
    ├── config/db.js            # Mongoose connect (or in-memory MongoDB)
    ├── middleware/             # auth (JWT), authorize, validate, upload, errorHandler
    ├── models/                 # User, Donation, Pickup, Assignment, AssignmentOffer,
    │                           # VolunteerProfile, VolunteerLocation, Notification, AuditLog
    ├── controllers/            # auth, donations, ngo, volunteer, assignment, admin
    ├── routes/                 # /api/auth, /api/donations, /api/ngo, /api/volunteer, /api/admin
    ├── services/               # dispatch engine, geo, push, notifications, status history
    ├── utils/statusFlow.js     # single source of truth for the status state machine
    ├── scripts/
    │   ├── seed.js             # demo data (npm run seed; server auto-seeds in-memory DB)
    │   ├── createAdmin.js      # secure admin creation (npm run create-admin)
    │   ├── dispatch-smoke.js   # 16-check live Socket.IO dispatch test
    │   └── e2e-smoke.js        # 29-check live end-to-end workflow test
    ├── uploads/                # uploaded food images (served statically)
    └── tests/                  # 78 automated API + dispatch tests
```

---

## 3. Getting Started

### Prerequisites
- **Node.js 18+**
- MongoDB (optional — see the in-memory note below)

### 1) Backend

```bash
cd server
npm install
copy .env.example .env       # Windows   (cp .env.example .env on macOS/Linux)
npm start                    # http://localhost:5000
```

Useful scripts:

```bash
npm run dev          # auto-restart on changes (node --watch)
npm run seed         # load demo users + donations into MongoDB
npm run create-admin # create/reuse the administrator account (interactive)
npm test             # 78 automated API + dispatch tests
npm run test:dispatch-live                        # 16 live Socket.IO checks (server must run)
node scripts/e2e-smoke.js http://localhost:5173   # 29 live end-to-end checks
```

**No MongoDB?** Leave `MONGODB_URI=` empty in `server/.env`. The server starts a
temporary in-memory MongoDB, **auto-seeds** the demo data and runs the whole application.
All data is lost when the server stops — perfect for presentations.

### 2) Frontend

```bash
cd client
npm install
npm run dev          # http://localhost:5173
```

The Vite dev server proxies `/api`, `/uploads` and `/socket.io` (websocket) to
`http://localhost:5000`, so the browser talks to a single origin and httpOnly auth
cookies work out of the box.

### 3) Production build

```bash
cd client && npm run build     # static files in client/dist
cd server && npm start         # serves the API; mount client/dist behind a reverse proxy
```

---

## 4. Environment Configuration

### `server/.env`

| Variable | Purpose | Default |
|----------|---------|---------|
| `PORT` | API port | `5000` |
| `MONGODB_URI` | MongoDB connection string. **Empty = in-memory DB (dev/demo)** | empty |
| `JWT_SECRET` | Secret for signing JWTs — use a long random string | — |
| `JWT_EXPIRES_IN` | Session lifetime | `1d` |
| `JWT_COOKIE_NAME` | Name of the httpOnly cookie | `cfds_token` |
| `CLIENT_ORIGINS` | CORS allow-list (comma separated) | `http://localhost:5173,...` |
| `NGO_REQUIRE_VERIFICATION` | Require admin verification before an NGO can accept | `false` |
| `API_RATE_LIMIT` | Global API limit per 15 min | `600` |
| `MAX_UPLOAD_SIZE_BYTES` | Max food-image upload size | `2097152` (2 MB) |
| `SOCKET_PATH` | Socket.IO endpoint path | `/socket.io` |
| `ASSIGNMENT_OFFER_SECONDS` | Time a volunteer has to accept an offer | `20` |
| `DISPATCH_RADII_KM` | Automatic search radius steps | `3,5,10` |
| `LOCATION_MIN_INTERVAL_MS` | Server throttle for GPS updates | `3000` |
| `LOCATION_RATE_LIMIT` | GPS requests per minute per volunteer | `60` |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase service-account JSON (raw or base64) for Android push. Empty = push disabled | empty |
| `NODE_ENV` | `development` / `production` / `test` | `development` |

### `client/.env`

| Variable | Purpose |
|----------|---------|
| `VITE_API_BASE_URL` | Empty = use the Vite proxy (recommended). Set an absolute URL to call the API on another origin (then add the frontend to `CLIENT_ORIGINS`). |
| `VITE_SOCKET_URL` | Socket.IO origin. Set this to the Render API URL in production; leave empty in local development (the Vite proxy handles it). |
| `VITE_GOOGLE_MAPS_API_KEY` | Optional Google Maps JavaScript API key. Without it the live map renders a schematic fallback. |
| `VITE_SOCKET_PATH` | Optional Socket.IO path, default `/socket.io`. |

---

## 5. Demo Accounts

The seed data creates these accounts — **password for all: `Demo@123`**
(`npm run seed`, or automatically at first start when using the in-memory DB):

| Role | Email |
|------|-------|
| Administrator | `admin@cfds.local` |
| Donor (household) | `donor@cfds.local` |
| Donor (restaurant) | `restaurant@cfds.local` |
| NGO (verified) | `ngo@cfds.local` |
| NGO (verified) | `ngo2@cfds.local` |
| Volunteer | `volunteer@cfds.local` |
| Volunteer | `volunteer2@cfds.local` |

### Creating an administrator

Administrator accounts are **never** created by public registration. Create the
first one from the command line:

```bash
cd server
npm run create-admin     # prompts for name, email, password (or pass CLI arguments)
```

Public sign-up accepts only DONOR, NGO and VOLUNTEER accounts.

The script refuses weak passwords, never prints the password, and is safe to re-run
(it reuses the existing admin account). See `server/scripts/createAdmin.js`.

---

## 6. Implemented Features

### Food Donor
- Register/login, choose a donor category (Household, Restaurant, Hotel, Hostel, College Canteen, Event Organizer, Catering Service, Other)
- Personal dashboard with live counters and recent activity
- Create donations: food name/description, category, quantity + unit, preparation/availability times, **safe-consumption deadline**, pickup address/city, contact details, optional image upload (Multer)
- Food-safety notice on the donation form; expired donations are never eligible for acceptance
- Edit donations not yet accepted; cancel eligible donations; full donation history

### NGO
- Register (organization name, address, phone, description) — new NGOs start `PENDING`
- Browse available donations; search by text; filter by category, city, quantity and deadline
- Accept an available donation — **concurrency-safe**: a second NGO gets `409 Conflict`
- View accepted donations, request/release a volunteer, track pickup and distribution status
- Confirm distribution (moves the donation to `COMPLETED`)
- Completed donation history

### Volunteer
- Register with contact details and location
- **Live dashboard** (`/volunteer`): online/offline switch, GPS sharing, 20-second offer cards, active route map, distance/ETA, navigation link and one-tap delivery steps
- Identity + phone verification (last four characters of a document only) reviewed by an administrator
- Profile management: contact details, vehicle and base coordinates
- Delivery history with status, distance, timestamps and cancellation reason
- Classic open-task list and "My tasks" remain available and are kept in sync with dispatch records
- "My tasks" list — volunteers cannot see or touch tasks assigned to other volunteers
- Completed task history

### Live dispatch (Swiggy-style)
- Automatic assignment when an NGO accepts a donation that has pickup coordinates and the NGO has a base location
- MongoDB `2dsphere` search for verified, online, available volunteers; nearest-first ranking with rating and load as tie-breakers
- Offer → 20-second timeout → next candidate; radius expands 3 km → 5 km → 10 km; admins are notified when nobody is found
- Four collections: `Assignment`, `AssignmentOffer`, `VolunteerProfile`, `VolunteerLocation`; existing `User`, `Donation`, `Pickup` and `Notification` are reused
- Unique partial index = one active assignment per donation; unique offer index = one offer per volunteer per job
- Atomic acceptance (conditional updates on offer + assignment); simultaneous taps produce exactly one winner
- Live Socket.IO events for offers, acceptance, status changes, GPS and admin monitoring; private rooms are chosen by the server from the JWT
- Assignment lifecycle: `pending`, `searching`, `offered`, `assigned`, `accepted`, `arriving_at_pickup`, `picked_up`, `on_the_way`, `delivered`, `rejected`, `cancelled`, `expired`
- GPS throttling (3 s), rate limiting, role checks and a 7-day location history (TTL index)
- Google Maps when `VITE_GOOGLE_MAPS_API_KEY` is set (road route + markers); otherwise a clear schematic fallback
- Firebase Cloud Messaging HTTP v1 support for Android push (`FIREBASE_SERVICE_ACCOUNT`); in-app notifications always work

**Restaurant role:** the existing application models a restaurant as a `DONOR` account with `donorCategory: "Restaurant"`. The dispatch module keeps the existing four account roles (ADMIN, DONOR, NGO, VOLUNTEER) instead of duplicating donor permissions in a fifth role. Restaurants therefore get the same donor dashboard and automatic dispatch.

### Administrator
- Dedicated admin panel (green accent, responsive sidebar + top bar): Dashboard, **Live Dispatch**, User Management, Donor Management, NGO Management, Volunteer Management, Donation Management, Donation Verification, Pickup Management, Distribution Management, Reports & Analytics, Notifications and Settings
- Live dispatch board: real volunteer map, online/available/active counters, open offers, verification queue, delivery monitoring, manual assignment, reassignment and cancellation
- Dashboard: 10 live KPI cards (users, donors, NGOs, volunteers, donations, pending, verified, completed, active pickups, food distributed) and five Recharts charts, all computed from MongoDB
- User management: search, role/status/verification filters, profile view, edit, activate/deactivate, delete (blocked while donation or pickup records exist)
- NGO management: approve, reject with a reason, suspend and reactivate NGO accounts
- Donation verification queue with safety disclaimer; approve (status VERIFIED flag) or reject (status REJECTED) and notify the donor
- Pickup and distribution monitoring with filters and detail views; beneficiary personal data is never stored or shown
- Reports & analytics with date-range filtering, daily/monthly charts, NGO and volunteer activity reports and CSV export
- Admin notifications, profile/password settings and an audit log of administrator actions (`AuditLog` collection)
- All `/api/admin` routes re-check the ADMIN role on the server (`protect` + `authorize('ADMIN')`), so a normal user cannot open an admin URL

### Platform
- JWT auth in **httpOnly cookies** (Bearer tokens also accepted for API tools like Postman)
- Role-based authorization middleware enforced on **every** protected route (backend is the authority)
- Donation status state machine with server-side validation of every transition
- Immutable `DonationHistory` audit trail for every status change
- In-app notifications (list, mark read, mark all read)
- Public stats endpoint (real counts, no fabricated numbers)
- Rate limiting on auth routes, request validation with express-validator, centralized error handler
- Responsive UI, empty states, loading spinners, toasts, confirmation dialogs, status badges

---

## 7. Testing

```bash
cd server
npm test                            # 78 automated API + dispatch tests (auth, CRUD, workflow, authz, race/timeout)
npm run test:dispatch-live          # 16 live checks: Socket.IO offer, atomic accept, GPS, full delivery
node scripts/e2e-smoke.js http://localhost:5173   # 29 live end-to-end checks
```

The smoke script drives the **complete acceptance workflow** with real HTTP requests
through the Vite proxy (exactly what the browser does):

1. Donor logs in and creates a donation → appears in the public list (donor contact hidden)
2. NGO 1 accepts; NGO 2 is rejected with `409`
3. Volunteer accepts the pickup, confirms collection, confirms delivery
4. NGO confirms distribution → donation reaches `COMPLETED`; double-confirm rejected
5. Donor sees `COMPLETED`; audit trail is complete
6. Admin counters match the database; admin can open the donation history
7. Authorization matrix: anonymous/donor/volunteer against admin & NGO routes → `401/403`;
   wrong password rejected; ADMIN self-registration rejected (400)

The dispatch suite (`tests/dispatch.test.js`) adds the checks that need a real database:

1. Verification is required before a volunteer can go online.
2. Only the nearest verified, online, available volunteer receives the offer.
3. Accepting atomically sets the volunteer, pickup and donation status.
4. Two simultaneous acceptances produce exactly one winner.
5. An expired offer is reassigned to the next candidate.
6. GPS updates are throttled; delivery moves through every status to `delivered`.
7. Only admins can read the live dispatch overview.

**Latest results: 78/78 automated tests pass, 16/16 live dispatch checks pass, 29/29 end-to-end checks pass.**

The live dispatch check needs a running server (`npm start` in `server/`). It uses the
demo accounts, a real Socket.IO connection and the real HTTP API — no mocks.

Manual browser checks performed: volunteer live dashboard and admin live dispatch at
1440 px and 390 px (no horizontal overflow, no console errors), plus the existing
Home → Donor → Admin screens.

---

## 8. API, Database & Realtime Documentation

- REST API reference: [API_DOCUMENTATION.md](API_DOCUMENTATION.md)
- Schema design & relationships: [DATABASE_DESIGN.md](DATABASE_DESIGN.md)
- Socket.IO events and rooms: [API_DOCUMENTATION.md](API_DOCUMENTATION.md#11-realtime-socketio)

---

## 9. Deployment

The existing Vercel frontend and Render backend stay in place.

### Render (API + Socket.IO)

1. Set **all** `server/.env` values in the Render dashboard. At minimum: `MONGODB_URI` (MongoDB Atlas), `JWT_SECRET`, `NODE_ENV=production`, `CLIENT_ORIGINS=https://freebuff-roan.vercel.app`.
2. Render keeps the process alive and supports websockets, so the same service hosts REST and Socket.IO on one port. Do **not** run the server on more than one instance without a shared adapter (see limitations).
3. Set `FIREBASE_SERVICE_ACCOUNT` to the service-account JSON (one line) to turn on Android push. Leave it empty to disable push.
4. Deploy `server/` with build command `npm install` and start command `npm start`.

### Vercel (frontend)

1. Keep the existing Vercel project and `vercel.json` (`/api` and `/uploads` rewrite to Render).
2. Add `VITE_SOCKET_URL=https://food-donation-34al.onrender.com` in Vercel → Settings → Environment Variables. Websockets cannot go through a Vercel rewrite, so the browser must connect to Render directly.
3. Add `VITE_GOOGLE_MAPS_API_KEY` if you want Google Maps instead of the schematic fallback, then redeploy.
4. Add the Vercel domain to `CLIENT_ORIGINS` on Render (comma separated, no trailing slash) and redeploy the API.

### MongoDB Atlas

Create a free cluster, allow the Render outbound IPs (or `0.0.0.0/0` for a demo), create a database user, and copy the `mongodb+srv://…` URI into `MONGODB_URI`. Indexes are created by Mongoose on first start; the 2dsphere indexes are required for nearby search.

### Production checklist

- Strong `JWT_SECRET` (not the development value)
- `NODE_ENV=production` (secure cookies; use HTTPS on both hosts)
- `CLIENT_ORIGINS` contains exactly the deployed frontend origin
- `VITE_SOCKET_URL` points at the Render API
- Google Maps key restricted to the deployed domain (Maps JavaScript API enabled)
- Firebase service account configured and an Android client registering its token with `POST /api/notifications/device-token`

---

## 10. Optional / Future Enhancements

Not required for the demo, but natural next steps:

- Email/SMS notifications with Nodemailer (the `Notification` model already stores everything needed)
- A Socket.IO Redis adapter so the API can run on several Render instances
- An Android app that registers its FCM token and displays push messages
- Image resizing/optimization and cloud storage for uploads
- Refresh tokens and per-device session management
- E2E browser tests (Playwright) automating the smoke workflow
- Docker Compose for one-command setup with real MongoDB

## 11. Known Limitations

- With an empty `MONGODB_URI`, data lives in memory and is lost on server restart (by design — the seed data is re-created automatically).
- Food images are stored on local disk (`server/uploads/`); use a real filesystem/volume in production.
- Email/SMS delivery is not implemented; in-app and socket notifications are real, and Android FCM push works once a service account and client token are configured.
- Server-side road distance is a great-circle estimate × 1.3 (fast and deterministic). The browser draws the real Google road route and shows its estimate when a Maps key is present.
- Automatic dispatch needs **both** pickup coordinates and the NGO base location. Older addresses without coordinates still use the classic OPEN-task workflow.
- The in-process timeout sweeper and dispatch lock are designed for one API instance. Use a Redis adapter and a shared lock before scaling Render to multiple instances.
