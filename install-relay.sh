#!/usr/bin/env bash
# language: bash, file: scripts/install-relay.sh
# Provision a fresh Ubuntu VPS as an SMTP relay for AKAZA Mailer.
# Usage: bash install-relay.sh [--mode postfix|python] [--upstream host:port] [--user U] [--pass P] [--allowed-ip IP]

set -euo pipefail

MODE="postfix"
UPSTREAM=""
UPSTREAM_USER=""
UPSTREAM_PASS=""
ALLOWED_IP=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)       MODE="$2"; shift 2 ;;
    --upstream)   UPSTREAM="$2"; shift 2 ;;
    --user)       UPSTREAM_USER="$2"; shift 2 ;;
    --pass)       UPSTREAM_PASS="$2"; shift 2 ;;
    --allowed-ip) ALLOWED_IP="$2"; shift 2 ;;
    *) echo "unknown arg: $1"; exit 1 ;;
  esac
done

echo "[*] Installing prerequisites..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl ufw python3 python3-pip > /dev/null

if [[ "$MODE" == "postfix" ]]; then
  echo "[*] Installing Postfix..."
  apt-get install -y -qq postfix libsasl2-modules mailutils > /dev/null

  echo "[*] Configuring Postfix relay..."
  postconf -e "inet_interfaces = all"
  postconf -e "mynetworks = 127.0.0.0/8 ${ALLOWED_IP:+/32}"
  [[ -n "$ALLOWED_IP" ]] && postconf -e "mynetworks = 127.0.0.0/8 ${ALLOWED_IP}/32"

  if [[ -n "$UPSTREAM" ]]; then
    postconf -e "relayhost = [${UPSTREAM}]"
    postconf -e "smtp_sasl_auth_enable = yes"
    postconf -e "smtp_sasl_password_maps = hash:/etc/postfix/sasl_passwd"
    postconf -e "smtp_sasl_security_options = noanonymous"
    postconf -e "smtp_use_tls = yes"
    postconf -e "smtp_tls_security_level = encrypt"
    echo "[${UPSTREAM}] ${UPSTREAM_USER}:${UPSTREAM_PASS}" > /etc/postfix/sasl_passwd
    postmap /etc/postfix/sasl_passwd
    chmod 600 /etc/postfix/sasl_passwd
  fi

  # Enable submission port 587
  if ! grep -q '^submission inet' /etc/postfix/master.cf; then
    cat >> /etc/postfix/master.cf <<'EOF'

submission inet n       -       y       -       -       smtpd
  -o syslog_name=postfix/submission
  -o smtpd_tls_security_level=encrypt
  -o smtpd_sasl_auth_enable=no
  -o smtpd_client_restrictions=permit_mynetworks,reject
  -o smtpd_relay_restrictions=permit_mynetworks,reject
EOF
  fi

  systemctl restart postfix
  systemctl enable postfix

  echo "[*] Opening firewall port 587..."
  ufw allow 22/tcp > /dev/null 2>&1 || true
  ufw allow 587/tcp > /dev/null 2>&1 || true
  ufw --force enable > /dev/null 2>&1 || true

  echo "[+] Postfix relay ready on :587"

elif [[ "$MODE" == "python" ]]; then
  echo "[*] Installing Python relay (aiosmtpd)..."
  pip3 install -q aiosmtpd

  if [[ -z "$UPSTREAM" || -z "$UPSTREAM_USER" || -z "$UPSTREAM_PASS" ]]; then
    echo "[!] --mode python requires --upstream host:port --user U --pass P"
    exit 1
  fi

  UPSTREAM_HOST="${UPSTREAM%:*}"
  UPSTREAM_PORT="${UPSTREAM#*:}"

  cat > /usr/local/bin/akaza-relay.py <<PYEOF
import asyncio
from aiosmtpd.controller import Controller
import smtplib
import email

ZOHO_USER = "${UPSTREAM_USER}"
ZOHO_PASS = "${UPSTREAM_PASS}"
UPSTREAM_HOST = "${UPSTREAM_HOST}"
UPSTREAM_PORT = ${UPSTREAM_PORT}

class Relay:
    async def handle_DATA(self, server, session, envelope):
        try:
            with smtplib.SMTP(UPSTREAM_HOST, UPSTREAM_PORT, timeout=15) as s:
                s.starttls()
                s.login(ZOHO_USER, ZOHO_PASS)
                msg = email.message_from_bytes(envelope.content)
                msg.replace_header('From', f"Service Desk <{ZOHO_USER}>")
                s.send_message(msg, envelope.mail_from, envelope.rcpt_tos)
            return '250 Message accepted'
        except Exception as e:
            print(f"Error: {e}", flush=True)
            return '451 Relay error'

if __name__ == '__main__':
    c = Controller(Relay(), hostname='0.0.0.0', port=587)
    c.start()
    print('Relay listening on :587', flush=True)
    asyncio.get_event_loop().run_forever()
PYEOF

  cat > /etc/systemd/system/akaza-relay.service <<'EOF'
[Unit]
Description=AKAZA Python SMTP Relay
After=network.target

[Service]
ExecStart=/usr/bin/python3 /usr/local/bin/akaza-relay.py
Restart=always
User=root

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable akaza-relay
  systemctl restart akaza-relay
  ufw allow 22/tcp > /dev/null 2>&1 || true
  ufw allow 587/tcp > /dev/null 2>&1 || true
  ufw --force enable > /dev/null 2>&1 || true
  echo "[+] Python relay ready on :587"
fi

echo "[*] Verifying..."
ss -tlnp | grep :587 || echo "[!] port 587 not listening"
echo "[+] Done."