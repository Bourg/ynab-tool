# YNAB Tool

A web app that connects to your YNAB account and helps you match your YNAB categories to the real bank accounts (checking and savings) that hold the money. For each account, it then works out a "minimum working balance" and shows whether the account is short or has money left over.

Built with TanStack Start (React 19, Vite), Prisma and PostgreSQL. YNAB now calls budgets "plans", and so does this app.

## Prerequisites

- Node.js 26 (the version is pinned in `.nvmrc`; with nvm, run `nvm use`). `npm install` refuses other major versions.
- Docker and Docker Compose, for the local PostgreSQL database (or any PostgreSQL server you can reach)
- A YNAB account

## 1. Install dependencies

```bash
npm install
```

This also runs `prisma generate` (via `postinstall`), which builds the Prisma client from `prisma/schema.prisma` into `app/generated/prisma` (not committed). Prisma 7 no longer regenerates it during `prisma migrate dev`, so run `npm run db:generate` after changing the schema.

## 2. Start PostgreSQL

```bash
docker compose up -d database
```

This starts PostgreSQL 19 on `localhost:5432` with these settings:

| Setting  | Value                                |
| -------- | ------------------------------------ |
| User     | `postgres`                           |
| Password | `development-only-postgres-password` |
| Database | `postgres`                           |

