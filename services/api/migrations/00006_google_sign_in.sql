-- +goose Up
-- google_sub holds the stable Google subject id. Google lets people change the email on an
-- account, so sign-in finds a returning user by this id and never by the email.
ALTER TABLE users ADD COLUMN google_sub text UNIQUE;

-- +goose Down
ALTER TABLE users DROP COLUMN google_sub;
