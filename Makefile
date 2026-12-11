.PHONY: help install dev build lint test test-watch verify verify-infra infra-init infra-fmt infra-plan-test infra-apply-test infra-destroy-test infra-sync-local

# Comando padrão ao correr apenas 'make'
help:
	@echo "Comandos disponíveis:"
	@echo "  make install          - Instala dependências npm"
	@echo "  make dev              - Inicia Azure Functions localmente (func start)"
	@echo "  make build            - Compila TypeScript"
	@echo "  make lint             - Corre ESLint"
	@echo "  make test             - Corre testes unitários/integração (Vitest)"
	@echo "  make verify           - Executa typecheck, lint, test, build"
	@echo "  make verify-infra     - Valida Terraform (fmt, init, validate)"
	@echo "  make infra-plan-test  - Gera plano Terraform para o ambiente test"
	@echo "  make infra-apply-test - Aplica infraestrutura Terraform no ambiente test"
	@echo "  make infra-destroy-test - Destroi infraestrutura Terraform no ambiente test"
	@echo "  make infra-plan-staging - Gera plano Terraform para o ambiente staging"
	@echo "  make infra-apply-staging - Aplica infraestrutura Terraform no ambiente staging"
	@echo "  make infra-destroy-staging - Destroi infraestrutura Terraform no ambiente staging"
	@echo "  make infra-plan-prod - Gera plano Terraform para o ambiente prod"
	@echo "  make infra-apply-prod - Aplica infraestrutura Terraform no ambiente prod"
	@echo "  make infra-destroy-prod - Destroi infraestrutura Terraform no ambiente prod"

# ==========================================
# APPLICATION (Node.js / TypeScript / Func)
# ==========================================
install:
	npm ci

dev:
	npm run build && func start

build:
	npm run build

lint:
	npm run lint

test:
	npm test

test-watch:
	npm run test:watch

# Self-validation gate: typecheck, lint, test, build
verify:
	npm run typecheck
	npm run lint
	npm test
	npm run build

# ==========================================
# INFRASTRUCTURE (Terraform em ./infra)
# ==========================================
INFRA_DIR = infra

infra-init:
	terraform -chdir=$(INFRA_DIR) init

infra-fmt:
	terraform -chdir=$(INFRA_DIR) fmt -recursive

infra-format:
	terraform -chdir=$(INFRA_DIR) fmt -check -recursive

infra-validate:
	terraform -chdir=$(INFRA_DIR) validate

# Verify Terraform: fmt check, init (no backend), validate
verify-infra: infra-format infra-init infra-validate

# --- TEST ENVIRONMENT ---
infra-plan-test:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create test
	terraform -chdir=$(INFRA_DIR) plan -var-file="envs/test.tfvars"

infra-apply-test:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create test
	terraform -chdir=$(INFRA_DIR) apply -var-file="envs/test.tfvars"

infra-destroy-test:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create test
	terraform -chdir=$(INFRA_DIR) destroy -var-file="envs/test.tfvars"

infra-test: infra-plan-test infra-apply-test infra-sync-local

# --- STAGING ENVIRONMENT ---
infra-plan-staging:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create staging
	terraform -chdir=$(INFRA_DIR) plan -var-file="envs/staging.tfvars"

infra-apply-staging:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create staging
	terraform -chdir=$(INFRA_DIR) apply -var-file="envs/staging.tfvars"

infra-destroy-staging:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create staging
	terraform -chdir=$(INFRA_DIR) destroy -var-file="envs/staging.tfvars"

infra-staging: infra-plan-staging infra-apply-staging

# --- PRODUCTION ENVIRONMENT ---
infra-plan-prod:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create prod
	terraform -chdir=$(INFRA_DIR) plan -var-file="envs/prod.tfvars"

infra-apply-prod:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create prod
	terraform -chdir=$(INFRA_DIR) apply -var-file="envs/prod.tfvars"
infra-destroy-prod:
	terraform -chdir=$(INFRA_DIR) workspace select -or-create prod
	terraform -chdir=$(INFRA_DIR) destroy -var-file="envs/prod.tfvars"
infra-prod: infra-plan-prod infra-apply-prod

# --- SYNCHRONIZE LOCAL SETTINGS ---
infra-sync-local:
	@terraform -chdir=$(INFRA_DIR) workspace select test
	@echo "A sincronizar outputs do Terraform para local.settings.json..."
	@jq \
		--arg endpoint "$$(terraform -chdir=$(INFRA_DIR) output -raw cosmos_endpoint)" \
		--arg key "$$(terraform -chdir=$(INFRA_DIR) output -raw cosmos_primary_key)" \
		--arg insights "$$(terraform -chdir=$(INFRA_DIR) output -raw app_insights_connection_string)" \
		'.Values.COSMOS_ENDPOINT = $$endpoint | .Values.COSMOS_KEY = $$key | .Values.APPLICATIONINSIGHTS_CONNECTION_STRING = $$insights' \
		local.settings.example.json > local.settings.json
	@echo "local.settings.json atualizado com sucesso!"