package auth

import (
	"net/http"
	"strconv"
	"time"
)

const (
	refreshCookieName  = "mirro_refresh"
	refreshCookiePath  = "/api/auth"
	refreshTokenPrefix = "mrr_"
	refreshTokenBytes  = 32
	reuseGrace         = 30 * time.Second
	sessionLifetime    = 90 * 24 * time.Hour
)

func refreshCookieValue(token string, ttl time.Duration) string {
	maxAge := max(int(ttl.Seconds()), 0)
	return refreshCookieName + "=" + token +
		"; Path=" + refreshCookiePath +
		"; Max-Age=" + strconv.Itoa(maxAge) +
		"; HttpOnly; Secure; SameSite=Strict"
}

func clearRefreshCookie() string {
	return refreshCookieName + "=; Path=" + refreshCookiePath + "; Max-Age=0; HttpOnly; Secure; SameSite=Strict"
}

func refreshToken(r *http.Request) string {
	cookie, err := r.Cookie(refreshCookieName)
	if err != nil {
		return ""
	}
	return cookie.Value
}
