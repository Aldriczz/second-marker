locals {
  images     = toset(["api", "web", "analysis"])
  containers = toset(["api", "worker", "web", "analysis", "migrate"])

  logging = { for app in local.containers : app => {
    logDriver = "awslogs"
    options = {
      awslogs-group         = aws_cloudwatch_log_group.app.name
      awslogs-region        = var.region
      awslogs-stream-prefix = app
    }
  } }

  database = [
    { name = "PGHOST", value = aws_db_instance.main.address },
    { name = "PGDATABASE", value = aws_db_instance.main.db_name },
    { name = "PGSSLMODE", value = "verify-full" },
  ]
  # The apps sign in as a user that owns nothing. Only the task "migrate" knows the owner.
  app_user     = [{ name = "PGUSER", value = "second_marker_app" }]
  app_password = [{ name = "PGPASSWORD", valueFrom = aws_secretsmanager_secret.app_database.arn }]

  files = [
    { name = "S3_BUCKET", value = aws_s3_bucket.files.id },
    { name = "AWS_REGION", value = var.region },
  ]
}

resource "aws_ecr_repository" "app" {
  for_each             = local.images
  name                 = "second-marker/${each.key}"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/second-marker"
  retention_in_days = 30
}

resource "aws_ecs_cluster" "main" {
  name = "second-marker"
}

# All containers share one task, so they reach each other on 127.0.0.1, and only the web app is on the
# network. The price is that they always scale together. Two workers or two APIs at once are safe: the
# queue gives a job to one worker, and PostgreSQL tells every API about a change.
resource "aws_ecs_task_definition" "app" {
  family                   = "second-marker"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 2048
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn

  container_definitions = jsonencode([
    {
      name      = "api"
      image     = "${aws_ecr_repository.app["api"].repository_url}:${var.image_tag}"
      essential = true
      environment = concat(local.database, local.app_user, local.files, [
        { name = "API_HOST", value = "127.0.0.1" },
        { name = "ANALYSIS_URL", value = "http://127.0.0.1:3102" },
        { name = "REDIS_URL", value = "rediss://${aws_elasticache_replication_group.main.primary_endpoint_address}:6379" },
      ])
      secrets          = local.app_password
      logConfiguration = local.logging["api"]
      healthCheck = {
        command     = ["CMD", "node", "-e", "fetch('http://127.0.0.1:3101/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
        interval    = 10
        timeout     = 5
        retries     = 3
        startPeriod = 20
      }
    },
    {
      name      = "web"
      image     = "${aws_ecr_repository.app["web"].repository_url}:${var.image_tag}"
      essential = true
      environment = [
        { name = "API_URL", value = "http://127.0.0.1:3101" },
        { name = "STORAGE_ORIGIN", value = "https://${aws_s3_bucket.files.bucket_regional_domain_name}" },
      ]
      portMappings     = [{ containerPort = 3100 }]
      dependsOn        = [{ containerName = "api", condition = "HEALTHY" }]
      logConfiguration = local.logging["web"]
    },
    {
      # Marking goes on when this container stops, so it is not essential. ECS starts it again.
      name          = "worker"
      image         = "${aws_ecr_repository.app["api"].repository_url}:${var.image_tag}"
      command       = ["node", "dist/worker.js"]
      essential     = false
      restartPolicy = { enabled = true }
      environment = concat(local.database, local.app_user, local.files, [
        { name = "APP_URL", value = "https://${var.domain}" },
        { name = "MAIL_FROM", value = "Second Marker <no-reply@${var.domain}>" },
      ])
      secrets          = concat(local.app_password, [{ name = "SMTP_URL", valueFrom = aws_secretsmanager_secret.smtp.arn }])
      logConfiguration = local.logging["worker"]
    },
    {
      # It gets no database settings, because it must not read more than the API sends.
      name             = "analysis"
      image            = "${aws_ecr_repository.app["analysis"].repository_url}:${var.image_tag}"
      command          = ["uvicorn", "service:app", "--host", "127.0.0.1", "--port", "3102"]
      essential        = false
      restartPolicy    = { enabled = true }
      logConfiguration = local.logging["analysis"]
    },
  ])

  # A task that starts before the secret has a value would fail.
  depends_on = [aws_secretsmanager_secret_version.app_database]
}

# Runs once before a release, and is the only one with the password of the owner. See README.md.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "second-marker-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 256
  memory                   = 512
  execution_role_arn       = aws_iam_role.execution.arn

  container_definitions = jsonencode([{
    name        = "migrate"
    image       = "${aws_ecr_repository.app["api"].repository_url}:${var.image_tag}"
    command     = ["node", "dist/migrate.js"]
    essential   = true
    environment = concat(local.database, [{ name = "PGUSER", value = aws_db_instance.main.username }])
    secrets = [
      { name = "PGPASSWORD", valueFrom = aws_secretsmanager_secret.database.arn },
      { name = "APP_DB_PASSWORD", valueFrom = aws_secretsmanager_secret.app_database.arn },
    ]
    logConfiguration = local.logging["migrate"]
  }])

  depends_on = [aws_secretsmanager_secret_version.database, aws_secretsmanager_secret_version.app_database]
}

resource "aws_ecs_service" "app" {
  name            = "second-marker"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.app.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = aws_subnet.public[*].id
    security_groups  = [aws_security_group.app.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.web.arn
    container_name   = "web"
    container_port   = 3100
  }

  # A release that does not become healthy goes back to the last one by itself.
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  depends_on = [aws_lb_listener.https]
}

resource "aws_lb" "main" {
  name                       = "second-marker"
  load_balancer_type         = "application"
  subnets                    = aws_subnet.public[*].id
  security_groups            = [aws_security_group.load_balancer.id]
  drop_invalid_header_fields = true
}

resource "aws_lb_target_group" "web" {
  name        = "second-marker-web"
  vpc_id      = aws_vpc.main.id
  port        = 3100
  protocol    = "HTTP"
  target_type = "ip"

  health_check {
    # Goes through the web app to the API and the database, so it checks all three.
    path = "/api/health"
  }
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.main.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.web.arn
  }
}

resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.main.arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}
