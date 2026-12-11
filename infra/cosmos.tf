# 1. Cosmos DB Account Loan Service (DeviceLoanDB)
resource "azurerm_cosmosdb_account" "loan" {
  name                = "cosmos-${var.project}-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  offer_type          = "Standard"
  kind                = "GlobalDocumentDB"

  local_authentication_enabled = true

  capabilities {
    name = "EnableServerless"
  }

  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = azurerm_resource_group.this.location
    failover_priority = 0
    zone_redundant    = false
  }
}

resource "azurerm_cosmosdb_sql_database" "loan_db" {
  name                = "DeviceLoanDB"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.loan.name
}

# 2. Cosmos DB Account Notification Service (NotificationDB - Database-per-Service)
resource "azurerm_cosmosdb_account" "notification" {
  name                = "cosmos-campus-notif-${var.environment}-${var.student_id}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  offer_type          = "Standard"
  kind                = "GlobalDocumentDB"

  local_authentication_enabled = true

  capabilities {
    name = "EnableServerless"
  }

  consistency_policy {
    consistency_level = "Session"
  }

  geo_location {
    location          = azurerm_resource_group.this.location
    failover_priority = 0
    zone_redundant    = false
  }
}

resource "azurerm_cosmosdb_sql_database" "notification_db" {
  name                = "NotificationDB"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.notification.name
}

resource "azurerm_cosmosdb_sql_container" "device_models" {
  name                = "DeviceModels"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.loan.name
  database_name       = azurerm_cosmosdb_sql_database.loan_db.name
  partition_key_paths = ["/id"]
}

resource "azurerm_cosmosdb_sql_container" "physical_devices" {
  name                = "PhysicalDevices"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.loan.name
  database_name       = azurerm_cosmosdb_sql_database.loan_db.name
  partition_key_paths = ["/modelId"]
}

resource "azurerm_cosmosdb_sql_container" "loan_reservations" {
  name                = "LoanReservations"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.loan.name
  database_name       = azurerm_cosmosdb_sql_database.loan_db.name
  partition_key_paths = ["/userId"]
}

resource "azurerm_cosmosdb_sql_container" "waitlist_subscriptions" {
  name                = "WaitlistSubscriptions"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.loan.name
  database_name       = azurerm_cosmosdb_sql_database.loan_db.name
  partition_key_paths = ["/modelId"]
}

resource "azurerm_cosmosdb_sql_container" "notification_logs" {
  name                = "NotificationLogs"
  resource_group_name = azurerm_resource_group.this.name
  account_name        = azurerm_cosmosdb_account.notification.name
  database_name       = azurerm_cosmosdb_sql_database.notification_db.name
  partition_key_paths = ["/userId"]
}