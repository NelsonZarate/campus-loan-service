# Campus Loan Service

Azure Functions v4 on Node.js 22. This service owns reservations in
`LoanDB/LoanReservations`. The partition key is `/studentId`.

## Run locally

Use Node.js 22 and run `npm ci`. If you do not already have
`local.settings.json`, copy `local.settings.example.json` to that name.
Keep local settings out of Git. Start Azurite if using development storage.

Run `npm run verify` for type checking, ESLint, offline tests and compilation.
Run `npm start` and check `curl -i http://localhost:7072/api/health`.
This checks that the Functions host responds. It does not check Cosmos DB.

## Reservation storage

Set `COSMOS_ENDPOINT`, `COSMOS_KEY` and `COSMOS_DATABASE_NAME=LoanDB`
before using storage. Older local settings can use `COSMOS_DATABASE_ID`
when the database name is absent. Terraform provisions the container.

The domain defines the repository interface. The application receives it
through LoanServices. The Cosmos adapter reads by student and reservation ID,
inserts without overwriting existing records and uses If-Match for updates.
Keep the returned ETag for the next update. A conflict requires a fresh read
before deciding whether to retry.

The tests simulate Cosmos DB responses. The reservation HTTP endpoint and
live database checks are separate tasks.

## Auth0 access control

Set `AUTH0_DOMAIN` to the tenant host without a scheme and `AUTH0_AUDIENCE`
to the exact API identifier. If provided, `AUTH0_ISSUER` must match
`https://<AUTH0_DOMAIN>/`. The verifier checks RS256 signatures against the
tenant's public keys and requires a valid expiry time and subject.

Set `AUTH0_ROLES_CLAIM` (Terraform variable `auth0_roles_claim`) to the exact
claim name used by the Post-Login Action in the **access token**. When blank,
the verifier appends `/roles` to the audience after removing trailing slashes.
The claim must contain an array of strings, for example `["student"]`.

Wrap each protected Azure Functions handler with `requireRole('student')`,
`requireRole('staff')` or `requireRole('student', 'staff')`. The last form
accepts either role. Use the third handler argument, `user.subject`, as the
student ID for a reservation. Student queries must still filter by this ID.

Missing or invalid credentials return 401. A valid token without an allowed
role returns 403. Authentication service failures return 503. The health
check remains public. The loan routes will be wired separately in task 3.2.3.

Run `npm test -- src/middleware/require-role.test.ts` for offline checks
using temporary RSA keys. These tests do not contact the Auth0 tenant.
