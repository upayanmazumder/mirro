package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/upayanmazumder/mirro/services/api/internal/auth"
)

func TestClientAddressTrustsHeaderOnlyFromPrivatePeers(t *testing.T) {
	for _, tc := range []struct {
		name, header, remote, value, xff, want string
	}{
		{"private peer with header", "CF-Connecting-IP", "10.42.0.7:51000", "203.0.113.9", "", "203.0.113.9"},
		{"ipv6 client", "CF-Connecting-IP", "10.42.0.7:51000", "2001:db8::1", "", "2001:db8::1"},
		{"public peer cannot forge", "CF-Connecting-IP", "198.51.100.1:443", "203.0.113.9", "", "198.51.100.1"},
		{"invalid header value", "CF-Connecting-IP", "10.42.0.7:51000", "not-an-ip", "", "10.42.0.7"},
		{"forwarded-for is ignored", "CF-Connecting-IP", "10.42.0.7:51000", "", "203.0.113.50", "10.42.0.7"},
		{"no header configured", "", "10.42.0.7:51000", "203.0.113.9", "203.0.113.50", "10.42.0.7"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var got string
			handler := clientAddress(tc.header, http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
				got = auth.ClientIP(r)
			}))
			r := httptest.NewRequest(http.MethodGet, "/", nil)
			r.RemoteAddr = tc.remote
			if tc.value != "" {
				r.Header.Set("CF-Connecting-IP", tc.value)
			}
			if tc.xff != "" {
				r.Header.Set("X-Forwarded-For", tc.xff)
			}
			handler.ServeHTTP(httptest.NewRecorder(), r)
			if got != tc.want {
				t.Fatalf("got %q want %q", got, tc.want)
			}
		})
	}
}
