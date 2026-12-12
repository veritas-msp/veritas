#!/bin/sh
# Veritas updater loop.
#
# Watches $STATE_DIR/request.json (written by the backend) and runs one of two
# fixed actions:
#   check  → git fetch, then describe how far the server is behind origin.
#   update → git pull --ff-only, then rebuild/restart the app containers.
# Progress is written to status.json / info.json / update.log in the same folder.
set -u

STATE_DIR="${VERITAS_UPDATER_DIR:-/updater}"
REPO_DIR="${VERITAS_REPO_DIR:-}"
SERVICES="${VERITAS_UPDATE_SERVICES:-veritas-backend veritas-frontend}"
CHECK_INTERVAL="${VERITAS_UPDATE_CHECK_INTERVAL:-21600}"
UPDATER_VERSION="1"

LOG_FILE="$STATE_DIR/update.log"
STATUS_FILE="$STATE_DIR/status.json"
INFO_FILE="$STATE_DIR/info.json"
REQUEST_FILE="$STATE_DIR/request.json"
HEARTBEAT_FILE="$STATE_DIR/heartbeat.json"

mkdir -p "$STATE_DIR"

now_iso() { date -u +"%Y-%m-%dT%H:%M:%SZ"; }

log() {
  printf '[%s] %s\n' "$(now_iso)" "$*" >>"$LOG_FILE"
}

# Atomic JSON write: jq output to a temp file, then rename.
write_json() {
  target="$1"
  shift
  tmp="$target.tmp.$$"
  if jq -n "$@" >"$tmp" 2>/dev/null; then
    mv -f "$tmp" "$target"
  else
    rm -f "$tmp"
  fi
}

set_status() {
  # set_status <state> <action> <request_id> <step> <error> <started_at> <finished_at> <from> <to>
  write_json "$STATUS_FILE" \
    --arg state "$1" --arg action "$2" --arg requestId "$3" --arg step "$4" \
    --arg error "$5" --arg startedAt "$6" --arg finishedAt "$7" \
    --arg fromCommit "$8" --arg toCommit "$9" \
    '{state:$state, action:$action, requestId:$requestId, step:$step,
      error:(if $error == "" then null else $error end),
      startedAt:(if $startedAt == "" then null else $startedAt end),
      finishedAt:(if $finishedAt == "" then null else $finishedAt end),
      fromCommit:(if $fromCommit == "" then null else $fromCommit end),
      toCommit:(if $toCommit == "" then null else $toCommit end)}'
}

detect_project() {
  if [ -n "${COMPOSE_PROJECT_NAME:-}" ]; then
    echo "$COMPOSE_PROJECT_NAME"
    return
  fi
  docker inspect "$(hostname)" \
    --format '{{ index .Config.Labels "com.docker.compose.project" }}' 2>/dev/null || true
}

PROJECT="$(detect_project)"

heartbeat() {
  write_json "$HEARTBEAT_FILE" \
    --arg at "$(now_iso)" --arg version "$UPDATER_VERSION" --arg project "$PROJECT" \
    --arg repo "$REPO_DIR" --arg services "$SERVICES" \
    '{at:$at, version:$version, project:$project, repo:$repo, services:$services}'
}

# Run git as the owner of the checkout so pulled files keep the host user's ownership.
REPO_OWNER=""
[ -n "$REPO_DIR" ] && [ -d "$REPO_DIR" ] && REPO_OWNER="$(stat -c '%u:%g' "$REPO_DIR" 2>/dev/null || true)"
g() {
  if [ -n "$REPO_OWNER" ] && [ "$REPO_OWNER" != "0:0" ]; then
    HOME=/tmp su-exec "$REPO_OWNER" git -C "$REPO_DIR" "$@"
  else
    git -C "$REPO_DIR" "$@"
  fi
}

current_branch() {
  g rev-parse --abbrev-ref HEAD 2>/dev/null || echo "main"
}

version_at() {
  # version_at <ref>: "version" of veritas/package.json at that git ref
  g show "$1:veritas/package.json" 2>/dev/null | jq -r '.version // empty' 2>/dev/null
}

