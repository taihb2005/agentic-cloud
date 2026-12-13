# ============================================================================
# storage-service  –  multi-stage build  (Gradle 9 / Spring Boot 4.1.1)
# Build context: repository root (backend/)
# ============================================================================

# ── Stage 1: Build ──────────────────────────────────────────────────────────
FROM eclipse-temurin:21-jdk AS builder

WORKDIR /app

# ---------- Gradle wrapper + properties (changes rarely → cached layer) -----
COPY gradlew .
COPY gradle ./gradle
COPY gradle.properties ./

# ---------- Root settings + version catalog --------------------------------
# Gradle 9 requires libs.versions.toml to be present before evaluating
# any build.gradle.kts that references the `libs` accessor.
COPY settings.gradle.kts ./

# ---------- Build-logic (convention plugins) --------------------------------
# build-logic/settings.gradle.kts reads ../gradle/libs.versions.toml,
# so the gradle/ dir (copied above) must already exist.
COPY build-logic ./build-logic

# ---------- All module build scripts (needed by Gradle to configure) --------
COPY common/build.gradle.kts          ./common/
COPY common-proto/build.gradle.kts    ./common-proto/
COPY api-gateway/build.gradle.kts     ./api-gateway/
COPY services/storage-service/build.gradle.kts ./services/storage-service/
COPY services/user-service/build.gradle.kts    ./services/user-service/
COPY services/agent-service/build.gradle.kts   ./services/agent-service/

RUN chmod +x gradlew

# ---------- Dependency resolution (cacheable layer) -------------------------
RUN ./gradlew :services:storage-service:dependencies --no-daemon --no-watch-fs

# ---------- Application source code ----------------------------------------
COPY common/src       ./common/src
COPY common-proto/src ./common-proto/src
COPY services/storage-service/src ./services/storage-service/src

# ---------- Build the fat JAR -----------------------------------------------
RUN ./gradlew :services:storage-service:bootJar -x test --no-daemon --no-watch-fs


# ── Stage 2: Runtime ───────────────────────────────────────────────────────
FROM eclipse-temurin:21-jre

WORKDIR /app

RUN groupadd --system appgroup \
    && useradd --system --gid appgroup appuser \
    && mkdir -p /var/log/storage-service \
    && chown -R appuser:appgroup /var/log/storage-service \
    && chmod 775 /var/log/storage-service

COPY --from=builder \
    /app/services/storage-service/build/libs/*.jar \
    ./app.jar

COPY --from=builder \
    /app/services/storage-service/build/agent/opentelemetry-javaagent.jar \
    ./opentelemetry-javaagent.jar

RUN chown appuser:appgroup /app/app.jar /app/opentelemetry-javaagent.jar

USER appuser

EXPOSE 8082

ENTRYPOINT ["java", "-javaagent:/app/opentelemetry-javaagent.jar", "-Dotel.instrumentation.common.logging.trace-id=trace.id", "-Dotel.instrumentation.common.logging.span-id=span.id", "-Dotel.instrumentation.common.logging.trace-flags=trace.flags", "-Dotel.logs.exporter=none", "-Duser.timezone=Asia/Ho_Chi_Minh", "-jar", "app.jar"]
