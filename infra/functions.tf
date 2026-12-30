locals {
  functions_location = coalesce(var.functions_location, var.location)

  cors_allowed_origins = concat(
    ["https://${azurerm_storage_account.web.primary_web_host}"],
    var.environment == "test" ? ["http://localhost:5173"] : []
  )

  # Base App Settings shared by all 3 microservices
  common_function_app_settings = {
    NODE_ENV       = var.environment == "prod" ? "production" : var.environment
    AUTH0_DOMAIN   = var.auth0_domain
    AUTH0_AUDIENCE = var.auth0_audience
  }
}

# ==============================================================================
# 1. Storage Accounts + Deployment Blob Containers (1 isolated per microservice)
#    Naming: <= 24 lowercase alphanumeric chars (e.g. stcattestg6561495)
# ==============================================================================
resource "azurerm_storage_account" "catalogue" {
  name                     = "stcat${var.environment}${var.student_id}"
  resource_group_name      = azurerm_resource_group.this.name
  location                 = local.functions_location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  min_tls_version          = "TLS1_2"
}

resource "azurerm_storage_container" "catalogue_deployments" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.catalogue.id
  container_access_type = "private"
}

resource "azurerm_storage_account" "loan" {
  name                     = "stloan${var.environment}${var.student_id}"
  resource_group_name      = azurerm_resource_group.this.name
  location                 = local.functions_location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  min_tls_version          = "TLS1_2"
}

resource "azurerm_storage_container" "loan_deployments" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.loan.id
  container_access_type = "private"
}

resource "azurerm_storage_account" "notification" {
  name                     = "stnotif${var.environment}${var.student_id}"
  resource_group_name      = azurerm_resource_group.this.name
  location                 = local.functions_location
  account_tier             = "Standard"
  account_replication_type = "LRS"
  min_tls_version          = "TLS1_2"
}

resource "azurerm_storage_container" "notification_deployments" {
  name                  = "deployments"
  storage_account_id    = azurerm_storage_account.notification.id
  container_access_type = "private"
}

# ==============================================================================
# 2. Flex Consumption Service Plans (FC1 - Linux)
# ==============================================================================
resource "azurerm_service_plan" "catalogue" {
  name                = "asp-cat-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = local.functions_location
  os_type             = "Linux"
  sku_name            = "FC1"
}

resource "azurerm_service_plan" "loan" {
  name                = "asp-loan-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = local.functions_location
  os_type             = "Linux"
  sku_name            = "FC1"
}

resource "azurerm_service_plan" "notification" {
  name                = "asp-notif-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = local.functions_location
  os_type             = "Linux"
  sku_name            = "FC1"
}

# ==============================================================================
# 3. Function App: campus-device-catalogue-service (Optional warm scaling)
#    Name <= 32 chars to prevent Azure Functions Host ID collision
# ==============================================================================
resource "azurerm_function_app_flex_consumption" "catalogue" {
  name                = "func-cat-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = local.functions_location
  service_plan_id     = azurerm_service_plan.catalogue.id

  # Azure records the Application Insights link with a lower-case provider name.
  tags = {
    "hidden-link: /app-insights-resource-id" = replace(azurerm_application_insights.this.id, "Microsoft.Insights", "microsoft.insights")
  }

  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.catalogue.primary_blob_endpoint}${azurerm_storage_container.catalogue_deployments.name}"
  storage_authentication_type = "StorageAccountConnectionString"
  storage_access_key          = azurerm_storage_account.catalogue.primary_access_key

  runtime_name           = "node"
  runtime_version        = "22"
  maximum_instance_count = 40
  instance_memory_in_mb  = var.function_instance_memory_mb
  https_only             = true

  # Optional warm HTTP scaling for user-facing Catalogue API
  dynamic "always_ready" {
    for_each = var.warm_instance_count > 0 ? [1] : []
    content {
      name           = "http"
      instance_count = var.warm_instance_count
    }
  }

  site_config {
    minimum_tls_version                    = "1.2"
    application_insights_connection_string = azurerm_application_insights.this.connection_string

    cors {
      allowed_origins = local.cors_allowed_origins
    }
  }

  app_settings = merge(local.common_function_app_settings, {
    COSMOS_ENDPOINT      = azurerm_cosmosdb_account.cosmos.endpoint
    COSMOS_KEY           = azurerm_cosmosdb_account.cosmos.primary_key
    COSMOS_DATABASE_NAME = azurerm_cosmosdb_sql_database.device_inventory.name
    INTERNAL_SERVICE_KEY = var.internal_service_key
  })
}

