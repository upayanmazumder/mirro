package push

import (
	"crypto/ecdh"
	"encoding/base64"
	"errors"
	"net/url"
	"slices"
	"strings"
)

// knownHosts are the push services of the major browsers. The API sends requests only to
// these hosts, so a subscription cannot point the server at an internal address.
var knownHosts = []string{"fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"}

var knownSuffixes = []string{".notify.windows.com", ".push.apple.com"}

var errEndpoint = errors.New("endpoint is not a known push service")

// CheckEndpoint accepts only https URLs on a known push-service host with the default port.
func CheckEndpoint(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Port() != "" || u.Fragment != "" {
		return errEndpoint
	}
	host := strings.ToLower(u.Hostname())
	if slices.Contains(knownHosts, host) {
		return nil
	}
	for _, suffix := range knownSuffixes {
		if strings.HasSuffix(host, suffix) && len(host) > len(suffix) {
			return nil
		}
	}
	return errEndpoint
}

func decodeKey(raw string) ([]byte, error) {
	raw = strings.TrimRight(raw, "=")
	return base64.RawURLEncoding.DecodeString(raw)
}

// checkKeys rejects keys that encryption would fail on, so a bad subscription never reaches the outbox.
func checkKeys(p256dh, auth string) (field string, ok bool) {
	point, err := decodeKey(p256dh)
	if err != nil {
		return "keys.p256dh", false
	}
	if _, err = ecdh.P256().NewPublicKey(point); err != nil {
		return "keys.p256dh", false
	}
	secret, err := decodeKey(auth)
	if err != nil || len(secret) != 16 {
		return "keys.auth", false
	}
	return "", true
}
