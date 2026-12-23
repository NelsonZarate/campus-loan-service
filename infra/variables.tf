variable "project" {
  description = "Project prefix for deterministic naming"
  type        = string
  default     = "campus-loan"
}

variable "student_id" {
  description = "Student ID suffix to guarantee globally unique Azure DNS names without random strings"
  type        = string
  default     = "g6561495"
}

variable "environment" {
  description = "Active deployment environment (test, staging, prod)"
  type        = string
  validation {
    condition     = contains(["test", "staging", "prod"], var.environment)
    error_message = "Choose test, staging or prod."
  }
}

variable "location" {
  description = "Azure region for all resources"
  type        = string
  default     = "spaincentral"
}

variable "log_retention_days" {
  description = "Retention period in days for Log Analytics"
  type        = number
  default     = 30
}

variable "functions_location" {
  description = "Azure region for Flex Consumption Function Apps (null reuses var.location)"
  type        = string
  default     = null
}

variable "warm_instance_count" {
  description = "Number of always-ready HTTP instances for user-facing APIs (zero allows scaling to zero)"
  type        = number
  default     = 0

  validation {
    condition     = floor(var.warm_instance_count) == var.warm_instance_count && var.warm_instance_count >= 0 && var.warm_instance_count <= 5
    error_message = "warm_instance_count must be between 0 and 5."
  }
}

variable "function_instance_memory_mb" {
  description = "Memory size (MB) per Flex Consumption instance (512, 2048, or 4096)"
  type        = number
  default     = 512

  validation {
    condition     = contains([512, 2048, 4096], var.function_instance_memory_mb)
    error_message = "function_instance_memory_mb must be 512, 2048, or 4096."
  }
}

variable "auth0_domain" {
  description = "Auth0 tenant domain for JWT validation (e.g. dev-xxxx.uk.auth0.com)"
  type        = string
  default     = ""
}

variable "auth0_audience" {
  description = "Auth0 API audience identifier"
  type        = string
  default     = ""
}

variable "auth0_roles_claim" {
  description = "Access token roles claim set by the Auth0 Action. Defaults to the API audience followed by /roles."
  type        = string
  default     = ""
}

variable "internal_service_key" {
  description = "Shared backend credential for x-service-key. Supply it in a private variable file or via TF_VAR_internal_service_key."
  type        = string
  sensitive   = true
  nullable    = false

  validation {
    condition     = can(regex("^[!-~]{32,}$", var.internal_service_key))
    error_message = "Use a random service key with at least 32 printable ASCII characters and no spaces."
  }
}

variable "resend_api_key" {
  description = "Resend API key for Notification Service (M2); pass via TF_VAR_resend_api_key"
  type        = string
  sensitive   = true
  default     = ""
}

variable "subscription_id" {
  description = "Azure subscription ID for the target environment"
  type        = string
}
