terraform {
  backend "azurerm" {
    resource_group_name  = "rg-campus-loan-tfstate"
    storage_account_name = "sttfstateg6561495"
    container_name       = "tfstate"
    key                  = "campus-loan.tfstate"

    use_azuread_auth = true
  }
}
