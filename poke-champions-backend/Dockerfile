# syntax=docker/dockerfile:1
# 部署（Cloud Run 需 amd64）：
#   docker build --platform linux/amd64 -t REGION-docker.pkg.dev/PROJECT/poke-repo/poke-api:TAG .
# 並設定 SPRING_PROFILES_ACTIVE=gcp、GCP_SQL_*、控制台掛接 Cloud SQL
#
# 建置階段固定在建置機器的原生架構（$BUILDPLATFORM）執行：jar 與 CPU 架構無關，
# 在 Apple Silicon 上不必用 QEMU 模擬 amd64 跑 Maven。只有執行階段使用目標架構（amd64）。
FROM --platform=$BUILDPLATFORM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /app

# 先只複製 pom.xml 下載相依套件：pom 沒變時這一層直接使用快取
# .mvn/maven.config 設定 HTTP 重試；外層再重試整個下載，避免 Maven Central 偶發網路錯誤讓建置失敗
COPY .mvn ./.mvn
COPY pom.xml .
RUN --mount=type=cache,target=/root/.m2 \
    for i in 1 2 3; do mvn -q -B dependency:go-offline && exit 0; echo "Maven 下載失敗（第 $i 次），15 秒後重試" >&2; sleep 15; done; exit 1

# 再複製原始碼編譯；~/.m2 使用 BuildKit 快取，跨建置保留已下載的套件與外掛。
# 固定 jar 內檔案時間（outputTimestamp），相依套件層內容才會每次相同、推送時可直接沿用。
COPY src ./src
RUN --mount=type=cache,target=/root/.m2 mvn -q -B -DskipTests \
    -Dproject.build.outputTimestamp=2026-01-01T00:00:00Z package

# 依 Spring Boot 的 layers.idx 拆層：相依套件（最大、很少變）→ loader → snapshot → 本專案程式碼（每次都變、很小）
RUN cp target/*.jar application.jar \
    && java -Djarmode=tools -jar application.jar extract --layers --destination extracted

# 使用 glibc 映像（非 Alpine），與 Cloud SQL Socket Factory 相容性較佳
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN groupadd --system spring && useradd --system --gid spring --no-create-home spring
USER spring:spring
COPY --from=build /app/extracted/dependencies/ ./
COPY --from=build /app/extracted/spring-boot-loader/ ./
COPY --from=build /app/extracted/snapshot-dependencies/ ./
COPY --from=build /app/extracted/application/ ./
# 埠號由 Cloud Run 的 PORT 提供；Spring 於 application-gcp.properties 讀取
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/application.jar"]
