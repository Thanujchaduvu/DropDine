# <img src="public/logo.svg" width="36" alt="DropDine logo"> DropDine

A local Bengaluru food delivery application. Browse without signing in, select a neighborhood, then sign in to order from one restaurant at a time. Prices are whole Indian rupees. Delivery is free and payment is cash on delivery.

## Start locally

Install Node 24.12+ and Docker Desktop with Linux containers. Use the repository root.

```sh
npm ci
docker compose up -d
docker compose wait seed
npm run build
npm start
```

Open [DropDine](http://127.0.0.1:3000). The one-shot seed container exits with code 0. It needs registry access to install production dependencies. Check `docker compose logs seed` on failure. To reapply the schema, indexes and missing sample records from the host, use `npm run seed`. Existing sample records are preserved. Stop the server with Ctrl+C and services with `docker compose down`. Named volumes retain data.

## Dashboards

Sign in once. DropDine selects the dashboard using the role assigned to your account. To switch accounts in the same tab, open the account button and sign out first.

- Customers browse the restaurant feed, open saved restaurants and track current orders.
- Restaurant owners see a three-column kitchen board. The menu manager below it edits one selected restaurant at a time.
- Delivery partners can go online, follow their current pickup and drop-off, and browse trip history.
- Administrators have Overview, Applications, Restaurants, Users and Audit log tabs.

The active and history views filter orders before cursor pagination. The kitchen board shows counts for the loaded orders. Load older orders to extend the board.

## Demo accounts

Local testing only. All use **DropDine!42**. Open separate fresh tabs so each has its own session storage.

| Role | Email | Workflow |
|---|---|---|
| Customer | customer@dropdine.test | Choose Meghana Foods, add a dish, enter a street address and place the order. Open Orders for live updates, receipt and review. |
| Restaurant owner | owner@dropdine.test | Accept the order, start cooking and mark ready. Use Find driver to retry matching. |
| Delivery partner | driver@dropdine.test | Allow geolocation and go online before the kitchen marks ready. Accept the job, pick up and confirm payment at delivery. |
| Administrator | admin@dropdine.test | Manage accounts, approve new restaurants, suspend stores, inspect order totals and audit actions. |

Extra test accounts use other, owner2 (Oven Story Pizza) and driver2 at the same domain. Self-service customer signups always start as customers. The app supports one current role per user. Drivers must be within 12 km of the restaurant. Outside Bengaluru, use the browser’s developer location override with latitude 12.935 and longitude 77.624 for a local simulation. GPS pings occur every 20 seconds while online. Customers see coordinates in their receipt. There is no routing or navigation service.

## Try real-time order tracking

1. Open [DropDine](http://127.0.0.1:3000) in two fresh tabs. Sign in as the customer in one and the restaurant owner in the other using the demo accounts above.
2. Order from Meghana Foods and keep the customer's **Orders** panel open. Check for **Live updates connected**.
3. In the restaurant dashboard, open **Active orders**, click **Accept**, then **Start cooking**. The customer's progress bar advances to **Kitchen** and the status changes without a page reload.
4. In a third tab, sign in as the driver and go online near the restaurant. Mark the meal ready in the restaurant tab. If needed, select **Find driver**. Accept the job, mark it picked up, then confirm delivery after collecting cash.

If the connection drops, the panel warns that updates may be delayed. After reconnecting, the app fetches the latest order status. The Chrome suite checks that accepting an order in the restaurant dashboard updates the mobile customer view.

## Partner onboarding

1. Open Sign in and choose Restaurant or Delivery partner. Submit the contact and business or vehicle details. Use a separate work email from any existing account. Use fictional details on this development installation.
2. As admin, open Applications. Check the details independently, confirm verification and select Approve and email, or reject the request. The app records the decision. It does not check government registers.
3. Open [Mailpit](http://127.0.0.1:18025) locally to inspect the invitation. The local inbox captures all outgoing mail and is accessible to anyone on the same machine. Do not expose it publicly. Run docker compose up -d mail for this service before tests.
4. The invitation contains the login email and a single-use password setup link valid for 24 hours. Resending or rejecting cancels the previous link. An account is created only after successful activation. Sign in with the work email and chosen password. Restaurant owners can then create a restaurant for separate listing approval.

For real delivery set APP_URL to the public HTTPS origin, SMTP_HOST to your provider, SMTP_PORT to 465 (TLS) or 587 (STARTTLS), SMTP_FROM to a verified sender, and SMTP_USER and SMTP_PASS to the provider credentials in the server environment. Restart the server. Do not commit secrets. If sending fails, correct the settings and resend from Applications. Before collecting real identity details, restrict access to the database, remove demo access, and set a retention and deletion policy for applications.

## Architecture

The Express TypeScript monolith serves the React build and WebSockets on the same origin. The seven domain modules live in [server](server). PostgreSQL owns identities, authorization, order lines, payment records and audit logs. Checkout inserts the order, name and price snapshots, and payment atomically in one SQL statement. MongoDB owns catalog documents, categories, nested options and reviews. The web editor exposes basic dish details and availability. Redis owns cart hashes, versioned response caches, geo presence, rate windows, token revocations and Pub/Sub. WebSockets authenticate with an access token and route by role and identity. Clients fetch state on connection and status events, without scheduled database reads. See [COMPLEXITY.md](COMPLEXITY.md).

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run test:ui
```

Build before UI tests. The tests use local PostgreSQL schema dropdine_test, MongoDB database dropdine_test, Redis DB 14 and a separate channel prefix. Run sequentially. UI tests require Chrome and write ignored screenshots. The integration suite uses real services, including a WebSocket subscriber.

## Deployment boundaries

This Compose setup is for development. Never expose seeded credentials or the local database ports publicly. Configure PG_URL, MONGO_URL, REDIS_URL, PORT and a persistent random JWT_SECRET (32+ characters required in production). Without a configured secret, restarting the process invalidates local sessions. Access tokens last 15 minutes and refresh tokens rotate with a seven-day lifetime. Logout revokes the refresh token. Role changes increment the user version and invalidate sessions.

Before public deployment, provision separate authenticated services, TLS and an appropriate trusted proxy configuration, replace browser token storage with a hardened session strategy, and add backup, monitoring and recovery procedures. PostgreSQL commits independently of Redis cleanup, MongoDB edits and event publication. Add durable checkout idempotency, an outbox and reconciliation before accepting real orders. Pub/Sub is transient. Driver disappearance after assignment requires operational intervention. Admin reporting loads all users and stores. Test under expected load before scaling.

Food photography in public/0.jpg through 11.jpg comes from images.unsplash.com. The biryani banner is AI-generated. The badge is an original SVG.

## Google and phone sign-in

1. Create a project at [Firebase Console](https://console.firebase.google.com/) and register a Web app. In Authentication, enable Google with a support email and enable Phone. Configure authorized domains, allowed SMS regions and any required SMS billing.
2. Copy .env.example to .env and fill in the four public web app settings from Project settings → Your apps. Never paste service account keys into these fields. The server loads .env on npm start. No client rebuild is needed for config changes.
3. For an existing installation run npm ci, npm run seed (applies the users schema changes), npm run build and npm start. Use an authorized HTTPS domain with a reverse proxy to the server for phone login. Firebase excludes localhost for hosted phone auth. Configure fictional test numbers in Firebase before testing real SMS.
4. Select Continue with Google, or enter a phone number including its country code and verify the SMS code. Missing configuration leaves email login available.

The browser uses in-memory Firebase authentication and signs out of Firebase after exchanging a fresh ID token for a DropDine session. The server validates the token for the configured project. First login creates a customer. Matching an existing email or phone never automatically links accounts or grants staff access. Existing password users should use their original method. The automated suite mocks provider verification and checks the missing-config UI. It does not send SMS messages.

See [Google login](https://firebase.google.com/docs/auth/web/google-signin), [phone login and test numbers](https://firebase.google.com/docs/auth/web/phone-auth), and [ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens).
