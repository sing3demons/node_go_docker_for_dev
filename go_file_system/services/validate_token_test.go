package services

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"math/big"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

// Helper function to generate RSA key pair
func generateRSAKeyPair() (*rsa.PrivateKey, *rsa.PublicKey, error) {
	privateKey, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, nil, err
	}
	return privateKey, &privateKey.PublicKey, nil
}

// Helper function to create JWKS server
func createJWKSServer(t *testing.T, privateKey *rsa.PrivateKey, kid string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		publicKey := &privateKey.PublicKey

		nBytes := publicKey.N.Bytes()
		eBytes := big.NewInt(int64(publicKey.E)).Bytes()

		jwks := WellKnownJwks{
			Keys: []Jwk{
				{
					Kty: "RSA",
					Use: "sig",
					Kid: kid,
					Alg: "RS256",
					N:   base64.RawURLEncoding.EncodeToString(nBytes),
					E:   base64.RawURLEncoding.EncodeToString(eBytes),
				},
			},
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(jwks)
	}))
}

// Helper function to create JWT token
func createToken(privateKey *rsa.PrivateKey, kid string, claims jwt.MapClaims) (string, error) {
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, claims)
	token.Header["kid"] = kid
	return token.SignedString(privateKey)
}

func TestNewTokenValidator(t *testing.T) {
	validator := NewTokenValidator("https://example.com/.well-known/jwks.json", 15*time.Minute)

	if validator == nil {
		t.Fatal("Expected validator, got nil")
	}

	if validator.wellKnownURL != "https://example.com/.well-known/jwks.json" {
		t.Errorf("Expected URL to be set correctly")
	}

	if validator.cacheTTL != 15*time.Minute {
		t.Errorf("Expected cache TTL to be 15 minutes")
	}
}

func TestValidateToken_Success(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	server := createJWKSServer(t, privateKey, kid)
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	claims := jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
		"iat": time.Now().Unix(),
	}

	tokenString, err := createToken(privateKey, kid, claims)
	if err != nil {
		t.Fatal(err)
	}

	token, err := validator.ValidateToken(tokenString)
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	if !token.Valid {
		t.Error("Expected token to be valid")
	}
}

func TestValidateToken_InvalidToken(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, err := validator.ValidateToken("invalid.token.here")
	if err == nil {
		t.Fatal("Expected error for invalid token")
	}

	if err.Error() != "invalid_token" {
		t.Errorf("Expected 'invalid_token', got '%s'", err.Error())
	}
}

func TestValidateToken_MissingKid(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	// Create token without kid
	token := jwt.NewWithClaims(jwt.SigningMethodRS256, jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
	})

	tokenString, err := token.SignedString(privateKey)
	if err != nil {
		t.Fatal(err)
	}

	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, err = validator.ValidateToken(tokenString)
	if err == nil {
		t.Fatal("Expected error for missing kid")
	}

	if err.Error() != "missing_kid" {
		t.Errorf("Expected 'missing_kid', got '%s'", err.Error())
	}
}

func TestValidateToken_ExpiredToken(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	server := createJWKSServer(t, privateKey, kid)
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	claims := jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(-1 * time.Hour).Unix(), // Expired
		"iat": time.Now().Add(-2 * time.Hour).Unix(),
	}

	tokenString, err := createToken(privateKey, kid, claims)
	if err != nil {
		t.Fatal(err)
	}

	_, err = validator.ValidateToken(tokenString)
	if err == nil {
		t.Fatal("Expected error for expired token")
	}

	if err.Error() != "invalid_token" {
		t.Errorf("Expected 'invalid_token', got '%s'", err.Error())
	}
}

func TestValidateToken_KeyNotFound(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	// Create server with different kid
	server := createJWKSServer(t, privateKey, "different-kid")
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	claims := jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
	}

	tokenString, err := createToken(privateKey, "non-existent-kid", claims)
	if err != nil {
		t.Fatal(err)
	}

	_, err = validator.ValidateToken(tokenString)
	if err == nil {
		t.Fatal("Expected error for key not found")
	}

	if err.Error() != "key_not_found" {
		t.Errorf("Expected 'key_not_found', got '%s'", err.Error())
	}
}

