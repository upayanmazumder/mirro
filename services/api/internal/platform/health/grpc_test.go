package health

import (
	"context"
	"net"
	"testing"

	"google.golang.org/grpc"
	grpcHealth "google.golang.org/grpc/health"
	pb "google.golang.org/grpc/health/grpc_health_v1"
)

func TestGRPC(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	server := grpc.NewServer()
	health := grpcHealth.NewServer()
	pb.RegisterHealthServer(server, health)
	done := make(chan error, 1)
	go func() { done <- server.Serve(listener) }()
	t.Cleanup(func() {
		server.Stop()
		if err := <-done; err != nil {
			t.Error(err)
		}
	})
	client, err := NewGRPC(listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if err := client.Close(); err != nil {
			t.Error(err)
		}
	}()
	for _, status := range []pb.HealthCheckResponse_ServingStatus{pb.HealthCheckResponse_SERVING, pb.HealthCheckResponse_NOT_SERVING} {
		health.SetServingStatus("", status)
		err = client.Ping(t.Context())
		if (err == nil) != (status == pb.HealthCheckResponse_SERVING) {
			t.Fatal(err)
		}
	}
	canceled, cancel := context.WithCancel(t.Context())
	cancel()
	if err = client.Ping(canceled); err == nil {
		t.Fatal("canceled health succeeded")
	}
}
