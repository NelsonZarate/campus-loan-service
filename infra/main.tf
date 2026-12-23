locals {
  #Resource Group (rg-campus-loan-test)
  rg_name       = "rg-${var.project}-${var.environment}"
  base_name     = "${var.project}-${var.environment}"
  global_suffix = "${var.project}-${var.environment}-${var.student_id}"
}

# Resource Group (rg-campus-loan-test)
resource "azurerm_resource_group" "this" {
  name     = local.rg_name
  location = var.location

  lifecycle {
    precondition {
      condition     = terraform.workspace == var.environment
      error_message = "Select the workspace matching the environment in the variable file."
    }
  }
}

# Log Analytics Workspace (law-campus-loan-test)
resource "azurerm_log_analytics_workspace" "this" {
  name                = "law-${local.base_name}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  sku                 = "PerGB2018"
  retention_in_days   = var.log_retention_days
}

# Application Insights (appi-campus-loan-test)
resource "azurerm_application_insights" "this" {
  name                = "appi-${local.base_name}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  workspace_id        = azurerm_log_analytics_workspace.this.id
  application_type    = "web"
}
