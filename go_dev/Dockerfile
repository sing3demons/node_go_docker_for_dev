FROM golang:1.24.8-alpine AS builder

RUN apk add --no-cache git

# Best practice env
ENV CGO_ENABLED=0 \
    GOOS=linux \
    GOARCH=amd64

WORKDIR /app

# Copy go mod files (better cache)
COPY go.mod ./
# COPY go.sum ./
RUN go mod download

# Copy source
COPY . .

# Build the binary
RUN go build -trimpath -ldflags="-w -s -X main.buildcommit=`git rev-parse --short HEAD` -X main.buildtime=`date "+%Y-%m-%dT%H:%M:%S%Z:00"`" -o server .


# =========================
# 2. Runtime Stage
# =========================
FROM alpine:3.20

# Create non-root user
RUN adduser -D appuser

WORKDIR /app

# Copy binary only
COPY --from=builder /app/server .

USER appuser

# Default port from your code
EXPOSE 8080

CMD ["./server"]
