#!/usr/bin/env bash
set -euo pipefail

ENVIRONMENT="${1:-aat}"
TEMPLATE_FILE="playwright_tests_new/.env.example"

case "${ENVIRONMENT}" in
  aat|AAT)
    VAULT="rpx-aat"
    ENVIRONMENT_NAME="aat"
    ;;
  demo|DEMO)
    VAULT="rpx-demo"
    ENVIRONMENT_NAME="demo"
    ;;
  *)
    echo "Usage: $0 [aat|demo] [output_file]"
    exit 1
    ;;
esac

OUT_FILE="${2:-.env.${ENVIRONMENT_NAME}}"

if ! command -v az >/dev/null 2>&1; then
  echo "Azure CLI is required. Install it and run 'az login' first."
  exit 1
fi

if [ ! -f "${TEMPLATE_FILE}" ]; then
  echo "Template file not found: ${TEMPLATE_FILE}"
  exit 1
fi

umask 077
TEMP_FILE="$(mktemp "${OUT_FILE}.XXXXXX")"
trap 'rm -f -- "${TEMP_FILE}"' EXIT
echo "Populating ${OUT_FILE} using ${VAULT} and template ${TEMPLATE_FILE}"
node ./scripts/populate-playwright-env-settings.cjs "${VAULT}" "${ENVIRONMENT_NAME}" "${TEMPLATE_FILE}" "${TEMP_FILE}"
mv -f -- "${TEMP_FILE}" "${OUT_FILE}"
echo "Done. Generated ${OUT_FILE}"
