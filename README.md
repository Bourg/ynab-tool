# YNAB Tool

A web app that connects to your YNAB account and helps you match your YNAB categories to the real bank accounts (checking and savings) that hold the money. For each account, it then works out a "minimum working balance" and shows whether the account is short or has money left over.

Built with TanStack Start (React 19, Vinxi/Vite), Prisma and PostgreSQL.

## Prerequisites

- Node.js 22.18 or newer (the setup script runs TypeScript directly with Node's built-in type stripping)
- Docker and Docker Compose, for the local PostgreSQL database (or any PostgreSQL server you can reach)
- A YNAB account

## 1. Install dependencies

```bash
npm install
```

This also runs `prisma generate` (via `postinstall`), which builds the Prisma client from `prisma/schema.prisma`.

## 2. Start PostgreSQL

```bash
docker compose up -d database
```

This starts PostgreSQL 17 on `localhost:5432` with these settings:

| Setting  | Value                                |
| -------- | ------------------------------------ |
| User     | `postgres`                           |
| Password | `development-only-postgres-password` |
| Database | `postgres`                           |

The data is kept in the `pgdata` Docker volume.

## 3. Register a YNAB OAuth application

The app signs in to YNAB with OAuth, so it needs its own OAuth client:

1. Sign in to YNAB and open **Account Settings → Developer Settings** (https://app.ynab.com/settings/developer).
2. Under **OAuth Applications**, click **New Application**.
3. Fill in the name, description and website.
4. Under **Redirect URI(s)**, add the address of the app followed by `/ynab/redirect`:

   - For local development: `http://localhost:3000/ynab/redirect`
   - For each place you deploy it: `https://<your-host>/ynab/redirect`

   The app always builds this address as `${window.location.origin}/ynab/redirect`, so it has to match the address you use in the browser exactly.

5. Save. YNAB then shows the **Client ID** and **Client Secret** for `YNAB_CLIENT_ID` and `YNAB_CLIENT_SECRET`.

A new OAuth application is limited to 25 users until YNAB approves it, which is more than enough for personal use.

## 4. Create `.env`

The quickest way is the setup script:

```bash
npm run setup
```

It generates a random `SESSION_SECRET` and fills in the defaults for `DATABASE_URL` and the YNAB URIs (press Enter to keep each one). It then asks for your YNAB client ID and secret; the secret isn't shown as you type. If a `.env` already exists, it asks before overwriting and keeps a backup. Any value can be passed as a flag instead, for example in CI (`npm run setup -- --help` lists them):

```bash
npm run setup -- --client-id <id> --client-secret <secret> --force
```

To write the file by hand instead, create a `.env` file in the project root. Git ignores it. The server loads it with `dotenv` and checks it with zod when it starts (`app/server/config.ts`), and refuses to start if any variable is missing. The Prisma CLI reads `DATABASE_URL` from this same file.

```dotenv
# PostgreSQL connection string used by Prisma
DATABASE_URL="postgresql://postgres:development-only-postgres-password@localhost:5432/postgres"

# Encrypts the session cookie. Must be at least 32 characters.
SESSION_SECRET="<random string>"

# YNAB OAuth endpoints
YNAB_AUTHORIZE_URI="https://app.ynab.com/oauth/authorize"
YNAB_TOKEN_URI="https://app.ynab.com/oauth/token"

# From your YNAB OAuth application (step 3)
YNAB_CLIENT_ID="<client id>"
YNAB_CLIENT_SECRET="<client secret>"
```

| Variable             | Purpose                                                                       | Where to get it                                                                                           |
| -------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`       | Prisma's PostgreSQL connection string                                         | Use the value above with the Compose database, or your own server's connection string                     |
| `SESSION_SECRET`     | Encrypts and signs the login session cookie                                   | Generate one, for example `openssl rand -base64 48`. Changing it signs everyone out.                      |
| `YNAB_AUTHORIZE_URI` | YNAB page the browser is sent to so the user can approve access               | Fixed: `https://app.ynab.com/oauth/authorize` ([YNAB API docs](https://api.ynab.com/#oauth-applications)) |
| `YNAB_TOKEN_URI`     | YNAB endpoint used to swap the authorization code for tokens and refresh them | Fixed: `https://app.ynab.com/oauth/token`                                                                 |
| `YNAB_CLIENT_ID`     | Identifies your OAuth application                                             | YNAB Developer Settings (step 3)                                                                          |
| `YNAB_CLIENT_SECRET` | Secret for your OAuth application. Used only on the server.                   | YNAB Developer Settings (step 3)                                                                          |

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

1. Go to `/signup` and create an account. This is the app's own username and password, separate from YNAB.
2. The app sends you to `/ynab/connect`, which forwards you to YNAB to approve access.
3. YNAB sends you back to `/ynab/redirect`. The app saves your tokens and refreshes them automatically when they expire.
4. The home page lists your budgets. Open one to assign each category to an account.

The session cookie is set with `Secure`. Browsers accept that on `http://localhost`, but any other host needs HTTPS or you won't stay logged in.

## Running with Docker Compose

The `app` service builds the production image and mounts `.env.docker` from the project root as its `.env`. Create `.env.docker` with the same variables as above, but point `DATABASE_URL` at the Compose service name instead of `localhost`:

```dotenv
DATABASE_URL="postgresql://postgres:development-only-postgres-password@database:5432/postgres"
```

Then:

```bash
docker compose up --build
```

The image doesn't run migrations. Apply them from your machine against the exposed port (`npx prisma migrate deploy`, using the `localhost` `DATABASE_URL`) before the first start.

## Scripts

| Command                | Description                                                   |
| ---------------------- | ------------------------------------------------------------- |
| `npm run setup`        | Write `.env` interactively                                    |
| `npm run dev`          | Start the development server                                  |
| `npm run build`        | Build for production (into `.output/`)                        |
| `npm run start`        | Run the production build                                      |
| `npm run check`        | Type-check, lint and check formatting (run before committing) |
| `npm run typecheck`    | Type-check with `tsc`                                         |
| `npm run lint`         | Lint with ESLint                                              |
| `npm run lint:fix`     | Fix the lint problems ESLint can fix                          |
| `npm run format`       | Format everything with Prettier and the Prisma schema         |
| `npm run format:check` | Check formatting without changing files                       |
