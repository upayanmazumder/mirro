SHELL := /bin/bash
.DEFAULT_GOAL := help

MISE := mise exec --
# CI jobs install only the tools they use. mise exec would otherwise install every other pinned tool first.
MISE_PREINSTALLED := $(if $(CI),MISE_EXEC_AUTO_INSTALL=false )mise exec --
COMPOSE := docker compose --env-file .env -f deploy/compose/compose.yaml
COMPOSE_DEV := $(COMPOSE) -f deploy/compose/compose.dev.yaml
COMPOSE_ALL := $(COMPOSE) --profile tracing --profile ollama
HELM_CHART := deploy/helm/mirro
HELM_MISE := mise exec helm kubeconform kube-linter --
K8S_MISE := mise exec k3d kubectl helm --
BAKE := deploy/docker-bake.hcl
KUBE_VERSION := 1.34.0
CRD_SCHEMAS := https://raw.githubusercontent.com/datreeio/CRDs-catalog/main/{{.Group}}/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json
BASE_URL ?= http://localhost:8080
MODEL ?= qwen2.5:3b
LOAD_ARGS ?=

# Aggregate targets cover only the areas whose code exists, so they pass while later issues add services.
web_marker := apps/web/package.json
api_marker := services/api/go.mod
sync_marker := services/sync/Cargo.toml
worker_marker := services/ai-worker/src
contracts_marker := api/public/openapi.yaml proto
helm_marker := $(HELM_CHART)/Chart.yaml
PRESENT := $(foreach a,web api sync worker contracts helm,$(if $(wildcard $($(a)_marker)),$(a)))
IMAGES := $(foreach s,api sync ai-worker,$(if $(wildcard services/$(s)/Dockerfile),$(s)))
DEV_WATCH := $(if $(shell grep -l 'develop:' deploy/compose/compose.dev.yaml),--watch)

.PHONY: help
help: ## List the targets
	@grep -hE '^[a-zA-Z0-9_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  %-16s %s\n", $$1, $$2}'

.PHONY: setup
setup: ## Install the pinned toolchains, dependencies, and git hooks
	@command -v mise >/dev/null 2>&1 || { echo "mise is missing. Install it from https://mise.jdx.dev/getting-started.html"; exit 1; }
	@docker compose version >/dev/null 2>&1 || { echo "Docker Compose v2 is missing. Install it from https://docs.docker.com/compose/install/"; exit 1; }
	mise trust --yes
	mise install
	rustup show
	$(MISE) pnpm install --frozen-lockfile
	$(MISE) uv sync --directory services/ai-worker
	mise run helm-plugins
	$(MISE) lefthook install

.env:
	scripts/env.sh

.PHONY: env
env: .env ## Create .env from .env.example once (never overwrites)

.PHONY: gen
gen: ## Regenerate code from the catalogs, OpenAPI specs, and protobuf
ifneq ($(wildcard tools/codegen),)
	cd tools/codegen && $(MISE) go run .
endif
ifneq ($(wildcard api/public/openapi.yaml),)
	$(MISE) pnpm exec redocly bundle api/public/openapi.yaml -o api/.bundled/public.yaml
	$(MISE) pnpm exec redocly bundle api/internal/openapi.yaml -o api/.bundled/internal.yaml
ifneq ($(wildcard $(api_marker)),)
	cd services/api && $(MISE) oapi-codegen -config ../../api/public/oapi-codegen.yaml ../../api/.bundled/public.yaml
	cd services/api && $(MISE) oapi-codegen -config ../../api/internal/oapi-codegen.yaml ../../api/.bundled/internal.yaml
ifneq ($(wildcard services/api/sqlc.yaml),)
	cd services/api && $(MISE) sqlc generate
endif
	mkdir -p services/api/internal/apigen/spec services/api/internal/internalapigen/spec
	cp api/.bundled/public.yaml services/api/internal/apigen/spec/public.yaml
	cp api/.bundled/internal.yaml services/api/internal/internalapigen/spec/internal.yaml
endif
ifneq ($(wildcard apps/web/openapi-ts.config.ts),)
	$(MISE) pnpm --filter web exec openapi-ts
endif
ifneq ($(wildcard $(worker_marker)),)
	$(MISE) uvx --from datamodel-code-generator==0.115.0 --with ruff==0.17.8 datamodel-codegen --input api/.bundled/internal.yaml --input-file-type openapi --output-model-type pydantic_v2.BaseModel --disable-timestamp --formatters ruff-check ruff-format --enum-field-as-literal all --use-standard-collections --use-annotated --output services/ai-worker/src/mirro_worker/gen/internal_api.py
endif
endif
ifneq ($(wildcard buf.gen.yaml),)
	$(MISE) buf generate
	cd services/api && $(MISE) golangci-lint fmt internal/syncpb
