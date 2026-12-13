#!/bin/sh
set -eu

ES_URL="${ELASTICSEARCH_URL:-${ES_URL:-http://elasticsearch:9200}}"
KIBANA_URL="${KIBANA_URL:-http://kibana:5601}"

echo "Waiting for Elasticsearch (${ES_URL}) and Kibana (${KIBANA_URL})..."

ATTEMPTS=0
MAX_ATTEMPTS=36 # 36 * 5s = 180 seconds
until curl -sf "${ES_URL}/_cluster/health" >/dev/null && \
      curl -s "${KIBANA_URL}/api/status" | grep -q '"level":"available"'; do
  ATTEMPTS=$((ATTEMPTS + 1))
  if [ "$ATTEMPTS" -ge "$MAX_ATTEMPTS" ]; then
    echo "Timed out waiting for Elasticsearch/Kibana after 180 seconds."
    exit 1
  fi
  sleep 5
done

echo "Elasticsearch and Kibana are ready!"

echo "Creating ILM policy agentic-logs-ilm..."
curl -sS --fail-with-body -w "\nHTTP Status: %{http_code}\n" \
  -X PUT "${ES_URL}/_ilm/policy/agentic-logs-ilm" \
  -H "Content-Type: application/json" \
  -d '{
    "policy": {
      "phases": {
        "hot": {
          "min_age": "0ms",
          "actions": {
            "rollover": {
              "max_primary_shard_size": "5gb",
              "max_age": "7d"
            }
          }
        },
        "delete": {
          "min_age": "30d",
          "actions": {
            "delete": {}
          }
        }
      }
    }
  }'

