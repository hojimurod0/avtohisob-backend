#!/usr/bin/env bash
#
# AvtoHisob backend — serverda deploy: o'rnatish → build → zaxira → migratsiya → PM2 → tekshiruv.
# Xato bo'lsa oldingi ishlagan versiyaga qaytadi (baza migratsiyasi qaytarilmaydi — zaxira bor).
#
# GitHub Actions kerakli commitga o'tkazgach shu skriptni chaqiradi. Qo'lda:
#   cd /var/www/avtohisob/backend && git fetch origin production && git checkout -f -B production origin/production
#   bash scripts/deploy/deploy.sh
set -Eeuo pipefail

main() {
  cd "$(dirname "${BASH_SOURCE[0]}")/../.."
  APP_DIR="$(pwd)"
  APP_NAME="avtohisob-backend"

  # SSH orqali kirilganda (interaktiv emas) nvm/pnpm PATH da bo'lmasligi mumkin.
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1091
  if [[ -s "$NVM_DIR/nvm.sh" ]]; then set +u; source "$NVM_DIR/nvm.sh" >/dev/null; set -u; fi
  export PATH="$HOME/.local/share/pnpm:$HOME/.npm-global/bin:$PATH"

  log() { echo ">> [DEPLOY] $*"; }
  # return (exit emas): ERR tuzog'i ishlab, oldingi holat tiklansin.
  die() { echo ">> [DEPLOY] XATO: $*" >&2; return 1; }

  for cmd in git node npx pm2 curl; do
    command -v "$cmd" >/dev/null || die "'$cmd' topilmadi (PATH: $PATH)"
  done
  node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)?0:1)' \
    || die "Node.js 22.12 yoki yangiroq kerak (hozir $(node -v))"
  [[ -f .env ]] || die ".env fayli yo'q: $APP_DIR/.env (namuna: scripts/deploy/make-env.sh)"

  exec 9>"$APP_DIR/.deploy.lock"
  if command -v flock >/dev/null; then flock -n 9 || die "boshqa deploy hozir ishlayapti"; fi

  # Serverdagi umumiy pnpm boshqa versiya bo'lishi mumkin (boshqa loyihalar ham ishlatadi) —
  # package.json dagi aniq versiya npx orqali chaqiriladi, global o'rnatmaga tegilmaydi.
  PNPM_SPEC="$(node -p 'require("./package.json").packageManager.split("+")[0]')"

  NEW_SHA="$(git rev-parse HEAD)"
  PREV_SHA="$(cat .deployed-sha 2>/dev/null || true)"
  log "versiya: ${PREV_SHA:0:7} -> ${NEW_SHA:0:7}"

  RELOADED=0
  trap 'rollback' ERR

  log "1/6 bog'liqliklar"
  build_app

  log "2/6 .env tekshiruvi"
  [[ "$(env_value NODE_ENV)" == "production" ]] || die ".env da NODE_ENV=production bo'lishi kerak"
  PORT="$(env_value PORT)"; PORT="${PORT:-4000}"
  UPLOADS="$(env_value UPLOAD_DIR)"; UPLOADS="${UPLOADS:-$APP_DIR/storage/passports}"
  mkdir -p "$UPLOADS" || die "UPLOAD_DIR yaratib bo'lmadi: $UPLOADS"
  [[ -w "$UPLOADS" ]] || die "UPLOAD_DIR ga yozib bo'lmaydi: $UPLOADS"
  if ! pm2 describe "$APP_NAME" >/dev/null 2>&1 && curl -s -o /dev/null --max-time 3 "http://127.0.0.1:$PORT/"; then
    die "$PORT port band (boshqa loyiha?). .env da boshqa PORT yozing"
  fi

  log "3/6 migratsiyadan oldin baza zaxirasi"
  backup_db

  log "4/6 migratsiyalar"
  pnpm run prisma:deploy

  log "5/6 PM2"
  RELOADED=1
  start_app

  log "6/6 tekshiruv"
  health_check

  trap - ERR
  echo "$NEW_SHA" > .deployed-sha
  pm2 save >/dev/null
  rm -rf dist.prev
  log "TAYYOR: ${NEW_SHA:0:7} ishlayapti (port $PORT)"
}

pnpm() { npx -y "$PNPM_SPEC" "$@"; }

build_app() {
  rm -rf dist.prev
  if [[ -d dist ]]; then cp -a dist dist.prev; fi
  pnpm install --frozen-lockfile --prod=false
  pnpm run prisma:generate
  pnpm run build
  [[ -f dist/main.js ]]
}

