package services

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

func TestHttpServiceWellKnown_GetJwks_Success(t *testing.T) {
	// Mock server
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"keys":[{"kty":"RSA","use":"sig","kid":"test","alg":"RS256","n":"test","e":"AQAB"}]}`))
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	jwks, err := service.GetJwks(context.Background())
	if err != nil {
		t.Fatalf("Expected no error, got %v", err)
	}

	if len(jwks.Keys) != 1 {
		t.Errorf("Expected 1 key, got %d", len(jwks.Keys))
	}

	if jwks.Keys[0].Kid != "test" {
		t.Errorf("Expected kid 'test', got '%s'", jwks.Keys[0].Kid)
	}
}

func TestHttpServiceWellKnown_GetJwks_EmptyKeys(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"keys":[]}`))
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected error for empty keys")
	}

	if err.Error() != ErrDataNotFound {
		t.Errorf("Expected '%s', got '%s'", ErrDataNotFound, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_404(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected error for 404")
	}

	if err.Error() != ErrDataNotFound {
		t.Errorf("Expected '%s', got '%s'", ErrDataNotFound, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_ClientError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected error for 400")
	}

	if err.Error() != ErrClientErr {
		t.Errorf("Expected '%s', got '%s'", ErrClientErr, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_ServerError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected error for 500")
	}

	if err.Error() != ErrServerErr {
		t.Errorf("Expected '%s', got '%s'", ErrServerErr, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_InvalidJSON(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`invalid json`))
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected error for invalid JSON")
	}

	if err.Error() != ErrParseErr {
		t.Errorf("Expected '%s', got '%s'", ErrParseErr, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_Timeout(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(2 * time.Second)
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 100 * time.Millisecond,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected timeout error")
	}

	if err.Error() != ErrTimeout {
		t.Errorf("Expected '%s', got '%s'", ErrTimeout, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_ContextTimeout(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(2 * time.Second)
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	service := &HttpServiceWellKnown{
		URL:     server.URL,
		Timeout: 5 * time.Second,
	}

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()

	_, err := service.GetJwks(ctx)
	if err == nil {
		t.Fatal("Expected context timeout error")
	}

	if err.Error() != ErrTimeout {
		t.Errorf("Expected '%s', got '%s'", ErrTimeout, err.Error())
	}
}

func TestHttpServiceWellKnown_GetJwks_ConnectionError(t *testing.T) {
	service := &HttpServiceWellKnown{
		URL:     "http://localhost:9999",
		Timeout: 1 * time.Second,
	}

	_, err := service.GetJwks(context.Background())
	if err == nil {
		t.Fatal("Expected connection error")
	}

	if err.Error() != ErrConnectionErr {
		t.Errorf("Expected '%s', got '%s'", ErrConnectionErr, err.Error())
	}
}

func TestClassifyError_Timeout(t *testing.T) {
	service := &HttpServiceWellKnown{}

	tests := []struct {
		name string
		err  error
		want string
	}{
		{
			name: "context deadline exceeded",
			err:  context.DeadlineExceeded,
			want: ErrTimeout,
		},
		{
			name: "context canceled",
			err:  context.Canceled,
			want: ErrTimeout,
		},
		{
			name: "network timeout",
			err: &url.Error{
				Op:  "Get",
				URL: "http://example.com",
				Err: &net.OpError{
					Op:  "dial",
					Net: "tcp",
					Err: &timeoutError{},
				},
			},
			want: ErrTimeout,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := service.classifyError(tt.err)
			if err.Error() != tt.want {
				t.Errorf("Expected '%s', got '%s'", tt.want, err.Error())
			}
		})
	}
}

func TestValidateResponse(t *testing.T) {
	service := &HttpServiceWellKnown{}

	tests := []struct {
		name       string
		statusCode int
		wantErr    string
	}{
		{"200 OK", 200, ""},
		{"404 Not Found", 404, ErrDataNotFound},
		{"400 Bad Request", 400, ErrClientErr},
		{"403 Forbidden", 403, ErrClientErr},
		{"500 Internal Server Error", 500, ErrServerErr},
		{"502 Bad Gateway", 502, ErrServerErr},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			resp := &http.Response{StatusCode: tt.statusCode}
			err := service.validateResponse(resp)

			if tt.wantErr == "" {
				if err != nil {
					t.Errorf("Expected no error, got %v", err)
				}
			} else {
				if err == nil {
					t.Fatal("Expected error")
				}
				if err.Error() != tt.wantErr {
					t.Errorf("Expected '%s', got '%s'", tt.wantErr, err.Error())
				}
			}
		})
	}
}

// Mock timeout error
type timeoutError struct{}

func (e *timeoutError) Error() string   { return "timeout" }
func (e *timeoutError) Timeout() bool   { return true }
func (e *timeoutError) Temporary() bool { return true }

func TestHttpServiceWellKnown_DoRequest_InvalidURL(t *testing.T) {
	service := &HttpServiceWellKnown{
		URL:     "://invalid-url",
		Timeout: 5 * time.Second,
	}

	_, err := service.doRequest(context.Background())
	if err == nil {
		t.Fatal("Expected error for invalid URL")
	}
}

func TestHttpServiceWellKnown_ParseResponse_ReadError(t *testing.T) {
	service := &HttpServiceWellKnown{}

	// Create response with body that will cause read error
	resp := &http.Response{
		StatusCode: 200,
		Body:       &errorReader{},
	}

	_, err := service.parseResponse(resp)
	if err == nil {
		t.Fatal("Expected read error")
	}

	if err.Error() != ErrReadErr {
		t.Errorf("Expected '%s', got '%s'", ErrReadErr, err.Error())
	}
}

func TestClassifyError_ConnectionError(t *testing.T) {
	service := &HttpServiceWellKnown{}

	tests := []struct {
		name string
		err  error
		want string
	}{
		{
			name: "generic connection error",
			err:  &url.Error{Op: "Get", URL: "http://example.com", Err: &net.OpError{Op: "dial"}},
			want: ErrConnectionErr,
		},
		{
			name: "other error",
			err:  &url.Error{Op: "Get", URL: "http://example.com", Err: http.ErrNotSupported},
			want: ErrConnectionErr,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			err := service.classifyError(tt.err)
			if err.Error() != tt.want {
				t.Errorf("Expected '%s', got '%s'", tt.want, err.Error())
			}
		})
	}
}

// Mock error reader
type errorReader struct{}

func (e *errorReader) Read(p []byte) (n int, err error) {
	return 0, http.ErrBodyReadAfterClose
}

func (e *errorReader) Close() error {
	return nil
}
