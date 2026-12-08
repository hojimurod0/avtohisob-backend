#!/usr/bin/env bash
#
# AvtoHisob — GitHub Actions deploy kaliti uchun "darvoza" (SSH forced command).
#
# Serverda root o'rnatadi (avtohisob bu faylni o'zgartira olmaydi):
#   install -o root -g root -m 755 scripts/deploy/ci-gate.sh /usr/local/bin/avtohisob-ci-gate
# va /home/avtohisob/.ssh/authorized_keys ga CI kaliti shunday yoziladi:
#   restrict,command="/usr/local/bin/avtohisob-ci-gate" ssh-ed25519 AAAA... avtohisob-github-ci
#
# Natija: kalit sizib chiqsa ham u bilan shell olib bo'lmaydi, port ochib bo'lmaydi — faqat
# quyidagi amallar bajariladi:
#   backend <sha>                 production branch'dagi commit'ni deploy qiladi (boshqa commit rad etiladi)
#   web <sha> <attempt>           stdin'dagi tar.gz ni yangi relizga ochib, `current` ni almashtiradi
#   admin <sha> <attempt>         xuddi shunday, admin panel uchun
#   web-rollback | admin-rollback `current` ni oldingi relizga qaytaradi
#   ping                          ulanish tekshiruvi
set -euo pipefail
umask 022

ROOT=/var/www/avtohisob
MAX_TAR_BYTES=$((100 * 1024 * 1024))   # 100 MB — undan katta paket rad etiladi
KEEP_RELEASES=5

log() { logger -t avtohisob-ci -- "$*" 2>/dev/null || true; echo ">> [CI-GATE] $*" >&2; }
fail() { log "RAD ETILDI: $*"; exit 1; }

# shellcheck disable=SC2206
read -r -a ARGS <<<"${SSH_ORIGINAL_COMMAND:-}"
ACTION="${ARGS[0]:-}"
is_sha() { [[ "$1" =~ ^[0-9a-f]{40}$ ]]; }
is_attempt() { [[ "$1" =~ ^[0-9]{1,4}$ ]]; }

deploy_static() {
  local app="$1" sha="$2" attempt="$3" base sub rel
  base="$ROOT/$app"
  # admin paneli nginx'da /admin/ yo'lida: fayllar releases/<id>/admin/ ichida turadi.
  sub=""; [[ "$app" == "admin" ]] && sub="/admin"
  rel="releases/${sha}-${attempt}"
  cd "$base"
  [[ -e "$rel" ]] && fail "$app: $rel allaqachon bor"
  mkdir -p releases
  UPLOAD_TMP="$(mktemp -d "$base/releases/.upload.XXXXXX")"
  # Global o'zgaruvchi: EXIT tuzog'i funksiyadan chiqqandan keyin ishlaydi (set -u).
  trap 'rm -rf "${UPLOAD_TMP:-}"' EXIT
  local tmp="$UPLOAD_TMP"
  # Hajm chegarasi: head ortiqchasini kesadi, keyin tar butunligini tekshiradi.
  head -c $((MAX_TAR_BYTES + 1)) > "$tmp/pkg.tgz"
  (( $(stat -c%s "$tmp/pkg.tgz") <= MAX_TAR_BYTES )) || fail "$app: paket 100 MB dan katta"
  # Faqat oddiy fayl va papkalar; absolyut yo'l, '..' va havolalar rad etiladi.
  if tar -tzvf "$tmp/pkg.tgz" | awk '{print substr($1,1,1)}' | grep -qv '^[-d]$'; then
    fail "$app: paketda havola yoki maxsus fayl bor"
  fi
  if tar -tzf "$tmp/pkg.tgz" | grep -qE '(^/|(^|/)\.\.(/|$))'; then
    fail "$app: paketda xavfli yo'l bor"
  fi
  mkdir -p "$tmp/out$sub"
  tar -xzf "$tmp/pkg.tgz" -C "$tmp/out$sub" --no-same-owner --no-same-permissions
  [[ -s "$tmp/out$sub/index.html" ]] || fail "$app: index.html yo'q"
  mv "$tmp/out" "$rel"
  ln -sfn "$rel" current.tmp
  mv -Tf current.tmp current
  # shellcheck disable=SC2012
  ls -1dt releases/*/ | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf
  log "$app: faol versiya $rel"
}

rollback_static() {
  local app="$1" cur prev
  cd "$ROOT/$app"
  cur="$(readlink current)"
  # shellcheck disable=SC2012
  prev="$(ls -1dt releases/*/ | sed 's:/$::' | grep -vxF "$cur" | head -1)"
  [[ -n "$prev" ]] || fail "$app: qaytadigan oldingi reliz yo'q"
  ln -sfn "$prev" current.tmp
  mv -Tf current.tmp current
  log "$app: orqaga qaytarildi $cur -> $prev"
}

case "$ACTION" in
  ping)
    echo "ok"
    ;;
  backend)
    [[ ${#ARGS[@]} -eq 2 ]] && is_sha "${ARGS[1]}" || fail "backend: format 'backend <sha>'"
    sha="${ARGS[1]}"
    cd "$ROOT/backend"
    git fetch --quiet --prune origin production
    # Faqat production branch tarixidagi commit — boshqa branch/fork commit'i deploy bo'lmaydi.
    git merge-base --is-ancestor "$sha" origin/production || fail "backend: $sha production branch'da emas"
    log "backend: deploy $sha"
    git checkout --quiet -f -B production "$sha"
    exec bash scripts/deploy/deploy.sh </dev/null
    ;;
  web|admin)
    [[ ${#ARGS[@]} -eq 3 ]] && is_sha "${ARGS[1]}" && is_attempt "${ARGS[2]}" || fail "$ACTION: format '$ACTION <sha> <attempt>'"
    deploy_static "$ACTION" "${ARGS[1]}" "${ARGS[2]}"
    ;;
  web-rollback|admin-rollback)
    [[ ${#ARGS[@]} -eq 1 ]] || fail "$ACTION: argument kerak emas"
    rollback_static "${ACTION%-rollback}"
    ;;
  *)
    fail "noma'lum buyruq: [${SSH_ORIGINAL_COMMAND:-empty}]"
    ;;
esac
