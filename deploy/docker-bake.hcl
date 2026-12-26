# Builds the runtime images the local k3d cluster runs. CI overrides cache-from.
group "default" {
  targets = ["api", "sync", "ai-worker"]
}

target "_runtime" {
  context = "."
  target  = "runtime"
}

target "api" {
  inherits   = ["_runtime"]
  dockerfile = "services/api/Dockerfile"
  tags       = ["mirro/api:dev"]
}

target "sync" {
  inherits   = ["_runtime"]
  dockerfile = "services/sync/Dockerfile"
  tags       = ["mirro/sync:dev"]
}

target "ai-worker" {
  inherits   = ["_runtime"]
  dockerfile = "services/ai-worker/Dockerfile"
  tags       = ["mirro/ai-worker:dev"]
}
