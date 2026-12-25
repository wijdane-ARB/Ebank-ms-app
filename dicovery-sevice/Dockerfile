FROM maven:3.9.16-eclipse-temurin-21@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320 AS maven-dist
FROM eclipse-temurin:21.0.13.1_2-jdk-jammy@sha256:22f88be5b263ffcbe2e2d70eeea13478a6010736146194f0bfb7f68d91d5bbf1 AS build
COPY --from=maven-dist /usr/share/maven /usr/share/maven
ENV MAVEN_HOME=/usr/share/maven
ENV PATH="${MAVEN_HOME}/bin:${PATH}"
RUN java -version && mvn -version
WORKDIR /src
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src/ src/
RUN mvn -B verify
FROM eclipse-temurin:21.0.13.1_2-jre-jammy@sha256:c49679030e6d840bd2ec87f6f0fe4bef44f788db4b80128c2b09f71563aa1a7f
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid 10001 app \
    && mkdir /data && chown 10001:10001 /data
COPY --from=build /src/target/*.jar /opt/ebank/app.jar
USER 10001:10001
ENTRYPOINT ["java","-XX:MaxRAMPercentage=70","-jar","/opt/ebank/app.jar"]
