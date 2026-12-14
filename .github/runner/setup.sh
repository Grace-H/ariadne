#!/usr/bin/env bash
# Sets up a fresh Ubuntu 24.04 server as Ariadne's self-hosted CI runner:
# two runners (label `ariadne-ci`), each as its own user without sudo, wiped
# after every job, with security updates installed by themselves.
# See .github/runner/README.md for when and how to run it.
#
# Run as root on the server:
#   curl -fsSL https://raw.githubusercontent.com/thomasmuys/ariadne/main/.github/runner/setup.sh -o setup.sh
#   bash setup.sh
# It asks for a runner registration token (Settings › Actions › Runners ›
# New self-hosted runner, the value after `--token`), which is valid for one
# hour and only registers runners. Running it again re-registers the runners;
# do that while they are idle, since it restarts them.
set -euo pipefail

REPO_URL=https://github.com/thomasmuys/ariadne
LABEL=ariadne-ci
RUNNERS=2
HOOKS=/opt/ariadne-ci

if [[ $EUID -ne 0 ]]; then
  echo 'Run this as root.' >&2
  exit 1
fi

read -rsp 'Runner registration token: ' TOKEN
echo
[[ -n $TOKEN ]] || { echo 'No token given.' >&2; exit 1; }

echo '== Packages and automatic security updates'
export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get upgrade -yq
apt-get install -yq curl git jq xz-utils zip unzip rsync build-essential python3 unattended-upgrades ufw
cat > /etc/apt/apt.conf.d/52ariadne-ci <<'CONF'
Unattended-Upgrade::Automatic-Reboot "true";
Unattended-Upgrade::Automatic-Reboot-Time "03:00";
CONF
systemctl enable --now unattended-upgrades
timedatectl set-timezone Europe/Brussels

echo '== Firewall: SSH in, nothing else'
ufw default deny incoming
ufw default allow outgoing
ufw allow OpenSSH
ufw --force enable

echo '== Runner download'
RELEASE=$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest)
VERSION=$(jq -r .tag_name <<<"$RELEASE" | sed 's/^v//')
SHA=$(jq -r .body <<<"$RELEASE" | sed -n 's/.*<!-- BEGIN SHA linux-x64 -->\([0-9a-f]\{64\}\)<!-- END SHA linux-x64 -->.*/\1/p')
[[ -n $SHA ]] || { echo "No checksum in the runner's release notes for $VERSION." >&2; exit 1; }
TARBALL=/tmp/actions-runner-$VERSION.tar.gz
curl -fsSL -o "$TARBALL" "https://github.com/actions/runner/releases/download/v$VERSION/actions-runner-linux-x64-$VERSION.tar.gz"
echo "$SHA  $TARBALL" | sha256sum -c -

echo '== Clean-up before and after each job'
mkdir -p "$HOOKS"
cat > "$HOOKS/job-clean.sh" <<'HOOK'
#!/usr/bin/env bash
# Leaves nothing from one job for the next: any process the job left running,
# the checkout, the runner's temp folder, /tmp (private to this runner's
# service) and the home folder, except the runner itself, the Node versions
# and the pnpm store, which are caches. Runs when a job starts as well as when
# it ends, so a job whose end was cut short (a crash, a reboot) is still
# cleaned before the next one.
set -u
ME=$(id -un)
# The runner's own processes are this hook's ancestors: keep those, stop the rest.
keep=" $$ "
pid=$$
while [[ $pid -gt 1 ]]; do
  pid=$(awk '{print $4}' "/proc/$pid/stat" 2>/dev/null || echo 1)
  keep+="$pid "
done
for p in $(pgrep -u "$ME"); do
  [[ $keep == *" $p "* ]] || kill -KILL "$p" 2>/dev/null