# Python imports follow proto paths, so relocate them into the worker namespace.
	@src=services/ai-worker/src/mirro_worker/gen/mirro/sync/v1; \
	dst=services/ai-worker/src/mirro_worker/gen/sync/v1; \
	mkdir -p "$$dst"; \
	for name in sync_pb2.py sync_pb2.pyi sync_pb2_grpc.py; do \
		sed 's/mirro\.sync\.v1\.sync_pb2/mirro_worker.gen.sync.v1.sync_pb2/g; s/from mirro\.sync\.v1 import/from mirro_worker.gen.sync.v1 import/g' "$$src/$$name" > "$$dst/$$name" || exit 1; \
	done; \
	rm "$$src"/sync_pb2.py "$$src"/sync_pb2.pyi "$$src"/sync_pb2_grpc.py; \
	rmdir "$$src" "$${src%/v1}" "$${src%/sync/v1}"
endif
	$(MISE) pnpm exec prettier --write "api/**/*.yaml" "services/api/internal/apigen/spec/*.yaml" "services/api/internal/internalapigen/spec/*.yaml" "apps/web/src/api/gen/**/*.ts" "apps/web/src/api/*.gen.ts" "apps/web/openapi-ts.config.ts" "packages/board-model/src/*.gen.ts" "deploy/helm/mirro/files/*.yaml" docs/reference/configuration.md docs/reference/errors.md
