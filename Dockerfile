FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
COPY extensions/order-limits-validation/package.json extensions/order-limits-validation/package.json

# Build tools (vite, typescript) are dev dependencies, so install everything,
# build, then drop the dev dependencies.
RUN npm ci

COPY . .

RUN npm run build && npm prune --omit=dev && npm cache clean --force

ENV NODE_ENV=production
EXPOSE 3000

# Starts the server (uses $PORT if set). No database, so no migrations.
CMD ["npm", "run", "start"]
