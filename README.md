# DocBook API (server)

## The problem
Booking a doctor by phone is slow, and two patients can easily be given the same time. DocBook lets patients pick a free slot, pay online and follow the status, while doctors confirm visits and an admin manages the system.

## Roles
| Role | Can do |
| --- | --- |
| Patient | search doctors, book, pay, edit or cancel own bookings, see history |
| Doctor | create, edit and delete own profile, confirm, decline and complete own appointments |
| Admin | view users, change roles, block users, see all payments and stats |

Everyone registers as a patient. The admin turns a user into a doctor, and the doctor then creates a profile.

## Features
- Email/password and Google login with JWT
- Role middleware and ownership checks on the server
- Doctor list with server side search, filter, sort and pagination
- Mock payment gateway (pretend payments), verified on the server
- Status flow: Pending, Paid, Approved, Completed, Cancelled (paid bookings are refunded on cancel)

## Tech stack
Next.js (client), Express 5, MongoDB with Mongoose, JWT, bcrypt, a mock payment gateway, Google Identity Services.

## Live links
- Website: https://pgwebhero-task-client.vercel.app
- API: https://pgwebhero-task-server.vercel.app
- Admin login: _add the live admin email and password here_

## Where is the token stored, and why?
The browser keeps the JWT in `localStorage` and sends it in the `Authorization` header.
- **Why:** the website and API are on different domains, where cookies are often blocked and need extra CSRF protection. This way is simple and survives a page reload.
- **Trade-off:** injected JavaScript could read `localStorage`. React escapes text by default, the token expires after 7 days, and the server checks the user's role and block status on every request.

## One design decision
**Double booking is stopped by the database, not only by code.** The route first checks whether the slot is free, to give a friendly message. Two requests arriving at the same moment could both pass that check, so `Appointment` also has a unique index on doctor + date + time for active bookings. MongoDB rejects the second one. Cancelling sets `holdsSlot` to false, which frees the slot.

## Known limits
- An unpaid booking keeps its slot until the patient or doctor cancels it.
- If a patient pays and closes the tab before returning, clicking "Pay now" again finds the payment and marks it paid. A real gateway would send a webhook to do this automatically.

## Folders
| Path | What is inside |
| --- | --- |
| `server.js` | starts the app |
| `models/` | User, Doctor, Appointment |
| `routes/` | one file per group: auth, doctors, appointments, payments, admin |
| `middleware/auth.js` | token and role checks |
| `helpers/` | validation, payment steps and the mock gateway |
| `seed.js` | creates the admin and sample doctors |

## Run it
1. `npm install`
2. Copy `.env.example` to `.env` and fill it in.
3. `npm run seed` (only adds missing sample data, never deletes)
4. `npm run dev`

Sample logins made by the seed: `patient@example.com` / `patient123`, `doctor1@example.com` / `doctor123`. The admin uses `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`.

## Payments
Stripe is not available here, so `helpers/mockGateway.js` plays the gateway. No real money moves and card details are never saved. The server still checks with the gateway before marking a booking as paid.

- `4242 4242 4242 4242` succeeds
- `4000 0000 0000 0002` is declined
- Use any future date like `12/30` and any 3 digit CVC

## Deploy (Vercel or Render)
On Vercel, import the repository; it detects Express from `server.js`. On Render, use build command `npm install` and start command `npm start`. On both, add every variable from `.env.example` except `PORT`, and set `CLIENT_URL` to the live website address. In MongoDB Atlas, allow the host to connect under Network Access.
