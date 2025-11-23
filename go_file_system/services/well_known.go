package services

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"time"
)

type WellKnownJwks struct {
	Keys []Jwk `json:"keys"`
}

type Jwk struct {
	Kty string   `json:"kty"`
	Use string   `json:"use"`
	Kid string   `json:"kid"`
	Alg string   `json:"alg"`
	N   string   `json:"n"`
	E   string   `json:"e"`
	X5c []string `json:"x5c,omitempty"`
}

const (
	ErrTimeout       = "timeout"
	ErrConnectionErr = "connection_error"
	ErrDataNotFound  = "data_not_found"
	ErrClientErr     = "client_error"
	ErrServerErr     = "server_error"
	ErrParseErr      = "parse_error"
	ErrReadErr       = "read_error"
)

type HttpServiceWellKnown struct {
	URL     string
	Timeout time.Duration
}

func (h *HttpServiceWellKnown) GetJwks(ctx context.Context) (*WellKnownJwks, error) {
	resp, err := h.doRequest(ctx)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if err := h.validateResponse(resp); err != nil {
		return nil, err
	}

	return h.parseResponse(resp)
}

func (h *HttpServiceWellKnown) doRequest(ctx context.Context) (*http.Response, error) {
	fmt.Println("Url: ", h.URL)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, h.URL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: h.Timeout}
	resp, err := client.Do(req)
	if err != nil {
		return nil, h.classifyError(err)
	}
	return resp, nil
}

func (h *HttpServiceWellKnown) classifyError(err error) error {
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return fmt.Errorf(ErrTimeout)
	}

	var urlErr *url.Error
	if errors.As(err, &urlErr) {
		var netOpErr *net.OpError
		if errors.As(urlErr.Err, &netOpErr) && netOpErr.Timeout() {
			return fmt.Errorf(ErrTimeout)
		}
	}
	return fmt.Errorf(ErrConnectionErr)
}

func (h *HttpServiceWellKnown) validateResponse(resp *http.Response) error {
	switch {
	case resp.StatusCode == http.StatusNotFound:
		return fmt.Errorf(ErrDataNotFound)
	case resp.StatusCode >= 400 && resp.StatusCode < 500:
		return fmt.Errorf(ErrClientErr)
	case resp.StatusCode >= 500:
		return fmt.Errorf(ErrServerErr)
	}
	return nil
}

func (h *HttpServiceWellKnown) parseResponse(resp *http.Response) (*WellKnownJwks, error) {
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf(ErrReadErr)
	}

	var jwks WellKnownJwks
	if err := json.Unmarshal(body, &jwks); err != nil {
		return nil, fmt.Errorf(ErrParseErr)
	}

	if len(jwks.Keys) == 0 {
		return nil, fmt.Errorf(ErrDataNotFound)
	}

	return &jwks, nil
}
