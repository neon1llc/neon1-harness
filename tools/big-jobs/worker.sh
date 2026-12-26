#!/bin/bash
# tools/big-jobs/worker.sh - Runs on a job machine: fetch the files, run the job, save results as they appear, and shut down.
# The command fills in the values below and sends this as the machine's start script.

exec > /var/log/job.log 2>&1
# First, so nothing that fails later can leave the machine running
shutdown -h +@LIMIT@

S3=@S3@
finish() {
  [ -n "$saver" ] && kill "$saver" 2>/dev/null
  [ -d /job/@RESULTS@ ] && aws s3 sync --only-show-errors /job/@RESULTS@ "$S3/results"
  echo "${code:-1}" > /tmp/done
  aws s3 cp --only-show-errors /var/log/job.log "$S3/job.log"
  aws s3 cp --only-show-errors /tmp/done "$S3/done"
  shutdown -h now
}
trap finish EXIT

set -e
mkdir -p /job && cd /job
aws s3 cp --only-show-errors "$S3/input.tar.gz" - | tar xzf -
mkdir -p @RESULTS@
# Results from an interrupted run come back, so the job can skip them
aws s3 sync --only-show-errors "$S3/results" @RESULTS@
( while sleep 20; do
    aws s3 sync --only-show-errors @RESULTS@ "$S3/results"
    aws s3 cp --only-show-errors /var/log/job.log "$S3/job.log"
  done ) &
saver=$!
code=0
JOB_RESULTS=/job/@RESULTS@ bash @RUN@ || code=$?
