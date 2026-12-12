FROM node:20-alpine

WORKDIR /app

# Install build dependencies
COPY services/signaling-orchestrator/package*.json ./
RUN npm install

# Copy source code, config, and static web client
COPY services/signaling-orchestrator/tsconfig.json ./
COPY services/signaling-orchestrator/src/ ./src/
COPY services/client/ /app/client/

# Compile TypeScript
RUN npm run build

ENV CLIENT_DIR=/app/client
EXPOSE 8080

CMD ["npm", "start"]
