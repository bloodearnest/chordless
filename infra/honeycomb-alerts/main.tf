# Honeycomb alerts (docs/RECOVERY.md, docs/OBSERVABILITY.md): triggers on what the page says when it could
# not start, so that an outage like 2026-12-01's (the app blank, every check green) is noticed by us and not
# by a person at church.
#
# Its own stack, as it has its own credentials: a Honeycomb *configuration key* for chordless-prod (made
# by infra/honeycomb as `prod_alerts_key`), which is not the management key that stack uses. Triggers
# need one, and the datasets they are on. Applied by hand, like infra/honeycomb:
#
#   just tf honeycomb apply                                   # makes the key (once)
#   export HONEYCOMB_API_KEY=$(just tf honeycomb output -raw prod_alerts_key)
#   export TF_VAR_alert_email=<where the alerts go>           # not kept in the repository
#   just tf honeycomb-alerts apply
#
# NOT here: a recipient other than email (Slack, PagerDuty): add one beside `owner` when there is a place.
terraform {
  required_version = ">= 1.10"
  required_providers {
    honeycombio = {
      source  = "honeycombio/honeycombio"
      version = "~> 0.55"
    }
  }
  # State: in R2 (infra/README.md), with AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY from an R2 token
  backend "s3" {
    bucket                      = "chordless-tfstate"
    key                         = "honeycomb-alerts/terraform.tfstate"
    region                      = "auto"
    endpoints                   = { s3 = "https://589e207ea16d7e9db96c2b3d2ae87833.r2.cloudflarestorage.com" }
    use_lockfile                = true
    use_path_style              = true
    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
  }
}

# Auth: the configuration key, as HONEYCOMB_API_KEY. The EU instance, as in infra/honeycomb.
provider "honeycombio" {
  api_url = "https://api.eu1.honeycomb.io"
}

variable "alert_email" {
  description = "Where the alerts are sent. Set as TF_VAR_alert_email: it is in the state (private, in R2), not in the repository"
  type        = string
}

# The dataset the page's spans go to, by its service name (chordless-web, as the Worker's go to chordless-worker)
locals {
  dataset = "chordless-web"
}

resource "honeycombio_email_recipient" "owner" {
  address = var.alert_email
}

# --- The page did not start: a script or a style of it did not load (public/boot.js) ---
# boot.js reports `chordless.boot.failed` as an error span when something failed to load, and without one
# when the start was only slow, so `error = true` is the first and needs no column that has yet to be seen
# (a trigger on one that Honeycomb has not met is refused). A single report can be one person's browser
# extension; three in half an hour is not.
data "honeycombio_query_specification" "boot_failed" {
  calculation {
    op = "COUNT"
  }
  filter {
    column = "name"
    op     = "="
    value  = "chordless.boot.failed"
  }
  filter {
    column = "error"
    op     = "="
    value  = "true"
  }
  time_range = 1800
}

resource "honeycombio_trigger" "boot_failed" {
  name        = "The app did not start (a script did not load)"
  description = "Pages whose own files did not load (public/boot.js). By chordless.boot.failed_path to see which file; the repair is /repair.html (docs/RECOVERY.md). Three in half an hour: one can be an extension."
  dataset     = local.dataset
  query_json  = data.honeycombio_query_specification.boot_failed.json
  frequency   = 900
  alert_type  = "on_change"

  threshold {
    op    = ">="
    value = 3
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}

# --- The repair did not mend it (public/repair.js) ---
# `chordless.repair.finished` is an error span when the repair finished with problems or with no connection.
data "honeycombio_query_specification" "repair_failed" {
  calculation {
    op = "COUNT"
  }
  filter {
    column = "name"
    op     = "="
    value  = "chordless.repair.finished"
  }
  filter {
    column = "error"
    op     = "="
    value  = "true"
  }
  time_range = 3600
}

resource "honeycombio_trigger" "repair_failed" {
  name        = "A repair of the app did not mend it"
  description = "Repairs (/repair.html) that ended with problems or without a connection. By chordless.repair.outcome and chordless.repair.first_problem; if it is a file the host will not give, the app is down for those people (docs/RECOVERY.md)."
  dataset     = local.dataset
  query_json  = data.honeycombio_query_specification.repair_failed.json
  frequency   = 900
  alert_type  = "on_change"

  threshold {
    op    = ">="
    value = 3
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}
