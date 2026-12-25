# terraform test. The providers are mocked, so no AWS account is used and nothing is created.
mock_provider "aws" {
  mock_data "aws_availability_zones" {
    defaults = { names = ["zone-a", "zone-b", "zone-c"] }
  }
  mock_data "aws_iam_policy_document" {
    defaults = { json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}" }
  }
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/mock" }
  }
  mock_resource "aws_lb_target_group" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-southeast-3:123456789012:targetgroup/mock/0123456789abcdef" }
  }
  mock_resource "aws_lb" {
    defaults = { arn = "arn:aws:elasticloadbalancing:ap-southeast-3:123456789012:loadbalancer/app/mock/0123456789abcdef" }
  }
  mock_resource "aws_secretsmanager_secret" {
    defaults = { arn = "arn:aws:secretsmanager:ap-southeast-3:123456789012:secret:mock" }
  }
  mock_resource "aws_s3_bucket" {
    defaults = { arn = "arn:aws:s3:::mock-files", bucket_regional_domain_name = "mock-files.s3.ap-southeast-3.amazonaws.com" }
  }
  mock_resource "aws_sns_topic" {
    defaults = { arn = "arn:aws:sns:ap-southeast-3:123456789012:mock" }
  }
  mock_resource "aws_ecr_repository" {
    defaults = { arn = "arn:aws:ecr:ap-southeast-3:123456789012:repository/mock", repository_url = "mock/repository" }
  }
}

# Its own address, so that a test can tell the two passwords apart.
override_resource {
  target = aws_secretsmanager_secret.database
  values = { arn = "arn:aws:secretsmanager:ap-southeast-3:123456789012:secret:owner" }
}

variables {
  domain          = "marking.example.com"
  alarm_email     = "someone@example.com"
  certificate_arn = "arn:aws:acm:ap-southeast-3:123456789012:certificate/00000000-0000-0000-0000-000000000000"
  image_tag       = "3f2c1ab"
  desired_count   = 0
}

# The repositories are empty after the first apply. A task would wait for an image that is not there.
run "first_apply_starts_no_task" {
  assert {
    condition     = aws_ecs_service.app.desired_count == 0
    error_message = "The first apply must not start a task."
  }
  assert {
    condition     = toset(keys(output.repositories)) == toset(["api", "web", "analysis"])
    error_message = "The first apply must create the repositories."
  }
}

run "later_apply_starts_the_task" {
  variables {
    desired_count = 1
  }
  assert {
    condition     = aws_ecs_service.app.desired_count == 1
    error_message = "The number of tasks must be the one that was asked for."
  }
}

run "database_is_private" {
  assert {
    condition     = !aws_db_instance.main.publicly_accessible && aws_db_instance.main.storage_encrypted
    error_message = "The database must be private and encrypted."
  }
  assert {
    condition     = toset(aws_db_subnet_group.main.subnet_ids) == toset(aws_subnet.private[*].id)
    error_message = "The database must be in the private subnets."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.database_from_app.referenced_security_group_id == aws_security_group.app.id
    error_message = "Only the app may connect to the database."
  }
  assert {
    condition     = aws_db_instance.main.deletion_protection && aws_db_instance.main.backup_retention_period >= 7
    error_message = "The marks need backups and protection against deletion."
  }
}

run "password_is_a_reference" {
  assert {
    condition = jsondecode(aws_ecs_task_definition.app.container_definitions)[0].secrets == [
      { name = "PGPASSWORD", valueFrom = aws_secretsmanager_secret.app_database.arn }
    ]
    error_message = "The task must read the password from Secrets Manager."
  }
  assert {
    condition = !contains(flatten([
      for container in jsondecode(aws_ecs_task_definition.app.container_definitions) :
      [for entry in try(container.environment, []) : entry.name]
    ]), "PGPASSWORD")
    error_message = "The password must not be a plain environment variable."
  }
}

