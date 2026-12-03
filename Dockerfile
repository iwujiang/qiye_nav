FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=42761
COPY --from=build /app/.output ./.output
COPY --from=build /app/scripts/reset-admin-password.mjs ./scripts/reset-admin-password.mjs
RUN mkdir -p /app/.data && chown -R node:node /app
USER node
VOLUME ["/app/.data"]
EXPOSE 42761
CMD ["node", ".output/server/index.mjs"]
