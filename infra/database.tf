# "ephemeral" and the "_wo" (write-only) arguments mean that the password goes to AWS and is never
# written to the state or the plan. A new value is sent only when the version number changes.
ephemeral "random_password" "database" {
  length  = 32
  special = false
}

resource "aws_secretsmanager_secret" "database" {
  name = "second-marker/database-password"
}

resource "aws_secretsmanager_secret_version" "database" {
  secret_id                = aws_secretsmanager_secret.database.id
  secret_string_wo         = ephemeral.random_password.database.result
  secret_string_wo_version = var.database_password_version
}

# For the user of the API and the worker. The migrations give it to the user second_marker_app.
ephemeral "random_password" "app_database" {
  length  = 32
  special = false
}

resource "aws_secretsmanager_secret" "app_database" {
  name = "second-marker/app-database-password"
}

resource "aws_secretsmanager_secret_version" "app_database" {
  secret_id                = aws_secretsmanager_secret.app_database.id
  secret_string_wo         = ephemeral.random_password.app_database.result
  secret_string_wo_version = var.database_password_version
}

# Terraform does not know the mail server. Its address is stored by hand once, see README.md.
resource "aws_secretsmanager_secret" "smtp" {
  name = "second-marker/smtp-url"
}

resource "aws_db_subnet_group" "main" {
  name       = "second-marker"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "main" {
  identifier     = "second-marker"
  engine         = "postgres"
  engine_version = "18"
  instance_class = "db.t4g.micro"

  storage_type      = "gp3"
  allocated_storage = 20
  storage_encrypted = true

  db_name             = "second_marker"
  username            = "second_marker"
  password_wo         = ephemeral.random_password.database.result
  password_wo_version = var.database_password_version

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.database.id]
  publicly_accessible    = false

  backup_retention_period   = 7
  deletion_protection       = true
  skip_final_snapshot       = false
  final_snapshot_identifier = "second-marker-final"
}
