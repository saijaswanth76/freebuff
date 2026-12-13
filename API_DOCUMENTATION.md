# API Documentation — Community Food Donation and Distribution System

Base URL (development): `http://localhost:5000/api`
The React dev server proxies `/api` and `/uploads` to this address, so browser calls
use the same origin (httpOnly cookies work without CORS configuration).

---

## 1. Conventions

### Response envelope

Every endpoint returns the same JSON shape:

```json
{
  "success": true,
  "message": "Human readable message",
  "data": { ... }
}
```

Errors:

```json
{
  "success": false,
  "message": "What went wrong",
  "errors": { "field": ["Validation message"] }
}
```

HTTP status codes: `200` OK · `201` Created · `400` validation/invalid transition ·
`401` not authenticated · `403` not authorized · `404` not found ·
`409` conflict (e.g. donation already accepted) · `429` rate limited.

### Authentication

- Login sets an **httpOnly cookie** (`cfds_token` by default) — the browser sends it automatically.
- For API tools (Postman, curl) you can instead send `Authorization: Bearer <token>`.
- Public list/detail endpoints use *optional* auth: admins see more (e.g. expired donations).

### Roles

`DONOR`, `NGO`, `VOLUNTEER`, `ADMIN`. Every protected route enforces its role on the
**backend** (`protect` + `authorize` middleware). Public registration accepts only
`DONOR`, `NGO` and `VOLUNTEER`; administrator accounts come from `npm run create-admin`.

A restaurant is a `DONOR` account with `donorCategory: "Restaurant"`. The dispatch module
reuses that account instead of adding a fifth role with duplicate donor permissions.

### Reference data

`GET /api/meta` returns all enums used by the forms/filters:
food categories, units, classifications, donor categories, donation/pickup statuses,
and the allowed registration roles.

`GET /api/stats/public` returns landing-page statistics **counted from the database**
(total donations, completed, NGOs, active volunteers) — never fabricated.

---

## 2. Status Lifecycle

Donation status state machine (server-validated; illegal transitions are rejected):

```
AVAILABLE → ACCEPTED → PICKUP_ASSIGNED → COLLECTED → DISTRIBUTED → COMPLETED
     ↘ CANCELLED / REJECTED (donor cancel or admin reject)
```

Pickup status: `OPEN → ASSIGNED → COLLECTED → DELIVERED → CONFIRMED` (or `CANCELLED`).

Assignment status: `pending · searching · offered · assigned · accepted · arriving_at_pickup ·
picked_up · on_the_way · delivered · rejected · cancelled · expired`.

Rules enforced server-side:
- Only `AVAILABLE` donations **whose safe-consumption deadline has not passed** are eligible for acceptance.
- A donation can be accepted by **one NGO only** — a second attempt returns `409 Conflict`.
- `COMPLETED`, `CANCELLED`, `REJECTED` are terminal states.

---

## 3. Authentication — `/api/auth`

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| POST | `/register` | Public | Register a DONOR / NGO / VOLUNTEER account |
| POST | `/login` | Public | Sign in (rate limited) |
| POST | `/logout` | Any | Clear the session cookie |
| GET | `/me` | Logged in | Current user profile |

**POST /register** body:
`name` (2–100), `email`, `password` (strong password required), `phone`,
`role` (`DONOR` | `NGO` | `VOLUNTEER`; `ADMIN` is rejected with 400), `city`, optional `address`,
`organizationName`, `organizationDescription`, `donorCategory`
(Household, Restaurant, Hotel, Hostel, College Canteen, Event Organizer, Catering Service, Other),
`terms: true`.

NGO accounts are created with `verificationStatus: PENDING` (set to `VERIFIED` by an admin).
Set `NGO_REQUIRE_VERIFICATION=true` to block PENDING NGOs from accepting donations.

**POST /login** body: `email`, `password`. Returns the user profile; sets the session cookie.
Wrong email and wrong password return the same generic `401` message.

