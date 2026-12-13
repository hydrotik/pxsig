# The repository's own settings: features, merge buttons, security scanning.
resource "github_repository" "pxsig" {
  name        = "pxsig"
  description = "Visual testing framework"
  visibility  = "public"

  has_issues      = true
  has_projects    = true
  has_wiki        = true
  has_discussions = true

  allow_merge_commit          = true
  allow_squash_merge          = true
  allow_rebase_merge          = true
  allow_auto_merge            = false
  allow_update_branch         = false
  delete_branch_on_merge      = false
  merge_commit_title          = "MERGE_MESSAGE"
  merge_commit_message        = "PR_TITLE"
  squash_merge_commit_title   = "COMMIT_OR_PR_TITLE"
  squash_merge_commit_message = "COMMIT_MESSAGES"
  web_commit_signoff_required = false

  security_and_analysis {
    secret_scanning {
      status = "enabled"
    }
    secret_scanning_push_protection {
      status = "enabled"
    }
  }

  # Never destroyed from here: deleting the repository is not a settings change.
  lifecycle {
    prevent_destroy = true
  }
}

import {
  to = github_repository.pxsig
  id = "pxsig"
}

# Dependabot alerts and security updates.
resource "github_repository_vulnerability_alerts" "pxsig" {
  repository = github_repository.pxsig.name
  enabled    = true
}

import {
  to = github_repository_vulnerability_alerts.pxsig
  id = "pxsig"
}

resource "github_repository_dependabot_security_updates" "pxsig" {
  repository = github_repository.pxsig.name
  enabled    = true
}

import {
  to = github_repository_dependabot_security_updates.pxsig
  id = "pxsig"
}
