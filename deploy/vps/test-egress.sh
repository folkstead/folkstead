#!/usr/bin/env bash
# Loads Folkstead's egress policy inside a private network namespace and checks
# what all three Folkstead users can reach, and that reloading Folkstead's
# policy keeps the neighbouring table and traffic intact. Requires root, nftables, python3, and systemd.
set -euo pipefail

if [[ ${1:-} != --isolated ]]; then
  exec unshare --net bash "$0" --isolated
fi
[[ $(readlink /proc/self/ns/net) != "$(readlink /proc/1/ns/net)" ]]

cd "$(dirname "$0")"
# The peer has no route off this test link. Its public test address is simulated.
unshare --net sleep infinity &
peer=$!
trap 'kill "$peer"; wait "$peer" || true' EXIT
within_peer() { nsenter --target "$peer" --net -- "$@"; }
for ((attempt=0; attempt<100; attempt++)); do
  [[ $(readlink "/proc/$peer/ns/net") != "$(readlink /proc/self/ns/net)" ]] && break
  sleep .01
done
[[ $(readlink "/proc/$peer/ns/net") != "$(readlink /proc/self/ns/net)" ]]

ip link set lo up
ip addr add 9.9.9.9/32 dev lo
ip link add fs-app type veth peer name fs-peer netns "$peer"
ip addr add 10.0.0.1/24 dev fs-app
ip link set fs-app up
within_peer ip addr add 10.0.0.2/24 dev fs-peer
within_peer ip addr add 8.8.8.8/32 dev fs-peer
within_peer ip addr add 169.254.169.254/32 dev fs-peer
within_peer ip addr add 100.64.0.2/32 dev fs-peer
within_peer ip link set fs-peer up
ip route add default via 10.0.0.2