---

## 4. Donations — `/api/donations`

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/` | Public (optional auth) | List donations (anonymous = only AVAILABLE & not expired) |
| GET | `/my` | DONOR | The logged-in donor's donations |
| GET | `/:id` | Public (optional auth) | Donation details |
| GET | `/:id/history` | Logged in (owner/NGO/volunteer/admin) | Full audit trail |
| POST | `/` | DONOR | Create a donation (multipart: optional `image` + fields) |
| PUT | `/:id` | DONOR (owner, only before acceptance) | Edit a donation |
| PATCH | `/:id/cancel` | DONOR (owner, eligible states) | Cancel a donation |

**GET / query parameters** (shared by the public page, NGO browse and admin table):

| Param | Meaning |
|-------|---------|
| `status` | Filter by donation status (admins only see arbitrary statuses) |
| `category` | Exact food category (Cooked Meals, Fruits, Vegetables, Bakery Products, Packaged Food, Rice and Grains, Other) |
| `city` / `cityPartial` | Exact / partial city match (case-insensitive) |
| `classification` | `VEG`, `NON_VEG`, `BOTH` |
| `minQuantity`, `maxQuantity` | Quantity range |
| `deadlineBefore` | ISO date — deadline must be before this |
| `search` | Free text over food name, description, city, category |
| `sort` | `newest`, `oldest`, `deadline`, `deadline-desc`, `quantity`, `name` |
| `page`, `limit` | Pagination (returns `pagination: { page, limit, total, pages }`) |

**POST / body** (validation in parentheses):
`foodName` (≤120, required), `category` (enum, required), `description` (≤2000),
`quantity` (>0, required), `unit` (Servings, Kg, Plates, Packs, Boxes, Litres, Dozen),
`foodClassification` (VEG/NON_VEG/BOTH), `preparationDate`, `availableFrom`,
`safeConsumptionDeadline` (ISO date, **required**),
`pickupAddress`, `city`, `contactName`, `contactPhone`, optional `locationDescription`,
`storageInformation`, `additionalNotes`, optional `image` (file ≤ 2 MB).

Public list responses **never expose** donor identity/contact details.

---

## 5. NGO — `/api/ngo` (role: NGO)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/dashboard` | NGO counters + recent activity |
| GET | `/donations` | Browse **available** donations (same filter params as `/api/donations`) |
| GET | `/accepted-donations` | Donations accepted by this NGO |
| POST | `/donations/:id/accept` | Accept an available, non-expired donation (`409` if taken); starts automatic dispatch when coordinates exist |
| POST | `/donations/:id/request-volunteer` | Create/find the pickup task and optionally assign a specific volunteer; starts the 3→5→10 km search when no volunteer is chosen |
| PATCH | `/donations/:id/release-volunteer` | Release the assigned volunteer (task back to OPEN) |
| PATCH | `/donations/:id/confirm-distribution` | Confirm distribution — donation becomes `COMPLETED` |
| GET | `/assignments` | This NGO's dispatch assignments (filters: `status`, `page`, `limit`) |
| POST | `/donations/:id/dispatch` | Explicitly start automatic dispatch (body: optional `notes`) |
| PATCH | `/location` | Save the NGO base location (body: `latitude`, `longitude`, optional `address`) |

`request-volunteer` body (all optional): `volunteerId` (Mongo id),
`scheduledPickupTime` (ISO), `notes` (≤1000).
`confirm-distribution` body (optional): `distributionNote` (≤500).

---

## 6. Volunteer — `/api/volunteer` (role: VOLUNTEER)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/dashboard` | Volunteer counters + recent activity |
| GET | `/tasks` | Open pickup tasks (status OPEN) |
| GET | `/tasks/my` | Tasks assigned to this volunteer |
| GET | `/tasks/:id` | Task details (owner only) |
| POST | `/tasks/:id/accept` | Accept an open task → pickup `ASSIGNED`, donation `PICKUP_ASSIGNED` |
| PATCH | `/tasks/:id/collect` | Confirm collection (`notes` ≤1000) → donation `COLLECTED` |
| PATCH | `/tasks/:id/deliver` | Confirm delivery (`deliveryNotes` ≤1000) → donation `DISTRIBUTED` |

