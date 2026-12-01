FROM node:22-alpine

WORKDIR /app

# Primero solo package.json: así Docker reutiliza la capa de dependencias si el código cambia
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY . .

ENV NODE_ENV=production \
    PORT=3000

EXPOSE 3000

# Usuario sin privilegios
USER node

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1

CMD ["node", "server.js"]