write_info() {
  # write_info <error>
  branch="$(current_branch)"
  upstream="origin/$branch"
  head="$(g rev-parse HEAD 2>/dev/null || true)"
  remote="$(g rev-parse "$upstream" 2>/dev/null || true)"
  behind=0
  ahead=0
  if [ -n "$head" ] && [ -n "$remote" ]; then
    behind="$(g rev-list --count "HEAD..$upstream" 2>/dev/null || echo 0)"
    ahead="$(g rev-list --count "$upstream..HEAD" 2>/dev/null || echo 0)"
  fi
  dirty="$(g status --porcelain --untracked-files=no 2>/dev/null | head -n 20)"
  head_date="$(g log -1 --format=%cI HEAD 2>/dev/null || true)"
  head_subject="$(g log -1 --format=%s HEAD 2>/dev/null || true)"
  remote_date=""
  [ -n "$remote" ] && remote_date="$(g log -1 --format=%cI "$upstream" 2>/dev/null || true)"
  commits_file="$STATE_DIR/.commits.$$"
  : >"$commits_file"
  if [ "$behind" -gt 0 ] 2>/dev/null; then
    g log --max-count=100 --format='%H%x09%cI%x09%s' "HEAD..$upstream" 2>/dev/null >"$commits_file" || true
  fi
  # Release notes of the version on GitHub, read by the backend to show what it brings.
  notes_file="$STATE_DIR/remote-patch-notes.js"
  if [ -n "$remote" ] && g show "$upstream:veritas/frontend/src/constants/patchNotes.js" >"$notes_file.tmp" 2>/dev/null; then
    mv -f "$notes_file.tmp" "$notes_file"
  else
    rm -f "$notes_file.tmp" "$notes_file"
  fi
  origin_url="$(g remote get-url origin 2>/dev/null | sed -E 's#^(https?://)[^/@]*@#\1#' || true)"
  write_json "$INFO_FILE" \
    --arg checkedAt "$(now_iso)" --arg branch "$branch" --arg originUrl "$origin_url" \
    --arg head "$head" --arg headVersion "$(version_at HEAD)" \
    --arg headDate "$head_date" --arg headSubject "$head_subject" \
    --arg remote "$remote" --arg remoteVersion "$( [ -n "$remote" ] && version_at "$upstream")" \
    --arg remoteDate "$remote_date" \
    --argjson behind "${behind:-0}" --argjson ahead "${ahead:-0}" \
    --arg dirty "$dirty" --arg error "$1" \
    --rawfile commits "$commits_file" \
    '{checkedAt:$checkedAt, branch:$branch, originUrl:$originUrl,
      current:{commit:$head, version:$headVersion, date:$headDate, subject:$headSubject},
      remote:(if $remote == "" then null else {commit:$remote, version:$remoteVersion, date:$remoteDate} end),
      behind:$behind, ahead:$ahead,
      dirtyFiles:($dirty | split("\n") | map(select(length > 0))),
      commits:($commits | split("\n") | map(select(length > 0) | split("\t") | {commit:.[0], date:.[1], subject:(.[2:] | join("\t"))})),
      error:(if $error == "" then null else $error end)}'
  rm -f "$commits_file"
}

git_fetch() {
  g fetch --prune origin >>"$LOG_FILE" 2>&1
}

run_check() {
  request_id="$1"
  started="$(now_iso)"
  set_status "checking" "check" "$request_id" "fetch" "" "$started" "" "" ""
  if git_fetch; then
    write_info ""
    set_status "idle" "check" "$request_id" "done" "" "$started" "$(now_iso)" "" ""
  else
    write_info "git fetch a échoué (voir le journal)."
    set_status "error" "check" "$request_id" "fetch" "git fetch a échoué." "$started" "$(now_iso)" "" ""
  fi
}

fail_update() {
  # fail_update <request_id> <step> <message> <started> <from>
  log "ÉCHEC : $3"
  write_info ""
  set_status "error" "update" "$1" "$2" "$3" "$4" "$(now_iso)" "$5" "$(g rev-parse HEAD 2>/dev/null || true)"
}

run_update() {
  request_id="$1"
  started="$(now_iso)"
  : >"$LOG_FILE"
  from="$(g rev-parse HEAD 2>/dev/null || true)"
  branch="$(current_branch)"
  log "Mise à jour demandée (branche $branch, projet compose « $PROJECT »)."

  set_status "updating" "update" "$request_id" "fetch" "" "$started" "" "$from" ""
  log "→ Récupération des sources (git fetch)…"
  if ! git_fetch; then
    fail_update "$request_id" "fetch" "Impossible de contacter le dépôt Git (git fetch)." "$started" "$from"
    return
  fi

  set_status "updating" "update" "$request_id" "pull" "" "$started" "" "$from" ""
  log "→ Application des changements (git pull --ff-only origin $branch)…"
  if ! g pull --ff-only origin "$branch" >>"$LOG_FILE" 2>&1; then
    fail_update "$request_id" "pull" "git pull a échoué : des fichiers ont été modifiés localement sur le serveur ou l'historique a divergé." "$started" "$from"
    return
  fi
  to="$(g rev-parse HEAD 2>/dev/null || true)"
  log "Sources à jour : ${from:-?} → ${to:-?}"

  set_status "updating" "update" "$request_id" "build" "" "$started" "" "$from" "$to"
  log "→ Reconstruction des images ($SERVICES)… cela peut prendre plusieurs minutes."
  # shellcheck disable=SC2086
  if ! (cd "$REPO_DIR" && docker compose -p "$PROJECT" build $SERVICES) >>"$LOG_FILE" 2>&1; then
    fail_update "$request_id" "build" "La construction des images Docker a échoué (manque de mémoire ? voir le journal)." "$started" "$from"
    return
  fi

  set_status "updating" "update" "$request_id" "restart" "" "$started" "" "$from" "$to"
  log "→ Redémarrage des services…"
  # shellcheck disable=SC2086
  if ! (cd "$REPO_DIR" && docker compose -p "$PROJECT" up -d $SERVICES) >>"$LOG_FILE" 2>&1; then
    fail_update "$request_id" "restart" "Le redémarrage des conteneurs a échoué." "$started" "$from"
    return
  fi

  log "→ Nettoyage des anciennes images…"
  docker image prune -f >>"$LOG_FILE" 2>&1 || true

  write_info ""
  log "Mise à jour terminée."
  set_status "success" "update" "$request_id" "done" "" "$started" "$(now_iso)" "$from" "$to"
  rebuild_self_if_changed "$from" "$to"
}

