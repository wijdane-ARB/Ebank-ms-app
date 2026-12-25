#!/bin/sh
set -eu
case "$EBANK_KEYCLOAK_URL" in
  http://*|https://*) ;;
  *) echo 'EBANK_KEYCLOAK_URL doit être une URL HTTP(S).' >&2; exit 1 ;;
esac
case "$EBANK_KEYCLOAK_URL" in
  *[!a-zA-Z0-9_:/.-]*) echo 'EBANK_KEYCLOAK_URL contient un caractère interdit.' >&2; exit 1 ;;
esac
envsubst '${EBANK_KEYCLOAK_URL}' </etc/ebank/runtime.config.template >/usr/share/nginx/html/runtime.config.js
