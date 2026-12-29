#!/usr/bin/env bash
set -euo pipefail

# Compatibility entrypoint. Environment population always uses the atomic,
# profile-specific Playwright writer and never defaults to the shared .env file.
ENVIRONMENT="${1:-aat}"
case "${ENVIRONMENT}" in
  aat|AAT) PROFILE="aat" ;;
  demo|DEMO) PROFILE="demo" ;;
  *) echo "Usage: $0 [aat|demo] [output_file]"; exit 1 ;;
esac
OUT_FILE="${2:-.env.${PROFILE}}"
if [ "$(basename "${OUT_FILE}")" = ".env" ]; then
  echo "Refusing to overwrite the shared .env file; use .env.aat, .env.demo, or an explicit profile file."
  exit 1
fi
exec bash "$(dirname "$0")/populate-playwright-env-from-keyvault.sh" "${ENVIRONMENT}" "${OUT_FILE}"