# ==============================================================================
# 4. Function App: campus-notification-service (0..N scale-to-zero)
#    Defined before Loan so Loan can reference its default_hostname cleanly
# ==============================================================================
resource "azurerm_function_app_flex_consumption" "notification" {
  name                = "func-notif-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = local.functions_location
  service_plan_id     = azurerm_service_plan.notification.id

  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.notification.primary_blob_endpoint}${azurerm_storage_container.notification_deployments.name}"
  storage_authentication_type = "StorageAccountConnectionString"
  storage_access_key          = azurerm_storage_account.notification.primary_access_key

  runtime_name           = "node"
  runtime_version        = "22"
  maximum_instance_count = 40
  instance_memory_in_mb  = var.function_instance_memory_mb
  https_only             = true

  # No always_ready block => 0..N scale-to-zero for async Notifications

  site_config {
    minimum_tls_version                    = "1.2"
    application_insights_connection_string = azurerm_application_insights.this.connection_string

    cors {
      allowed_origins = local.cors_allowed_origins
    }
  }

  app_settings = merge(local.common_function_app_settings, {
    COSMOS_ENDPOINT         = azurerm_cosmosdb_account.cosmos.endpoint
    COSMOS_KEY              = azurerm_cosmosdb_account.cosmos.primary_key
    COSMOS_DATABASE_NAME    = azurerm_cosmosdb_sql_database.notification_db.name
    INTERNAL_SERVICE_KEY    = var.internal_service_key
    CATALOGUE_SERVICE_URL   = "https://${azurerm_function_app_flex_consumption.catalogue.default_hostname}"
    AUTH0_M2M_CLIENT_ID     = var.auth0_m2m_client_id
    AUTH0_M2M_CLIENT_SECRET = var.auth0_m2m_client_secret
    EMAIL_PROVIDER          = "resend"
    RESEND_FROM_EMAIL       = var.resend_from_email
    RESEND_API_KEY          = var.resend_api_key
  })
}

# ==============================================================================
# 5. Function App: campus-loan-service (Optional warm scaling)
# ==============================================================================
resource "azurerm_function_app_flex_consumption" "loan" {
  name                = "func-loan-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = local.functions_location
  service_plan_id     = azurerm_service_plan.loan.id

  storage_container_type      = "blobContainer"
  storage_container_endpoint  = "${azurerm_storage_account.loan.primary_blob_endpoint}${azurerm_storage_container.loan_deployments.name}"
  storage_authentication_type = "StorageAccountConnectionString"
  storage_access_key          = azurerm_storage_account.loan.primary_access_key

  runtime_name           = "node"
  runtime_version        = "22"
  maximum_instance_count = 40
  instance_memory_in_mb  = var.function_instance_memory_mb
  https_only             = true

  # Optional warm HTTP scaling for user-facing Loan API
  dynamic "always_ready" {
    for_each = var.warm_instance_count > 0 ? [1] : []
    content {
      name           = "http"
      instance_count = var.warm_instance_count
    }
  }

  site_config {
    minimum_tls_version                    = "1.2"
    application_insights_connection_string = azurerm_application_insights.this.connection_string

    cors {
      allowed_origins = local.cors_allowed_origins
    }
  }

  app_settings = merge(
    local.common_function_app_settings,
    {
      COSMOS_ENDPOINT          = azurerm_cosmosdb_account.cosmos.endpoint
      COSMOS_KEY               = azurerm_cosmosdb_account.cosmos.primary_key
      COSMOS_DATABASE_NAME     = azurerm_cosmosdb_sql_database.loan_db.name
      INTERNAL_SERVICE_KEY     = var.internal_service_key
      CATALOGUE_SERVICE_URL    = "https://${azurerm_function_app_flex_consumption.catalogue.default_hostname}"
      NOTIFICATION_SERVICE_URL = "https://${azurerm_function_app_flex_consumption.notification.default_hostname}"
    },
    # The JWT verifier derives the claim from the audience unless overridden.
    trimspace(var.auth0_roles_claim) != "" ? { AUTH0_ROLES_CLAIM = trimspace(var.auth0_roles_claim) } : {}
  )
}
