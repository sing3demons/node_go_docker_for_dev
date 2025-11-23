# go-docker

```
docker build -t go-server .
docker run -p 8080:8080 go-server
docker run -p 9000:9000 -e PORT=9000 go-server
```

```
docker build \                   
  --build-arg COMMIT="$(git rev-parse HEAD 2>/dev/null || echo dev)" \
  --build-arg BUILDTIME="$(date "+%Y-%m-%dT%H:%M:%S%z")" \
  -t go-server .
docker run -p 8080:8080 go-server
```

```
docker build -t go-server:1.1.0 .
docker run -p 8080:8080 -e PORT=8080 -e HOST=localhost -e JWT_ISSUER=http://localhost:3000/api/v1/auth -e WELL_KNOWN_JWKS_URL=http://host.docker.internal:3000/api/v1/auth/.well-known/jwks.json --name go-server go-server:1.1.0
```