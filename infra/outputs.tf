output "resource_group_name" {
  value = azurerm_resource_group.this.name
}

output "cosmos_endpoint" {
  description = "Cosmos DB account endpoint"
  value       = azurerm_cosmosdb_account.cosmos.endpoint
}

output "cosmos_primary_key" {
  description = "Cosmos DB account primary key"
  value       = azurerm_cosmosdb_account.cosmos.primary_key
  sensitive   = true
}

output "cosmos_database_account_name" {
  description = "Cosmos DB account name"
  value       = azurerm_cosmosdb_account.cosmos.name
}

output "device_inventory_database_id" {
  description = "Device Inventory database name"
  value       = azurerm_cosmosdb_sql_database.device_inventory.name
}

output "loan_database_id" {
  description = "Loan database name"
  value       = azurerm_cosmosdb_sql_database.loan_db.name
}

output "notification_database_id" {
  description = "Notification database name"
  value       = azurerm_cosmosdb_sql_database.notification_db.name
}

output "app_insights_connection_string" {
  value     = azurerm_application_insights.this.connection_string
  sensitive = true
}