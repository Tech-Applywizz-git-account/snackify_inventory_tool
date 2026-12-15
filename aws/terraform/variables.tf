variable "aws_region" {
  type    = string
  default = "ap-south-1"
}

variable "project" {
  type    = string
  default = "snackify"
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.micro"
}

variable "db_username" {
  type    = string
  default = "snackify"
}

variable "db_password" {
  type      = string
  sensitive = true
}

variable "bills_bucket_name" {
  type = string
}

variable "spa_bucket_name" {
  type = string
}

variable "image_tag" {
  type    = string
  default = "latest"
}

variable "jwt_secret" {
  type      = string
  sensitive = true
}

variable "otp_hash_secret" {
  type      = string
  sensitive = true
}

variable "cron_secret" {
  type      = string
  sensitive = true
}

variable "print_agent_token" {
  type      = string
  sensitive = true
}

variable "allowed_origins" {
  type = string
}

variable "app_public_url" {
  type = string
}
