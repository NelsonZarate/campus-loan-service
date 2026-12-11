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
  default     = "test"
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