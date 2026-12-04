# Google Cloud config for the `chordless-app` project, the app project (the app moved here from an older project, 2026-10-21).
# Created by Terraform, not imported.
#
# NOT here: the OAuth consent screen and the web OAuth client (the provider cannot manage them).
# (Google Drive, the Picker, their API keys and the team storage service account were removed 2026-12-04: Chordless keeps
# its own files, and Google is for signing in. docs/CENTRAL_STORAGE.md, step 10.)
terraform {
  required_version = ">= 1.10"
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.7"
    }
  }
  # State: in R2 (infra/README.md), with AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY from an R2 token
  backend "s3" {
    bucket                      = "chordless-tfstate"
    key                         = "google-chordless/terraform.tfstate"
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

# Auth: `gcloud auth application-default login`, or GOOGLE_OAUTH_ACCESS_TOKEN.
provider "google" {
  project = "chordless-app"
}

resource "google_project" "app" {
  project_id = "chordless-app"
  name       = "chordless"
}

output "project_number" {
  description = "The app project's number."
  value       = google_project.app.number
}
