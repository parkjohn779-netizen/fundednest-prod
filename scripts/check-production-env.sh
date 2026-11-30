#!/usr/bin/env bash
# Stops a deploy before it starts if production settings are missing or still
# placeholders. Expects the env files to be sourced already. Prints names only,
# never values.
set -uo pipefail

problems=0
fail() { echo "  - $1"; problems=$((problems + 1)); }

required=(
  API_BASE_URL CLIENT_URL ADMIN_URL MONGO_URI REDIS_PASSWORD
  JWT_ACCESS_SECRET JWT_REFRESH_SECRET COOKIE_SECRET
  RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET RAZORPAY_WEBHOOK_SECRET
  MARKET_DATA_PROVIDER SEED_ADMIN_EMAIL SEED_ADMIN_PASSWORD SMTP_HOST
)

for name in "${required[@]}"; do
  value="${!name:-}"
  if [[ -z "$value" ]]; then
    fail "$name is not set"
  elif [[ "${value,,}" =~ change_me|changeme|xxxx|your_|example\.com ]]; then
    fail "$name still holds a placeholder"
  fi
done

[[ "${MARKET_DATA_PROVIDER:-}" == "mock" ]] && fail "MARKET_DATA_PROVIDER must not be mock"
[[ ${#JWT_ACCESS_SECRET} -lt 32 ]] 2>/dev/null && fail "JWT_ACCESS_SECRET must be at least 32 characters"
[[ ${#JWT_REFRESH_SECRET} -lt 32 ]] 2>/dev/null && fail "JWT_REFRESH_SECRET must be at least 32 characters"
[[ "${JWT_ACCESS_SECRET:-a}" == "${JWT_REFRESH_SECRET:-b}" ]] && fail "JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must differ"

if [[ -n "${STRIPE_SECRET_KEY:-}" && -z "${STRIPE_WEBHOOK_SECRET:-}" ]]; then
  echo "  note: STRIPE_WEBHOOK_SECRET is empty, so Stripe webhooks will be refused"
fi
[[ -z "${SENTRY_DSN:-}" ]] && echo "  note: SENTRY_DSN is empty, so errors won't reach Sentry"
[[ -z "${ALERT_WEBHOOK_URL:-}" ]] && echo "  note: ALERT_WEBHOOK_URL is empty, so critical alerts only reach the dashboard"

if (( problems > 0 )); then
  echo "Production settings have $problems problem(s). Fix them and deploy again."
  exit 1
fi
echo "Production settings look complete."
