#!/bin/bash
# Turns a fresh Ubuntu 26.04 VM into the machine a site is deployed to: Docker, a firewall, swap,
# the user "deploy" with its key, the directory /srv/site and the Traefik proxy that compose.yml
# registers with. Fill in the two values below, then paste the file into the provider's user data
# when the VM is created, or run it on the machine with sudo. A second run changes nothing.
# docs/deploying-a-site.md has the steps around it.
set -euo pipefail

# The public half of a key made for this machine alone. The private half is the secret
# DEPLOY_SSH_PRIVATE_KEY of the site's repository.
deploy_public_key='REPLACE_WITH_THE_DEPLOY_PUBLIC_KEY'
# The address of the Let's Encrypt account, which has to be a real one: without an account no
# certificate is issued.
acme_email='REPLACE_WITH_AN_EMAIL_ADDRESS'

if [[ $deploy_public_key == REPLACE_* || $acme_email == REPLACE_* ]]; then
  echo "The deploy key or the address for Let's Encrypt at the top of $0 is not filled in" >&2
  exit 1
fi

# Docker from Ubuntu's own archive, so the machine's unattended upgrades cover it, also after this
# first run: a second one upgrades nothing, as that could restart Docker under a running site. On a
# fresh machine those upgrades may hold apt's locks for a few minutes, and apt-get update does not
# wait for the lock on the package lists, so it is tried again for ten minutes.
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
apt=(apt-get -y -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confold)
# A run stopped during the install leaves packages unpacked but not configured: apt refuses to go
# on until dpkg has finished them.
packages=(docker.io docker-compose-v2 ufw)
status=$(dpkg-query -W -f '${db:Status-Status} ' "${packages[@]}" 2>/dev/null || true)
if [ "$status" != 'installed installed installed ' ]; then
  [ -z "$(dpkg --audit)" ] || dpkg --configure -a
  for try in {1..60}; do
    "${apt[@]}" update && break
    ((try < 60))
    sleep 10
  done
  "${apt[@]}" upgrade
  "${apt[@]}" install "${packages[@]}"
fi

# A container's output on disk is capped, so logs cannot fill the machine. Docker is restarted
# only when this changes, so a second run leaves a running site alone.
daemon='{
  "log-driver": "json-file",
  "log-opts": { "max-size": "10m", "max-file": "3" }
}'
if [ "$(cat /etc/docker/daemon.json 2>/dev/null)" != "$daemon" ]; then
  echo "$daemon" > /etc/docker/daemon.json
  systemctl restart docker
fi

id deploy >/dev/null 2>&1 ||
  useradd --create-home --shell /bin/bash --groups docker --comment 'Deploys the site' deploy
keys=/home/deploy/.ssh/authorized_keys
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
grep -qxF "$deploy_public_key" "$keys" 2>/dev/null || echo "$deploy_public_key" >> "$keys"
chown deploy:deploy "$keys"
chmod 600 "$keys"

# The swap file gets its name only once it is complete, so a run stopped halfway is finished by
# the next one.
if [ ! -e /swapfile ]; then
  fallocate -l 1G /swapfile.new
  chmod 600 /swapfile.new
  mkswap /swapfile.new
  mv /swapfile.new /swapfile
fi
swapon --show=NAME --noheadings | grep -qx /swapfile || swapon /swapfile
grep -qxF '/swapfile none swap sw 0 0' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab

# Docker publishes 80 and 443 past ufw by itself; the rules below say what is meant and close
# everything else that may ever listen on the machine. SSH comes first, so an open session stays.
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
ufw --force enable

# The proxy: one per machine. A site's stack joins the network "traefik" and is found by its
# labels. Certificates come from Let's Encrypt over port 80, so the site's name must point at
# this machine before the first deployment. Its files are written once and then belong to the
# machine, so changes made there stay.
install -d /srv/proxy
[ -e /srv/proxy/.env ] || echo "ACME_EMAIL=$acme_email" > /srv/proxy/.env
[ -e /srv/proxy/compose.yml ] || cat > /srv/proxy/compose.yml <<'EOF'
name: proxy
services:
  traefik:
    image: traefik:v3.6
    restart: unless-stopped
    ports: ['80:80', '443:443']
    command:
      - --providers.docker=true
      - --providers.docker.exposedbydefault=false
      - --providers.docker.network=traefik
      - --entrypoints.web.address=:80
      - --entrypoints.web.http.redirections.entrypoint.to=websecure
      - --entrypoints.web.http.redirections.entrypoint.scheme=https
      - --entrypoints.websecure.address=:443
      - --certificatesresolvers.letsencrypt.acme.email=${ACME_EMAIL:?}
      - --certificatesresolvers.letsencrypt.acme.storage=/acme/acme.json
      - --certificatesresolvers.letsencrypt.acme.httpchallenge=true
      - --certificatesresolvers.letsencrypt.acme.httpchallenge.entrypoint=web
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock:ro
      - acme:/acme
    networks: [traefik]
networks:
  traefik:
    external: true
volumes:
  acme:
EOF
docker network inspect traefik >/dev/null 2>&1 || docker network create traefik
docker compose -f /srv/proxy/compose.yml up -d

# Where scripts/deploy.sh puts a stack named "site".
install -d -o deploy -g deploy /srv/site
echo 'The machine is set up: sudo docker ps shows the proxy.'
