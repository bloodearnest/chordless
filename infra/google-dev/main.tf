# Google Cloud config for the DEV project: the OAuth client the local app uses, apart from the app's own project
# (`../google-chordless/`). Project id
# `chordless-dev`, created here. (The app's first project, `setalight`, was restored for this on
# 2026-10-24 but its consent screen would not accept an OAuth client, so it was left behind.)
#
# Why a second project: the consent screen belongs to a project, so local work here cannot break the real app's sign-in.
#
# NOT here (the provider cannot manage them): the OAuth consent screen (keep it in Testing, with the
# test account as a test user) and the Web/Desktop OAuth client. By hand, in the console.
# (Drive, the Picker and the API keys were removed 2026-12-04.)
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
    key                         = "google-dev/terraform.tfstate"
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
  project = "chordless-dev"
}

resource "google_project" "dev" {
  project_id = "chordless-dev"
  name       = "chordless-dev"
  # (no billing: nothing here needs it)
  deletion_policy = "PREVENT"
}

output "project_number" {
  description = "The dev project's number."
  value       = google_project.dev.number
}
