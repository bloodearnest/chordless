# Apply after the first reports reach chordless-web, so the query columns exist.
locals {
  background_panels = [
    { name = "Registration checks", event = "registration", group = ["mode", "outcome"], sums = [] },
    { name = "Worker wakes", event = "wake", group = ["mode", "space_kind", "android"], sums = [] },
    { name = "Finished runs", event = "run", group = ["mode", "outcome", "reason"], sums = [] },
    { name = "Run duration (ms)", event = "run", group = ["mode"], sums = [] },
    { name = "Setlist uploads", event = "run", group = [], sums = ["sent", "accepted", "conflicts", "refused", "retry_requested"] },
    { name = "Setlists applied and charts saved", event = "run", group = [], sums = ["setlists", "candidates", "charts"] },
  ]
}

resource "honeycombio_query" "background" {
  for_each = { for panel in local.background_panels : panel.name => panel }
  dataset  = local.dataset
  query_json = jsonencode({
    calculations = length(each.value.sums) > 0 ? [
      for field in each.value.sums : { op = "SUM", column = "chordless.background.${field}" }
      ] : each.key == "Run duration (ms)" ? [
      for op in ["P50", "P95"] : { op = op, column = "duration_ms" }
    ] : [{ op = "COUNT" }]
    filters    = [{ column = "name", op = "=", value = "chordless.background.${each.value.event}" }]
    breakdowns = [for field in each.value.group : "chordless.background.${field}"]
    time_range = 604800
  })
}

resource "honeycombio_query_annotation" "background" {
  for_each = honeycombio_query.background
  dataset  = local.dataset
  query_id = each.value.id
  name     = each.key
}

resource "honeycombio_flexible_board" "background" {
  name        = "Chordless background sync"
  description = "Uploads and periodic refreshes from browsers with reports enabled. Missing run reports may mean a worker stopped or a report was lost. Retry requests do not guarantee another wake."
  dynamic "panel" {
    for_each = local.background_panels
    content {
      type = "query"
      position {
        x_coordinate = panel.key % 2 * 6
        y_coordinate = floor(panel.key / 2) * 4
        width        = 6
        height       = 4
      }
      query_panel {
        query_id            = honeycombio_query.background[panel.value.name].id
        query_annotation_id = honeycombio_query_annotation.background[panel.value.name].id
      }
    }
  }
}

output "background_sync_board" {
  value = honeycombio_flexible_board.background.board_url
}
