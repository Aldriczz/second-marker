#!/usr/bin/env bash
# Applies this folder to moto, an imitation of AWS on this computer: bash infra/emulator.sh
# It works in a copy with its own state. The credentials are invented, so no real account can be reached.
set -euo pipefail

moto="moto[all,server,proxy]==5.2.7"
work=$(mktemp -d)
cp "$(dirname "$0")"/*.tf "$(dirname "$0")/.terraform.lock.hcl" "$work"
cd "$work"
printf 'terraform {\n  backend "local" {}\n}\n' > override.tf
terraform init -input=false

uvx --from "$moto" moto_proxy -H 127.0.0.1 -p 3190 > moto.log 2>&1 &
trap 'kill %1; cd /; rm -rf "$work"' EXIT
# Everything for amazonaws.com goes to moto, which signs its answers with the test certificate of the package.
export HTTPS_PROXY=http://127.0.0.1:3190 HTTP_PROXY=http://127.0.0.1:3190 NO_PROXY=pypi.org,files.pythonhosted.org
AWS_CA_BUNDLE=$(uvx --from "$moto" python -c "import moto.moto_proxy as proxy; print(proxy.__path__[0], end='')")/ca.crt
export AWS_CA_BUNDLE AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local AWS_EC2_METADATA_DISABLED=true
export AWS_DEFAULT_REGION=ap-southeast-3
unset AWS_PROFILE AWS_SESSION_TOKEN
sleep 5

# The load balancer accepts only a certificate that exists. And moto makes a group of cache nodes without
# its node, so the node is made here.
certificate=$(uvx --from "$moto" python -c "
import boto3
boto3.client('elasticache').create_cache_cluster(
    CacheClusterId='second-marker-001', Engine='redis', EngineVersion='8.0.1',
    CacheNodeType='cache.t4g.micro', NumCacheNodes=1)
print(boto3.client('acm').request_certificate(DomainName='marking.example.com')['CertificateArn'], end='')")

export TF_VAR_domain=marking.example.com TF_VAR_alarm_email=someone@example.com TF_VAR_image_tag=emulator
export TF_VAR_certificate_arn="$certificate" TF_VAR_desired_count=0
terraform apply -auto-approve -input=false
# Shows what moto forgot. See README.md.
terraform plan -input=false
