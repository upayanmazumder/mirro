package valkey

import (
	"context"
	"fmt"

	vk "github.com/valkey-io/valkey-go"
)

type Client struct{ vk.Client }

func Open(rawURL string) (*Client, error) {
	opt, err := vk.ParseURL(rawURL)
	if err != nil {
		return nil, fmt.Errorf("valkey config: %w", err)
	}
	client, err := vk.NewClient(opt)
	if err != nil {
		return nil, fmt.Errorf("valkey connect: %w", err)
	}
	return &Client{client}, nil
}
func (c *Client) Ping(ctx context.Context) error { return c.Do(ctx, c.B().Ping().Build()).Error() }
func (c *Client) Publish(ctx context.Context, channel string, payload []byte) error {
	return c.Do(ctx, c.B().Publish().Channel(channel).Message(string(payload)).Build()).Error()
}

func (c *Client) Enqueue(ctx context.Context, stream, jobID string) error {
	return c.Do(ctx, c.B().Xadd().Key(stream).Maxlen().Almost().Threshold("10000").Id("*").FieldValue().FieldValue("job_id", jobID).Build()).Error()
}
