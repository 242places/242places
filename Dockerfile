FROM node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci --include=dev

COPY . .
ARG PUBLIC_SITE_URL=https://242places.com
ENV PUBLIC_SITE_URL=${PUBLIC_SITE_URL}
RUN NEXT_STANDALONE=1 npm run build:site
# Install from the lockfile in a clean tree with only the API workspace present.
RUN mkdir -p /runtime/apps/api && cp package*.json /runtime/ && cp apps/api/package.json /runtime/apps/api/ && cd /runtime && npm ci --offline --omit=dev --ignore-scripts

FROM node:24.18.0-bookworm-slim@sha256:6f7b03f7c2c8e2e784dcf9295400527b9b1270fd37b7e9a7285cf83b6951452d AS runtime
WORKDIR /app
ARG PUBLIC_SITE_URL=https://242places.com
ENV NEXT_STANDALONE=1 NODE_ENV=production \
    PORT=3000 \
    API_RATE_LIMIT_MAX=600 \
    PUBLIC_SITE_URL=${PUBLIC_SITE_URL}

COPY --from=build /app/apps/web/.next/standalone ./
COPY --from=build /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /app/apps/web/public ./apps/web/public
COPY --from=build /runtime/ ./
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/assets ./apps/api/assets
COPY --from=build /app/apps/api/package.json ./apps/api/
COPY --from=build /app/scripts/serve-site.mjs ./scripts/
COPY --from=build /app/dist ./dist
COPY --from=build /app/reference ./reference
COPY --from=build /app/media/photos.json ./media/
COPY --from=build /app/assets/brand ./assets/brand
COPY --from=build /app/package.json ./
RUN mkdir -p apps/web/.next/cache && chown -R node:node apps/web/.next/cache
USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT??'3000')+'/health/ready').then(response=>{if(!response.ok)process.exit(1)}).catch(()=>process.exit(1))"]

CMD ["node", "scripts/serve-site.mjs"]
