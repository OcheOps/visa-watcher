TEST_DB  ?= postgres://visawatcher:visawatcher@localhost:5432/visawatcher?sslmode=disable
TEST_RDB ?= redis://localhost:6379/0

.PHONY: up down logs test test-integration vet extension

up:            ## Build and start the full local stack (API on :8080, Mailpit UI on :8025)
	docker compose up -d --build

down:
	docker compose down

logs:
	docker compose logs -f api watcher notifier

vet:
	go vet ./...

test:          ## Unit tests only (no Postgres/Redis needed)
	go test ./...

test-integration: ## Unit + integration tests against the compose Postgres/Redis
	docker compose up -d postgres redis
	VW_TEST_DATABASE_URL='$(TEST_DB)' VW_TEST_REDIS_URL='$(TEST_RDB)' go test -count=1 ./...

extension:
	cd apps/extension && npm ci && npm run typecheck && npm test && npm run build
