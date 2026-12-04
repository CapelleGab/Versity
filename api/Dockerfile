FROM golang:1.24-alpine AS builder

WORKDIR /src
COPY go.mod ./
COPY api ./api
COPY cmd ./cmd

RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/versity-server ./cmd/versity-server

FROM gcr.io/distroless/static-debian12:nonroot

COPY --from=builder /out/versity-server /versity-server

EXPOSE 8080
ENTRYPOINT ["/versity-server"]
