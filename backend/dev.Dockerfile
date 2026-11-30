# syntax=docker/dockerfile:1.7

ARG GO_VERSION=1.26.11
ARG ALPINE_VERSION=3.24
ARG AIR_VERSION=v1.63.0
ARG GOOSE_VERSION=v3.27.3

FROM golang:${GO_VERSION}-alpine${ALPINE_VERSION}

ARG AIR_VERSION
ARG GOOSE_VERSION

RUN apk add --no-cache ca-certificates git tzdata \
    && addgroup -S -g 10001 rsp \
    && adduser -S -D -u 10001 -G rsp rsp \
    && install -d -o rsp -g rsp /workspace /go/pkg/mod /home/rsp/.cache/go-build \
    && GOBIN=/usr/local/bin go install "github.com/air-verse/air@${AIR_VERSION}" \
    && GOBIN=/usr/local/bin go install "github.com/pressly/goose/v3/cmd/goose@${GOOSE_VERSION}" \
    && chown -R rsp:rsp /go/pkg/mod /home/rsp/.cache/go-build

WORKDIR /workspace
COPY go.mod go.sum ./
# Keep downloaded modules in the image layer (not an ephemeral cache mount)
# so air does not re-download dependencies when dev containers start.
RUN go mod download \
    && chown -R rsp:rsp /go/pkg/mod /home/rsp/.cache/go-build

USER 10001:10001
ENV GOCACHE=/home/rsp/.cache/go-build
CMD ["air", "-c", "deploy/dev/air-api.toml"]
