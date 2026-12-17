# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY drizzle ./drizzle
COPY deploy/api-entrypoint.sh ./deploy/api-entrypoint.sh
RUN chmod +x ./deploy/api-entrypoint.sh
USER node
EXPOSE 3001
ENTRYPOINT ["/app/deploy/api-entrypoint.sh"]
