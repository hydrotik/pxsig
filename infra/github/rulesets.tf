# The checks a pull request into main must pass: required-checks.json, which
# scripts/check-github-settings.test.mjs holds to scripts/required-checks.mjs (REQUIRED: ci.yml's
# jobs but the engine build, plus screens.yml's `Dashboard screens`).
locals {
  required_checks = jsondecode(file("${path.module}/required-checks.json"))
  # GitHub Actions, the app that reports the checks.
  github_actions_app_id = 15368
}

resource "github_repository_ruleset" "main" {
  repository  = github_repository.pxsig.name
  name        = "Main"
  target      = "branch"
  enforcement = "active"

  conditions {
    ref_name {
      include = ["~DEFAULT_BRANCH"]
      exclude = []
    }
  }

  rules {
    deletion         = true
    non_fast_forward = true

    required_status_checks {
      strict_required_status_checks_policy = false
      do_not_enforce_on_create             = false

      dynamic "required_check" {
        for_each = local.required_checks
        content {
          context        = required_check.value
          integration_id = local.github_actions_app_id
        }
      }
    }
  }
}

import {
  to = github_repository_ruleset.main
  id = "pxsig:25790342"
}

# Release tags (v*): only an admin creates, moves or deletes one.
resource "github_repository_ruleset" "release_tags" {
  repository  = github_repository.pxsig.name
  name        = "Release tags"
  target      = "tag"
  enforcement = "active"

  conditions {
    ref_name {
      include = ["refs/tags/v*"]
      exclude = []
    }
  }

  rules {
    creation = true
    update   = true
    deletion = true
  }

  bypass_actors {
    actor_id    = 5 # the repository's Admin role
    actor_type  = "RepositoryRole"
    bypass_mode = "always"
  }
}

import {
  to = github_repository_ruleset.release_tags
  id = "pxsig:26318024"
}
