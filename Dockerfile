# Stage 1: Build client
# WHY node:22-slim (not alpine): Tailwind v4 / lightningcss ship native binaries
# and the musl variants are a recurring source of build breakage. Debian slim
# keeps glibc and costs a few tens of MB.
FROM node:22-slim AS client-build
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
# WHY: Vite inlines VITE_* env vars at build time via import.meta.env. The
# client ID must be present during `npm run build`, not at container runtime --
# setting it in compose `environment:` would silently produce a build with an
# empty client ID and a login button that does nothing.
ARG VITE_GOOGLE_CLIENT_ID
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
RUN npm run build

# Stage 2: Build server
FROM node:22-slim AS server-build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src/ src/
COPY drizzle/ drizzle/
RUN npx tsc

# Stage 3: Production
FROM node:22-slim
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY --from=server-build /app/dist ./dist
# WHY: drizzle/ (including meta/_journal.json) must be in the image -- the
# migrator loads migrations from ./drizzle at startup and crash-loops without
# the journal file. meta/ is tracked in git deliberately.
COPY --from=server-build /app/drizzle ./drizzle
# WHY: Express serves the SPA from ../client/dist relative to dist/index.js.
# Without this the API works but every page load 404s.
COPY --from=client-build /app/client/dist ./client/dist

ENV NODE_ENV=production
EXPOSE 3400

CMD ["node", "dist/index.js"]
