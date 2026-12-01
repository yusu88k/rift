# Production image: builds the client and serves it + Socket.io on one port.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY src/shared ./src/shared
COPY --from=build /app/dist ./dist
EXPOSE 3001
CMD ["node", "server/index.js"]
