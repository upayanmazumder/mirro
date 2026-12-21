package httpapi_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/textproto"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/apigen"
)

func voiceRequest(t *testing.T, f *fixture, media string, size int) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	for key, value := range map[string]string{"kind": "voice", "x": "120", "y": "240"} {
		if err := writer.WriteField(key, value); err != nil {
			t.Fatal(err)
		}
	}
	header := make(textproto.MIMEHeader)
	header.Set("Content-Disposition", `form-data; name="audio"; filename="recording.webm"`)
	header.Set("Content-Type", media)
	part, err := writer.CreatePart(header)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = part.Write(bytes.Repeat([]byte{'a'}, size)); err != nil {
		t.Fatal(err)
	}
	if err = writer.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/api/boards/"+f.board.String()+"/ai-jobs", &body)
	req.Header.Set("Authorization", "Bearer owner")
	req.Header.Set("Content-Type", writer.FormDataContentType())
	response := httptest.NewRecorder()
	f.public.ServeHTTP(response, req)
	return response
}

func TestVoiceUploadQueuesAudioAndDeletesItOnJobEnd(t *testing.T) {
	for _, media := range []string{"audio/webm", "audio/ogg"} {
		t.Run(media, func(t *testing.T) {
			f := newFixture(t)
			w := voiceRequest(t, f, media, 100)
			if w.Code != 202 {
				t.Fatalf("upload: %d %s", w.Code, w.Body.String())
			}
			var job apigen.AiJob
			if err := json.Unmarshal(w.Body.Bytes(), &job); err != nil {
				t.Fatal(err)
			}
			if job.Kind != "voice" || job.Input["x"] != float64(120) || job.Input["y"] != float64(240) {
				t.Fatalf("job=%+v", job)
			}
			var count int
			if err := f.pool.QueryRow(t.Context(), "SELECT count(*) FROM outbox WHERE kind='xadd' AND target='mirro:voice-jobs'").Scan(&count); err != nil {
				t.Fatal(err)
			}
			if count != 1 {
				t.Fatalf("queue entries=%d", count)
			}
			path := "/internal/ai-jobs/" + job.Id.String()
			w = request(t, f.internal, "GET", path+"/audio", "test-internal-token", "")
			if w.Code != 200 || w.Header().Get("Content-Type") != media || w.Body.Len() != 100 {
				t.Fatalf("audio: %d %s", w.Code, w.Body.String())
			}
			w = request(t, f.public, "POST", "/api/ai-jobs/"+job.Id.String()+"/cancel", "editor", "")
			if w.Code != 200 {
				t.Fatalf("cancel: %d %s", w.Code, w.Body.String())
			}
			w = request(t, f.internal, "GET", path+"/audio", "test-internal-token", "")
			if w.Code != 404 {
				t.Fatalf("audio remained: %d", w.Code)
			}
		})
	}
}

func TestVoiceJobTerminalAudioCleanup(t *testing.T) {
	for _, tc := range []struct{ operation, body string }{
		{"complete", `{"result":{"notes":["Ready"]},"changeset":{"created":["note"],"updated":[],"deleted":[]}}`},
		{"fail", `{"code":"ai_output_invalid"}`},
	} {
		t.Run(tc.operation, func(t *testing.T) {
			f := newFixture(t)
			w := voiceRequest(t, f, "audio/webm", 100)
			if w.Code != 202 {
				t.Fatalf("upload: %d %s", w.Code, w.Body.String())
			}
			var job apigen.AiJob
			if err := json.Unmarshal(w.Body.Bytes(), &job); err != nil {
				t.Fatal(err)
			}
			path := "/internal/ai-jobs/" + job.Id.String()
			w = request(t, f.internal, "POST", path+"/start", "test-internal-token", "")
			if w.Code != 200 {
				t.Fatal(w.Body.String())
			}
			w = request(t, f.internal, "POST", path+"/"+tc.operation, "test-internal-token", tc.body)
			if w.Code != 200 {
				t.Fatalf("%s: %d %s", tc.operation, w.Code, w.Body.String())
			}
			w = request(t, f.internal, "GET", path+"/audio", "test-internal-token", "")
			if w.Code != 404 {
				t.Fatalf("audio remained: %d", w.Code)
			}
		})
	}
}

func TestVoiceUploadLimits(t *testing.T) {
	f := newFixture(t)
	for _, tc := range []struct {
		media        string
		size, status int
	}{{"audio/webm", 2 << 20, 202}, {"audio/webm;codecs=opus", 100, 202}, {"audio/webm", 0, 422}, {"audio/webm", (2 << 20) + 1, 422}, {"audio/webm", (5 << 19) + 1, 413}, {"text/plain", 10, 422}} {
		w := voiceRequest(t, f, tc.media, tc.size)
		if w.Code != tc.status {
			t.Fatalf("%s size=%d: %d %s", tc.media, tc.size, w.Code, w.Body.String())
		}
	}
}
