# syntax=docker/dockerfile:1

FROM node:20-alpine AS production

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY package.json package-lock.json* ./
RUN npm install --omit=dev --ignore-scripts

COPY index.html ./
COPY admin.html ./
COPY css ./css
COPY js ./js
COPY db ./db
COPY data ./data
COPY server.js ./

EXPOSE 3000

USER node

CMD ["npm", "start"]
