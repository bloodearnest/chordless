mock_provider "honeycombio" {
  mock_data "honeycombio_query_specification" {
    defaults = { json = "{\"calculations\":[{\"op\":\"COUNT\"}],\"time_range\":900}" }
  }
}

variables {
  alert_email = "test@example.com"
}

run "only_measured_low_scores_alert" {
  command = plan

  assert {
    condition = jsondecode(honeycombio_trigger.lighthouse["score"].query_json) == {
      calculations = [{ op = "COUNT" }]
      filters = [
        { column = "name", op = "=", value = "chordless.lighthouse" },
        { column = "chordless.lighthouse.score", op = "exists" },
        { column = "chordless.lighthouse.score", op = "<", value = 80 }
      ]
      time_range = 900
    }
    error_message = "Count only root spans with a numeric score below 80."
  }

  assert {
    condition = alltrue([for key, trigger in honeycombio_trigger.lighthouse :
      one(trigger.threshold).op == ">" && one(trigger.threshold).value == (key == "score" ? 0 : local.lighthouse[key].limit)
    ])
    error_message = "Zero misses must be healthy. Other alerts keep their original limits."
  }

  # Replay the count against the configured filter and trigger limits.
  assert {
    condition = alltrue([for window in [
      { scores = [], alert = false },
      { scores = [97, 80], alert = false },
      { scores = [97, 79], alert = true },
      { scores = [0], alert = true }
      ] : (length([for score in window.scores : score
        if score < jsondecode(honeycombio_trigger.lighthouse["score"].query_json).filters[2].value
      ]) > one(honeycombio_trigger.lighthouse["score"].threshold).value) == window.alert
    ])
    error_message = "An empty window and 80 must pass. A real zero or any other low median must alert."
  }
}

run "background_sync_board" {
  command = plan

  assert {
    condition     = length(honeycombio_flexible_board.background.panel) == 6 && alltrue([for query in honeycombio_query.background : query.dataset == "chordless-web" && length(jsondecode(query.query_json).calculations) > 0])
    error_message = "Every background sync panel needs a browser query."
  }
}