The data is kept in the `pgdata19` Docker volume. If you ran this project before the upgrade from Postgres 17, see [Moving data from Postgres 17](#moving-data-from-postgres-17).

## 3. Register a YNAB OAuth application

The app signs in to YNAB with OAuth, so it needs its own OAuth client:

1. Sign in to YNAB and open **Account Settings → Developer Settings** (https://app.ynab.com/settings/developer).
2. Under **OAuth Applications**, click **New Application**.
3. Fill in the name, description and website.
4. Under **Redirect URI(s)**, add the address of the app followed by `/ynab/redirect`:

   - For local development: `http://localhost:3000/ynab/redirect`
   - For each place you deploy it: `https://<your-host>/ynab/redirect`

   The app builds this address on the server as `${APP_ORIGIN}/ynab/redirect`, so `APP_ORIGIN` (step 4) must match the address registered here exactly.

5. Save. YNAB then shows the **Client ID** and **Client Secret** for `YNAB_CLIENT_ID` and `YNAB_CLIENT_SECRET`.

A new OAuth application is limited to 25 users until YNAB approves it, which is more than enough for personal use.

## 4. Create `.env`

The quickest way is the setup script:

```bash
npm run setup
```

It generates a random `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY` and `SIGNUP_CODE`, and fills in the defaults for `APP_ORIGIN`, `DATABASE_URL` and the YNAB URIs (press Enter to keep each one). It then asks for your YNAB client ID and secret; the secret isn't shown as you type. If a `.env` already exists, it asks before overwriting and keeps a backup. Any value can be passed as a flag instead, for example in CI (`npm run setup -- --help` lists them):

```bash
npm run setup -- --client-id <id> --client-secret <secret> --force
```

To write the file by hand instead, create a `.env` file in the project root. Git ignores it. The server loads it with `dotenv` and checks it with zod when it starts (`app/server/config.ts`), and refuses to start if any variable is missing. The Prisma CLI reads `DATABASE_URL` from this same file, through `prisma.config.ts`.

```dotenv
# Public origin of the app, exactly as you open it in the browser
APP_ORIGIN="http://localhost:3000"

# PostgreSQL connection string used by Prisma
DATABASE_URL="postgresql://postgres:development-only-postgres-password@localhost:5432/postgres"

# Encrypts the session cookie. Must be at least 32 characters.
SESSION_SECRET="<random string>"

# Encrypts YNAB tokens stored in the database. Must be at least 32 characters.
TOKEN_ENCRYPTION_KEY="<another random string>"

# People must enter this to create an account. Must be at least 6 characters.
SIGNUP_CODE="<random string to share with people you invite>"

# YNAB OAuth endpoints
YNAB_AUTHORIZE_URI="https://app.ynab.com/oauth/authorize"
YNAB_TOKEN_URI="https://app.ynab.com/oauth/token"

# From your YNAB OAuth application (step 3)
YNAB_CLIENT_ID="<client id>"
YNAB_CLIENT_SECRET="<client secret>"
```

| Variable                | Purpose                                                                              | Where to get it                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `APP_ORIGIN`            | Public origin of the app; the server builds the YNAB redirect URI from it            | `http://localhost:3000` locally, otherwise your deployed `https://` origin. Must match YNAB's redirect URI. |
| `DATABASE_URL`          | Prisma's PostgreSQL connection string                                                | Use the value above with the Compose database, or your own server's connection string                       |
| `SESSION_SECRET`        | Encrypts and signs the login session cookie                                          | Generate one, for example `openssl rand -base64 48`. Changing it signs everyone out.                        |
| `TOKEN_ENCRYPTION_KEY`  | Encrypts YNAB access and refresh tokens at rest                                      | Generate one the same way, separate from `SESSION_SECRET`. Changing it disconnects everyone from YNAB.      |
| `SIGNUP_CODE`           | Code people must enter to create an account. If unset, nobody can sign up.           | Generate one, for example `openssl rand -base64 18`. Give it to people you invite; change it any time.      |
| `YNAB_AUTHORIZE_URI`    | YNAB page the browser is sent to so the user can approve access                      | Fixed: `https://app.ynab.com/oauth/authorize` ([YNAB API docs](https://api.ynab.com/#oauth-applications))   |
| `YNAB_TOKEN_URI`        | YNAB endpoint used to swap the authorization code for tokens and refresh them        | Fixed: `https://app.ynab.com/oauth/token`                                                                   |
| `YNAB_CLIENT_ID`        | Identifies your OAuth application                                                    | YNAB Developer Settings (step 3)                                                                            |
| `YNAB_CLIENT_SECRET`    | Secret for your OAuth application. Used only on the server.                          | YNAB Developer Settings (step 3)                                                                            |
| `DATABASE_URL_UNPOOLED` | Optional. Direct connection for migrations when `DATABASE_URL` goes through a pooler | Neon's connection string without `-pooler`. Leave it unset locally.                                         |
| `YNAB_API_URL`          | Optional. Base URL of YNAB's API; defaults to `https://api.ynab.com/v1`              | Leave it unset. The test suite points it at a fake YNAB.                                                    |

## 5. Apply database migrations

```bash
npx prisma migrate deploy   # apply the existing migrations
# or, while changing the schema:
npx prisma migrate dev
```

## 6. Run the app

```bash
npm run dev
```

Open http://localhost:3000, then:

1. Go to `/signup` and create an account, using the `SIGNUP_CODE` from your `.env`. This is the app's own username and password, separate from YNAB.
2. The app sends you to `/ynab/connect`, which forwards you to YNAB to approve access.
3. YNAB sends you back to `/ynab/redirect`. The app saves your tokens and refreshes them automatically when they expire.
4. The home page lists your YNAB plans. Open one to assign each category to an account.

The session cookie is set with `Secure`. Browsers accept that on `http://localhost`, but any other host needs HTTPS or you won't stay logged in.

## Running with Docker Compose

The `app` and `migrate` services read their environment from `.env.docker` in the project root. Create it with the same variables as above, but point `DATABASE_URL` at the Compose service name instead of `localhost`:

```dotenv
DATABASE_URL="postgresql://postgres:development-only-postgres-password@database:5432/postgres"
```

Then:

```bash
docker compose up --build
```

Compose starts Postgres, waits for it to be healthy, runs `prisma migrate deploy` in the one-off `migrate` service, and only then starts the app on port 3000. The app image contains only the bundled server in `.output/`.

## Deploying to Vercel with Neon

`vercel.json` holds the build settings: Vercel builds the app (Nitro detects Vercel by itself), then applies pending migrations, then switches traffic to the new version. Only `main` deploys. Previews of other branches are off because YNAB only redirects to registered addresses.

1. **Neon:** create a project with Postgres 19, in a region near your Vercel functions (`aws-us-east-1` for Vercel's default, `iad1`). Copy two connection strings: the pooled one (host contains `-pooler`) and the direct one.
2. **Vercel:** import the GitHub repository and set the variables below for the **Production** environment only. Without them any other build fails instead of touching the production database.
3. **YNAB:** add `https://<your-host>/ynab/redirect` to the OAuth application's redirect URIs.
4. Deploy, then sign up at `/signup` with your `SIGNUP_CODE`.

| Variable                                 | Value                                                    |
| ---------------------------------------- | -------------------------------------------------------- |
| `APP_ORIGIN`                             | `https://<your-host>`, the address people actually use   |
| `DATABASE_URL`                           | Neon's **pooled** connection string                      |
| `DATABASE_URL_UNPOOLED`                  | Neon's **direct** connection string, used for migrations |
| `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY` | New random values, not the ones from your local `.env`   |
| `SIGNUP_CODE`                            | A new random value to share with people you invite       |
| `YNAB_AUTHORIZE_URI`, `YNAB_TOKEN_URI`   | Same as in `.env`                                        |
| `YNAB_CLIENT_ID`, `YNAB_CLIENT_SECRET`   | From your YNAB OAuth application                         |

Migrations run while the old version is still serving, so they must work with the code already deployed. To rename or drop something, first deploy code that no longer uses it.

## Moving data from Postgres 17

Earlier versions of this project ran Postgres 17 with its data in a volume named `pgdata` (shown as `ynab-tool_pgdata` in `docker volume ls`). Postgres 18 and later store data at a different path and can't read a 17 data folder, so the project now uses a new, empty `pgdata19` volume. The old volume isn't touched or deleted.

Plan, account and category data re-syncs from YNAB, but your app login and category-to-account assignments exist only in this database. To keep them, copy the data across:

```bash
# 1. Dump the old database, using a temporary Postgres 17 container on the old volume
docker run -d --name pg17-export -v ynab-tool_pgdata:/var/lib/postgresql/data \
  -e POSTGRES_PASSWORD=development-only-postgres-password postgres:17
sleep 5
docker exec pg17-export pg_dump -U postgres -d postgres > pg17-backup.sql
docker rm -f pg17-export

# 2. Start Postgres 19 and restore the dump into the empty database
docker compose up -d database
docker compose exec -T database psql -U postgres -d postgres < pg17-backup.sql

# 3. Apply the migrations added since, including the budget → plan rename
npx prisma migrate deploy
```

What the new migrations do to existing data:

- **Logins keep working.** Old password hashes are converted in place and upgraded to Argon2id the first time each user logs in. Existing session cookies stay valid.
- **YNAB stays connected.** Stored tokens are encrypted the next time they're refreshed.
- **Each plan re-syncs in full** from YNAB the first time it's opened, to fill in the new `internal` flag on categories. Assignments are kept.

Once everything works, you can delete the old volume with `docker volume rm ynab-tool_pgdata`. If a Postgres 17 container from this project is still running, stop it first with `docker compose down`.

## Scripts

| Command                    | Description                                                                                          |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `npm run setup`            | Write `.env` interactively                                                                           |
| `npm run dev`              | Start the development server                                                                         |
| `npm run build`            | Build for production (into `.output/`)                                                               |
| `npm run start`            | Run the production build (`node .output/server/index.mjs`)                                           |
| `npm run db:generate`      | Regenerate the Prisma client after schema changes                                                    |
| `npm run check`            | Type-check, lint and check formatting (run before committing)                                        |
| `npm run typecheck`        | Type-check with `tsc`                                                                                |
| `npm run lint`             | Lint with ESLint                                                                                     |
| `npm run lint:fix`         | Fix the lint problems ESLint can fix                                                                 |
| `npm run format`           | Format everything with Prettier and the Prisma schema                                                |
| `npm run format:check`     | Check formatting without changing files                                                              |
| `npm run test:e2e`         | Build, then run the Playwright end-to-end suite                                                      |
| `npm run test:e2e:ui`      | Build, then open the suite in Playwright's UI mode                                                   |
| `npm run test:screenshots` | Build, then save a screenshot of every page at desktop and phone size to `test-results/screenshots/` |
| `npm run test:db:down`     | Stop the test database container                                                                     |

## Testing

The end-to-end suite in `e2e/` uses [Playwright](https://playwright.dev) to drive the production build in Chromium. One-time setup:

1. Docker, usable without sudo: `docker ps` should work. The suite starts its own Postgres container.
2. Chromium and its system libraries: `npx playwright install chromium`, then `sudo npx playwright install-deps chromium`.

Then run `npm run test:e2e`. It doesn't need `.env`, and it never touches your development database or real YNAB:

- **Database:** a separate Postgres (`e2e/compose.yaml`) on port 5433, kept in memory. Each run creates the `ynab_tool_e2e` database, applies every migration to it, and drops it afterwards. The container is left running so the next run starts faster; `npm run test:db:down` stops it.
- **YNAB:** a fake YNAB server (`e2e/fake-ynab/`) on port 3101 handles OAuth, token refresh and the plans API. Each test creates its own fake YNAB user with its own plans.
- **App:** the built server runs on port 3100, with its whole environment set in `e2e/support/env.ts`. Its log goes to `e2e-server.log`.

After a failure, `npx playwright show-report` opens the HTML report, with a trace of each failed test. To run part of the suite without rebuilding: `npx playwright test assignment.spec.ts`.