### Live dispatch endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/profile` | Dispatch profile, verification, availability, GPS, ratings, stats |
| PATCH | `/profile` | Update name, phone, address, city, vehicle and base coordinates |
| POST | `/verification` | Submit identity last-4 + document type → `PENDING` admin review |
| PATCH | `/availability` | Body `{ isOnline: true\|false }`; requires verification and a saved location |
| POST | `/location` | Body `{ latitude, longitude, accuracy?, speed?, heading? }` (3 s server throttle, 60/min limit) |
| GET | `/offers` | Pending, unexpired delivery offers for this volunteer |
| POST | `/offers/:id/accept` | Atomic accept; exactly one volunteer wins a race |
| POST | `/offers/:id/reject` | Decline; the job moves to the next candidate |
| GET | `/assignments` | Delivery history (filters: `status`, `page`, `limit`) + counts by status |
| GET | `/assignments/current` | Active assignment + dispatch profile |
| GET | `/assignments/:id` | One assignment + GPS history (owner only) |
| PATCH | `/assignments/:id/status` | Body `{ status: arriving_at_pickup\|picked_up\|on_the_way\|delivered, note? }` |
| POST | `/assignments/:id/verify` | Body `{ stage: pickup\|delivery, code, note?, photoUrl? }` — checks the 6-digit handover code and moves the delivery forward |

### Handover verification

Every assignment has two 6-digit codes, created on first use. The donor reads the pickup code
and the NGO reads the delivery code; the volunteer never receives either one.

| Method | Path | Who | Description |
|--------|------|-----|-------------|
| GET | `/api/donations/:id/handover-code` | Donor, NGO, admin | Pickup code for the donor, delivery code for the NGO |
| POST | `/api/volunteer/assignments/:id/verify` | Assigned volunteer | `pickup` moves to `picked_up`, `delivery` moves to `delivered` |

`PATCH /assignments/:id/status` refuses `picked_up` and `delivered` until the matching code is
verified. Five wrong codes per stage return `429` and the delivery needs an administrator.

Volunteers cannot read or modify tasks/assignments assigned to another volunteer (`403`).
A classic task that belongs to an automatic assignment rejects `/tasks/:id/accept` with `409` so a
volunteer cannot bypass the 20-second offer.

Dispatch requests are validated on the server: verification, online state, availability, an
unexpired offer, ownership of the assignment and the allowed status transition are all re-checked.

---

## 7. Admin — `/api/admin` (role: ADMIN)

