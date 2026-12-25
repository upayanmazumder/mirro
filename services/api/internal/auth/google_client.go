package auth

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
	"golang.org/x/oauth2/google"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

const (
	defaultGoogleIssuer = "https://accounts.google.com"
	googleTimeout       = 10 * time.Second
)

// googleScopes lists the scopes Google sign-in asks for.
var googleScopes = []string{oidc.ScopeOpenID, "email", "profile"}

type googleClient struct {
	oauth  oauth2.Config
	http   *http.Client
	issuer string

	mu       sync.Mutex
	verifier *oidc.IDTokenVerifier
}

type googleIdentity struct {
	Subject   string
	Name      string
	Email     string
	AvatarURL string
	// EmailAuthoritative is true when Google owns the email address.
	EmailAuthoritative bool
}

type googleClaims struct {
	Email         string `json:"email"`
	EmailVerified bool   `json:"email_verified"`
	Name          string `json:"name"`
	Picture       string `json:"picture"`
	HostedDomain  string `json:"hd"`
}

func newGoogleClient(clientID, clientSecret string) *googleClient {
	c := &googleClient{
		oauth: oauth2.Config{ClientID: clientID, ClientSecret: clientSecret, Scopes: googleScopes},
		http:  &http.Client{Timeout: googleTimeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
	c.oauth.Endpoint = google.Endpoint
	c.issuer = defaultGoogleIssuer
	return c
}

// setBaseURLs points the client and the token verifier at another issuer. Tests use it for a fake server.
func (c *googleClient) setBaseURLs(issuer string) {
	c.oauth.Endpoint = oauth2.Endpoint{
		AuthURL:   issuer + "/o/oauth2/v2/auth",
		TokenURL:  issuer + "/token",
		AuthStyle: oauth2.AuthStyleInParams,
	}
	c.issuer = issuer
	c.mu.Lock()
	c.verifier = nil
	c.mu.Unlock()
}

func (c *googleClient) enabled() bool {
	return c != nil && c.oauth.ClientID != "" && c.oauth.ClientSecret != ""
}

func (c *googleClient) authorizeURL(redirectURI, state, verifier string) string {
	config := c.oauth
	config.RedirectURL = redirectURI
	return config.AuthCodeURL(state, oauth2.S256ChallengeOption(verifier))
}

// idTokenVerifier reads the discovery document on first use and keeps the result.
// A failed discovery is not kept, so the next sign-in tries again.
func (c *googleClient) idTokenVerifier() (*oidc.IDTokenVerifier, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.verifier != nil {
		return c.verifier, nil
	}
	// The provider keeps this context to fetch signing keys later, so it must outlive the request.
	ctx, cancel := context.WithTimeout(oidc.ClientContext(context.Background(), c.http), googleTimeout)
	defer cancel()
	provider, err := oidc.NewProvider(ctx, c.issuer)
	if err != nil {
		return nil, err
	}
	c.verifier = provider.VerifierContext(oidc.ClientContext(context.Background(), c.http), &oidc.Config{ClientID: c.oauth.ClientID})
	return c.verifier, nil
}

func (c *googleClient) fetchIdentity(ctx context.Context, redirectURI, code, verifier string) (googleIdentity, error) {
	config := c.oauth
	config.RedirectURL = redirectURI
	token, err := config.Exchange(context.WithValue(ctx, oauth2.HTTPClient, c.http), code, oauth2.VerifierOption(verifier))
	if err != nil {
		return googleIdentity{}, googleProviderError(err)
	}
	rawIDToken, ok := token.Extra("id_token").(string)
	if !ok || rawIDToken == "" {
		return googleIdentity{}, googleProviderError(errors.New("google id_token missing"))
	}
	idVerifier, err := c.idTokenVerifier()
	if err != nil {
		return googleIdentity{}, googleProviderError(err)
	}
	idToken, err := idVerifier.Verify(oidc.ClientContext(ctx, c.http), rawIDToken)
	if err != nil {
		return googleIdentity{}, googleProviderError(err)
	}
	var claims googleClaims
	if err = idToken.Claims(&claims); err != nil {
		return googleIdentity{}, googleProviderError(err)
	}
	if idToken.Subject == "" {
		return googleIdentity{}, googleProviderError(errors.New("google subject missing"))
	}
	if !claims.EmailVerified || claims.Email == "" {
		return googleIdentity{}, apperr.OauthEmailUnverified()
	}
	return googleIdentity{
		Subject:            idToken.Subject,
		Name:               claims.Name,
		Email:              claims.Email,
		AvatarURL:          claims.Picture,
		EmailAuthoritative: emailAuthoritative(claims),
	}, nil
}

// emailAuthoritative follows Google's ID token guide. Google owns a Gmail address and an
// address in a Workspace domain, which the hd claim names. For any other address, email_verified
// only says the owner proved it once, and the mailbox may have changed hands since.
func emailAuthoritative(claims googleClaims) bool {
	return claims.HostedDomain != "" || strings.HasSuffix(strings.ToLower(claims.Email), "@gmail.com")
}

func googleProviderError(cause error) *apperr.Error {
	err := apperr.OauthProviderUnavailable()
	err.Cause = cause
	return err
}
