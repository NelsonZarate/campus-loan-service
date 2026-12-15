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

The tests simulate Cosmos DB responses. Live database checks are separate.

## Create a reservation

Start Catalogue on port 7071 and Loan on port 7072. Set the same private
`INTERNAL_SERVICE_KEY` in both services. Set `CATALOGUE_SERVICE_URL` to
`http://localhost:7071/api` locally or the HTTPS Function App origin in Azure.
Keep the service key out of the browser.

Send `POST /api/loans` with a student bearer token, content type
`application/json` and a body such as `{"modelId":"eos-r6"}`. Loan takes
the student ID from the token. Name and email are optional and are not
accepted in the request. The return time is 48 hours after reservation.

Use a fresh `Idempotency-Key` for each booking and reuse it for retries.
A successful insert returns 201 with the loan ID, model ID, device ID,
status, reservation time and due date. A replay returns 200. Reusing the
key for a different model or requesting unavailable stock returns 409.
Malformed input returns 400 and a missing or inactive model returns 404.

Loan forwards `x-correlation-id` to Catalogue. After a failed insert it
checks for a saved reservation before releasing the unit. If the check or
release fails, investigate `reservation_recovery_required` using the
correlation ID, loan ID and device ID. A 503 may require reconciliation.
The two services do not share a transaction.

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
check remains public. POST is protected. The list, collection and return
routes still need their guards under task 3.2.3.

Run `npm test -- src/middleware/require-role.test.ts` for offline checks
using temporary RSA keys. These tests do not contact the Auth0 tenant.
