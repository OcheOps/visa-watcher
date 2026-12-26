# One image, three binaries: run with `api`, `watcher` or `notifier` as the command.
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY internal ./internal
COPY migrations ./migrations
COPY services ./services
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/api ./services/api \
 && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/watcher ./services/watcher \
 && CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/notifier ./services/notifier

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/ /usr/local/bin/
# tzdata for DEFAULT_TIMEZONE
COPY --from=build /usr/local/go/lib/time/zoneinfo.zip /zoneinfo.zip
ENV ZONEINFO=/zoneinfo.zip
USER nonroot:nonroot
EXPOSE 8080 9090
ENTRYPOINT []
CMD ["api"]
