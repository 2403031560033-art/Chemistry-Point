# CoachingOS — Staging & Production Deployment Guide (`docs/DEPLOYMENT.md`)

This guide covers building, configuring, and deploying **CoachingOS** on a single small Linux server (VPS) using Docker Compose and Caddy (automatic HTTPS), starting in **Staging mode** (`APP_ENV=staging` with a free `sslip.io` test hostname or staging subdomain) and switching cleanly to **Production mode** (`APP_ENV=production` on the real domain).

> [!CAUTION]
> **STRICT STAGING DATA RULE:** **No real student data may be put on the staging server.** Use only synthetic/demo accounts (such as those created by `seed:demo`) during staging verification. Real student names, phone numbers, fee records, and answer sheets may only be entered after wiping staging demo data and switching to `APP_ENV=production`.

---

## 1. What the Client (Chemistry Point) Must Provide Before Go-Live

1. **Domain Name & DNS Access:**
   - A domain or subdomain (for example, `portal.chemistrypoint.in`) pointed to the server's public IPv4 address via DNS `A` record.
   - *(For initial staging before DNS is pointed, you can test immediately with `<SERVER-IP-WITH-DASHES>.sslip.io`, e.g. `203-0-113-5.sslip.io`.)*
2. **Linux Server (VPS):**
   - **Ubuntu 24.04 LTS** (minimum **2 vCPU, 4 GB RAM, 40 GB NVMe SSD** for ~300 students, because YouTube carries all live and recorded video traffic).
   - Inbound firewall ports open: `22/tcp` (SSH), `80/tcp` (HTTP for Let's Encrypt certificate challenge), and `443/tcp` (HTTPS).
   - PostgreSQL (`5432`) and Redis (`6379`) must **never** be exposed to the public internet.
3. **Supabase Project (Private Storage Bucket):**
   - A Supabase project in the Mumbai (`ap-south-1`) region.
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a **private** bucket (`SUPABASE_BUCKET_MATERIALS=materials`; public access OFF).
4. **Off-Server Backup Bucket:**
   - Any S3-compatible bucket (Cloudflare R2, Backblaze B2, or AWS S3) configured with `rclone` to receive the nightly `.sql.gz` PostgreSQL backups.
5. **YouTube Channel (for Teachers):**
   - Configured for **Unlisted** live streaming and recorded lectures, with **"Allow embedding"** turned ON.

---

## 2. Production & Staging Architecture Files

| File | Purpose |
|---|---|
| `backend/Dockerfile` | Multi-stage Node 22 container for the Express API (`dist/server.js`) with `/api/v1/ready` healthcheck and `DISABLE_EMBEDDED_WORKERS=true`. |
| `backend/Dockerfile.worker` | Multi-stage Node 22 container for the standalone BullMQ background worker (`dist/worker.js`). |
| `docker-compose.prod.yml` | Single-server stack: `postgres` (PostgreSQL 18), `redis` (Redis 7 with `--maxmemory-policy noeviction`), `migrate` (`npx prisma migrate deploy`), `backend`, `worker`, and `caddy`, driven by a single `DOMAIN` setting. |
| `deploy/Caddyfile` | Automatic Let's Encrypt HTTPS for `{$DOMAIN}`, reverse proxy for `/api/v1/*` and `/robots.txt`, static SPA hosting for `/srv/frontend`, strict `Content-Security-Policy` headers, and automatic `X-Robots-Tag: noindex, nofollow` when `APP_ENV=staging`. |
| `.env.production.example` | Complete template of required environment variables driven by a single `DOMAIN` and `APP_ENV` (`staging` or `production`). |
| `deploy.sh` | One-command server deploy script (pulls code, builds frontend & images, runs `prisma migrate deploy`, restarts services, runs `bash scripts/smoke-test.sh`, and prints rollback commands). |
| `scripts/smoke-test.sh` | Automated post-deploy `curl` verification (`/api/v1/ready`, `/sign-in`, security headers & CSP, staging `noindex`/`robots.txt`, and `/brand/logo-brown.png`). |
| `scripts/backup-db.sh` & `scripts/restore-db.sh` | Nightly compressed PostgreSQL backup (`14 daily + 8 weekly` retention + `rclone` off-server sync) and restore scripts. |

---

## 3. Server Basics (Step-by-Step for a Non-Expert, in Order)

Follow these 12 steps in exact order on a brand-new server.

### Step 1: Create the Server (Ubuntu 24.04 LTS)
1. In your cloud provider (Hetzner, DigitalOcean, Linode, AWS Lightsail, etc.), create a new Linux VPS:
   - **Image:** **Ubuntu 24.04 LTS (64-bit)**
   - **Size:** At least **2 vCPU / 4 GB RAM / 40 GB SSD**
   - **Region:** Closest to India (e.g., Mumbai, Singapore, or Falkenstein).
2. Note the server's public IPv4 address (for example, `203.0.113.5`).

### Step 2: Set Up SSH Key Login and Disable Password Login
1. On your **local laptop**, generate an Ed25519 SSH key pair if you do not already have one:
   ```bash
   ssh-keygen -t ed25519 -C "coachingos-admin"
   ```
2. Copy your public key (`~/.ssh/id_ed25519.pub`) to the server (if you didn't select it during VPS creation):
   ```bash
   ssh-copy-id root@203.0.113.5
   ```
3. Log into the server as `root` using your SSH key:
   ```bash
   ssh root@203.0.113.5
   ```
4. Once you confirm SSH key login works, disable SSH password authentication so brute-force bots cannot guess passwords:
   ```bash
   sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
   rm -f /etc/ssh/sshd_config.d/*cloudimg-settings.conf
   systemctl reload ssh
   ```

### Step 3: Configure Firewall Allowing Only Ports 22, 80, and 443
Enable Ubuntu's `ufw` firewall so only SSH (`22`), HTTP (`80`), and HTTPS (`443`) are reachable from the outside world (PostgreSQL `5432` and Redis `6379` stay private inside Docker):
```bash
apt-get update && apt-get install -y ufw curl git ca-certificates
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable
ufw status verbose
```

### Step 4: Install Docker, Docker Compose, and Node.js 22
Install the official Docker Engine + Compose plugin and Node.js 22 LTS (used to build the static frontend bundle on the server):
```bash
# Install Docker & Docker Compose plugin
curl -fsSL https://get.docker.com | sh
systemctl enable --now docker

# Install Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs

# Verify versions
docker --version
docker compose version
node --version
npm --version
```

### Step 5: Create a `deploy` User
Create a dedicated non-root `deploy` user in the `docker` group and copy your authorized SSH keys to it:
```bash
adduser --disabled-password --gecos "" deploy
usermod -aG docker,sudo deploy
echo "deploy ALL=(ALL) NOPASSWD:ALL" > /etc/sudoers.d/deploy
chmod 440 /etc/sudoers.d/deploy

mkdir -p /home/deploy/.ssh
cp /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
chown -R deploy:deploy /home/deploy/.ssh
chmod 700 /home/deploy/.ssh
chmod 600 /home/deploy/.ssh/authorized_keys

mkdir -p /opt/coachingos
chown -R deploy:deploy /opt/coachingos
```
Now log out of `root` and reconnect as `deploy`:
```bash
ssh deploy@203.0.113.5
```

### Step 6: Clone the Private GitHub Repository (Read-Only Deploy Key)
1. As the `deploy` user on the server, generate a read-only SSH deploy key for GitHub:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/github_deploy_key -N "" -C "coachingos-server-deploy-key"
   cat ~/.ssh/github_deploy_key.pub
   ```
2. Copy the printed public key, open your private GitHub repository in the browser → **Settings → Deploy keys → Add deploy key**:
   - **Title:** `CoachingOS Server (Read-Only)`
   - **Key:** Paste the output of `cat ~/.ssh/github_deploy_key.pub`
   - **Allow write access:** Leave **UNCHECKED** (read-only).
3. Configure SSH on the server to use this deploy key for GitHub and clone the repository into `/opt/coachingos`:
   ```bash
   cat << 'EOF' >> ~/.ssh/config
   Host github.com
     HostName github.com
     User git
     IdentityFile ~/.ssh/github_deploy_key
     IdentitiesOnly yes
   EOF
   chmod 600 ~/.ssh/config

   git clone git@github.com:<YOUR_GITHUB_ORG_OR_USER>/<YOUR_REPO_NAME>.git /opt/coachingos
   cd /opt/coachingos
   ```

### Step 7: Generate Strong Secrets with Exact Commands
Run these two commands on the server to generate a strong PostgreSQL database password and a 48-byte random JWT signing secret:
```bash
# 1. Generate POSTGRES_PASSWORD (32 random hex bytes = 64 characters)
openssl rand -hex 32

# 2. Generate JWT_ACCESS_SECRET (48 random bytes base64url)
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```
Copy both outputs for the next step.

### Step 8: Fill `.env.production`
Copy the template and lock down file permissions so only `deploy` can read it:
```bash
cd /opt/coachingos
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production
```
Fill in the values in `.env.production`:
- **`APP_ENV`**:
  - Set `APP_ENV=staging` while testing on the staging server (keeps all production security checks, allows `seed:demo` on an empty database, and sends `X-Robots-Tag: noindex, nofollow` plus a disallow-all `/robots.txt`).
  - Set `APP_ENV=production` for live production (refuses `seed:demo` and sends no `noindex`).
- **`DOMAIN`** (the **single** domain setting that drives Docker Compose, Caddy HTTPS, CORS, CSRF origin check, cookies, and the smoke test):
  - For immediate testing before your real domain's DNS is pointed, replace the dots in your server IP (`203.0.113.5`) with dashes and append `.sslip.io`:
    ```dotenv
    DOMAIN=203-0-113-5.sslip.io
    ```
  - Or, if your real domain DNS is already pointed to the server IP:
    ```dotenv
    DOMAIN=portal.chemistrypoint.in
    ```
- **`POSTGRES_PASSWORD`** and **`DATABASE_URL`**: paste the password generated in Step 7 into both `POSTGRES_PASSWORD` and `DATABASE_URL`.
- **`JWT_ACCESS_SECRET`**: paste the 48-byte secret generated in Step 7.
- **`SUPABASE_URL`**, **`SUPABASE_SERVICE_ROLE_KEY`**, and **`SUPABASE_BUCKET_MATERIALS=materials`**: paste from your Supabase project's **Project Settings → API** (with a private bucket named `materials`).
- **`DEMO_PASSWORD`** *(required if running `seed:demo` on a staging server)*: set a strong custom `DEMO_PASSWORD` in `.env.production` for staging. The default `Demo#Pass99` is allowed **only** on a local (`localhost` / `127.0.0.1`) database; a staging server requires a different `DEMO_PASSWORD` and refuses to run `seed:demo` with `Demo#Pass99`.

> [!WARNING]
> Both `APP_ENV=staging` and `APP_ENV=production` enforce **all** production security checks at startup: the backend refuses to start if `JWT_ACCESS_SECRET` or `SUPABASE_SERVICE_ROLE_KEY` is a placeholder/weak secret, if `COOKIE_SECURE` is `false`, or if `DOMAIN` / `CLIENT_ORIGIN` is not HTTPS.

### Step 9: First Start (`bash deploy.sh`)
Run the deployment script (using `bash deploy.sh` as a safe fallback even if executable permissions were stripped) to build the frontend bundle, build the Docker containers, apply Prisma database migrations, start PostgreSQL, Redis, Backend, Worker, and Caddy (which automatically obtains a Let's Encrypt HTTPS certificate for `DOMAIN`), and run the smoke test:
```bash
cd /opt/coachingos
chmod +x deploy.sh scripts/smoke-test.sh scripts/backup-db.sh scripts/restore-db.sh
bash deploy.sh
```

### Step 10: Create the First Admin with the Bootstrap Command (Production Mode)
If you are starting directly in **production mode** (`APP_ENV=production`) and want a clean database with only your real Admin account, run the bootstrap command:
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
  node dist/scripts/admin-bootstrap.js \
  --login "CP-ADMIN-01" \
  --name "Chemistry Point Admin" \
  --password "ChangeMe#FirstLogin99"
```
*(Skip Step 10 if you are running Step 11 `seed:demo` on a staging server first, because `seed:demo` requires an empty database with zero users.)*

### Step 11: Run `seed:demo` for Staging (`APP_ENV=staging` Only)
If the server is in **staging mode** (`APP_ENV=staging`), `DEMO_PASSWORD` is set in `.env.production` to a strong custom password (different from the local-only default `Demo#Pass99`), and the database has **zero users**, you can populate the realistic Chemistry Point sample demo dataset (`DEMO-ADMIN`, `DEMO-MGR-01`, `DEMO-TCH-101`, `DEMO-TCH-102`, `DEMO-STU-1001`, `DEMO-STU-1002`):
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
  npx tsx src/scripts/seed-demo.ts
```
- `seed:demo` **only** runs when `APP_ENV=staging` (or local `development`) and the database has `0` users.
- The demo accounts read their password from `DEMO_PASSWORD` (default `Demo#Pass99` works **only** on a local `localhost`/`127.0.0.1` database; a staging server needs a different `DEMO_PASSWORD`).
- It **refuses** to run if any user already exists (`DEMO_SEED_REFUSED_NON_EMPTY_DB`) or if `APP_ENV=production` (`DEMO_SEED_REFUSED_IN_PRODUCTION`).
- Remember: **never enter real student data on the staging server.**

### Step 12: Run the Smoke Test (`bash scripts/smoke-test.sh`)
Run the automated smoke test script at any time to verify that `/api/v1/ready` returns `200`, `/sign-in` returns `200`, the security headers and `Content-Security-Policy` are present, the staging `noindex` / `/robots.txt` rules match `APP_ENV`, and `/brand/logo-brown.png` returns `200`:
```bash
bash scripts/smoke-test.sh
```

### Troubleshooting: If HTTPS Does Not Start
If `https://${DOMAIN}` fails to connect or shows a TLS/certificate error during Step 9 or Step 12, check these four items in order:
1. **DNS is not pointing to the server IP yet:**
   - Run `dig +short <YOUR_DOMAIN>` (or `curl -4 ifconfig.me` on the server) and confirm the domain's `A` record resolves to the server's exact public IPv4 address. Let's Encrypt cannot issue a certificate until public DNS points to your server.
2. **Ports `80` and `443` are blocked (including the hosting provider's external firewall):**
   - Even when `ufw` on Ubuntu allows `80` and `443`, many cloud providers (AWS Lightsail/EC2 Security Groups, Hetzner Cloud Firewalls, DigitalOcean Cloud Firewalls, Oracle/Azure network rules) have an **external cloud firewall** in their web dashboard. Open inbound TCP `80`, TCP `443`, and UDP `443` in your hosting provider's firewall panel as well as `ufw status`.
3. **Inspect the Caddy container logs for the exact ACME / Let's Encrypt reason:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml logs --tail=100 caddy
   ```
4. **Certificate rate limits on shared test hostnames such as `sslip.io`:**
   - Because `sslip.io` is a shared public domain used by many developers worldwide, Let's Encrypt's per-registered-domain rate limit for `sslip.io` can occasionally be temporarily exhausted (Caddy falls back to ZeroSSL automatically, or logs `too many certificates already issued for: sslip.io`). **The permanent fix is to point a real domain or subdomain you own (e.g. `staging.chemistrypoint.in` or `portal.chemistrypoint.in`) and set `DOMAIN=` to that real domain.**

---

## 4. Domain Switch Checklists

### Checklist A: Moving from the `sslip.io` Hostname to a Real Domain (with Cloudflare DNS)

Because the entire stack is driven by the single `DOMAIN` setting in `.env.production`, moving from `203-0-113-5.sslip.io` to `portal.chemistrypoint.in` requires changing **only** `DOMAIN` (plus DNS):

1. **Create the DNS Record in Cloudflare:**
   - Open your domain in the Cloudflare Dashboard → **DNS → Records → Add record**:
     - **Type:** `A`
     - **Name:** `portal` (for `portal.chemistrypoint.in`)
     - **IPv4 address:** `<YOUR_SERVER_IPV4>` (e.g. `203.0.113.5`)
     - **Proxy status:** Start with **DNS only (grey cloud)** so Caddy can immediately pass the Let's Encrypt HTTP-01 / TLS-ALPN-01 challenge and issue a certificate directly. *(If you later enable the orange cloud Cloudflare proxy, set Cloudflare **SSL/TLS encryption mode** to **Full (strict)** so Cloudflare validates Caddy's origin certificate and never causes a redirect loop.)*
2. **Verify DNS Propagation:**
   ```bash
   dig +short portal.chemistrypoint.in
   ```
   Wait until it prints your server's IPv4 address.
3. **Update Only `DOMAIN` in `.env.production`:**
   Open `/opt/coachingos/.env.production` and change the single `DOMAIN` line:
   ```dotenv
   DOMAIN=portal.chemistrypoint.in
   ```
4. **Recreate `backend`, `worker`, and `caddy`:**
   ```bash
   cd /opt/coachingos
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d backend worker caddy
   ```
   - Caddy automatically provisions a Let's Encrypt certificate for `portal.chemistrypoint.in`.
   - The backend automatically updates its allowed CORS and CSRF origin to `https://portal.chemistrypoint.in`.
   - The refresh token cookie (`cos_rt`) automatically scopes to `portal.chemistrypoint.in`.
5. **Run the Smoke Test against the New Domain:**
   ```bash
   bash scripts/smoke-test.sh
   ```

---

### Checklist B: Wipe Staging and Switch to Production

When staging sign-off is complete and you are ready to wipe all demo data and go live in production on the same server:

> [!IMPORTANT]
> **No real student data may be put on the staging server.** Always complete this wipe checklist before creating real teacher, manager, or student accounts.

1. **Stop the application and worker containers:**
   ```bash
   cd /opt/coachingos
   docker compose --env-file .env.production -f docker-compose.prod.yml stop backend worker caddy
   ```
2. **Drop the staging demo database and recreate a clean database:**
   ```bash
   set -a && source .env.production && set +a
   docker compose --env-file .env.production -f docker-compose.prod.yml exec postgres \
     psql -U "${POSTGRES_USER:-coachingos}" -d postgres -v ON_ERROR_STOP=1 \
     -c "DROP DATABASE IF EXISTS \"${POSTGRES_DB:-coachingos_prod}\" WITH (FORCE);" \
     -c "CREATE DATABASE \"${POSTGRES_DB:-coachingos_prod}\" OWNER \"${POSTGRES_USER:-coachingos}\";"
   ```
   *(Also empty any test files uploaded to your Supabase `materials` bucket during staging.)*
3. **Set `APP_ENV=production` (and your real `DOMAIN`) in `.env.production`:**
   Edit `/opt/coachingos/.env.production`:
   ```dotenv
   APP_ENV=production
   DOMAIN=portal.chemistrypoint.in
   ```
4. **Apply migrations and start all services in production mode:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migrate
   docker compose --env-file .env.production -f docker-compose.prod.yml up -d backend worker caddy
   ```
5. **Bootstrap the real first Admin account:**
   ```bash
   docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
     node dist/scripts/admin-bootstrap.js \
     --login "CP-ADMIN-01" \
     --name "Chemistry Point Admin" \
     --password "ChangeMe#FirstLogin99"
   ```
   Sign in at `https://portal.chemistrypoint.in/sign-in` as `CP-ADMIN-01` and immediately set your personal password.
6. **Confirm `seed:demo` is refused in production and `noindex` is gone:**
   ```bash
   # 1. Confirm seed:demo is refused with DEMO_SEED_REFUSED_IN_PRODUCTION:
   docker compose --env-file .env.production -f docker-compose.prod.yml exec backend \
     npx tsx src/scripts/seed-demo.ts
   # Expected output: Demo seed refused: DEMO_SEED_REFUSED_IN_PRODUCTION

   # 2. Run the smoke test (verifies 200 responses, CSP headers, and no X-Robots-Tag: noindex):
   bash scripts/smoke-test.sh
   ```

---

## 5. Schedule Nightly Off-Server Backups

Add a daily cron job (at 02:30 AM IST) on the server:
```bash
crontab -e
```
Add:
```cron
30 2 * * * cd /opt/coachingos && set -a && . /opt/coachingos/.env.production && set +a && OFFSITE_RCLONE_DEST="r2:chemistrypoint-db-backups" /opt/coachingos/scripts/backup-db.sh >> /var/log/coachingos-backup.log 2>&1
```

---

## 6. Managed PostgreSQL Database Alternative

If you prefer a **Managed PostgreSQL** service (such as Supabase Postgres, Neon, AWS RDS, or DigitalOcean Managed Databases) instead of running the `postgres` container in `docker-compose.prod.yml`:

1. Ensure the managed PostgreSQL database uses TLS (`?sslmode=require`) and allows your server's IP.
2. In `.env.production`, set `DATABASE_URL` to your managed PostgreSQL connection string:
   ```text
   DATABASE_URL=postgresql://USER:PASSWORD@MANAGED_HOST:5432/coachingos_prod?schema=public&sslmode=require
   ```
3. You can still run `./scripts/backup-db.sh` on the server to maintain your own independent 14-daily / 8-weekly `.sql.gz` backups in addition to the cloud provider's snapshots.

---

## 7. Repeatable BullMQ Jobs & Restart Safety

All five repeatable jobs use `queue.upsertJobScheduler(schedulerId, { every }, { name, data })` in `backend/src/jobs.ts`:

| Queue | Deterministic Scheduler ID | Cadence | Idempotency Guarantee on Restart |
|---|---|---|---|
| `assessment-auto-submit` | `assessment-auto-submit-every-1m` | Every 60 s | Redis scheduler upserted in-place by ID; DB update is conditional on `status = 'IN_PROGRESS'`. |
| `subjective-photo-cleanup` | `subjective-photo-cleanup-daily` | Every 24 h | Redis scheduler upserted in-place by ID; queries only `deletedAt IS NULL` (60d after `resultsPublishedAt` or 120d after `endAt` if unpublished). |
| `fee-reminder-queue` | `fee-reminder-daily` | Every 24 h | Redis scheduler upserted in-place by ID; `FeeReminder` enforces `@@unique([instalmentId, triggerDateIst])` and `Notification` enforces `@@unique([studentUserId, dedupeKey])`. |
| `student-notification-sweep` | `student-notification-sweep-every-5m` | Every 5 m | Redis scheduler upserted in-place by ID; `Notification` enforces `@@unique([studentUserId, dedupeKey])` (`UPCOMING_CLASS:<id>`, `LIVE_NOW_CLASS:<id>`, `UPCOMING_TEST:<id>`, `QUIZ_OPENED:<id>`). |
| `student-notification-cleanup` | `student-notification-cleanup-daily` | Every 24 h | Redis scheduler upserted in-place by ID; `deleteMany` on `createdAt < now - 90 days` is idempotent. |

---

## 8. Security Headers Sent by the Frontend Host (`deploy/Caddyfile`)

Caddy sends the following security headers on all frontend responses:
- **`Content-Security-Policy`:**
  ```text
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: {$SUPABASE_URL}; connect-src 'self' {$SUPABASE_URL}; frame-src https://www.youtube-nocookie.com; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
  ```
- **`X-Content-Type-Options`:** `nosniff`
- **`Referrer-Policy`:** `strict-origin-when-cross-origin`
- **`X-Frame-Options`:** `DENY`
- **`Strict-Transport-Security`:** `max-age=31536000; includeSubDomains`
- **`X-Robots-Tag` (Staging only, when `APP_ENV=staging`):** `noindex, nofollow` (plus `/robots.txt` serving `User-agent: *\nDisallow: /`)

---

## 9. Run the Load Test on the Real Server

Before opening the portal to students (and using a separate test database `coachingos_test` so production data is never touched), run the 300-student API load test directly on the real VPS to verify its real CPU, RAM, and disk I/O capacity:

```bash
# 1. Create and migrate the dedicated coachingos_test database on the server
TEST_DATABASE_URL="postgresql://coachingos:${POSTGRES_PASSWORD}@localhost:5432/coachingos_test?schema=public"
psql "postgresql://coachingos:${POSTGRES_PASSWORD}@localhost:5432/postgres" -c "CREATE DATABASE coachingos_test;" || true
DATABASE_URL="$TEST_DATABASE_URL" npx prisma migrate deploy --schema prisma/schema.prisma

# 2. Run the 300-student API load test against coachingos_test
TEST_DATABASE_URL="$TEST_DATABASE_URL" \
TEST_REDIS_URL="redis://localhost:6379/1" \
npx tsx backend/scripts/load-test.ts

# 3. Drop the temporary test database when finished
psql "postgresql://coachingos:${POSTGRES_PASSWORD}@localhost:5432/postgres" -c "DROP DATABASE IF EXISTS coachingos_test;"
```
