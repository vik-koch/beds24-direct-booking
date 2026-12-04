FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# A site's own content folder, relative to the build context; the demo's by default.
ARG CONTENT_DIR=content/demo
RUN CONTENT_DIR=$CONTENT_DIR npm run build

# The server bundle carries its dependencies and serves the browser files beside it.
FROM node:24-alpine
# Alpine's fixes come before the Node image is rebuilt with them; npm, Yarn and Corepack never run
# here, and their bundled packages carry advisories of their own.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /opt/yarn-* /usr/local/bin/npm \
  /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/corepack
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/dist/beds24-direct-booking ./
USER node
EXPOSE 4000
CMD ["node", "server/server.mjs"]