| Method | Path | Description |
|--------|------|-------------|
| GET | `/dashboard` | User/donation counters, five chart series, recent activity (all DB-derived) |
| GET | `/users` | Registered users (filters: `role`, `isActive`, `verificationStatus`, `city`, `search`, pagination) |
| GET | `/users/:id` | One user plus activity summary |
| PATCH | `/users/:id` | Edit name, email, phone, city, address, organisation |
| PATCH | `/users/:id/status` | Body `{ isActive: true|false }` — activate/deactivate an account |
| DELETE | `/users/:id` | Delete a user (blocked if donations/pickups exist, and for the last admin) |
| GET | `/donors` | Donors with donation totals and account status |
| GET | `/ngos` | NGOs with accepted/completed counts and status counters |
| GET | `/ngos/:id` | NGO profile, donations and pickups |
| PATCH | `/ngos/:id/approve` | Approve an NGO (status VERIFIED) |
| PATCH | `/ngos/:id/reject` | Body `{ reason }` — reject an NGO registration |
| PATCH | `/ngos/:id/status` | Body `{ status: "ACTIVE"\|"SUSPENDED", note? }` |
| PATCH | `/ngos/:id/verify` | Legacy alias: Body `{ verificationStatus: "VERIFIED"\|"REJECTED", note? }` |
| GET | `/volunteers` | Volunteers with assigned/completed task counts |
| GET | `/volunteers/:id` | Volunteer profile and pickup tasks |
| PATCH | `/volunteers/:id/status` | Body `{ status: "ACTIVE"\|"SUSPENDED" }` |
| PATCH | `/volunteers/:id/verify` | Body `{ status: "VERIFIED"\|"REJECTED", note? }` — volunteer identity/phone review |
| GET | `/volunteers/:id/dispatch` | Profile, assignment history, GPS trail and live offers for one volunteer |
| GET | `/dispatch/overview` | Live KPIs, live volunteer locations, offers, verification queue, recent assignments |
| GET | `/dispatch/process-expired` | Run the expired-offer sweeper immediately (safety/recovery) |
| GET | `/assignments` | All assignments (filters: `status`, `volunteerId`, `donationId`, `active`, `search`) |
| GET | `/assignments/:id` | Assignment, offers, GPS trail and pickup record |
| POST | `/assignments/:id/assign` | Body `{ volunteerId, reason? }` — manual assignment |
| POST | `/assignments/:id/reassign` | Body `{ volunteerId, reason? }` — allowed before pickup |
| POST | `/assignments/:id/cancel` | Body `{ reason? }` — cancel and free the volunteer |
| GET | `/donations` | All donations (status, verification, category, city, date, search filters) |
| GET | `/donations/:id` | Donation, status history and active pickup |
| PATCH | `/donations/:id/verify` | Body `{ note? }` — mark the listing VERIFIED and notify the donor |
| PATCH | `/donations/:id/reject` | Body `{ reason }` — set status REJECTED and notify the donor |
| GET | `/pickups` | Pickup tasks with NGO, volunteer and donation details |
| GET | `/pickups/:id` | One pickup task |
| GET | `/distributions` | Delivered/confirmed distributions (filters: `status`, `from`, `to`, `ngoId`) |
| GET | `/distributions/:id` | One distribution record |
| GET | `/reports` | Aggregates, daily/monthly series, NGO/volunteer activity (filters `from`, `to`) |
| GET | `/reports/donations` | Row-level donation report for CSV export |
| GET | `/reports/distributions` | Row-level distribution report for CSV export |
| GET | `/audit-logs` | Administrator action log (no secrets are stored) |
| GET | `/settings` | Current administrator profile |
| PATCH | `/settings/profile` | Update name, email, phone, city, address, avatar, notification preferences |
| PATCH | `/settings/password` | Body `{ currentPassword, newPassword }` |

---

## 8. Notifications — `/api`

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/notifications` | Logged in | List the user's notifications |
| PATCH | `/notifications/:id/read` | Logged in | Mark one as read |
| PATCH | `/notifications/read-all` | Logged in | Mark all as read |
| DELETE | `/notifications/:id` | Logged in | Delete one of your own notifications |
| POST | `/notifications/device-token` | Logged in | Register an FCM token: `{ token, platform: "android"\|"ios"\|"web" }` |
| DELETE | `/notifications/device-token` | Logged in | Remove a token: `{ token }` |

Notifications are created automatically when a donation is accepted, a volunteer is
assigned/collected/delivered, distribution is confirmed, an NGO is verified, etc.

---

## 9. System — `/api`

| Method | Path | Access | Description |
|--------|------|--------|-------------|
| GET | `/health` | Public | `{ success, data: { uptime } }` |
| GET | `/meta` | Public | Enum/reference data for forms |
| GET | `/stats/public` | Public | Landing-page statistics (real DB counts) |

---

## 10. Example requests (curl)

```bash
# Login (cookie jar)
curl -s -c cookies.txt -H "Content-Type: application/json" \
  -d '{"email":"donor@cfds.local","password":"Demo@123"}' \
  http://localhost:5000/api/auth/login

