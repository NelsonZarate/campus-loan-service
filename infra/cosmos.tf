# Cosmos DB Account (Serverless)
# Serverless uses offer_type = "Standard" with capabilities { name = "EnableServerless" }
resource "azurerm_cosmosdb_account" "cosmos" {
  name                = "cosmos-${var.project}-${var.environment}-${var.student_id}"
  location            = azurerm_resource_group.this.location
  resource_group_name = azurerm_resource_group.this.name
  offer_type          = "Standard"
  kind                = "GlobalDocumentDB"

  capabilities {
    name = "EnableServerless"
  }

  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = var.location
    failover_priority = 0
  }

  minimal_tls_version = "Tls12"

  local_authentication_enabled = true
}

# Device Inventory Database (Database-per-Service)
resource "azurerm_cosmosdb_sql_database" "device_inventory" {
  name                = "DeviceInventoryDB"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
}

# Loan Database (Database-per-Service) - Owned by campus-loan-service
resource "azurerm_cosmosdb_sql_database" "loan_db" {
  name                = "LoanDB"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
}

# Notification Database (Database-per-Service)
resource "azurerm_cosmosdb_sql_database" "notification_db" {
  name                = "NotificationDB"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
}

# Container: DeviceModels (Partition Key: /modelId)
resource "azurerm_cosmosdb_sql_container" "device_models" {
  name                = "DeviceModels"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
  database_name       = azurerm_cosmosdb_sql_database.device_inventory.name
  partition_key_paths = ["/modelId"]
  default_ttl         = -1

  indexing_policy {
    indexing_mode = "consistent"
    included_path {
      path = "/*"
    }
  }
}

# Container: PhysicalDevices (Partition Key: /modelId)
resource "azurerm_cosmosdb_sql_container" "physical_devices" {
  name                = "PhysicalDevices"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
  database_name       = azurerm_cosmosdb_sql_database.device_inventory.name
  partition_key_paths = ["/modelId"]
  default_ttl         = -1

  indexing_policy {
    indexing_mode = "consistent"
    included_path {
      path = "/*"
    }
  }
}

# Container: LoanReservations (Partition Key: /studentId)
resource "azurerm_cosmosdb_sql_container" "loan_reservations" {
  name                = "LoanReservations"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
  database_name       = azurerm_cosmosdb_sql_database.loan_db.name
  partition_key_paths = ["/studentId"]
  default_ttl         = -1

  indexing_policy {
    indexing_mode = "consistent"
    included_path {
      path = "/*"
    }
  }
}

# Container: WaitlistSubscriptions (Partition Key: /modelId)
resource "azurerm_cosmosdb_sql_container" "waitlist_subscriptions" {
  name                = "WaitlistSubscriptions"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.cosmos.name
  database_name       = azurerm_cosmosdb_sql_database.notification_db.name
  partition_key_paths = ["/modelId"]
  default_ttl         = -1

  indexing_policy {
    indexing_mode = "consistent"
    included_path {
      path = "/*"
    }
  }
}