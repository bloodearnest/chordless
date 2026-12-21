# Honeycomb alerts (docs/RECOVERY.md, docs/OBSERVABILITY.md): triggers on what the page says when it could
# not start, so that an outage like 2026-12-01's (the app blank, every check green) is noticed by us and not
# by a person at church.
#
# Its own stack, as it has its own credentials: a Honeycomb *configuration key* for chordless-prod (made
# by infra/honeycomb as `prod_alerts_key`), which is not the management key that stack uses. Triggers
# need one, and the datasets they are on. Actions manages Lighthouse separately (docs/OBSERVABILITY.md).
# To apply the full stack by hand, if you also need a new configuration key:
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
  sensitive   = true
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

# --- An email to the import address was not answered (docs/EMAIL_IMPORT.md) ---
# In November 2026 Cloudflare refused the replies to some emails, the handler threw, and the senders' servers delivered
# them again for days, each time holding the setlist again: weeks went by before a person told us. Emails are few, so one
# failure is worth a look. Two triggers, as a trigger is on one dataset:
#
# - ours (chordless-worker): the span `chordless.worker.email` is an error when the reply was refused (`error.type`
#   `reply-refused`, the email taken all the same) or the handler threw. By chordless.email.outcome and the exception
#   event's message for why; chordless.email.references and .in_reply_to say what the email's headers were like.
# - Cloudflare's (chordless, its automatic `email` span): an error when the handler threw, so the sender will deliver it
#   again. There even if our tracing is not; it is what showed the November loop.
data "honeycombio_query_specification" "email_failed" {
  calculation {
    op = "COUNT"
  }
  filter {
    column = "name"
    op     = "="
    value  = "chordless.worker.email"
  }
  filter {
    column = "error"
    op     = "="
    value  = "true"
  }
  time_range = 3600
}

resource "honeycombio_trigger" "email_failed" {
  name        = "An email to the import address was not answered"
  description = "chordless.worker.email in error: the reply was refused (error.type reply-refused; the setlist still waits in the app) or the handler threw (the sender will deliver it again). See chordless.email.outcome, the exception event, and docs/EMAIL_IMPORT.md."
  dataset     = "chordless-worker"
  query_json  = data.honeycombio_query_specification.email_failed.json
  frequency   = 900
  alert_type  = "on_change"

  threshold {
    op    = ">="
    value = 1
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}

data "honeycombio_query_specification" "email_handler_threw" {
  calculation {
    op = "COUNT"
  }
  filter {
    column = "name"
    op     = "="
    value  = "email"
  }
  filter {
    column = "error"
    op     = "="
    value  = "true"
  }
  time_range = 3600
}

resource "honeycombio_trigger" "email_handler_threw" {
  name        = "The email handler failed (the sender will deliver it again)"
  description = "Cloudflare's own email span in error: the Worker's email handler threw, so Cloudflare told the sending server to try again later, and it will, every few minutes, for days. By exception.message and cloudflare.email.from; docs/EMAIL_IMPORT.md."
  dataset     = "chordless"
  query_json  = data.honeycombio_query_specification.email_handler_threw.json
  frequency   = 900
  alert_type  = "on_change"

  threshold {
    op    = ">="
    value = 1
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}

# --- A device lost its sign-in, and the browser still has the session cookie (docs/OFFLINE_STORAGE.md) ---
# `chordless.storage.evicted` (the launch's span, src/js/telemetry/launch.ts) is true when the device holds no sign-in
# record, a store lost the marker the last launch left, and the Worker says the browser's `HttpOnly` session cookie is
# still good: Safari (or the person) cleared what script wrote and left what the server set. It is what a restore of the
# sign-in from the cookie would act on, so how often it happens, and on which `os.name` and `chordless.display_mode`, is
# what decides whether to build one. The column exists from the first launch of a build with this change (it is sent on
# every one, false or true), so apply this after that build has been used once.
data "honeycombio_query_specification" "storage_evicted" {
  calculation {
    op = "COUNT"
  }
  filter {
    column = "name"
    op     = "="
    value  = "chordless.storage.launch"
  }
  filter {
    column = "chordless.storage.evicted"
    op     = "="
    value  = "true"
  }
  time_range = 86400
}

resource "honeycombio_trigger" "storage_evicted" {
  name        = "A device lost its sign-in but kept its session cookie"
  description = "chordless.storage.launch with evicted = true: no sign-in record on the device, a launch marker gone, the cookie still valid. Group by os.name, chordless.display_mode, chordless.storage.persisted and chordless.storage.previous_s (docs/OFFLINE_STORAGE.md)."
  dataset     = local.dataset
  query_json  = data.honeycombio_query_specification.storage_evicted.json
  frequency   = 900
  alert_type  = "on_change"

  threshold {
    op    = ">="
    value = 1
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}
