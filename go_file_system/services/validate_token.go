package services

import (
	"context"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// JwkCache stores JWKS with expiration
type JwkCache struct {
	Keys      map[string]*rsa.PublicKey // kid -> public key
	ExpiresAt time.Time
}

// TokenValidator handles JWT validation with JWKS caching
type TokenValidator struct {
	wellKnownURL string
	cache        *JwkCache
	cacheTTL     time.Duration
	mu           sync.RWMutex
	client       *HttpServiceWellKnown
}

// NewTokenValidator creates a new token validator
func NewTokenValidator(wellKnownURL string, cacheTTL time.Duration) *TokenValidator {
	return &TokenValidator{
		wellKnownURL: wellKnownURL,
		cacheTTL:     cacheTTL,
		client: &HttpServiceWellKnown{
			URL:     wellKnownURL,
			Timeout: 10 * time.Second,
		},
	}
}

// ValidateToken validates JWT token using cached JWKS
func (tv *TokenValidator) ValidateToken(tokenString string) (*jwt.Token, error) {
	// Parse token without validation to get kid
	token, _, err := new(jwt.Parser).ParseUnverified(tokenString, jwt.MapClaims{})
	if err != nil {
		return nil, fmt.Errorf("invalid_token")
	}

	kid, ok := token.Header["kid"].(string)
	if !ok || kid == "" {
		return nil, fmt.Errorf("missing_kid")
	}

	// Get public key from cache or fetch
	publicKey, err := tv.getPublicKey(kid)
	if err != nil {
		return nil, err
	}

	// Validate token with public key
	validToken, err := jwt.Parse(tokenString, func(t *jwt.Token) (interface{}, error) {
		if _, ok := t.Method.(*jwt.SigningMethodRSA); !ok {
			return nil, fmt.Errorf("unexpected_signing_method")
		}
		return publicKey, nil
	})

	if err != nil {
		// If validation fails, invalidate cache for this kid
		tv.removeKeyFromCache(kid)
		return nil, fmt.Errorf("invalid_token")
	}

	return validToken, nil
}

// getPublicKey gets public key from cache or fetches from well-known URL
func (tv *TokenValidator) getPublicKey(kid string) (*rsa.PublicKey, error) {
	// Check cache first
	if key := tv.getFromCache(kid); key != nil {
		return key, nil
	}

	// Fetch from well-known URL
	if err := tv.refreshCache(); err != nil {
		return nil, err
	}

	// Try cache again after refresh
	key := tv.getFromCache(kid)
	if key == nil {
		return nil, fmt.Errorf("key_not_found")
	}

	return key, nil
}

// getFromCache retrieves key from cache if valid
func (tv *TokenValidator) getFromCache(kid string) *rsa.PublicKey {
	tv.mu.RLock()
	defer tv.mu.RUnlock()

	if tv.cache == nil || time.Now().After(tv.cache.ExpiresAt) {
		return nil
	}

	return tv.cache.Keys[kid]
}

// refreshCache fetches JWKS and updates cache
func (tv *TokenValidator) refreshCache() error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	jwks, err := tv.client.GetJwks(ctx)
	if err != nil {
		return err
	}

	keys := make(map[string]*rsa.PublicKey)
	for _, jwk := range jwks.Keys {
		if jwk.Kty != "RSA" {
			continue
		}

		publicKey, err := tv.jwkToPublicKey(&jwk)
		if err != nil {
			continue
		}

		keys[jwk.Kid] = publicKey
	}

	tv.mu.Lock()
	tv.cache = &JwkCache{
		Keys:      keys,
		ExpiresAt: time.Now().Add(tv.cacheTTL),
	}
	tv.mu.Unlock()

	return nil
}

// removeKeyFromCache removes a specific key from cache
func (tv *TokenValidator) removeKeyFromCache(kid string) {
	tv.mu.Lock()
	defer tv.mu.Unlock()

	if tv.cache != nil && tv.cache.Keys != nil {
		delete(tv.cache.Keys, kid)
	}
}

// jwkToPublicKey converts JWK to RSA public key
func (tv *TokenValidator) jwkToPublicKey(jwk *Jwk) (*rsa.PublicKey, error) {
	nBytes, err := base64.RawURLEncoding.DecodeString(jwk.N)
	if err != nil {
		return nil, err
	}

	eBytes, err := base64.RawURLEncoding.DecodeString(jwk.E)
	if err != nil {
		return nil, err
	}

	n := new(big.Int).SetBytes(nBytes)
	e := 0
	for _, b := range eBytes {
		e = e<<8 + int(b)
	}

	return &rsa.PublicKey{
		N: n,
		E: e,
	}, nil
}

// Middleware creates HTTP middleware for token validation
func (tv *TokenValidator) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		authHeader := r.Header.Get("Authorization")
		if authHeader == "" {
			http.Error(w, `{"error":"missing_authorization"}`, http.StatusUnauthorized)
			return
		}

		parts := strings.Split(authHeader, " ")
		if len(parts) != 2 || parts[0] != "Bearer" {
			http.Error(w, `{"error":"invalid_authorization"}`, http.StatusUnauthorized)
			return
		}

		token, err := tv.ValidateToken(parts[1])
		if err != nil {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
			return
		}

		// Store token in context for downstream handlers
		ctx := context.WithValue(r.Context(), "token", token)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
