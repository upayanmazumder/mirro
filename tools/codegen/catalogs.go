package main

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"
)

func generateConfig() error {
	var catalog configCatalog
	if err := load("catalog/config.yaml", &catalog); err != nil {
		return err
	}
	env, helm := "", "# "+generated+"\n"
	generators := "# " + generated + "\nmirro_env_generator() {\n  case \"$1\" in\n"
	docs := "# Configuration\n\nThis page lists runtime variables and their defaults.\nChange `catalog/config.yaml` and run `make gen`.\nProduction secrets stay in the cluster repository.\n\nThe chart merges `values*.yaml` config overrides over generated defaults.\nIt reads secrets from the existing Secret named by `secrets.existingSecret`.\nIt does not render secret values.\nEach workload reads only the secrets whose Services column names its service.\nBase64-encode PEM keys on one line before setting them.\n\n| Variable | Services | Secret | Development default | Production default | Purpose |\n| --- | --- | --- | --- | --- | --- |\n"
	seen := make(map[string]bool)
	secretKeys := map[string][]string{}
	previousServices := ""
	for _, entry := range catalog.Config {
		if seen[entry.Name] || len(entry.Services) == 0 || strings.ContainsAny(entry.Dev+entry.Prod, "\r\n") {
			return fmt.Errorf("invalid config entry: %s", entry.Name)
		}
		seen[entry.Name] = true
		switch entry.Generate {
		case "":
		case "random32", "ed25519_b64", "p256_b64":
			if !entry.Secret {
				return fmt.Errorf("non-secret generator: %s", entry.Name)
			}
			generators += fmt.Sprintf("    %s) printf '%%s\\n' %s ;;\n", entry.Name, entry.Generate)
		default:
			return fmt.Errorf("unknown generator: %s", entry.Generate)
		}
		services := strings.Join(entry.Services, ", ")
		if env != "" && services != previousServices {
			env += "\n"
		}
		env += entry.Name + "=" + entry.Dev + "\n"
		previousServices = services
		if !entry.Secret {
			helm += fmt.Sprintf("%s: %q\n", entry.Name, entry.Dev)
		} else {
			for _, service := range entry.Services {
				secretKeys[service] = append(secretKeys[service], entry.Name)
			}
		}
		docs += fmt.Sprintf("| `%s` | %s | %t | `%s` | `%s` | %s |\n", entry.Name, services, entry.Secret, entry.Dev, entry.Prod, entry.Description)
	}
	docs += "\n## Provider validation\n\n- `google` requires `MIRRO_LLM_MODEL` and `MIRRO_LLM_API_KEY`.\n- `openai-compatible` requires `MIRRO_LLM_MODEL` and `MIRRO_LLM_BASE_URL`.\n- `fixture` needs no provider credentials.\n- Production selects a stable Flash model only after checking the provider model list.\n\n## Related\n\n- [Local development](../guides/local-development.md)\n- [Deployment](../guides/deployment.md)\n"
	generators += "  esac\n}\n"
	for path, content := range map[string]string{".env.example": env, "scripts/env.gen.sh": generators, "deploy/helm/mirro/files/config-defaults.yaml": helm, "deploy/helm/mirro/files/secret-keys.yaml": secretKeysYAML(secretKeys), "docs/reference/configuration.md": docs} {
		if err := write(path, content); err != nil {
			return err
		}
	}
	return nil
}

// secretKeysYAML lists the secret variables of each service, so the chart gives every
// workload only the secrets that the catalog assigns to it.
func secretKeysYAML(keys map[string][]string) string {
	services := make([]string, 0, len(keys))
	for service := range keys {
		services = append(services, service)
	}
	slices.Sort(services)
	out := "# " + generated + "\n"
	for _, service := range services {
		out += service + ":\n"
		for _, name := range keys[service] {
			out += "  - " + name + "\n"
		}
	}
	return out
}

func generateCapabilities() error {
	var catalog capabilityCatalog
	if err := load("catalog/capabilities.yaml", &catalog); err != nil {
		return err
	}
	keys := make([]string, 0, len(catalog.Capabilities))
	for key := range catalog.Capabilities {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	goCode := "// " + generated + "\npackage authz\n\ntype Role string\ntype Capability string\nconst (\n"
	for _, role := range catalog.Roles {
		goCode += fmt.Sprintf("Role%s Role = %q\n", title(role), role)
	}
	for _, key := range keys {
		goCode += fmt.Sprintf("%s Capability = %q\n", title(key), key)
	}
	goCode += ")\nfunc Capabilities(role Role) []Capability { switch role {\n"
	roles := make(map[string][]string)
	for _, role := range catalog.Roles {
		roles[role] = []string{}
		goCode += fmt.Sprintf("case Role%s: return []Capability{", title(role))
		for _, key := range keys {
			if slices.Contains(catalog.Capabilities[key], role) {
				goCode += title(key) + ","
				roles[role] = append(roles[role], key)
			}
		}
		goCode += "}\n"
	}
	goCode += "default: return nil\n} }\n"
	ts := "// " + generated + "\nexport const capabilitiesByRole = " + jsonText(roles) + " as const;\nexport type Role = keyof typeof capabilitiesByRole;\nexport type Capability = (typeof capabilitiesByRole)[Role][number];\n"
	if err := write("services/api/internal/authz/capabilities.gen.go", goCode); err != nil {
		return err
	}
	if err := write("api/public/components/schemas/Capability.yaml", yamlText(map[string]any{"type": "string", "enum": keys})); err != nil {
		return err
	}
	if err := write("api/public/components/schemas/Role.yaml", yamlText(map[string]any{"type": "string", "enum": catalog.Roles})); err != nil {
		return err
	}
	return write("apps/web/src/api/capabilities.gen.ts", ts)
}

func generateTemplates() error {
	paths, err := filepath.Glob("catalog/templates/*.json")
	if err != nil {
		return err
	}
	templates := make([]any, 0, len(paths))
	for _, path := range paths {
		var value any
		if err = load(path, &value); err != nil {
			return err
		}
		templates = append(templates, value)
	}
	ts := "// " + generated + "\nexport const templates = " + jsonText(templates) + " as const;\n"
	if err = write("packages/board-model/src/templates.gen.ts", ts); err != nil {
		return err
	}
	if len(paths) == 0 {
		return fmt.Errorf("no templates in catalog/templates")
	}
	return write("services/api/internal/board/templates.gen.go", "// "+generated+"\npackage board\n\nconst TemplatesJSON = `"+jsonText(templates)+"`\n")
}
