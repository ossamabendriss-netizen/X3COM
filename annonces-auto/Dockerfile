FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production DONNEES=/donnees
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY public ./public
COPY navigateur ./navigateur
RUN mkdir /donnees && chown node /donnees
USER node
VOLUME /donnees
EXPOSE 8080
CMD ["node", "dist/web.js"]
