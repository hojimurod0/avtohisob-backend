#!/usr/bin/env bash
# Serverda nima borligini ko'rsatadi. Hech narsani o'zgartirmaydi, parol va .env o'qimaydi.
set -u
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"; [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null
sec() { echo; echo "=== $* ==="; }
sec "Tizim";        (. /etc/os-release && echo "$PRETTY_NAME"); echo "foydalanuvchi: $(whoami)"; nproc; free -h; df -h / /var 2>/dev/null
sec "Versiyalar";   for c in node pnpm npm pm2 nginx psql pg_dump git curl certbot gpg; do printf '%-8s ' "$c"; if command -v "$c" >/dev/null; then if [ "$c" = nginx ]; then nginx -v 2>&1; else "$c" --version 2>&1; fi | head -1; else echo "YO'Q"; fi; done
sec "Tinglanayotgan portlar"; (sudo -n ss -tlnp 2>/dev/null || ss -tln)
sec "PM2";          command -v pm2 >/dev/null && pm2 ls
sec "nginx saytlar"; ls -l /etc/nginx/sites-enabled /etc/nginx/conf.d 2>/dev/null
sudo -n nginx -T 2>/dev/null | grep -E '^\s*(listen|server_name|root|proxy_pass)\b' || echo "(nginx sozlamasini ko'rish uchun: sudo nginx -T | grep -E 'listen|server_name')"
sec "Firewall";     sudo -n ufw status 2>/dev/null || echo "(sudo ufw status)"
sec "Tashqi IP";    curl -s --max-time 5 https://api.ipify.org; echo
