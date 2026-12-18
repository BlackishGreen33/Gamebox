package auth

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/clerk/clerk-sdk-go/v2"
	clerkhttp "github.com/clerk/clerk-sdk-go/v2/http"
	"github.com/clerk/clerk-sdk-go/v2/jwks"
	"github.com/clerk/clerk-sdk-go/v2/jwt"
)

type Session struct {
	UserID string
	OrgID  string
	ID     string
}

type sessionClaims struct {
	Version int    `json:"v"`
	Status  string `json:"sts"`
	Org     struct {
		ID string `json:"id"`
	} `json:"o"`
}

type Verifier struct {
	issuer  string
	parties map[string]bool
	options []clerkhttp.AuthorizationOption
}

func FromEnv() Verifier {
	verifier := Verifier{
		issuer:  clerkIssuer(os.Getenv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY")),
		parties: make(map[string]bool),
	}
	for _, name := range []string{"VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"} {
		if host := os.Getenv(name); host != "" {
			verifier.parties["https://"+host] = true
		}
	}
	for _, origin := range strings.Split(os.Getenv("CLERK_AUTHORIZED_PARTIES"), ",") {
		if origin = strings.TrimSpace(origin); origin != "" {
			verifier.parties[origin] = true
		}
	}

	if key := os.Getenv("CLERK_JWT_KEY"); key != "" {
		verifier.options = append(verifier.options, clerkhttp.JSONWebKey(key))
	} else if key := os.Getenv("CLERK_SECRET_KEY"); key != "" {
		config := &clerk.ClientConfig{}
		config.Key = &key
		config.HTTPClient = &http.Client{Timeout: 5 * time.Second}
		verifier.options = append(verifier.options, clerkhttp.JWKSClient(jwks.NewClient(config)))
	}
	return verifier
}

func clerkIssuer(key string) string {
	if !strings.HasPrefix(key, "pk_live_") && !strings.HasPrefix(key, "pk_test_") {
		return ""
	}
	host, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(key[8:], "="))
	if err != nil || !strings.HasSuffix(string(host), "$") {
		return ""
	}
	return "https://" + strings.TrimSuffix(string(host), "$")
}

func (v Verifier) Wrap(next http.HandlerFunc) http.Handler {
	if v.issuer == "" || len(v.options) == 0 {
		return next
	}
	options := append([]clerkhttp.AuthorizationOption{
		clerkhttp.ProxyURL(v.issuer),
		clerkhttp.Leeway(5 * time.Second),
		clerkhttp.CustomClaimsConstructor(func(context.Context) any { return &sessionClaims{} }),
		clerkhttp.AuthorizationJWTExtractor(sessionToken),
		clerkhttp.AuthorizationFailureHandler(next),
	}, v.options...)
	return clerkhttp.WithHeaderAuthorization(options...)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		claims, ok := clerk.SessionClaimsFromContext(r.Context())
		if ok && v.acceptsParty(r, claims.AuthorizedParty) {
			extra := claims.Custom.(*sessionClaims)
			orgID := claims.ActiveOrganizationID
			if extra.Version == 2 {
				orgID = extra.Org.ID
			}
			if claims.Expiry != nil && claims.Subject != "" && claims.SessionID != "" &&
				(extra.Status == "" || extra.Status == "active") {
				session := Session{UserID: claims.Subject, OrgID: orgID, ID: claims.SessionID}
				r = r.WithContext(context.WithValue(r.Context(), sessionKey{}, session))
			}
		}
		next(w, r)
	}))
}

func (v Verifier) acceptsParty(r *http.Request, party string) bool {
	if party == "" || v.parties[party] {
		return true
	}
	origin, err := url.Parse(party)
	if err != nil || origin.User != nil || party != origin.Scheme+"://"+origin.Host ||
		!strings.EqualFold(origin.Host, r.Host) {
		return false
	}
	return origin.Scheme == "https" || (origin.Scheme == "http" &&
		(origin.Hostname() == "localhost" || origin.Hostname() == "127.0.0.1" || origin.Hostname() == "::1"))
}

func sessionToken(r *http.Request) string {
	var rawJWT string
	if header := r.Header.Get("Authorization"); header != "" {
		scheme, value, ok := strings.Cut(header, " ")
		if ok && strings.EqualFold(scheme, "Bearer") {
			rawJWT = strings.TrimSpace(value)
		}
	} else if cookie, err := r.Cookie("__session"); err == nil {
		rawJWT = cookie.Value
	}
	if rawJWT == "" || len(rawJWT) > 8192 {
		return ""
	}
	decoded, err := jwt.Decode(r.Context(), &jwt.DecodeParams{Token: rawJWT})
	if err != nil || (decoded.Category != "" && decoded.Category != jwt.SessionTokenCategory) {
		return ""
	}
	return rawJWT
}

type sessionKey struct{}

func Current(r *http.Request) Session {
	session, _ := r.Context().Value(sessionKey{}).(Session)
	return session
}
