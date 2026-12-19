#!/usr/bin/env bash
# Run as root from a reviewed Folkstead checkout on the shared VPS.
set -euo pipefail
umask 022

die() {
  printf 'install.sh: %s\n' "$*" >&2
  exit 1
}

ensure_shared_swap() {
  local active entry current temp
  local swap=/swapfile fstab=/etc/fstab config=/etc/sysctl.d/90-shared-server-swap.conf
  active=$(swapon --show=NAME,TYPE --noheadings --raw)
  [[ -z $active || $active == "$swap file" ]] || die "expected only $swap as active swap"
  [[ ! -L $swap && ! -L $fstab && ! -L $config && -f $fstab ]] ||
    die "inspect $swap, $fstab and $config before configuring swap"
  entry=$(awk -v path="$swap" '
    /^[[:space:]]*#/ { next }
    $1 == path || $3 == "swap" {
      if ($1 != path || $3 != "swap" || ++count > 1 || $4 ~ /(^|,)noauto(,|$)/) exit 1
      print "present"
    }
  ' "$fstab") || die "inspect the existing swap entries in $fstab"
  current=$(sysctl -n vm.swappiness)
  if [[ -e $config ]]; then
    if [[ ! -f $config ]] || ! grep -Eq '^[[:space:]]*vm\.swappiness[[:space:]]*=[[:space:]]*10[[:space:]]*$' "$config"; then
      die "inspect the existing shared swap settings in $config"
    fi
  fi

  if [[ $active ]]; then
    [[ -f $swap && $(stat -c %u:%a "$swap") == 0:600 && $(stat -c %s "$swap") -ge 2147483648 ]] ||
      die "expected a root-owned $swap of at least 2 GiB with mode 0600"
    [[ $current == 10 || -f $config ]] || die "existing active swap expects vm.swappiness=10"
  else
    [[ ! -e $swap && ! $entry ]] || die "inactive swap setup; inspect $swap and $fstab before retrying"
    temp=$(mktemp "$swap.XXXXXX")
    if ! fallocate -l 2147483648 "$temp" || ! mkswap "$temp" >/dev/null || ! ln -T "$temp" "$swap"; then
      rm -f -- "$temp"
      die "cannot create the shared 2 GiB swap file"
    fi
    rm -- "$temp"
  fi

  if [[ ! -e $config ]]; then
    (set -o noclobber; printf 'vm.swappiness=10\n' >"$config")
  fi
  if [[ $current != 10 ]]; then sysctl -p "$config"; fi
  if [[ ! $active ]]; then
    swapon "$swap" || die "cannot activate $swap; inspect the file before retrying"
  fi
  if [[ ! $entry ]]; then printf '\n%s none swap sw 0 0\n' "$swap" >>"$fstab"; fi
}

ensure_user() {
  local name=$1 home=$2 shell=$3 account
  if ! account=$(getent passwd "$name"); then
    useradd --system --user-group --no-create-home --home-dir "$home" --shell "$shell" "$name"
    return
  fi
  [[ $(id -gn "$name") == "$name" && $account == *":$home:$shell" ]] ||
    die "existing account $name has unexpected settings"
}

ensure_dir() {
  local path=$1 owner=$2 group=$3 mode=$4
  [[ ! -L $path ]] || die "refusing to follow $path"
  install -d -o "$owner" -g "$group" -m "$mode" "$path"
}

check_node() {
  local directory=$1 version=$2 path
  for path in "$directory" "$directory/bin" "$directory/bin/node"; do
    [[ ! -L $path && $(stat -c %u:%g:%a -- "$path") == 0:0:755 ]] ||
      die "unexpected ownership or mode for $path"
  done
  [[ -f $directory/bin/node && $("$directory/bin/node" --version) == "$version" ]] ||
    die "expected Node.js $version at $directory/bin/node"
}

ensure_node() (
  local manifest=$1 digest archive extra version release destination scratch
  local runtimes=/opt/folkstead/node
  [[ $(uname -m) == x86_64 ]] || die 'the pinned Node.js build requires x86-64'
  read -r digest archive extra <"$manifest"
  [[ ! $extra && $digest =~ ^[0-9a-f]{64}$ && $archive =~ ^node-(v24\.[0-9]+\.[0-9]+)-linux-x64\.tar\.xz$ ]] ||
    die "invalid Node.js pin in $manifest"
  version=${BASH_REMATCH[1]}
  release=${archive%.tar.xz}
  destination=$runtimes/$release

  ensure_dir /opt/folkstead root root 0755
  ensure_dir "$runtimes" root root 0755
  if [[ -e $destination || -L $destination ]]; then
    check_node "$destination" "$version"
    printf 'Node.js %s is already installed\n' "$version"
    return
  fi

  scratch=$(mktemp -d "$runtimes/.node-install.XXXXXXXX")
  trap 'rm -rf -- "$scratch"' EXIT
  cd -- "$scratch"
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    --retry 2 --max-time 120 --output "$archive" "https://nodejs.org/dist/$version/$archive"
  sha256sum --check --strict "$manifest" || die 'Node archive checksum mismatch'
  tar --extract --xz --file "$archive" --no-same-owner --no-same-permissions
  check_node "$release" "$version"
  mv -T -- "$release" "$destination"
)

main() {
  local here user
  [[ $EUID -eq 0 && $# -eq 0 ]] || die "usage: sudo bash deploy/vps/install.sh"
  here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
  [[ -f $here/folkstead.service && -f $here/egress.nft && -f $here/../gce/activate-release.sh ]] ||
    die "run from a checkout with deploy/vps and deploy/gce"

  exec 9>/run/lock/folkstead-vps-install.lock
  flock -n 9 || die "another Folkstead installer is running"
  ensure_node "$here/node.sha256"
  ensure_shared_swap
  getent group folkstead-data >/dev/null || groupadd --system folkstead-data
  ensure_user folkstead /var/lib/folkstead /usr/sbin/nologin
  ensure_user folkstead-backup /var/lib/folkstead /usr/sbin/nologin
  ensure_user folkstead-deploy /opt/folkstead /bin/sh
  [[ $(id -Gn folkstead-deploy) == folkstead-deploy ]] ||
    die "folkstead-deploy must have only its own group"
  for user in folkstead folkstead-backup; do
    if ! id -nG "$user" | tr ' ' '\n' | grep -Fx folkstead-data >/dev/null; then
      usermod -a -G folkstead-data "$user"
    fi
  done

  ensure_dir /opt/folkstead/releases folkstead-deploy folkstead 2750
  ensure_dir /var/lib/folkstead folkstead folkstead-data 2770
  ensure_dir /etc/folkstead root folkstead 0750
  install -d -m 0755 /usr/local/libexec
  install -o root -g root -m 0644 "$here/../gce/activate-release.sh" /usr/local/libexec/folkstead-activate
  install -o root -g root -m 0755 "$here/prepare-database.sh" /usr/local/libexec/folkstead-prepare-database
  install -o root -g root -m 0644 "$here/egress.nft" /etc/folkstead/egress.nft
  install -o root -g root -m 0644 "$here/folkstead.service" /etc/systemd/system/folkstead.service
  systemctl daemon-reload
  systemctl enable folkstead.service
}

main "$@"
