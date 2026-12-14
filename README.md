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
