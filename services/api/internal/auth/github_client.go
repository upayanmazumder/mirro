package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

const (
	defaultGithubOAuthBaseURL = "https://github.com"
	defaultGithubAPIBaseURL   = "https://api.github.com"
	githubScope               = "read:user user:email"
	githubResponseLimit       = 1 << 20
	githubTimeout             = 10 * time.Second
)

type githubClient struct {
	clientID, clientSecret   string
	oauthBaseURL, apiBaseURL string
	http                     *http.Client
}

type githubIdentity struct {
	ID        int64
	Login     string
	Name      string
	Email     string
	AvatarURL string
}

type githubUser struct {
	ID        int64  `json:"id"`
	Login     string `json:"login"`
	Name      string `json:"name"`
	AvatarURL string `json:"avatar_url"`
}

type githubEmail struct {
	Email    string `json:"email"`
	Primary  bool   `json:"primary"`
	Verified bool   `json:"verified"`
}

type githubAccessToken struct {
	AccessToken string `json:"access_token"`
	Error       string `json:"error"`
}

func newGithubClient(clientID, clientSecret string) *githubClient {
	return &githubClient{
		clientID:     clientID,
		clientSecret: clientSecret,
		oauthBaseURL: defaultGithubOAuthBaseURL,
		apiBaseURL:   defaultGithubAPIBaseURL,
		http:         &http.Client{Timeout: githubTimeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
}

func (c *githubClient) enabled() bool {
	return c != nil && c.clientID != "" && c.clientSecret != ""
}

func (c *githubClient) authorizeURL(redirectURI, state, challenge string) (string, error) {
	parsed, err := url.Parse(c.oauthBaseURL + "/login/oauth/authorize")
	if err != nil {
		return "", githubProviderError(err)
	}
	query := parsed.Query()
	query.Set("client_id", c.clientID)
	query.Set("redirect_uri", redirectURI)
	query.Set("scope", githubScope)
	query.Set("state", state)
	query.Set("code_challenge", challenge)
	query.Set("code_challenge_method", "S256")
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func (c *githubClient) fetchIdentity(ctx context.Context, redirectURI, code, verifier string) (githubIdentity, error) {
	token, err := c.exchange(ctx, redirectURI, code, verifier)
	if err != nil {
		return githubIdentity{}, err
	}
	var user githubUser
	if err = c.getJSON(ctx, token, "/user", &user); err != nil {
		return githubIdentity{}, err
	}
	var emails []githubEmail
	if err = c.getJSON(ctx, token, "/user/emails", &emails); err != nil {
		return githubIdentity{}, err
	}
	if user.ID == 0 {
		return githubIdentity{}, githubProviderError(fmt.Errorf("github user id missing"))
	}
	email := primaryVerifiedEmail(emails)
	if email == "" {
		return githubIdentity{}, apperr.OauthEmailUnverified()
	}
	return githubIdentity{ID: user.ID, Login: user.Login, Name: user.Name, Email: email, AvatarURL: user.AvatarURL}, nil
}

func (c *githubClient) exchange(ctx context.Context, redirectURI, code, verifier string) (string, error) {
	form := url.Values{}
	form.Set("client_id", c.clientID)
	form.Set("client_secret", c.clientSecret)
	form.Set("code", code)
	form.Set("redirect_uri", redirectURI)
	form.Set("code_verifier", verifier)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.oauthBaseURL+"/login/oauth/access_token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", githubProviderError(err)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", "mirro-api")
	var token githubAccessToken
	if err = c.doJSON(req, &token); err != nil {
		return "", err
	}
	if token.AccessToken == "" {
		return "", githubProviderError(fmt.Errorf("github token error: %s", token.Error))
	}
	return token.AccessToken, nil
}

func (c *githubClient) getJSON(ctx context.Context, token, path string, target any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.apiBaseURL+path, nil)
	if err != nil {
		return githubProviderError(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "mirro-api")
	return c.doJSON(req, target)
}

func (c *githubClient) doJSON(req *http.Request, target any) error {
	response, err := c.http.Do(req)
	if err != nil {
		return githubProviderError(err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode < http.StatusOK || response.StatusCode >= http.StatusMultipleChoices {
		return githubProviderError(fmt.Errorf("github status %d", response.StatusCode))
	}
	if err = json.NewDecoder(io.LimitReader(response.Body, githubResponseLimit)).Decode(target); err != nil {
		return githubProviderError(err)
	}
	return nil
}

func primaryVerifiedEmail(emails []githubEmail) string {
	for _, email := range emails {
		if email.Primary && email.Verified && email.Email != "" {
			return email.Email
		}
	}
	return ""
}

func githubProviderError(cause error) *apperr.Error {
	err := apperr.OauthProviderUnavailable()
	err.Cause = cause
	return err
}
