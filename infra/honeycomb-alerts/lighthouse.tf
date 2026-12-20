# Only the root span holds medians. A slow individual browser sample cannot trip an alert.
locals {
  lighthouse = jsondecode(file("${path.module}/lighthouse.json"))
}

data "honeycombio_query_specification" "lighthouse" {
  for_each = local.lighthouse
  calculation {
    op     = each.value.direction == "min" ? "MIN" : "MAX"
    column = "chordless.lighthouse.${each.key}"
  }
  filter {
    column = "name"
    op     = "="
    value  = "chordless.lighthouse"
  }
  time_range = 900
}

resource "honeycombio_trigger" "lighthouse" {
  for_each    = local.lighthouse
  name        = "Lighthouse · ${each.value.name} ${each.value.direction == "min" ? "<" : ">"} ${each.value.limit}"
  description = "The median of three simulated mobile loads of chordless.app missed its budget. Open the trace for individual runs and ci.pipeline.run.url.full for the GitHub report."
  dataset     = "chordless-lighthouse"
  query_json  = data.honeycombio_query_specification.lighthouse[each.key].json
  frequency   = 300
  alert_type  = "on_change"

  threshold {
    op    = each.value.direction == "min" ? "<" : ">"
    value = each.value.limit
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}
