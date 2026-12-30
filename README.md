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

## Reservation tests and CI/CD

Run `npm test -- src/functions/create-reservation-http.test.ts` to check the
reservation handler. Two students meet at the allocation step before either
can reserve the last unit. Expect one 201, one 409 and one stored loan.
For simultaneous retries, two requests from the same student with the same
key meet at the insert step. Expect one 201 and one 200, the same booking
and a spare unit still available. A later retry skips allocation entirely.

These tests use in-memory inventory and storage. Testing real ETag conflicts
between services in Azure Test is a separate integration check.

Loan CI/CD runs on pushes, pull requests targeting main and manual dispatch.
It checks types, lint, the full test suite and the build without cloud
credentials. Run `npm run test:ci` to generate `coverage/index.html` and
`coverage/junit.xml`. GitHub Actions keeps the `loan-test-results` artefact
for 14 days. Each successful build also packages the compiled functions,
host configuration and production dependencies in a ZIP.

Only a push to main can publish the verified ZIP to Azure Test. The deploy
job uses the GitHub `test` environment and OIDC. Pull requests and manual
runs only verify the build. After deployment, the workflow retries temporary
startup failures and checks the health and loan routes.

- `GET /api/health` must return 200 with service `campus-loan-service` and status `ok`.
- Both `GET` and an empty `POST` to `/api/loans` without a token must return 401 with a Bearer challenge.

These probes do not create loans or verify authenticated access to Cosmos DB
and Catalogue. Test a real reservation separately with a student account.
A failed probe marks the deployment job as failed without rolling back the ZIP.

## List loans (Task 2B.3.1, used by Web Task 5.3.2)

`GET /api/loans` requires an Auth0 access token. The API ignores query
parameters and role headers. It uses the verified subject and roles.

- Students see their own history, including returned loans. The query
  targets their Cosmos DB partition.
- Staff see all reserved, collected and overdue loans, plus returned or
  cancelled loans updated in the last seven days. The staff view takes
  precedence if the caller has both roles.

A successful request returns an array ordered by reservation time, newest
first. Each item includes `id`, `modelId`, `deviceId`, `status`, `reservedAt`,
`dueDate`, `collectedAt` and `returnedAt`. Times are ISO 8601 UTC strings.
Collection and return times are null until recorded. Empty results return
200 with `[]`. This read does not change overdue reservations or stock.

Missing or invalid tokens return 401. A valid token with neither role
returns 403. Storage or token verification service failures return 503.
The response includes `Cache-Control: no-store` and `x-correlation-id`.

Run `npm run verify` for offline checks. With the local host running,
`curl -i http://localhost:7072/api/loans` should return 401. To check
the authenticated route, use a REST client with a private bearer token.
Compare two student accounts, then check staff access. Do not copy tokens
or personal data into logs or screenshots.

## Staff collection and return (Tasks 2B.3.2 and 2B.3.3)

Use a staff bearer token and the loan ID from GET /api/loans. Neither PATCH
needs a body. The server reads the student partition, model and physical
unit from LoanDB. It sets UTC timestamps and keeps the original due date.

1. Choose a disposable Test reservation. Record its available stock.
2. Send `PATCH /api/loans/{id}/collect`. Expect 200, COLLECTED and
   collectedAt. Stock stays reserved. Repeat and check the same timestamp.
3. Send `PATCH /api/loans/{id}/return`. Expect 200, RETURNED and returnedAt.
   Check the student's history and a single increase in available stock.
   A repeat returns the same timestamps without another stock change.
4. Check 401 without a token and 403 with a student token on both routes.
   Expect 404 for an unknown ID and 409 for a return before collection,
   collection after return or a stale write. Refresh after a conflict.
   An overdue loan with a recorded collection can also be returned.

The return is saved with an ETag before Catalogue releases the unit.
A 503 with “Return recorded, stock update pending” means staff should
refresh GET /api/loans. Staff see `releasePending: true` even after seven
days if confirmation is outstanding. Repeat the return after an outage.
If Catalogue already released the unit but the acknowledgement or final
database update failed, Catalogue can reject a retry. Reconcile ownership
using the loan ID, device ID and correlation ID before clearing the flag.
Never release a new owner's allocation. There is no background retry yet.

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

## Terraform for Azure Test

The shared infrastructure for all three APIs and the web app lives in
`infra/`. You can run the offline tests without access to Azure.

### Prepare the private settings

From the repository root in the Dev Container, run these Bash commands.
They keep any existing Test settings and restrict the file to your user.

```bash
cd infra
umask 077
if [ ! -e envs/test.tfvars ]; then
  cp envs/test.tfvars.example envs/test.tfvars
fi
chmod 600 envs/test.tfvars
git check-ignore -v envs/test.tfvars
```

Edit `envs/test.tfvars` locally. Keep the existing project, student ID,
region and environment when using the shared Test infrastructure. Set
`auth0_domain` to the tenant host and `auth0_audience` to the API identifier.
For Notification, set `auth0_m2m_client_id` and `auth0_m2m_client_secret` from
the Auth0 Machine-to-Machine application authorised for verification email
requests. Set `resend_api_key` to a sending key and `resend_from_email` to a
plain address on its verified domain. Use separate credentials per environment.
These inputs are required for planning. Terraform sets `EMAIL_PROVIDER=resend`
and derives the HTTPS Catalogue URL from the corresponding Function App.
Local settings are independent. Changing cloud configuration can restart the
Notification Function App. Check the planned changes before deploying code.

