package auth

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/google/go-github/v94/github"
	"golang.org/x/oauth2"

	"github.com/upayanmazumder/mirro/services/api/internal/apperr"
)

const (
	defaultGithubOAuthBaseURL = "https://github.com"
	defaultGithubAPIBaseURL   = "https://api.github.com"
	githubTimeout             = 10 * time.Second
	githubEmailsPerPage       = 100
)

// githubScopes lists the scopes GitHub sign-in asks for.
var githubScopes = []string{"read:user", "user:email"}

type githubClient struct {
	oauth      oauth2.Config
	http       *http.Client
	apiBaseURL string
}

type githubIdentity struct {
	ID        int64
	Login     string
	Name      string
	Email     string
	AvatarURL string
}

func newGithubClient(clientID, clientSecret string) *githubClient {
	c := &githubClient{
		oauth: oauth2.Config{ClientID: clientID, ClientSecret: clientSecret, Scopes: githubScopes},
		http:  &http.Client{Timeout: githubTimeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
	c.setBaseURLs(defaultGithubOAuthBaseURL, defaultGithubAPIBaseURL)
	return c
}

// setBaseURLs points the client at another GitHub host. Tests use it for a fake server.
func (c *githubClient) setBaseURLs(oauthBase, apiBase string) {
	c.oauth.Endpoint = oauth2.Endpoint{
		AuthURL:  oauthBase + "/login/oauth/authorize",
		TokenURL: oauthBase + "/login/oauth/access_token",
		// GitHub reads the client credentials from the form body.
		AuthStyle: oauth2.AuthStyleInParams,
	}
	c.apiBaseURL = apiBase
}

func (c *githubClient) enabled() bool {
	return c != nil && c.oauth.ClientID != "" && c.oauth.ClientSecret != ""
}

func (c *githubClient) authorizeURL(redirectURI, state, verifier string) string {
	config := c.oauth
	config.RedirectURL = redirectURI
	return config.AuthCodeURL(state, oauth2.S256ChallengeOption(verifier))
}

func (c *githubClient) fetchIdentity(ctx context.Context, redirectURI, code, verifier string) (githubIdentity, error) {
	config := c.oauth
	config.RedirectURL = redirectURI
	token, err := config.Exchange(context.WithValue(ctx, oauth2.HTTPClient, c.http), code, oauth2.VerifierOption(verifier))
	if err != nil {
		return githubIdentity{}, githubProviderError(err)
	}
	apiURL := c.apiBaseURL + "/"
	api, err := github.NewClient(
		github.WithAuthToken(token.AccessToken),
		github.WithTimeout(githubTimeout),
		github.WithURLs(&apiURL, nil),
	)
	if err != nil {
		return githubIdentity{}, githubProviderError(err)
	}
	user, _, err := api.Users.Get(ctx, "")
	if err != nil {
		return githubIdentity{}, githubProviderError(err)
	}
	emails, _, err := api.Users.ListEmails(ctx, &github.ListOptions{PerPage: githubEmailsPerPage})
	if err != nil {
		return githubIdentity{}, githubProviderError(err)
	}
	if user.GetID() == 0 {
		return githubIdentity{}, githubProviderError(errors.New("github user id missing"))
	}
	email := primaryVerifiedEmail(emails)
	if email == "" {
		return githubIdentity{}, apperr.OauthEmailUnverified()
	}
	return githubIdentity{ID: user.GetID(), Login: user.GetLogin(), Name: user.GetName(), Email: email, AvatarURL: user.GetAvatarURL()}, nil
}

func primaryVerifiedEmail(emails []*github.UserEmail) string {
	for _, email := range emails {
		if email.GetPrimary() && email.GetVerified() && email.GetEmail() != "" {
			return email.GetEmail()
		}
	}
	return ""
}

func githubProviderError(cause error) *apperr.Error {
	err := apperr.OauthProviderUnavailable()
	err.Cause = cause
	return err
}