# The updater cannot recreate its own container (it would be killed half-way), so when
# veritas/updater changed, a throwaway container built from the same image does it.
rebuild_self_if_changed() {
  [ -n "$1" ] && [ -n "$2" ] && [ "$1" != "$2" ] || return 0
  if g diff --quiet "$1" "$2" -- veritas/updater docker-compose.yml 2>/dev/null; then
    return 0
  fi
  image="$(docker inspect "$(hostname)" --format '{{ .Config.Image }}' 2>/dev/null || true)"
  [ -n "$image" ] && [ -n "$PROJECT" ] || return 0
  log "→ Le service de mise à jour lui-même a changé : il va être reconstruit et redémarré."
  docker run -d --rm --name "${PROJECT}-updater-selfupdate-$$" \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v "$REPO_DIR:$REPO_DIR" -w "$REPO_DIR" \
    -e "VERITAS_HOST_DIR=$REPO_DIR" \
    --entrypoint sh "$image" \
    -c "sleep 5 && docker compose -p '$PROJECT' up -d --build --no-deps veritas-updater" \
    >>"$LOG_FILE" 2>&1 || log "Reconstruction du service de mise à jour impossible : lancez « docker compose up -d --build veritas-updater »."
}

# ── startup checks ──────────────────────────────────────────────────────────
if [ -z "$REPO_DIR" ] || [ ! -d "$REPO_DIR/.git" ]; then
  echo "VERITAS_REPO_DIR (${REPO_DIR:-unset}) is not a git checkout." >&2
  write_json "$INFO_FILE" --arg checkedAt "$(now_iso)" \
    --arg error "Le dossier du dépôt Veritas n'est pas monté dans le conteneur updater (VERITAS_REPO_DIR)." \
    '{checkedAt:$checkedAt, error:$error}'
fi
if [ -z "$PROJECT" ]; then
  echo "Could not detect the docker compose project name; set COMPOSE_PROJECT_NAME." >&2
fi

# A request left over from a crash/restart while updating: mark it as interrupted.
if [ -f "$STATUS_FILE" ] && [ "$(jq -r '.state // ""' "$STATUS_FILE" 2>/dev/null)" = "updating" ]; then
  set_status "error" "update" "$(jq -r '.requestId // ""' "$STATUS_FILE")" \
    "$(jq -r '.step // ""' "$STATUS_FILE")" "La mise à jour a été interrompue (redémarrage du conteneur updater)." \
    "$(jq -r '.startedAt // ""' "$STATUS_FILE")" "$(now_iso)" \
    "$(jq -r '.fromCommit // ""' "$STATUS_FILE")" "$(jq -r '.toCommit // ""' "$STATUS_FILE")"
fi
[ -f "$STATUS_FILE" ] || set_status "idle" "" "" "" "" "" "" "" ""

echo "Veritas updater started (repo=$REPO_DIR project=$PROJECT services=$SERVICES)."

last_check=0
while :; do
  heartbeat
  if [ -f "$REQUEST_FILE" ]; then
    processing="$STATE_DIR/request.processing.json"
    mv -f "$REQUEST_FILE" "$processing" 2>/dev/null || true
    action="$(jq -r '.action // ""' "$processing" 2>/dev/null)"
    request_id="$(jq -r '.id // ""' "$processing" 2>/dev/null)"
    rm -f "$processing"
    case "$action" in
      check) run_check "$request_id" ;;
      update) run_update "$request_id" ;;
      *) echo "Ignoring unknown request action: $action" >&2 ;;
    esac
    last_check="$(date +%s)"
  elif [ "$CHECK_INTERVAL" -gt 0 ] 2>/dev/null \
    && [ $(( $(date +%s) - last_check )) -ge "$CHECK_INTERVAL" ] \
    && [ -d "$REPO_DIR/.git" ]; then
    # Periodic background check so the UI can show "update available" by itself.
    if g fetch --prune origin >/dev/null 2>&1; then write_info ""; fi
    last_check="$(date +%s)"
  fi
  sleep 2
done
