package rawbody

import "context"

type key struct{}

func With(ctx context.Context, body []byte) context.Context {
	return context.WithValue(ctx, key{}, body)
}

func From(ctx context.Context) ([]byte, bool) {
	body, ok := ctx.Value(key{}).([]byte)
	return body, ok
}
