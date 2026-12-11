output "resource_group_name" {
  value = azurerm_resource_group.this.name
}

output "loan_cosmos_endpoint" {
  value = azurerm_cosmosdb_account.loan.endpoint
}

output "loan_cosmos_key" {
  value     = azurerm_cosmosdb_account.loan.primary_key
  sensitive = true
}

output "notification_cosmos_endpoint" {
  value = azurerm_cosmosdb_account.notification.endpoint
}

output "notification_cosmos_key" {
  value     = azurerm_cosmosdb_account.notification.primary_key
  sensitive = true
}

output "app_insights_connection_string" {
  value     = azurerm_application_insights.this.connection_string
  sensitive = true
}