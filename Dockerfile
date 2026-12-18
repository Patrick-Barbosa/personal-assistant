# Tiba em produção: build do Vite + backend Python stdlib no mesmo container.
# Build:  docker build -t tiba .
# Rodar:  docker run -p 8000:8000 -v tiba-data:/data \
#         -e DEEPSEEK_API_KEY=... -e GROQ_API_KEY=... -e TIBA_PASSWORD=... tiba

# --- Frontend (Vite) ---
FROM node:22-slim AS web
WORKDIR /app
RUN npm install -g pnpm@12.5.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN pnpm build

# --- Backend (Python stdlib, sem pip) ---
FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    BACKEND_HOST=0.0.0.0 \
    BACKEND_PORT=8000 \
    SERVE_STATIC=1 \
    DB_PATH=/data/cache.db \
    ANEXOS_DIR=/data/anexos \
    AUTH_DB_PATH=/data/auth.db \
    USERS_DIR=/data/users
COPY backend ./backend
COPY --from=web /app/dist ./dist
EXPOSE 8000
CMD ["python3", "-m", "backend.server"]