# Prettier needs a second pass on Zod Mini chains such as z.coerce.bigint().check(), because the first pass is not stable.
	$(MISE) pnpm exec prettier --write "apps/web/src/api/gen/zod.gen.ts"
	$(MISE) uvx --from ruff==0.17.8 ruff format services/ai-worker/src/mirro_worker/gen
	$(MISE) uvx --from ruff==0.17.8 ruff check --fix services/ai-worker/src/mirro_worker/gen
	rustfmt --edition 2024 services/sync/src/gen/errors.rs
	cd services/api && $(MISE) golangci-lint fmt internal/apigen/apigen.gen.go internal/internalapigen/internalapigen.gen.go internal/apperr/catalog.gen.go internal/authz/capabilities.gen.go internal/board/templates.gen.go internal/*/db

.PHONY: dev
dev: .env ## Start the stack with hot reload (needs only Docker and make)
	$(COMPOSE_DEV) up --build $(DEV_WATCH)

.PHONY: stack
stack: .env ## Start the hardened runtime images in the background
	$(COMPOSE) up -d --build --wait

.PHONY: down
down: ## Stop the stack and keep the data volumes
	$(COMPOSE_ALL) down

.PHONY: reset
reset: ## Stop the stack and delete the data volumes (asks first)
	@read -r -p "Delete all local Mirro data? [y/N] " answer; [ "$$answer" = y ] || [ "$$answer" = Y ] || { echo "Canceled."; exit 1; }
	$(COMPOSE_ALL) down -v

.PHONY: logs
logs: ## Follow the stack logs
	$(COMPOSE_ALL) logs -f --tail=200

.PHONY: ollama-pull
ollama-pull: .env ## Pull a model into the ollama profile (MODEL=qwen2.5:3b)
	$(COMPOSE) --profile ollama up -d --wait ollama
	$(COMPOSE) --profile ollama exec ollama ollama pull $(MODEL)

.PHONY: migrate
migrate: ## Run the database migrations
	$(COMPOSE) run --rm api migrate

.PHONY: seed
seed: ## Seed the demo data
	$(COMPOSE) run --rm api seed

.PHONY: lint
lint: $(addprefix lint-,$(PRESENT)) ## Lint every area that exists

.PHONY: test
test: test-env $(addprefix test-,$(filter-out contracts,$(PRESENT))) ## Test every area that exists

.PHONY: test-env
test-env: ## Check local environment generation and file preservation
	scripts/env-test.sh

.PHONY: lint-web test-web web-check
lint-web:
	$(MISE) pnpm -r --if-present run lint
	$(MISE) pnpm -r --if-present run typecheck
	$(MISE) pnpm -r --if-present run knip
test-web:
	$(MISE) pnpm -r --if-present run test
web-check: lint-web test-web ## Lint, test, and build the web app and packages
	$(MISE) pnpm -r --if-present run build

.PHONY: brand
brand: ## Export the favicon, PWA icons, and share images from design/brand
	$(MISE) pnpm --filter web run brand

.PHONY: lint-api test-api api-check
lint-api:
	cd services/api && $(MISE_PREINSTALLED) golangci-lint fmt --diff ./...
	cd services/api && $(MISE_PREINSTALLED) golangci-lint run ./...
	cd services/api && $(MISE_PREINSTALLED) go mod tidy -diff
	cd services/api && dead="$$($(MISE_PREINSTALLED) deadcode -test ./...)" && { [ -z "$$dead" ] || { echo "$$dead"; exit 1; }; }
test-api:
	$(MISE_PREINSTALLED) scripts/with-test-infra.sh scripts/go-coverage.sh
api-check: lint-api test-api ## Lint and test the API service

.PHONY: lint-sync test-sync sync-check
lint-sync:
	cargo fmt --all --check
	cargo clippy --workspace --all-targets --locked -- -D warnings
	$(MISE_PREINSTALLED) cargo machete
test-sync:
	$(MISE_PREINSTALLED) scripts/with-test-infra.sh cargo llvm-cov --workspace --locked --fail-under-lines 80
sync-check: lint-sync test-sync ## Lint and test the Rust crates

.PHONY: lint-worker test-worker worker-check
lint-worker:
	cd services/ai-worker && $(MISE) uv sync --frozen
	cd services/ai-worker && $(MISE) uv run ruff check
	cd services/ai-worker && $(MISE) uv run ruff format --check
	cd services/ai-worker && $(MISE) uv run pyright
	cd services/ai-worker && $(MISE) uv run deptry src
	cd services/ai-worker && $(MISE) uv run vulture src --min-confidence 80
	cd services/ai-worker && $(MISE) uv run lint-imports
test-worker:
	cd services/ai-worker && $(MISE) uv run pytest
worker-check: lint-worker test-worker ## Lint and test the AI worker

.PHONY: lint-contracts contracts-check
lint-contracts:
	cd api && $(MISE) pnpm exec redocly lint
ifneq ($(wildcard buf.yaml),)
	$(MISE) buf lint
	$(MISE) buf format --diff --exit-code
endif
	node scripts/check-routes.mjs
contracts-check: lint-contracts ## Lint the contracts and check that generated files are current
	$(MAKE) gen
	git diff --exit-code

.PHONY: helm-plugins lint-helm test-helm helm-check
helm-plugins:
	@$(HELM_MISE) scripts/helm-plugins.sh

lint-helm:
	$(HELM_MISE) helm lint $(HELM_CHART) -f $(HELM_CHART)/values-local.yaml
	$(HELM_MISE) helm lint $(HELM_CHART) -f $(HELM_CHART)/values-prod.yaml -f $(HELM_CHART)/values-prod-images.yaml
	@out="$$(mktemp -d)" && trap 'rm -rf "$$out"' EXIT && \
	  $(HELM_MISE) helm template mirro $(HELM_CHART) -f $(HELM_CHART)/values-local.yaml > "$$out/local.yaml" && \
	  $(HELM_MISE) helm template mirro $(HELM_CHART) -f $(HELM_CHART)/values-prod.yaml -f $(HELM_CHART)/values-prod-images.yaml > "$$out/prod.yaml" && \
	  for f in "$$out/local.yaml" "$$out/prod.yaml"; do \
	    $(HELM_MISE) kubeconform -strict -summary -kubernetes-version $(KUBE_VERSION) -schema-location default -schema-location '$(CRD_SCHEMAS)' "$$f" && \
	    $(HELM_MISE) kube-linter lint "$$f" || exit 1; \
	  done
test-helm: helm-plugins
	$(HELM_MISE) helm unittest $(HELM_CHART)
helm-check: lint-helm test-helm ## Lint, validate, and test the Helm chart

.PHONY: e2e
e2e: stack ## Run the Playwright suite against the runtime stack
	E2E_BASE_URL=$${E2E_BASE_URL:-http://localhost:$(or $(shell sed -n 's/^MIRRO_WEB_PORT=//p' .env 2>/dev/null),5173)} \
		$(MISE) pnpm --filter web exec playwright test --project=chromium

.PHONY: load
load: ## Run load scenarios S1-S3 (LOAD_ARGS=... for one custom run)
	scripts/load.sh $(LOAD_ARGS)

.PHONY: images
images: ## Build every service's runtime image as mirro/<svc>:dev
	docker buildx bake -f $(BAKE) $(IMAGES)

.PHONY: k8s-cluster k8s-deploy k8s-local
k8s-cluster: ## Create the local k3d cluster when it is missing
	$(K8S_MISE) k3d cluster get mirro >/dev/null 2>&1 || $(K8S_MISE) k3d cluster create mirro -p "80:80@loadbalancer" --wait

k8s-deploy: .env ## Import the built images and install the chart into the k3d cluster
	$(K8S_MISE) k3d image import -c mirro $(addprefix mirro/,$(addsuffix :dev,$(IMAGES)))
	$(K8S_MISE) kubectl --context k3d-mirro create namespace mirro --dry-run=client -o yaml | $(K8S_MISE) kubectl --context k3d-mirro apply -f -
	$(K8S_MISE) kubectl --context k3d-mirro -n mirro create secret generic mirro-secrets --from-env-file=.env --dry-run=client -o yaml | $(K8S_MISE) kubectl --context k3d-mirro apply -f -
	$(K8S_MISE) helm upgrade --install mirro $(HELM_CHART) --kube-context k3d-mirro -n mirro --create-namespace -f $(HELM_CHART)/values-local.yaml --wait

k8s-local: .env ## Build the images and deploy the chart to a local k3d cluster
	@$(MAKE) k8s-cluster & cluster=$$!; $(MAKE) images; built=$$?; wait $$cluster || exit 1; exit $$built
	$(MAKE) k8s-deploy

.PHONY: k8s-local-down
k8s-local-down: ## Delete the local k3d cluster
	$(K8S_MISE) k3d cluster delete mirro

.PHONY: smoke
smoke: ## Run the evaluator smoke test (BASE_URL=http://localhost:8080)
	scripts/eval-smoke.sh $(BASE_URL)

.PHONY: verify
verify: lint test $(filter contracts-check helm-check,$(addsuffix -check,$(PRESENT))) images ## Run every check that CI runs
