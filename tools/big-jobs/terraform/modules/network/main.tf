# tools/big-jobs/terraform/modules/network/main.tf - A network that holds only job machines and costs nothing idle. The account keeps no default one.


# us-east-1e lacks current machine types
data "aws_availability_zones" "usable" {
  state = "available"

  exclude_names = ["us-east-1e"]
}

resource "aws_vpc" "jobs" {
  cidr_block = var.cidr

  tags = { Name = "neon1-jobs" }
}

resource "aws_internet_gateway" "jobs" {
  vpc_id = aws_vpc.jobs.id
}

resource "aws_route_table" "jobs" {
  vpc_id = aws_vpc.jobs.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.jobs.id
  }
}

resource "aws_subnet" "jobs" {
  for_each = { for i, zone in data.aws_availability_zones.usable.names : zone => i }

  vpc_id                  = aws_vpc.jobs.id
  availability_zone       = each.key
  cidr_block              = cidrsubnet(aws_vpc.jobs.cidr_block, 3, each.value)
  map_public_ip_on_launch = true
}

resource "aws_route_table_association" "jobs" {
  for_each = aws_subnet.jobs

  subnet_id      = each.value.id
  route_table_id = aws_route_table.jobs.id
}
