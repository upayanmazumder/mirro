package httpserver

import (
	"context"
	"net"
	"net/http"
	"testing"
)

func TestListenersAndShutdown(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	addresses := make(chan string, 3)
	servers := make([]*http.Server, 3)
	for i := range servers {
		server := New("127.0.0.1:0", http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }))
		server.BaseContext = func(listener net.Listener) context.Context { addresses <- listener.Addr().String(); return ctx }
		servers[i] = server
	}
	done := make(chan error, 1)
	go func() { done <- Run(ctx, servers...) }()
	for range servers {
		addr := <-addresses
		request, err := http.NewRequestWithContext(t.Context(), http.MethodGet, "http://"+addr, nil)
		if err != nil {
			t.Fatal(err)
		}
		response, err := http.DefaultClient.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		if err = response.Body.Close(); err != nil {
			t.Fatal(err)
		}
		if response.StatusCode != http.StatusNoContent {
			t.Fatal(response.StatusCode)
		}
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}

func TestListenerFailure(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = listener.Close() }()
	if err = Run(t.Context(), New("127.0.0.1:0", http.NotFoundHandler()), New(listener.Addr().String(), http.NotFoundHandler())); err == nil {
		t.Fatal("duplicate bind succeeded")
	}
}
