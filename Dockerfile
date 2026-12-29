FROM node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --include=dev

COPY . .
ARG PUBLIC_SITE_URL=https://242places.com
ENV PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
RUN npm run build:site && npm prune --omit=dev --ignore-scripts

FROM node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d AS runtime
WORKDIR /app
ARG PUBLIC_SITE_URL=https://242places.com
ENV NODE_ENV=production \
    PORT=3000 \
    API_RATE_LIMIT_MAX=600 \
    PUBLIC_SITE_URL=${PUBLIC_SITE_URL}

COPY --from=build /app /app
RUN mkdir -p apps/web/.next/cache && chown -R node:node apps/web/.next/cache
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT??'3000')+'/health/ready').then(response=>{if(!response.ok)process.exit(1)}).catch(()=>process.exit(1))"]

CMD ["node", "scripts/serve-site.mjs"]
