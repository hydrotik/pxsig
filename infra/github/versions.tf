terraform {
  required_version = ">= 1.8"

  required_providers {
    github = {
      source  = "integrations/github"
      version = "~> 6.6"
    }
  }
}

# The token comes from GITHUB_TOKEN (README.md: Administration read for plan, Administration write for apply).
provider "github" {
  owner = "hydrotik"
}
