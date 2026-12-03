# the mocked source systems, run by docker-compose.yml: one image, each service its own start script
FROM node:22-alpine
WORKDIR /app
RUN npm install --global pnpm@10.2.1
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY tsconfig.json ./
COPY src ./src