For an existing environment, retrieve `internal_service_key` from the
team's password manager. For a new environment, generate 32 random bytes
once with `openssl rand -hex 32` in a private terminal. Store the result
securely and paste it into the quoted value in the private file. Reuse
that key for future plans. Terraform passes it to the backend apps as
`INTERNAL_SERVICE_KEY`. A mismatch between Loan and Catalogue prevents
reservations and releases. Local Functions use `local.settings.json`
separately. Never send the key to the browser.

Only share the example file. Keep real settings, state, backups and saved
plans out of Git and submission ZIPs. Terraform can store secrets in state
and saved plans even when it masks them in the terminal.

### Check the existing Test deployment

Run the following from `infra/` in the same terminal. Use an account with
access to the subscription and the private state container in `backend.tf`.
The storage firewall must also allow your network.

```bash
az login --use-device-code
az account set --subscription "Azure for Students"
az account show --query "{subscription:name,id:id}" --output table
```

Check the subscription name and copy its ID into `subscription_id` in
`envs/test.tfvars`. Replace `YOUR_AZURE_SUBSCRIPTION_ID` with the ID only.
The AzureRM provider reads this value from the variable file, so you can
skip exporting `ARM_SUBSCRIPTION_ID`. The backend uses your Azure CLI
session to access the existing state container.

```bash
terraform init
terraform workspace select test
terraform workspace show
terraform state list
```

Stop if the subscription is wrong, the workspace is missing or the expected
resources are absent. The state already lives in Azure Blob Storage.
Do not create a replacement workspace or repeat the migration on a new machine.

```bash
terraform validate
terraform plan -input=false -var-file=envs/test.tfvars
```

The explicit variable file takes precedence over `TF_VAR_*` environment
variables. Review the affected resources and settings before making changes.
For an authorised deployment, use `terraform apply -var-file=envs/test.tfvars`
and check the proposed changes again before confirming. Run the same plan
afterwards to check for unexpected differences.

### Deployment environments and GitHub Actions

| Terraform workspace and file | GitHub environment | Intended deployment |
| --- | --- | --- |
| `test` / `envs/test.tfvars` | `test` | Automatic after checks on main |
| `staging` / `envs/staging.tfvars` | `staging` | Approval before release testing |
| `prod` / `envs/prod.tfvars` | `production` | Approval before live release |

Only Test has been provisioned. The other examples do not create resources
or enable deployments. For a new environment, prepare a private file from
the matching example, use a separate service key and check Auth0, email and
CORS settings. Protect the GitHub environment in each repository before
granting access. Allow only the main branch and require a reviewer for
Staging and Production. Create a workspace only for a new environment.
Select it and plan with the matching file. A mismatch blocks the plan.
Review costs before applying as each workspace manages a separate Azure
resource group, database account, apps and storage.

Terraform manages all four deployment identities per workspace. The original
Catalogue identity, federated credential and role assignment are already in
the shared Test state. Do not repeat the import. Remove any obsolete
`additional_test_deployments` setting from old private files.

Use `terraform output github_client_ids` to select the client ID for each
repository. Set environment secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`
and `AZURE_SUBSCRIPTION_ID`. Set `AZURE_FUNCTIONAPP_NAME` from the service's
function app name output or `AZURE_STORAGE_ACCOUNT_NAME` from
`web_storage_account_name` for Web. Deployment jobs need the matching
GitHub environment and `id-token: write`. Each API identity has Website
Contributor on its own app. Web has Storage Blob Data Contributor on
the `$web` container only. The OIDC subjects include the GitHub owner and
repository IDs. Check these values before using a fork.

Catalogue and Loan default to zero always-ready instances. Notification
also scales to zero. The first request after inactivity may take longer.
Setting `warm_instance_count` above zero reserves HTTP instances for both
APIs and incurs baseline charges. Storage, monitoring and requests can
still incur charges when this setting is zero.

## Loan notifications (2B.4)

New reservations use the student's access token to obtain a verified email
from Auth0 /userinfo. The subject must match. An unavailable profile does
not prevent booking. Loan responses and logs exclude the email and token.
Older loans without a verified address still support handovers. Both events
are skipped for those loans because the current Notification API requires
studentEmail, including for a return with a waiting list.

Only a successful transition sends an event. Collection preserves the
original deadline. Returns require a confirmed Catalogue release and a
successful write of releasePending=false. Repeated staff actions do not
resend events. The HTTP client forwards x-correlation-id and x-service-key.
Use HTTPS except for local loopback. Keep the shared key in private settings.

The service waits for up to three attempts with a two-second timeout per
attempt and 200 ms and 400 ms delays. Transport failures, 408, 429 and 5xx
can be retried. Other HTTP errors stop immediately. Failures are logged
without undoing the handover. There is no durable background retry queue.

### Frontend check with Azure Test stock

Start the local Notification service on 7073 with EMAIL_PROVIDER=fake,
Test Catalogue and NotificationDB settings. Run Loan on 7072 with the same
Test Catalogue, LoanDB, Auth0 and NOTIFICATION_SERVICE_URL=http://localhost:7073/api.
In the web repository run the following in Bash.

```bash
VITE_LOAN_API_URL=http://localhost:7072/api VITE_NOTIFICATION_API_URL=http://localhost:7073/api npm run dev:test
```

Use separate browser sessions for the students and staff. A verified student
reserves the last unit. Another verified student joins that model's waiting
list. Staff collect and return the loan. Check My Loans, restored stock and
Notification logs for both events. Preview mode leaves waiting entries intact.
Bookings and handovers still update Test data. For live email testing, use
only a model whose waiting recipients all agreed to the test.