# Create a donation with the cookie
curl -s -b cookies.txt -H "Content-Type: application/json" \
  -d '{"foodName":"Veg Pulao","category":"Cooked Meals","quantity":40,"unit":"Servings",
       "safeConsumptionDeadline":"2027-01-01T18:00:00.000Z",
       "pickupAddress":"12 MG Road","city":"Pune",
       "contactName":"Ravi","contactPhone":"9876543210"}' \
  http://localhost:5000/api/donations

# Bearer-token style (Postman friendly)
curl -s -H "Authorization: Bearer $TOKEN" http://localhost:5000/api/donations/my

# NGO accepts (409 if another NGO already accepted)
curl -s -b ngo-cookies.txt -X POST http://localhost:5000/api/ngo/donations/<ID>/accept
```

Rate limits: auth routes are limited (per 15 min); a global API limit defaults to
600 requests/15 min (`API_RATE_LIMIT`).

---

## 11. Realtime (Socket.IO)

The Express server and Socket.IO share one HTTP port. The client connects with:

```js
io('https://your-render-api.example.com', {
  path: '/socket.io',
  auth: { token: '<JWT>' },
  withCredentials: true,
});
```

The server verifies the same JWT as the REST API (`handshake.auth.token`,
`Authorization: Bearer`, or the httpOnly cookie). The client **cannot choose rooms**;
the server joins it to `user:<id>`, `role:ADMIN`, `role:NGO` or `role:VOLUNTEER` from the
verified user record. Invalid or inactive accounts are rejected during the handshake.

| Direction | Event | Payload / meaning |
|-----------|-------|-------------------|
| server → client | `realtime:ready` | `{ userId, role, serverTime }` after authentication |
| server → volunteer | `assignment:offer` | Offer id, expiry, distance, ETA, pickup, dropoff, donation and NGO summary (no donor phone) |
| server → volunteer | `assignment:offer-expired` | The 20-second offer ended |
| server → volunteer | `assignment:accepted` | Accepted assignment and route |
| server → volunteer | `assignment:assigned` | Administrator assigned/reassigned this delivery |
| server → watchers | `assignment:updated` | Delivery status changed |
| server → watchers | `assignment:cancelled` | Assignment cancelled with a reason |
| server → admins | `dispatch:searching`, `assignment:offered`, `dispatch:updated`, `assignment:expired` | Live dispatch monitoring |
| server → admins | `volunteer:location` | `{ volunteerId, lat, lng, accuracy, speed, heading, at, assignmentId }` |
| server → NGO/donor | `volunteer:location` | Only while that volunteer has an active assignment for them |
| server → user | `notification:new` | The stored notification document |

Location privacy: only the volunteer can write their own location. Admins see all live
locations. An NGO or donor receives a volunteer's live point only through the active
assignment's room; the REST API never returns another user's latest GPS point.

### Dispatch curl example

```bash
# 1) Volunteer saves a location and goes online
curl -s -b volunteer-cookies.txt -H "Content-Type: application/json" \
  -d '{"latitude":18.5236,"longitude":73.8478,"force":true}' \
  http://localhost:5000/api/volunteer/location
curl -s -b volunteer-cookies.txt -H "Content-Type: application/json" \
  -d '{"isOnline":true}' http://localhost:5000/api/volunteer/availability

# 2) NGO accepts a donation with pickup coordinates (dispatch starts automatically)
curl -s -b ngo-cookies.txt -X POST \
  http://localhost:5000/api/ngo/donations/<DONATION_ID>/accept

# 3) Volunteer lists and accepts the offer
curl -s -b volunteer-cookies.txt http://localhost:5000/api/volunteer/offers
curl -s -b volunteer-cookies.txt -X POST \
  http://localhost:5000/api/volunteer/offers/<OFFER_ID>/accept
```
