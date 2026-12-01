FROM node:20-alpine

WORKDIR /app

# Copy package manifests and Prisma files required by postinstall (prisma generate)
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./

# Prisma 7 config reads DATABASE_URL at generate time; supply a build-time placeholder
RUN DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/transitops?schema=public" npm ci --omit=dev && npm cache clean --force

# Copy application source
COPY src ./src
COPY db ./db

# Run as non-root user provided by node:20-alpine
RUN chown -R node:node /app
USER node

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const port = process.env.PORT || 5000; fetch('http://127.0.0.1:' + port + '/health').then((res) => process.exit(res.ok ? 0 : 1)).catch(() => process.exit(1));"

CMD ["node", "src/server.js"]
