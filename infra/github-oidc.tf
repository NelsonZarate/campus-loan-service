locals {
  # GitHub includes immutable owner and repository IDs in the OIDC subject.
  deployment_targets = {
    catalogue = {
      repository = "campus-device-catalogue-service@1482570268"
      scope      = azurerm_function_app_flex_consumption.catalogue.id
    }
    loan = {
      repository = "campus-loan-service@1491880403"
      scope      = azurerm_function_app_flex_consumption.loan.id
    }
    notification = {
      repository = "campus-notification-service@1482570556"
      scope      = azurerm_function_app_flex_consumption.notification.id
    }
    web = {
      repository = "campus-loan-web@1482569633"
      scope      = "${azurerm_storage_account.web.id}/blobServices/default/containers/$web"
    }
  }

  github_environment = var.environment == "prod" ? "production" : var.environment
}

resource "azurerm_user_assigned_identity" "github" {
  for_each            = local.deployment_targets
  name                = "id-github-${each.key}-${var.environment}"
  resource_group_name = azurerm_resource_group.this.name
  location            = azurerm_resource_group.this.location
  tags = {
    environment = var.environment
    project     = "campus-device-loan"
    purpose     = "github-actions-oidc"
    service     = each.key
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "azurerm_federated_identity_credential" "github" {
  for_each                  = local.deployment_targets
  name                      = "github-${each.key}-${var.environment}"
  user_assigned_identity_id = azurerm_user_assigned_identity.github[each.key].id
  issuer                    = "https://token.actions.githubusercontent.com"
  audience                  = ["api://AzureADTokenExchange"]
  subject                   = "repo:NelsonZarate@183545669/${each.value.repository}:environment:${local.github_environment}"
}

resource "azurerm_role_assignment" "github" {
  for_each             = local.deployment_targets
  scope                = each.value.scope
  role_definition_name = each.key == "web" ? "Storage Blob Data Contributor" : "Website Contributor"
  principal_id         = azurerm_user_assigned_identity.github[each.key].principal_id
  principal_type       = "ServicePrincipal"

  depends_on = [azurerm_storage_account_static_website.web]
}
