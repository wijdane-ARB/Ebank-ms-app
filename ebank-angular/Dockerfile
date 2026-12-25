FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.28.0-alpine
ENV EBANK_KEYCLOAK_URL=http://localhost:18089 \
    EBANK_GATEWAY_URL=http://gateway:9999 \
    NGINX_ENVSUBST_FILTER=^EBANK_
COPY --from=build /app/dist/ebank-angular/browser/ /usr/share/nginx/html/
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY runtime.config.template /etc/ebank/runtime.config.template
COPY --chmod=755 docker-runtime.sh /docker-entrypoint.d/25-ebank-runtime.sh
EXPOSE 80
