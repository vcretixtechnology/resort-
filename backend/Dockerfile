# The image Render builds and runs, see README.md. It fits into the 512 MB of the free plan.
FROM eclipse-temurin:21-jdk AS build
WORKDIR /app
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN sed -i 's/\r$//' mvnw && chmod +x mvnw && ./mvnw -q -B dependency:go-offline
COPY src src
RUN ./mvnw -q -B package -DskipTests

FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system app
USER app
ENV MALLOC_ARENA_MAX=2
COPY --from=build /app/target/backend-*.jar app.jar
# Less than half of the memory for data leaves room for Java itself. Out of memory means a clean new start, not a backend that hangs.
CMD ["java", "-XX:MaxRAMPercentage=40", "-XX:ReservedCodeCacheSize=64m", "-Xss512k", "-XX:+UseSerialGC", "-XX:TieredStopAtLevel=1", "-XX:+ExitOnOutOfMemoryError", "-jar", "app.jar"]
