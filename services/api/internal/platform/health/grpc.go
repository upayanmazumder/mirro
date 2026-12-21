package health

import (
	"context"
	"fmt"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	pb "google.golang.org/grpc/health/grpc_health_v1"
)

type GRPC struct {
	connection *grpc.ClientConn
	client     pb.HealthClient
}

func NewGRPC(addr string) (*GRPC, error) {
	connection, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return nil, err
	}
	return &GRPC{connection: connection, client: pb.NewHealthClient(connection)}, nil
}

func (g *GRPC) Ping(ctx context.Context) error {
	response, err := g.client.Check(ctx, &pb.HealthCheckRequest{})
	if err != nil {
		return err
	}
	if response.GetStatus() != pb.HealthCheckResponse_SERVING {
		return fmt.Errorf("sync is not serving")
	}
	return nil
}
func (g *GRPC) Close() error { return g.connection.Close() }
