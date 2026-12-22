# Only the root span holds medians. A slow individual browser sample cannot trip an alert.
locals {
  lighthouse = jsondecode(file("${path.module}/lighthouse.json"))
}

data "honeycombio_query_specification" "lighthouse" {
  for_each = { for key, metric in local.lighthouse : key => metric if metric.direction == "max" }
  calculation {
    op     = "MAX"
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
  for_each = local.lighthouse
  name     = "Lighthouse · ${each.value.name} ${each.value.direction == "min" ? "<" : ">"} ${each.value.limit}"
  description = (each.value.direction == "min" ?
    "The current value counts reports with a median below ${each.value.limit}. Open the trace to see the score and ci.pipeline.run.url.full for the GitHub report." :
    "The median of three simulated mobile loads of chordless.app missed its budget. Open the trace for individual runs and ci.pipeline.run.url.full for the GitHub report."
  )
  dataset = "chordless-lighthouse"
  # MIN(score) reported zero between deployments. Count actual misses so a quiet
  # window stays healthy and a measured score of zero still alerts. Keep the
  # filter value numeric (the query specification data source takes a string).
  query_json = each.value.direction == "min" ? jsonencode({
    calculations = [{ op = "COUNT" }]
    filters = [
      { column = "name", op = "=", value = "chordless.lighthouse" },
      { column = "chordless.lighthouse.${each.key}", op = "exists" },
      { column = "chordless.lighthouse.${each.key}", op = "<", value = each.value.limit }
    ]
    time_range = 900
  }) : data.honeycombio_query_specification.lighthouse[each.key].json
  frequency  = 300
  alert_type = "on_change"

  threshold {
    op    = ">"
    value = each.value.direction == "min" ? 0 : each.value.limit
  }

  recipient {
    id = honeycombio_email_recipient.owner.id
  }
}
