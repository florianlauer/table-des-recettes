#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
read -r type key _ < "$1"
[[ $type == ssh-ed25519 && $key =~ ^[A-Za-z0-9+/]{68}$ ]]
account=recettes-preview
home=/var/lib/recettes-preview-ssh
if ! id "$account" >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir "$home" --shell /bin/sh "$account"
fi
[[ $(getent passwd "$account" | cut -d: -f6) == "$home" ]]
install -d -o root -g root -m 755 "$home" "$home/.ssh" /etc/recettes-preview
install -d -o root -g root -m 700 /var/lib/recettes-previews
install -o root -g root -m 755 manage.py /usr/local/sbin/recettes-preview
install -o root -g root -m 644 compose.yaml nginx.conf /etc/recettes-preview/
install -o root -g root -m 644 recettes-preview-gc.{timer,service} /etc/systemd/system/
export INSTANCE=pr-1-000000000000
backend=$(docker compose -f /etc/recettes-preview/compose.yaml config --images backend)
# Convex installs external Node modules during deployment on a network with no egress.
install -d -m 755 /etc/recettes-preview/npm
printf 'offline=true\naudit=false\n' > /etc/recettes-preview/npmrc
docker run --rm --entrypoint npm -w /tmp -v /etc/recettes-preview/npm:/root/.npm \
  "$backend" install --ignore-scripts --no-audit --no-fund sharp@0.35.3
cat > /etc/sudoers.d/.recettes-preview <<'SUDO'
Defaults:recettes-preview env_keep += "SSH_ORIGINAL_COMMAND"
recettes-preview ALL=(root) NOPASSWD: /usr/local/sbin/recettes-preview ""
SUDO
chmod 440 /etc/sudoers.d/.recettes-preview
visudo -cf /etc/sudoers.d/.recettes-preview
mv /etc/sudoers.d/{.recettes-preview,recettes-preview}
printf 'restrict,command="/usr/bin/sudo -n /usr/local/sbin/recettes-preview" %s %s\n' "$type" "$key" > "$home/.ssh/authorized_keys"
chmod 644 "$home/.ssh/authorized_keys"
systemctl daemon-reload
systemctl enable --now recettes-preview-gc.timer
systemctl start recettes-preview-gc.service
