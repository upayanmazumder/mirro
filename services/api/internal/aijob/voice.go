package aijob

import (
	"errors"
	"io"
	"math"
	"mime"
	"mime/multipart"
	"strconv"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

func voiceInput(reader *multipart.Reader) (map[string]any, *Audio, error) {
	input := map[string]any{}
	var audio *Audio
	seen := map[string]bool{}
	for {
		part, err := reader.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, nil, err
		}
		name := part.FormName()
		if seen[name] {
			return nil, nil, apperr.ValidationError()
		}
		seen[name] = true
		limit := int64(128)
		if name == "audio" {
			limit = 2 << 20
		}
		data, err := io.ReadAll(io.LimitReader(part, limit+1))
		if err != nil {
			return nil, nil, err
		}
		if int64(len(data)) > limit {
			return nil, nil, apperr.ValidationError()
		}
		switch name {
		case "audio":
			media, _, parseErr := mime.ParseMediaType(part.Header.Get("Content-Type"))
			if parseErr != nil || (media != "audio/webm" && media != "audio/ogg") || len(data) == 0 {
				return nil, nil, apperr.ValidationError()
			}
			audio = &Audio{ContentType: media, Data: data}
		case "kind":
			if string(data) != "voice" {
				return nil, nil, apperr.ValidationError()
			}
			input["kind"] = "voice"
		case "x", "y":
			value, parseErr := strconv.ParseFloat(string(data), 64)
			if parseErr != nil || math.IsNaN(value) || math.IsInf(value, 0) || math.Abs(value) > 1e7 {
				return nil, nil, apperr.ValidationError()
			}
			input[name] = value
		}
	}
	if audio == nil || input["kind"] != "voice" || !seen["x"] || !seen["y"] {
		return nil, nil, apperr.ValidationError()
	}
	return input, audio, nil
}
