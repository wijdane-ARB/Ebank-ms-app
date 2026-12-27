FROM maven:3.9.16-eclipse-temurin-21@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320 AS maven-dist
FROM eclipse-temurin:21.0.13.1_2-jdk-jammy@sha256:22f88be5b263ffcbe2e2d70eeea13478a6010736146194f0bfb7f68d91d5bbf1 AS build
COPY --from=maven-dist /usr/share/maven /usr/share/maven
ENV MAVEN_HOME=/usr/share/maven
ENV PATH="${MAVEN_HOME}/bin:${PATH}"
WORKDIR /opt/build
COPY pom.xml .
ARG MAVEN_PROFILE=
RUN if [ -n "$MAVEN_PROFILE" ]; then test "$MAVEN_PROFILE" = openai-provider && mvn -B -ntp -Popenai-provider dependency:go-offline; else mvn -B -ntp dependency:go-offline; fi
COPY src src
RUN if [ -n "$MAVEN_PROFILE" ]; then mvn -B -ntp -Popenai-provider verify; else mvn -B -ntp verify; fi
FROM eclipse-temurin:21.0.13.1_2-jre-jammy@sha256:c49679030e6d840bd2ec87f6f0fe4bef44f788db4b80128c2b09f71563aa1a7f
RUN groupadd -r ebank && useradd --no-log-init -r -g ebank ebank
WORKDIR /app
COPY --from=build /opt/build/target/ai-agent-service-*.jar application.jar
USER ebank
EXPOSE 8065
ENTRYPOINT ["java","-XX:MaxRAMPercentage=70.0","-jar","application.jar"]
