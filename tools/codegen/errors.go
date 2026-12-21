package main

import (
	"fmt"
	"strings"
)

func generateErrors() error {
	var catalog errorCatalog
	if err := load("catalog/errors.yaml", &catalog); err != nil {
		return err
	}
	codes := make([]string, 0, len(catalog.Errors))
	seen := make(map[string]bool)
	goCode := "// " + generated + "\npackage apperr\n\ntype FieldError struct { Field string; Code string; Message string }\ntype Error struct { Code string; Fields []FieldError; Cause error }\nfunc (e *Error) Error() string { return Messages[e.Code] }\nfunc (e *Error) Unwrap() error { return e.Cause }\n"
	ts := "// " + generated + "\nexport const errors = {\n"
	rust := "// " + generated + "\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct ErrorInfo { pub code: &'static str, pub status: u16, pub message: &'static str, pub ws_close: Option<u16> }\n"
	py := "# " + generated + "\nfrom typing import Final\n\nERRORS: Final[dict[str, dict[str, str | int | None]]] = {\n"
	docs := "# Error catalog\n\nThis page lists the shared error codes.\nChange `catalog/errors.yaml` and run `make gen`.\nClients display the catalog message, not the server message.\n\n| Code | HTTP status | Message | WebSocket close |\n| --- | --- | --- | --- |\n"
	messages, statuses, closes := "var Messages = map[string]string{\n", "var Statuses = map[string]int{\n", "var WSCloseCodes = map[string]int{\n"
	for _, entry := range catalog.Errors {
		if seen[entry.Code] || entry.Status < 400 || entry.Status > 599 {
			return fmt.Errorf("invalid error entry: %s", entry.Code)
		}
		seen[entry.Code] = true
		codes = append(codes, entry.Code)
		goCode += fmt.Sprintf("func %s() *Error { return &Error{Code: %q} }\n", title(entry.Code), entry.Code)
		messages += fmt.Sprintf("%q: %q,\n", entry.Code, entry.Message)
		statuses += fmt.Sprintf("%q: %d,\n", entry.Code, entry.Status)
		if entry.WSClose != 0 {
			closes += fmt.Sprintf("%q: %d,\n", entry.Code, entry.WSClose)
		}
		ts += fmt.Sprintf("%q: {status: %d, message: %q, wsClose: %d},\n", entry.Code, entry.Status, entry.Message, entry.WSClose)
		closeCode := "None"
		rustClose := "None"
		if entry.WSClose != 0 {
			closeCode = fmt.Sprint(entry.WSClose)
			rustClose = fmt.Sprintf("Some(%d)", entry.WSClose)
		}
		rust += fmt.Sprintf("pub const %s: ErrorInfo = ErrorInfo { code: %q, status: %d, message: %q, ws_close: %s };\n", strings.ToUpper(entry.Code), entry.Code, entry.Status, entry.Message, rustClose)
		py += fmt.Sprintf("    %q: {\"status\": %d, \"message\": %q, \"ws_close\": %s},\n", entry.Code, entry.Status, entry.Message, closeCode)
		docs += fmt.Sprintf("| `%s` | %d | %s | %s |\n", entry.Code, entry.Status, entry.Message, strings.ReplaceAll(closeCode, "None", "—"))
	}
	goCode += messages + "}\n" + statuses + "}\n" + closes + "}\nvar FieldMessages = map[string]string{\n"
	ts += "} as const;\nexport type ErrorCode = keyof typeof errors;\nexport const fieldMessages = {\n"
	py += "}\n\nFIELD_MESSAGES: Final[dict[str, str]] = {\n"
	docs += "\n## Field errors\n\n| Code | Message template |\n| --- | --- |\n"
	fieldCodes := make([]string, 0, len(catalog.Fields))
	for _, field := range catalog.Fields {
		fieldCodes = append(fieldCodes, field.Code)
		goCode += fmt.Sprintf("%q: %q,\n", field.Code, field.Message)
		ts += fmt.Sprintf("%q: %q,\n", field.Code, field.Message)
		py += fmt.Sprintf("    %q: %q,\n", field.Code, field.Message)
		docs += fmt.Sprintf("| `%s` | %s |\n", field.Code, field.Message)
	}
	outputs := map[string]string{
		"api/public/components/schemas/ErrorCode.yaml":      yamlText(map[string]any{"type": "string", "enum": codes}),
		"api/public/components/schemas/FieldErrorCode.yaml": yamlText(map[string]any{"type": "string", "enum": fieldCodes}),
		"services/api/internal/apperr/catalog.gen.go":       goCode + "}\n",
		"apps/web/src/api/errors.gen.ts":                    ts + "} as const;\n",
		"services/sync/src/gen/errors.rs":                   rust,
		"services/ai-worker/src/mirro_worker/gen/errors.py": py + "}\n",
		"docs/reference/errors.md":                          docs + "\n## Related\n\n- [HTTP API](http-api.md)\n- [Configuration](configuration.md)\n",
	}
	for path, content := range outputs {
		if err := write(path, content); err != nil {
			return err
		}
	}
	return nil
}