echo "Creating Index Template agentic-ecs-logs-template..."
curl -sS --fail-with-body -w "\nHTTP Status: %{http_code}\n" \
  -X PUT "${ES_URL}/_index_template/agentic-ecs-logs-template" \
  -H "Content-Type: application/json" \
  -d '{
    "index_patterns": ["logs-agentic.*"],
    "data_stream": {},
    "priority": 500,
    "template": {
      "settings": {
        "index.lifecycle.name": "agentic-logs-ilm",
        "number_of_shards": 1,
        "number_of_replicas": 0
      },
      "mappings": {
        "properties": {
          "@timestamp": { "type": "date" },
          "ecs": { "properties": { "version": { "type": "keyword" } } },
          "log": { "properties": { "level": { "type": "keyword" }, "logger": { "type": "keyword" } } },
          "message": { "type": "text" },
          "tags": { "type": "keyword" },
          "service": {
            "properties": {
              "name": { "type": "keyword" },
              "version": { "type": "keyword" },
              "environment": { "type": "keyword" },
              "node": { "properties": { "name": { "type": "keyword" } } }
            }
          },
          "trace": { "properties": { "id": { "type": "keyword" }, "flags": { "type": "keyword" } } },
          "span": { "properties": { "id": { "type": "keyword" } } },
          "transaction": { "properties": { "id": { "type": "keyword" } } },
          "client": { "properties": { "ip": { "type": "ip" } } },
          "user": { "properties": { "id": { "type": "keyword" }, "roles": { "type": "keyword" } } },
          "user_agent": { "properties": { "original": { "type": "text" } } },
          "url": { "properties": { "path": { "type": "keyword" } } },
          "http": {
            "properties": {
              "request": { "properties": { "id": { "type": "keyword" }, "method": { "type": "keyword" } } },
              "response": { "properties": { "status_code": { "type": "integer" } } }
            }
          },
          "event": {
            "properties": {
              "dataset": { "type": "keyword" },
              "category": { "type": "keyword" },
              "action": { "type": "keyword" },
              "outcome": { "type": "keyword" },
              "duration_ms": { "type": "long" }
            }
          },
          "rpc": {
            "properties": {
              "system": { "type": "keyword" },
              "service": { "type": "keyword" },
              "method": { "type": "keyword" },
              "grpc": { "properties": { "status_code": { "type": "keyword" } } }
            }
          },
          "messaging": {
            "properties": {
              "system": { "type": "keyword" },
              "destination": { "properties": { "name": { "type": "keyword" } } },
              "message": { "properties": { "id": { "type": "keyword" } } },
              "event": { "properties": { "type": "keyword" } },
              "kafka": {
                "properties": {
                  "offset": { "type": "long" },
                  "consumer": { "properties": { "group": { "type": "keyword" } } }
                }
              }
            }
          },
          "error": {
            "properties": {
              "type": { "type": "keyword" },
              "message": { "type": "text" },
              "stack_trace": { "type": "text" }
            }
          },
          "app": {
            "properties": {
              "locale": { "type": "keyword" },
              "api": {
                "properties": {
                  "code": { "type": "integer" },
                  "success": { "type": "boolean" }
                }
              },
              "gateway": {
                "properties": {
                  "route_id": { "type": "keyword" },
                  "target_uri": { "type": "keyword" }
                }
              },
              "auth": {
                "properties": {
                  "identifier_masked": { "type": "keyword" },
                  "token_type": { "type": "keyword" },
                  "failure_reason": { "type": "keyword" }
                }
              },
              "user": {
                "properties": {
                  "target_id": { "type": "keyword" },
                  "result_count": { "type": "integer" }
                }
              },
              "rate_limit": {
                "properties": {
                  "capacity": { "type": "integer" },
                  "window_sec": { "type": "integer" }
                }
              },
              "storage": {
                "properties": {
                  "node": {
                    "properties": {
                      "id": { "type": "long" },
                      "parent_id": { "type": "long" },
                      "type": { "type": "keyword" },
                      "status": { "type": "keyword" },
                      "batch_id": { "type": "keyword" },
                      "count": { "type": "integer" }
                    }
                  },
                  "file": {
                    "properties": {
                      "mime_type": { "type": "keyword" },
                      "size_bytes": { "type": "long" },
                      "hash_sha256": { "type": "keyword" }
                    }
                  },
                  "upload": {
                    "properties": {
                      "mode": { "type": "keyword" },
                      "part_count": { "type": "integer" }
                    }
                  },
                  "minio": {
                    "properties": {
                      "bucket": { "type": "keyword" },
                      "object_key": { "type": "keyword" }
                    }
                  },
                  "quota": {
                    "properties": {
                      "current_bytes": { "type": "long" },
                      "max_bytes": { "type": "long" },
                      "requested_bytes": { "type": "long" },
                      "usage_pct": { "type": "double" }
                    }
                  },
                  "zip": {
                    "properties": {
                      "file_count": { "type": "integer" },
                      "total_bytes": { "type": "long" },
                      "skipped_count": { "type": "integer" }
                    }
                  },
                  "share": {
                    "properties": {
                      "scope": { "type": "keyword" },
                      "permission": { "type": "keyword" }
                    }
                  },
                  "outbox": {
                    "properties": {
                      "id": { "type": "keyword" },
                      "retry_count": { "type": "integer" }
                    }
                  }
                }
              },
              "agent": {
                "properties": {
                  "conversation_id": { "type": "keyword" },
                  "turn_id": { "type": "keyword" },
                  "turn_number": { "type": "integer" },
                  "routed_to_agent": { "type": "boolean" },
                  "cancelled": { "type": "boolean" },
                  "intent": {
                    "properties": {
                      "action": { "type": "keyword" },
                      "category": { "type": "keyword" },
                      "confidence": { "type": "double" },
                      "bypass_reason": { "type": "keyword" }
                    }
                  },
                  "llm": {
                    "properties": {
                      "purpose": { "type": "keyword" },
                      "model": { "type": "keyword" },
                      "input_tokens": { "type": "integer" },
                      "output_tokens": { "type": "integer" },
                      "total_tokens": { "type": "integer" },
                      "latency_ms": { "type": "long" }
                    }
                  },
                  "tool": {
                    "properties": {
                      "name": { "type": "keyword" },
                      "call_id": { "type": "keyword" },
                      "tier": { "type": "keyword" },
                      "action_type": { "type": "keyword" },
                      "execution_order": { "type": "integer" },
                      "target_node_id": { "type": "keyword" }
                    }
                  },
                  "guardrail": {
                    "properties": {
                      "hitl_status": { "type": "keyword" },
                      "undo_status": { "type": "keyword" }
                    }
                  },
                  "memory": {
                    "properties": {
                      "rag_hit_count": { "type": "integer" },
                      "rag_top_score": { "type": "double" }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }'

echo "Creating Kibana Data View logs-agentic.*..."
curl -s -o /dev/null -X POST "${KIBANA_URL}/api/data_views/data_view" \
  -H "kbn-xsrf: true" \
  -H "Content-Type: application/json" \
  -d '{
    "data_view": {
      "id": "agentic-logs",
      "title": "logs-agentic.*",
      "name": "Agentic Cloud Logs",
      "timeFieldName": "@timestamp"
    }
  }' || true

echo "ELK initialization completed."
