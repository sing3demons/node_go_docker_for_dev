# node-dokcer


```
docker build -t my-node24-app:1.0.0 .
docker run -p 3000:3000 my-node24-app:1.0.0
curl localhost:3000/healthz
```

```
docker build -t my-node24-app:1.0.0 .
docker run -p 3000:3000 -e PORT=3000 -e MONGO_URI=mongodb://host.docker.internal:27017 -e HOSTNAME=localhost my-node24-app:1.1.0
```

```
    openssl genrsa -out keys/private.pem 2048
    openssl rsa -in keys/private.pem -pubout -out keys/public.pem
```