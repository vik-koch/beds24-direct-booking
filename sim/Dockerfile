FROM node:24-alpine
# Alpine's fixes come before the Node image is rebuilt with them; npm, Yarn and Corepack never run
# here, and their bundled packages carry advisories of their own.
RUN apk upgrade --no-cache && rm -rf /usr/local/lib/node_modules /opt/yarn-* /usr/local/bin/npm \
  /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/corepack
WORKDIR /sim
COPY . .
USER node
EXPOSE 4300
CMD ["node", "server.ts"]
