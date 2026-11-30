# Deploying to a new server

Production is one Ubuntu server running Docker Swarm, with MongoDB on Atlas. CI builds the images and deploys on every push to `main`.

Allow about an hour. DNS changes can add more.

## 1. Create the server

- **Size:** Ubuntu 24.04 with at least 2 vCPUs and 8 GB of memory, the same as the old one.
- **Address:** give it a static IP (an Elastic IP on AWS), so a restart can't change it.
- **Firewall:** allow inbound 80 and 443 from anywhere, and 22 from GitHub Actions and your own IP. GitHub's runners use many addresses, so 22 usually has to stay open to all; key-only login makes that acceptable.

## 2. Allow it into your services

- **Atlas:** add the new IP under Network Access, or the backend can't reach the database.
- **Market data:** add the IP to any provider that restricts by address.

## 3. Point DNS at it

Set `A` records for `fundednest.in` and `www.fundednest.in`. Wait until they resolve, because certificates depend on it:

```bash
dig +short fundednest.in
```

## 4. Prepare the server

Copy `scripts/setup-server.sh` to the server, then run it there:

```bash
CERT_EMAIL=you@yourdomain.com ./setup-server.sh
```

## 5. Fill in the settings

The script creates two empty files, each readable only by you. Use `.env.example` and `backend/.env.example` for the full list.

If you can still reach the old server, copy its two `.env.production` files. If not, rebuild them:

| Setting | Where it comes from |
|---|---|
| `MONGO_URI` | Atlas, under Connect |
| `RAZORPAY_*`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay dashboard. A lost webhook secret can be replaced there |
| `MARKET_DATA_PROVIDER` and its keys | Your provider's dashboard. Use a real provider, not `mock` |
| `SMTP_*` | Your email provider |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET`, `REDIS_PASSWORD` | Generate new ones |
| `FIELD_ENCRYPTION_KEY` | Generate once and back it up. Losing it locks out anyone whose 2FA secret used it |
| `API_BASE_URL`, `CLIENT_URL`, `ADMIN_URL` | `https://fundednest.in`, with `/admin` for `ADMIN_URL` |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Your choice. Required by the stack |

Generate each secret separately:

```bash
openssl rand -base64 32
```

New JWT secrets sign everyone out once. Nothing else is affected: API keys and passwords are stored in the database.

Check the result on the server. It prints only setting names, never values:

```bash
cd ~/fundednest && set -a && source .env.production && source backend/.env.production && set +a && bash scripts/check-production-env.sh
```

The script reaches the server with the first deploy. Until then, copy it there yourself.

## 6. Point GitHub at the server

In the repo under Settings, then Secrets and variables, then Actions, update:

| Secret | Value |
|---|---|
| `DEPLOY_HOST` | The new IP |
| `DEPLOY_USER` | Usually `ubuntu` |
| `DEPLOY_SSH_KEY` | A private key whose public half is in the server's `~/.ssh/authorized_keys` |

Optional: `SENTRY_DSN_FRONTEND`.

## 7. Deploy

Re-run the latest failed run on `main`, or push a commit:

```bash
gh run rerun --failed "$(gh run list --branch main --event push --limit 1 --json databaseId -q '.[0].databaseId')"
```

Confirm it's live:

```bash
curl -s https://fundednest.in/api/ready
```

Expect `"status":"ready"`.

## 8. After the first deploy

1. If you're using the existing Atlas database, your login and data are already there. Only on an empty database, create the admin and plans:

   ```bash
   docker exec "$(docker ps -q -f name=fundednest_backend)" node dist/seed/index.js
   ```

2. Turn on 2FA for your login, and confirm its role is `super_admin`.
3. In Razorpay, point the webhook at `https://fundednest.in/api/payments/webhook/razorpay` and enable refund and dispute events.
4. Do the same for Stripe if you still hold Stripe payments.
5. Tell existing traders that their next payout needs a verified email and a verified identity (Verification in the dashboard). Review submissions under Identity Checks in admin.
6. Confirm Atlas backups are on, and test a restore.
7. Stop the old server once the new one is confirmed. If its disk still exists, keep a snapshot until you're sure nothing else is needed.

## When something goes wrong

| Symptom | Likely cause |
|---|---|
| Deploy says it can't reach the host on port 22 | Server off, firewall, or wrong `DEPLOY_HOST` |
| Deploy stops at "Production settings have N problem(s)" | Fix the settings it names |
| Backend restarts in a loop | `docker service logs fundednest_backend`. Usually Atlas blocking the IP |
| nginx won't start | Certificates missing from `~/fundednest/nginx/certs`. Re-run the setup script |
| Site is up but prices are stale | Market data keys, or a provider blocking the IP |
| A deploy was bad | `docker service rollback fundednest_backend` |
