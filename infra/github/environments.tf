# The npm environment: release.yml's publish job waits here for the owner's approval, and runs
# only from main or a v* tag.
data "github_user" "owner" {
  username = "hydrotik"
}

resource "github_repository_environment" "npm" {
  repository          = github_repository.pxsig.name
  environment         = "npm"
  can_admins_bypass   = true
  prevent_self_review = false

  reviewers {
    users = [data.github_user.owner.id]
  }

  deployment_branch_policy {
    protected_branches     = false
    custom_branch_policies = true
  }
}

import {
  to = github_repository_environment.npm
  id = "pxsig:npm"
}

resource "github_repository_environment_deployment_policy" "npm_main" {
  repository     = github_repository.pxsig.name
  environment    = github_repository_environment.npm.environment
  branch_pattern = "main"
}

import {
  to = github_repository_environment_deployment_policy.npm_main
  id = "pxsig:npm:65133619"
}

resource "github_repository_environment_deployment_policy" "npm_tags" {
  repository  = github_repository.pxsig.name
  environment = github_repository_environment.npm.environment
  tag_pattern = "v*"
}

import {
  to = github_repository_environment_deployment_policy.npm_tags
  id = "pxsig:npm:65133606"
}
