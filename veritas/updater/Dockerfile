# Veritas updater: a small sidecar that runs `git pull` + `docker compose up --build`
# on the host when an administrator asks for it from the web UI (menu « Mise à jour »).
# It talks to the backend only through the shared `veritas-updater` volume (request,
# status, log files) and never accepts arbitrary commands.
FROM docker:27-cli

RUN apk add --no-cache git jq tzdata su-exec \
  && git config --system --add safe.directory '*'

COPY updater.sh /usr/local/bin/veritas-updater
RUN chmod +x /usr/local/bin/veritas-updater

ENTRYPOINT ["/usr/local/bin/veritas-updater"]
