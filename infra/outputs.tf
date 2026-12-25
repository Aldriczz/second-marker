output "address" {
  description = "Point the DNS record of the certificate at this name."
  value       = aws_lb.main.dns_name
}

output "repositories" {
  description = "Where to push the three images."
  value       = { for app, repository in aws_ecr_repository.app : app => repository.repository_url }
}

# For the task that runs the migrations before a release. See README.md.
output "migration_network" {
  value = {
    cluster        = aws_ecs_cluster.main.name
    subnets        = aws_subnet.public[*].id
    security_group = aws_security_group.app.id
  }
}
