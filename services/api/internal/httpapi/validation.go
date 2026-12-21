package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func validationError(err error) *apperr.Error {
	if _, ok := errors.AsType[*http.MaxBytesError](err); ok {
		return apperr.RequestTooLarge()
	}
	domain := apperr.ValidationError()
	fields := validationFields(err)
	if len(fields) == 0 {
		fields = []apperr.FieldError{{Field: "request", Code: "invalid_format"}}
	}
	domain.Fields = fields
	return domain
}

func validationFields(err error) []apperr.FieldError {
	if multiple, ok := errors.AsType[openapi3.MultiError](err); ok {
		var fields []apperr.FieldError
		for _, item := range multiple {
			fields = append(fields, validationFields(item)...)
		}
		return fields
	}
	if schema, ok := errors.AsType[*openapi3.SchemaError](err); ok {
		code := "invalid_format"
		switch schema.SchemaField {
		case "required":
			code = "required"
		case "minLength":
			code = "too_short"
		case "maxLength":
			code = "too_long"
		case "minimum", "maximum", "minItems", "maxItems":
			code = "out_of_range"
		case "enum":
			code = "invalid_enum"
		}
		return []apperr.FieldError{{Field: strings.Join(schema.JSONPointer(), "."), Code: code}}
	}
	if request, ok := errors.AsType[*openapi3filter.RequestError](err); ok {
		if request.Parameter != nil {
			return []apperr.FieldError{{Field: request.Parameter.Name, Code: "invalid_format"}}
		}
		return validationFields(request.Err)
	}
	return nil
}
