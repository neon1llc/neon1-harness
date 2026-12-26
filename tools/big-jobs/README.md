# big-jobs

`n1 job` runs one heavy job (a render, a browser sweep, a load run) on a short-lived AWS spot machine, brings the results back, and leaves nothing running. Nothing costs money between jobs.

Public repositories should try free GitHub runners first.

## Run a job

A repository keeps a recipe and its script, for example `jobs/render.json`:

```json
{ "name": "render", "instance": "c7a.24xlarge", "limitMinutes": 90, "minutes": 45, "diskGb": 40, "include": ["jobs", "scenes"], "run": "jobs/render.sh", "results": "out" }
```

```bash
n1 job price jobs/render.json
n1 job run jobs/render.json --cap 3
```

The machine runs Amazon Linux 2023 with the AWS CLI. The script starts in a copy of the `include` paths, installs what it needs, writes into `$JOB_RESULTS`, and skips results that already exist so a resumed run continues. Results are copied back while it runs. Credentials, `.env` files, keys, `.git`, and `node_modules` are never sent. Don't put client data in a job.

`n1 job --help` lists `watch`, `stop`, `check`, `--dry-run`, and `--resume`.

## What bounds the cost

- `--cap` (default $1) refuses a job whose worst case is higher.
- The spot price is capped at 1.3 times today's.
- The machine shuts down at `limitMinutes`, and a shutdown ends it and its disk.
- A schedule outside the machine ends it five minutes later.
- Stored files expire after 3 days, and a successful job removes them at once.
- A daily email if EC2 spend passes $2.

## Set up

Terraform in `terraform/`, one module for each concern: `storage`, `network`, `worker`, `shutoff`, `spend-alert`. Apply it by hand.

```bash
terraform -chdir=tools/big-jobs/terraform init -backend-config=bucket=<state bucket>
terraform -chdir=tools/big-jobs/terraform plan -var expected_account_id=<account> -var 'alert_emails=["<address>"]' -out=tfplan
terraform -chdir=tools/big-jobs/terraform apply tfplan
```

Both roles carry permission boundaries that neon1-aws-core's `tools` stack publishes; apply that stack first.
