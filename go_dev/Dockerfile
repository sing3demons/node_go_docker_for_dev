FROM golang:1.24.8-alpine AS builder
RUN apk add --no-cache git

WORKDIR /app

COPY go.mod go.sum ./
RUN go mod download

COPY . .

# ต้องประกาศ ARG ก่อนใช้!
ARG COMMIT=dev
ARG BUILDTIME=unknown

RUN go build -trimpath -ldflags="\
    -w -s \
    -X main.buildcommit=$COMMIT \
    -X main.buildtime=$BUILDTIME" \
    -o server .

# =========================
# 2. Runtime Stage
# =========================
FROM alpine:3.20

# Create non-root user
RUN adduser -D appuser \
    && mkdir -p /app/uploads \
    && chown -R appuser:appuser /app

WORKDIR /app

# Copy binary only
COPY --from=builder /app/server .

USER appuser

# Default port from your code
EXPOSE 8080

CMD ["./server"]