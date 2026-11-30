#!/usr/bin/env bash
# Prepares a fresh Ubuntu server for the production stack. Safe to run again.
# Run as the deploy user, with sudo rights, AFTER DNS points at this server:
#
#   CERT_EMAIL=you@example.com ./setup-server.sh
#
# See docs/DEPLOY.md for the whole sequence.
set -euo pipefail

CERT_EMAIL="${CERT_EMAIL:?Set CERT_EMAIL for certificate expiry notices}"
PRIMARY_DOMAIN="${PRIMARY_DOMAIN:-fundednest.in}"
APP_DIR="$HOME/fundednest"
CERT_DIR="$APP_DIR/nginx/certs"

echo "==> Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo usermod -aG docker "$USER"
DOCKER="sudo docker"

echo "==> Swarm"
if [[ "$($DOCKER info --format '{{.Swarm.LocalNodeState}}')" != "active" ]]; then
  $DOCKER swarm init --advertise-addr "$(hostname -I | awk '{print $1}')"
fi

echo "==> Directories"
mkdir -p "$CERT_DIR" "$APP_DIR/nginx/certbot-webroot" "$APP_DIR/backend" "$APP_DIR/scripts"

echo "==> Certificates"
sudo apt-get update -qq
sudo apt-get install -y -qq certbot

issue() {
  local domain="$1"
  sudo test -d "/etc/letsencrypt/live/$domain" && return 0
  sudo certbot certonly --standalone --non-interactive --agree-tos -m "$CERT_EMAIL" -d "$domain" -d "www.$domain"
}

issue "$PRIMARY_DOMAIN"

# nginx reads certificates from these fixed names. Runs on every renewal too.
sudo tee /etc/letsencrypt/renewal-hooks/deploy/fundednest.sh >/dev/null <<HOOK
#!/usr/bin/env bash
set -e
cp -L /etc/letsencrypt/live/$PRIMARY_DOMAIN/fullchain.pem $CERT_DIR/fundednest-fullchain.pem
cp -L /etc/letsencrypt/live/$PRIMARY_DOMAIN/privkey.pem $CERT_DIR/fundednest-privkey.pem
chown -R $USER:$USER $CERT_DIR
chmod 600 $CERT_DIR/*privkey.pem
nginx_id=\$(docker ps -q -f name=fundednest_nginx)
if [[ -n "\$nginx_id" ]]; then docker exec "\$nginx_id" nginx -s reload; fi
HOOK
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/fundednest.sh
sudo /etc/letsencrypt/renewal-hooks/deploy/fundednest.sh

# First issue used certbot's own web server because nginx can't start without
# certificates. From now on port 80 is nginx's, so renewals go through it.
sudo systemctl disable --now certbot.timer 2>/dev/null || true
sudo tee /etc/cron.d/fundednest-certbot >/dev/null <<CRON
17 3 * * * root certbot renew --quiet --webroot -w $APP_DIR/nginx/certbot-webroot
CRON

echo "==> Settings files"
touch "$APP_DIR/.env.production" "$APP_DIR/backend/.env.production"
chmod 600 "$APP_DIR/.env.production" "$APP_DIR/backend/.env.production"

cat <<DONE

Server is ready. Next:
  1. Fill in $APP_DIR/.env.production and $APP_DIR/backend/.env.production
  2. Log out and back in, so docker works without sudo
  3. Update the DEPLOY_HOST, DEPLOY_USER and DEPLOY_SSH_KEY secrets in GitHub
  4. Re-run the deploy
DONE
