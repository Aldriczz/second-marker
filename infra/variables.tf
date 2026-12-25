variable "region" {
  type    = string
  default = "ap-southeast-3" # Jakarta
}

variable "domain" {
  description = "Name of the app, as in marking.example.com. The certificate must be for it."
  type        = string
}

variable "alarm_email" {
  description = "Who gets a mail when something needs a person."
  type        = string
}

variable "certificate_arn" {
  description = "ACM certificate for the address of the app, in the same region."
  type        = string
}

variable "image_tag" {
  description = "Tag of the three images in ECR. Use a commit hash, never a tag that moves."
  type        = string

  validation {
    condition     = var.image_tag != "latest"
    error_message = "Use a fixed tag, so that a task that restarts runs the same code."
  }
}

variable "desired_count" {
  # No default. With 1, the first apply would start a task before any image exists. With 0, a later apply
  # without this value would stop the app.
  description = "Number of running tasks. 0 for the first apply, then 1. Two or more survive the loss of one availability zone."
  type        = number
}

variable "database_password_version" {
  description = "Raise this by one to create new database passwords. Then run the task \"migrate\" and restart the service."
  type        = number
  default     = 1
}