run "only_the_web_app_is_reachable" {
  assert {
    condition = [
      for container in jsondecode(aws_ecs_task_definition.app.container_definitions) :
      container.name if can(container.portMappings)
    ] == ["web"]
    error_message = "Only the web app may publish a port."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.app_from_load_balancer.referenced_security_group_id == aws_security_group.load_balancer.id
    error_message = "The tasks must accept traffic from the load balancer only."
  }
  assert {
    condition     = aws_lb_listener.http.default_action[0].type == "redirect"
    error_message = "Plain HTTP must redirect to HTTPS."
  }
}

run "only_the_migrations_are_the_owner" {
  assert {
    condition     = !strcontains(aws_ecs_task_definition.app.container_definitions, "secret:owner")
    error_message = "A container of the app must not get the password of the owner."
  }
  assert {
    condition     = strcontains(aws_ecs_task_definition.migrate.container_definitions, "secret:owner")
    error_message = "The migrations need the owner."
  }
  assert {
    condition = alltrue([
      for container in jsondecode(aws_ecs_task_definition.app.container_definitions) :
      contains(container.environment, { name = "PGUSER", value = "second_marker_app" })
      if contains(["api", "worker"], container.name)
    ])
    error_message = "The API and the worker must use the user that owns nothing."
  }
}

run "files_are_private" {
  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.files.block_public_acls,
      aws_s3_bucket_public_access_block.files.block_public_policy,
      aws_s3_bucket_public_access_block.files.ignore_public_acls,
      aws_s3_bucket_public_access_block.files.restrict_public_buckets,
    ])
    error_message = "Nobody may read a file without a signed address."
  }
  assert {
    condition     = one(aws_s3_bucket_cors_configuration.files.cors_rule).allowed_origins == toset(["https://marking.example.com"])
    error_message = "Only the page of the app may send files."
  }
  assert {
    condition     = one(aws_s3_bucket_lifecycle_configuration.files.rule[0].filter).prefix == "uploads/"
    error_message = "The rule must delete unfinished uploads, and never a file that is in use."
  }
}

run "cache_is_private" {
  assert {
    condition     = aws_elasticache_replication_group.main.transit_encryption_enabled
    error_message = "The connection to the cache must be encrypted."
  }
  assert {
    condition     = aws_vpc_security_group_ingress_rule.cache_from_app.referenced_security_group_id == aws_security_group.app.id
    error_message = "Only the app may connect to the cache."
  }
}

run "every_alarm_reaches_a_person" {
  assert {
    condition     = alltrue([for alarm in aws_cloudwatch_metric_alarm.app : alarm.alarm_actions == toset([aws_sns_topic.alarms.arn])])
    error_message = "An alarm that nobody hears is not an alarm."
  }
  assert {
    condition     = aws_sns_topic_subscription.alarms.endpoint == var.alarm_email
    error_message = "The topic must send to the address that was given."
  }
  assert {
    condition     = aws_cloudwatch_metric_alarm.app["errors"].threshold == 0 && aws_cloudwatch_metric_alarm.app["errors"].evaluation_periods == 1
    error_message = "A mail that is given up writes one line, and that must be enough."
  }
}

run "analysis_cannot_reach_the_database" {
  assert {
    condition = alltrue([
      for container in jsondecode(aws_ecs_task_definition.app.container_definitions) :
      !can(container.secrets) && !can(container.environment) if container.name == "analysis"
    ])
    error_message = "The analysis service must not get the address or the password of the database."
  }
}

run "roles_have_least_privilege" {
  assert {
    condition = alltrue([
      for statement in concat(
        jsondecode(aws_iam_role_policy.execution.policy).Statement,
        jsondecode(aws_iam_role_policy.task.policy).Statement,
      ) : statement.Resource != "*" || statement.Action == ["ecr:GetAuthorizationToken"]
    ])
    error_message = "Only ecr:GetAuthorizationToken may apply to every resource."
  }
}

run "refuses_a_moving_tag" {
  command = plan
  variables {
    image_tag = "latest"
  }
  expect_failures = [var.image_tag]
}