func TestGetFromCache_CacheHit(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, publicKey, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	// Set cache
	validator.cache = &JwkCache{
		Keys: map[string]*rsa.PublicKey{
			"test-kid": publicKey,
		},
		ExpiresAt: time.Now().Add(15 * time.Minute),
	}

	key := validator.getFromCache("test-kid")
	if key == nil {
		t.Error("Expected key from cache, got nil")
	}
}

func TestGetFromCache_CacheExpired(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, publicKey, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	// Set expired cache
	validator.cache = &JwkCache{
		Keys: map[string]*rsa.PublicKey{
			"test-kid": publicKey,
		},
		ExpiresAt: time.Now().Add(-1 * time.Minute),
	}

	key := validator.getFromCache("test-kid")
	if key != nil {
		t.Error("Expected nil for expired cache, got key")
	}
}

func TestGetFromCache_NilCache(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	key := validator.getFromCache("test-kid")
	if key != nil {
		t.Error("Expected nil for nil cache, got key")
	}
}

func TestRemoveKeyFromCache(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, publicKey, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	validator.cache = &JwkCache{
		Keys: map[string]*rsa.PublicKey{
			"test-kid": publicKey,
		},
		ExpiresAt: time.Now().Add(15 * time.Minute),
	}

	validator.removeKeyFromCache("test-kid")

	if validator.cache.Keys["test-kid"] != nil {
		t.Error("Expected key to be removed from cache")
	}
}

func TestRemoveKeyFromCache_NilCache(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	// Should not panic
	validator.removeKeyFromCache("test-kid")
}

func TestJwkToPublicKey_Success(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, publicKey, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	nBytes := publicKey.N.Bytes()
	eBytes := big.NewInt(int64(publicKey.E)).Bytes()

	jwk := &Jwk{
		N: base64.RawURLEncoding.EncodeToString(nBytes),
		E: base64.RawURLEncoding.EncodeToString(eBytes),
	}

	key, err := validator.jwkToPublicKey(jwk)
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	if key == nil {
		t.Error("Expected public key, got nil")
	}
}

func TestJwkToPublicKey_InvalidN(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	jwk := &Jwk{
		N: "invalid!!!base64",
		E: "AQAB",
	}

	_, err := validator.jwkToPublicKey(jwk)
	if err == nil {
		t.Error("Expected error for invalid N")
	}
}

func TestJwkToPublicKey_InvalidE(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	_, publicKey, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	nBytes := publicKey.N.Bytes()

	jwk := &Jwk{
		N: base64.RawURLEncoding.EncodeToString(nBytes),
		E: "invalid!!!base64",
	}

	_, err = validator.jwkToPublicKey(jwk)
	if err == nil {
		t.Error("Expected error for invalid E")
	}
}

func TestRefreshCache_Success(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	server := createJWKSServer(t, privateKey, kid)
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	err = validator.refreshCache()
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	if validator.cache == nil {
		t.Fatal("Expected cache to be set")
	}

	if len(validator.cache.Keys) != 1 {
		t.Errorf("Expected 1 key in cache, got %d", len(validator.cache.Keys))
	}
}

func TestRefreshCache_NonRSAKey(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		jwks := WellKnownJwks{
			Keys: []Jwk{
				{
					Kty: "EC", // Not RSA
					Kid: "test-kid",
				},
			},
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(jwks)
	}))
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	err := validator.refreshCache()
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	// Should skip non-RSA keys
	if len(validator.cache.Keys) != 0 {
		t.Errorf("Expected 0 keys in cache, got %d", len(validator.cache.Keys))
	}
}

func TestRefreshCache_InvalidJWK(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		jwks := WellKnownJwks{
			Keys: []Jwk{
				{
					Kty: "RSA",
					Kid: "test-kid",
					N:   "invalid!!!",
					E:   "invalid!!!",
				},
			},
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(jwks)
	}))
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	err := validator.refreshCache()
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	// Should skip invalid JWKs
	if len(validator.cache.Keys) != 0 {
		t.Errorf("Expected 0 keys in cache, got %d", len(validator.cache.Keys))
	}
}

func TestMiddleware_Success(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	server := createJWKSServer(t, privateKey, kid)
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	claims := jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
	}

	tokenString, err := createToken(privateKey, kid, claims)
	if err != nil {
		t.Fatal(err)
	}

	handler := validator.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("success"))
	}))

	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Authorization", "Bearer "+tokenString)

	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Errorf("Expected status 200, got %d", w.Code)
	}
}

