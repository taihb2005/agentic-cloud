#!/bin/sh
set -eu

MINIO_ENDPOINT="${MINIO_ENDPOINT}"
MINIO_USER="${STORAGE_MINIO_ROOT_USER}"
MINIO_PASS="${STORAGE_MINIO_ROOT_PASSWORD}"
BUCKET_NAME="${MINIO_BUCKET}"

KAFKA_TARGET_ID="primary"
KAFKA_BROKERS="${KAFKA_BROKERS}"
KAFKA_TOPIC="${KAFKA_TOPIC}"
KAFKA_EVENTS="${KAFKA_EVENTS}"

case "$MINIO_ENDPOINT" in
  http://*|https://*) MINIO_URL="$MINIO_ENDPOINT" ;;
  *) MINIO_URL="http://${MINIO_ENDPOINT}" ;;
esac

MC_CONFIG_DIR="/tmp/.mc"
MC_ALIAS="agentic-cloud-storage"

trap 'rm -rf "$MC_CONFIG_DIR"' EXIT

mc_exec() {
  mc --config-dir "$MC_CONFIG_DIR" "$@"
}

mc_exec alias set "$MC_ALIAS" "$MINIO_URL" "$MINIO_USER" "$MINIO_PASS" >/dev/null

CURRENT_CONF=$(mc_exec admin config get "$MC_ALIAS" "notify_kafka:${KAFKA_TARGET_ID}" 2>/dev/null || true)
if ! printf '%s\n' "$CURRENT_CONF" | grep -Eq "(^|[[:space:]])brokers=${KAFKA_BROKERS}([[:space:]]|$)" || \
   ! printf '%s\n' "$CURRENT_CONF" | grep -Eq "(^|[[:space:]])topic=${KAFKA_TOPIC}([[:space:]]|$)"; then
  echo "Configuring Kafka target '${KAFKA_TARGET_ID}'..."
  mc_exec admin config set "$MC_ALIAS" "notify_kafka:${KAFKA_TARGET_ID}" \
    enable="on" \
    brokers="${KAFKA_BROKERS}" \
    topic="${KAFKA_TOPIC}"

  echo "Restarting MinIO..."
  mc_exec admin service restart "$MC_ALIAS" || true
  sleep 3
fi

mc_exec mb --ignore-existing "${MC_ALIAS}/${BUCKET_NAME}"

KAFKA_ARN="arn:minio:sqs::${KAFKA_TARGET_ID}:kafka"
if ! mc_exec event list "${MC_ALIAS}/${BUCKET_NAME}" 2>/dev/null | grep -Fq "${KAFKA_ARN}"; then
  echo "Adding Kafka event (${KAFKA_EVENTS}) for bucket '${BUCKET_NAME}'..."
  mc_exec event add "${MC_ALIAS}/${BUCKET_NAME}" "${KAFKA_ARN}" --event "${KAFKA_EVENTS}"
else
  echo "Kafka event already configured for bucket '${BUCKET_NAME}'."
fi

echo "MinIO initialization completed."