done
[[ -n ${GITHUB_WORKSPACE:-} ]] && rm -rf "$GITHUB_WORKSPACE"/{*,.[!.]*,..?*} 2>/dev/null
[[ -n ${RUNNER_TEMP:-} ]] && rm -rf "$RUNNER_TEMP"/{*,.[!.]*,..?*} 2>/dev/null
find /tmp /var/tmp -mindepth 1 -user "$ME" -delete 2>/dev/null
find "$HOME" -mindepth 1 -maxdepth 1 ! -name runner ! -name .local -exec rm -rf {} + 2>/dev/null
find "$HOME/.local" -mindepth 1 -maxdepth 1 ! -name share -exec rm -rf {} + 2>/dev/null
find "$HOME/.local/share" -mindepth 1 -maxdepth 1 ! -name pnpm -exec rm -rf {} + 2>/dev/null
exit 0
HOOK
chmod 755 "$HOOKS/job-clean.sh"

for i in $(seq 1 "$RUNNERS"); do
  USER_NAME=ci-runner-$i
  HOME_DIR=/home/$USER_NAME
  DIR=$HOME_DIR/runner
  echo "== Runner $i ($USER_NAME)"
  id "$USER_NAME" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$USER_NAME"
  chmod 700 "$HOME_DIR"
  if [[ -f $DIR/.runner ]]; then
    # --replace below takes over the runner's old registration by its name.
    (cd "$DIR" && ./svc.sh stop && ./svc.sh uninstall) || true
  fi
  rm -rf "$DIR"
  sudo -u "$USER_NAME" mkdir -p "$DIR"
  sudo -u "$USER_NAME" tar -xzf "$TARBALL" -C "$DIR"
  "$DIR/bin/installdependencies.sh" >/dev/null
  # The token goes through the environment, so it never shows in `ps`.
  sudo -u "$USER_NAME" RUNNER_TOKEN="$TOKEN" bash -c "cd '$DIR' && ./config.sh --unattended --replace \
    --url '$REPO_URL' --token \"\$RUNNER_TOKEN\" \
    --name 'ariadne-do-$i' --labels '$LABEL' --no-default-labels --work _work"
  printf 'ACTIONS_RUNNER_HOOK_JOB_STARTED=%s\nACTIONS_RUNNER_HOOK_JOB_COMPLETED=%s\n' \
    "$HOOKS/job-clean.sh" "$HOOKS/job-clean.sh" | sudo -u "$USER_NAME" tee -a "$DIR/.env" >/dev/null
  (cd "$DIR" && ./svc.sh install "$USER_NAME" && ./svc.sh start)
  UNIT=$(cat "$DIR/.service")
  mkdir -p "/etc/systemd/system/$UNIT.d"
  cat > "/etc/systemd/system/$UNIT.d/hardening.conf" <<'UNITCONF'
[Service]
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=full
Restart=always
RestartSec=10
UNITCONF
done
systemctl daemon-reload
for i in $(seq 1 "$RUNNERS"); do systemctl restart "$(cat "/home/ci-runner-$i/runner/.service")"; done

echo '== Weekly: clear the caches so they never grow, or keep anything a job planted'
cat > "$HOOKS/weekly-clear.sh" <<'WEEKLY'
#!/usr/bin/env bash
# Clears each idle runner's pnpm store, Node versions and downloaded actions.
# A runner in the middle of a job is left for next week.
for home in /home/ci-runner-*; do
  user=$(basename "$home")
  pgrep -u "$user" -f Runner.Worker >/dev/null && continue
  rm -rf "$home/.local/share/pnpm" "$home/runner/_work/_tool" "$home/runner/_work/_actions"
done
WEEKLY
chmod 755 "$HOOKS/weekly-clear.sh"
echo "30 2 * * 0 root $HOOKS/weekly-clear.sh" > /etc/cron.d/ariadne-ci

rm -f "$TARBALL"
echo "Done: $RUNNERS runners with the $LABEL label. Check Settings › Actions › Runners shows them Idle."
