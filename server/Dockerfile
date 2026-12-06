FROM node:24-alpine

WORKDIR /app

COPY server/package*.json ./
RUN npm ci --omit=dev

COPY server/server.js ./server.js
COPY server/graphql.js ./graphql.js
COPY server/reports.js ./reports.js
COPY server/auth-middleware.js ./auth-middleware.js
COPY server/private-profile-sync.js ./private-profile-sync.js
COPY server/ai-provider-errors.js ./ai-provider-errors.js

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
