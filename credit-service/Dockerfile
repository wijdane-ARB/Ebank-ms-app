FROM maven:3.9.12-eclipse-temurin-21 AS build
WORKDIR /opt/build
COPY pom.xml .
RUN mvn -B -ntp dependency:go-offline
COPY src src
RUN mvn -B -ntp package -DskipTests
FROM eclipse-temurin:21-jre
RUN groupadd -r ebank && useradd --no-log-init -r -g ebank ebank
WORKDIR /app
COPY --from=build /opt/build/target/credit-service-*.jar application.jar
USER ebank
EXPOSE 8058
ENTRYPOINT ["java","-XX:MaxRAMPercentage=70.0","-jar","application.jar"]