func TestMiddleware_MissingAuthorization(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	handler := validator.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	w := httptest.NewRecorder()

	handler.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("Expected status 401, got %d", w.Code)
	}
}

func TestMiddleware_InvalidAuthorizationFormat(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	handler := validator.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	tests := []string{
		"InvalidToken",
		"Bearer",
		"Basic token123",
	}

	for _, authHeader := range tests {
		req := httptest.NewRequest("GET", "/", nil)
		req.Header.Set("Authorization", authHeader)

		w := httptest.NewRecorder()
		handler.ServeHTTP(w, req)

		if w.Code != http.StatusUnauthorized {
			t.Errorf("Expected status 401 for '%s', got %d", authHeader, w.Code)
		}
	}
}

func TestMiddleware_InvalidToken(t *testing.T) {
	validator := NewTokenValidator("https://example.com", 15*time.Minute)

	handler := validator.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("Authorization", "Bearer invalid.token.here")

	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("Expected status 401, got %d", w.Code)
	}
}

func TestValidateToken_CacheUsed(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	requestCount := 0

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestCount++
		publicKey := &privateKey.PublicKey

		nBytes := publicKey.N.Bytes()
		eBytes := big.NewInt(int64(publicKey.E)).Bytes()

		jwks := WellKnownJwks{
			Keys: []Jwk{
				{
					Kty: "RSA",
					Kid: kid,
					N:   base64.RawURLEncoding.EncodeToString(nBytes),
					E:   base64.RawURLEncoding.EncodeToString(eBytes),
				},
			},
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(jwks)
	}))
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	claims := jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
	}

	tokenString, err := createToken(privateKey, kid, claims)
	if err != nil {
		t.Fatal(err)
	}

	// First call - should fetch from server
	_, err = validator.ValidateToken(tokenString)
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	if requestCount != 1 {
		t.Errorf("Expected 1 request, got %d", requestCount)
	}

	// Second call - should use cache
	_, err = validator.ValidateToken(tokenString)
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	if requestCount != 1 {
		t.Errorf("Expected 1 request (cached), got %d", requestCount)
	}
}

func TestGetPublicKey_RefreshCacheFails(t *testing.T) {
	// Create server that returns error
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	_, err := validator.getPublicKey("test-kid")
	if err == nil {
		t.Fatal("Expected error when refresh cache fails")
	}
}

func TestRefreshCache_GetJwksFails(t *testing.T) {
	// Create server that returns 500
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	err := validator.refreshCache()
	if err == nil {
		t.Fatal("Expected error when GetJwks fails")
	}
}

func TestValidateToken_WrongSigningKey(t *testing.T) {
	// Create token with one key
	privateKey1, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	// Create server with different key
	privateKey2, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	server := createJWKSServer(t, privateKey2, kid)
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	claims := jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
	}

	// Sign with key1 but server has key2
	tokenString, err := createToken(privateKey1, kid, claims)
	if err != nil {
		t.Fatal(err)
	}

	_, err = validator.ValidateToken(tokenString)
	if err == nil {
		t.Fatal("Expected error for wrong signing key")
	}

	if err.Error() != "invalid_token" {
		t.Errorf("Expected 'invalid_token', got '%s'", err.Error())
	}
}

func TestValidateToken_UnexpectedSigningMethod(t *testing.T) {
	privateKey, _, err := generateRSAKeyPair()
	if err != nil {
		t.Fatal(err)
	}

	kid := "test-kid"
	server := createJWKSServer(t, privateKey, kid)
	defer server.Close()

	validator := NewTokenValidator(server.URL, 15*time.Minute)

	// Create token with HMAC instead of RSA
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{
		"sub": "1234567890",
		"exp": time.Now().Add(1 * time.Hour).Unix(),
	})
	token.Header["kid"] = kid

	tokenString, err := token.SignedString([]byte("secret"))
	if err != nil {
		t.Fatal(err)
	}

	// Pre-populate cache with RSA key
	err = validator.refreshCache()
	if err != nil {
		t.Fatal(err)
	}

	_, err = validator.ValidateToken(tokenString)
	if err == nil {
		t.Fatal("Expected error for unexpected signing method")
	}

	if err.Error() != "invalid_token" {
		t.Errorf("Expected 'invalid_token', got '%s'", err.Error())
	}
}
