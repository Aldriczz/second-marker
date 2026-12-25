resource "aws_sns_topic" "alarms" {
  name = "second-marker-alarms"
}

# AWS sends a mail with a link first, and nothing arrives before somebody opens it.
resource "aws_sns_topic_subscription" "alarms" {
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

# The apps write JSON, so an error can be counted without searching in the text.
resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "second-marker-errors"
  log_group_name = aws_cloudwatch_log_group.app.name
  pattern        = "{ $.level = \"error\" }"

  metric_transformation {
    namespace = "SecondMarker"
    name      = "Errors"
    value     = "1"
  }
}

locals {
  # Each one names what a person should look at. "missing" is what no data means, and "periods" how
  # often in a row, 5 minutes each.
  alarms = {
    errors = {
      about     = "The API or the worker logs errors. An import or a mail may be stuck."
      namespace = "SecondMarker", metric = "Errors", statistic = "Sum", dimensions = {}
      above     = 0, missing = "notBreaching", periods = 1
    }
    no-healthy-task = {
      about      = "Nobody can use the app."
      namespace  = "AWS/ApplicationELB", metric = "HealthyHostCount", statistic = "Minimum"
      dimensions = { LoadBalancer = aws_lb.main.arn_suffix, TargetGroup = aws_lb_target_group.web.arn_suffix }
      below      = 1, missing = "breaching"
    }
    database-disk = {
      about      = "The disk of the database is almost full. A full one stops every change."
      namespace  = "AWS/RDS", metric = "FreeStorageSpace", statistic = "Minimum"
      dimensions = { DBInstanceIdentifier = aws_db_instance.main.identifier }
      below      = 2 * 1024 * 1024 * 1024, missing = "breaching"
    }
    database-cpu = {
      about      = "The database has been busy for 15 minutes. Pages are slow."
      namespace  = "AWS/RDS", metric = "CPUUtilization", statistic = "Average"
      dimensions = { DBInstanceIdentifier = aws_db_instance.main.identifier }
      above      = 80, missing = "missing"
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "app" {
  for_each            = local.alarms
  alarm_name          = "second-marker-${each.key}"
  alarm_description   = each.value.about
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = each.value.statistic
  period              = 300
  evaluation_periods  = try(each.value.periods, 3)
  comparison_operator = can(each.value.above) ? "GreaterThanThreshold" : "LessThanThreshold"
  threshold           = try(each.value.above, each.value.below)
  treat_missing_data  = each.value.missing
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}
