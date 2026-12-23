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

output "catalogue_function_app_name" {
  description = "Device Catalogue Function App name (for CI/CD deployment)"
  value       = azurerm_function_app_flex_consumption.catalogue.name
}

output "catalogue_function_app_url" {
  description = "Device Catalogue Function App HTTPS base URL"
  value       = "https://${azurerm_function_app_flex_consumption.catalogue.default_hostname}"
}

output "loan_function_app_name" {
  description = "Loan Function App name (for CI/CD deployment)"
  value       = azurerm_function_app_flex_consumption.loan.name
}

output "loan_function_app_url" {
  description = "Loan Function App HTTPS base URL"
  value       = "https://${azurerm_function_app_flex_consumption.loan.default_hostname}"
}

output "notification_function_app_name" {
  description = "Notification Function App name (for CI/CD deployment)"
  value       = azurerm_function_app_flex_consumption.notification.name
}

output "notification_function_app_url" {
  description = "Notification Function App HTTPS base URL"
  value       = "https://${azurerm_function_app_flex_consumption.notification.default_hostname}"
}

output "web_storage_account_name" {
  description = "Storage Account name hosting campus-loan-web ($web container) for CI/CD upload"
  value       = azurerm_storage_account.web.name
}

output "static_web_app_url" {
  description = "HTTPS URL of the hosted campus-loan-web SPA"
  value       = "https://${azurerm_storage_account.web.primary_web_host}"
}

output "github_client_ids" {
  description = "Client ID for each GitHub Actions deployment identity in this workspace."
  value       = { for service, identity in azurerm_user_assigned_identity.github : service => identity.client_id }
}
