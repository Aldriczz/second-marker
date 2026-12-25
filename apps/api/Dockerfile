# Build from the root of the repository: docker build -f apps/api/Dockerfile .
FROM node:26-alpine AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM manifests AS build
RUN npm ci --workspace apps/api --include-workspace-root --ignore-scripts
COPY apps/api apps/api
RUN npm run build --workspace apps/api

FROM manifests AS production-dependencies
RUN npm ci --workspace apps/api --omit=dev --ignore-scripts

FROM node:26-alpine
ENV NODE_ENV=production API_HOST=0.0.0.0 LOG_FORMAT=json
# Lets Node check the certificate of an RDS database. It is not used by any other database.
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/rds.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/rds.pem
WORKDIR /app/apps/api
COPY --from=production-dependencies /app/node_modules /app/node_modules
COPY --from=build /app/apps/api/dist dist
COPY apps/api/package.json ./
COPY apps/api/migrations migrations
# Nothing installs packages here, and most of the known holes of the base image are in npm.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
USER node
EXPOSE 3101
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:3101/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/main.js"]