env_value() {
  node -e 'require("dotenv").config({quiet:true});process.stdout.write((process.env[process.argv[1]]||"").trim())' "$1"
}

backup_db() {
  # Vaqtinchalik sinov serveri: .env da DEPLOY_SKIP_BACKUP=1 bo'lsa zaxira olinmaydi.
  if [[ "$(env_value DEPLOY_SKIP_BACKUP)" == "1" ]]; then
    log "OGOHLANTIRISH: zaxira o'chirilgan (DEPLOY_SKIP_BACKUP=1)"
    return 0
  fi
  local cfg=/etc/avtohisob/backup.env
  # Fayl root'niki (600) bo'lsa deploy foydalanuvchisi o'qiy olmaydi — pastdagi lokal dump olinadi.
  if [[ -r "$cfg" ]]; then
    BACKUP_ENV_FILE="$cfg" bash scripts/backup/db-backup.sh
    return
  fi
  # Telegram zaxirasi hali sozlanmagan: hech bo'lmasa serverning o'zida dump olinadi.
  command -v pg_dump >/dev/null || die "pg_dump topilmadi (postgresql-client o'rnating)"
  local dir="${DEPLOY_BACKUP_DIR:-$HOME/avtohisob-backups}"
  mkdir -p "$dir"; chmod 700 "$dir"
  local file="$dir/pre-deploy_$(date +%Y%m%d_%H%M%S).dump"
  # Parol `ps` da ko'rinmasin, Prisma'ning ?schema= parametrini pg_dump tushunmaydi.
  node -e '
    require("dotenv").config({quiet:true});
    const {spawnSync}=require("child_process");
    const u=new URL(process.env.DATABASE_URL);
    const pass=decodeURIComponent(u.password); u.password=""; u.search="";
    const r=spawnSync("pg_dump",["--format=custom","--no-owner","--file="+process.argv[1],u.toString()],
      {stdio:"inherit",env:{...process.env,PGPASSWORD:pass}});
    process.exit(r.status??1);
  ' "$file"
  chmod 600 "$file"
  log "zaxira: $file (Telegram zaxirasi uchun $cfg sozlang)"
  ls -1t "$dir"/pre-deploy_*.dump | tail -n +11 | xargs -r rm -f
}

start_app() {
  mkdir -p logs
  pm2 startOrReload ecosystem.config.cjs --update-env
}

health_check() {
  local body=""
  for _ in $(seq 1 30); do
    sleep 2
    body="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/health" 2>/dev/null || true)"
    # "database_size" faqat AvtoHisob'ning ichki /health javobida bor (boshqa loyiha porti bilan adashmaslik uchun).
    if [[ "$body" == *'"status":"ok"'* && "$body" == *database_size* ]]; then return 0; fi
  done
  echo ">> [DEPLOY] /health javobi: ${body:-bo‘sh}  (curl -i http://127.0.0.1:$PORT/health)" >&2
  pm2 logs "$APP_NAME" --lines 60 --nostream || true
  return 1
}

rollback() {
  local code=$?
  trap - ERR
  set +e
  echo ">> [DEPLOY] XATO (kod $code)" >&2
  if [[ "$RELOADED" == "0" ]]; then
    # Eski jarayon hali ishlayapti — faqat build papkasini qaytaramiz.
    if [[ -d dist.prev ]]; then rm -rf dist; mv dist.prev dist; fi
    echo ">> [DEPLOY] Ishlab turgan versiyaga tegilmadi." >&2
  elif [[ -n "$PREV_SHA" && "$PREV_SHA" != "$NEW_SHA" ]]; then
    echo ">> [DEPLOY] Oldingi versiyaga qaytilmoqda: ${PREV_SHA:0:7}" >&2
    git checkout -f -B production "$PREV_SHA" \
      && pnpm install --frozen-lockfile --prod=false && pnpm run prisma:generate && pnpm run build \
      && start_app && health_check && pm2 save >/dev/null \
      && echo ">> [DEPLOY] Oldingi versiya tiklandi." >&2 \
      || echo ">> [DEPLOY] Qaytarib bo'lmadi — pm2 logs ni ko'ring." >&2
  else
    echo ">> [DEPLOY] Qaytadigan oldingi versiya yo'q (birinchi deploy)." >&2
  fi
  exit 1
}

# Butun skript avval o'qib olinadi: git checkout fayl ustiga yozsa ham bajarilayotgan kod buzilmaydi.
main "$@"; exit