fixture=$(cat <<'PY'
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import threading

def listen(host, port):
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind((host, port))
    server.listen()
    return server

def echo(server):
    while True:
        with server.accept()[0] as connection:
            connection.sendall(b'ok')

def connect(host, port):
    with socket.create_connection((host, port), timeout=1) as connection:
        assert connection.recv(2) == b'ok'

def reject_connection(host, port):
    try:
        socket.create_connection((host, port), timeout=1).close()
    except OSError:
        return
    raise AssertionError(f'{sys.argv[1]} egress to {host}:{port} was allowed')

neighbour = '''add table ip emotiona_egress
delete table ip emotiona_egress
table ip emotiona_egress {
  chain output {
    type filter hook output priority filter; policy accept;
  }
}
'''

# All these endpoints answer before the policy is loaded.
other_apps = [3081, 8080, 8081, 8090, 8091, 20241]
blocked = [('8.8.8.8', 80), ('10.0.0.2', 443), ('169.254.169.254', 465),
           ('100.64.0.2', 443), ('127.0.0.1', 465), ('9.9.9.9', 443),
           ('127.0.0.1', 53), ('127.0.0.2', 3082)] + [('127.0.0.1', port) for port in other_apps]

if sys.argv[1] == 'peer':
    for port in (80, 443):
        threading.Thread(target=echo, args=(listen('0.0.0.0', port),), daemon=True).start()
    server = listen('0.0.0.0', 465)
    print('ready', flush=True)
    echo(server)
elif sys.argv[1] in ('app', 'deploy', 'backup'):
    assert os.readlink('/proc/self/ns/net') == sys.argv[2], 'service must use the test namespace'
    if sys.argv[1] == 'app':
        for family in (socket.AF_UNIX, socket.AF_INET6):
            try:
                socket.socket(family).close()
            except OSError:
                continue
            raise AssertionError(f'service could open a {family.name} socket')
    connect('8.8.8.8', 465)
    connect('8.8.8.8', 443)
    connect('127.0.0.53', 53)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as dns:
        dns.settimeout(1)
        dns.sendto(b'query', ('127.0.0.53', 53))
        assert dns.recv(2) == b'ok'
    for host, port in blocked:
        reject_connection(host, port)
    if sys.argv[1] == 'deploy':
        try:
            connect('127.0.0.1', 3082)
        except OSError as error:
            raise AssertionError('folkstead-deploy could not reach 127.0.0.1:3082') from error
    elif sys.argv[1] == 'backup':
        reject_connection('127.0.0.1', 3082)
    else:
        with listen('127.0.0.1', 3082) as server:
            reject_connection('127.0.0.1', 3082)
            print('ready', flush=True)
            echo(server)
else:
    peer, namespace = sys.argv[1:]
    listeners = [('0.0.0.0', port) for port in [53, 443, 465, *other_apps]]
    for host, port in [*listeners, ('127.0.0.2', 3082)]:
        threading.Thread(target=echo, args=(listen(host, port),), daemon=True).start()

    def udp_dns():
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as server:
            server.bind(('127.0.0.53', 53))
            ready.set()
            while True:
                _, client = server.recvfrom(64)
                server.sendto(b'ok', client)

    ready = threading.Event()
    threading.Thread(target=udp_dns, daemon=True).start()
    assert ready.wait(1)
    python = sys.orig_argv[:3]
    remote = subprocess.Popen(['nsenter', '--target', peer, '--net', '--', *python, 'peer'],
                              stdout=subprocess.PIPE)
    try:
        assert remote.stdout.readline() == b'ready\n'
        for host, port in blocked:
            connect(host, port)
        nft = shutil.which('nft')
        assert nft, 'nft is required'
        with tempfile.TemporaryDirectory() as scratch:
            rules = Path(scratch) / 'egress.nft'
            unit = f'folkstead-egress-test-{os.getpid()}'
            run = ['systemd-run', '--quiet', '--pipe', '--wait', '--collect',
                   '-p', 'User=65534', '-p', 'RuntimeMaxSec=20', '-p', f'NetworkNamespacePath={namespace}']
            if 'LD_LIBRARY_PATH' in os.environ:
                run += ['--setenv=LD_LIBRARY_PATH=' + os.environ['LD_LIBRARY_PATH']]
            for line in Path('folkstead.service').read_text().splitlines():
                if line.startswith(('RestrictAddressFamilies=', 'SystemCall', 'NoNewPrivileges=', 'IPAddress')):
                    run += ['-p', line]
                if line.startswith('ExecStartPre=+/usr/sbin/nft '):
                    # Keep privileged nft updates inside the test namespace even if
                    # systemd changes which sandbox flags the + prefix bypasses.
                    run += ['-p', line.replace('/usr/sbin/nft', f'/usr/bin/nsenter --net={namespace} -- {nft}')
                                      .replace('/etc/folkstead/egress.nft', str(rules))]

            missing = subprocess.run([*run, '/bin/echo', 'unexpected start'], capture_output=True)
            assert missing.returncode and b'unexpected start' not in missing.stdout
            policy = Path('egress.nft').read_text()
            # Simulate the three Unix users without adding users to the CI host.
            for name, uid in [('folkstead', 65534), ('folkstead-deploy', 61001), ('folkstead-backup', 61002)]:
                policy = policy.replace(f'"{name}"', str(uid))
            rules.write_text(policy)
            # Stand-in for Emotiona's table; Folkstead reloads must leave it alone.
            subprocess.run([nft, '-f', '-'], input=neighbour.encode(), check=True)
            before = subprocess.check_output([nft, 'list', 'table', 'ip', 'emotiona_egress'])
            subprocess.run([*run, '/usr/bin/true'], check=True)
            # Sockets owned by other users keep their prior reachability.
            for host, port in blocked:
                connect(host, port)
            app_command = [*run, '--unit', unit, *python, 'app', os.readlink(namespace)]
            with subprocess.Popen(app_command, stdout=subprocess.PIPE) as app:
                try:
                    assert app.stdout.readline() == b'ready\n', 'service egress check failed'
                    connect('127.0.0.1', 3082)
                    for role, uid in [('deploy', '61001'), ('backup', '61002')]:
                        member = ['setpriv', '--reuid', uid, '--regid', '65534', '--clear-groups']
                        subprocess.run([*member, *python, role, os.readlink(namespace)], check=True)
                    after = subprocess.check_output([nft, 'list', 'table', 'ip', 'emotiona_egress'])
                    assert before == after, 'Folkstead changed the neighbouring table'
                    # Reloading the neighbouring policy the way its unit does keeps this table.
                    subprocess.run([nft, '-f', '-'], input=neighbour.encode(), check=True)
                    subprocess.run([nft, 'list', 'table', 'ip', 'folkstead_egress'], check=True,
                                   stdout=subprocess.DEVNULL)
                    connect('127.0.0.1', 3082)
                finally:
                    subprocess.run(['systemctl', 'stop', unit], check=False, capture_output=True)
    finally:
        remote.terminate()
        remote.wait()
    print('Service egress checks passed')
PY
)
python3 -c "$fixture" "$peer" "/proc/$$/ns/net"
