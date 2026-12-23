-- +goose Up
-- One row holds the look that follows a signed-in person to every device.
CREATE TABLE user_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  contrast text NOT NULL DEFAULT 'system' CHECK (contrast IN ('system', 'normal', 'more')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE user_preferences;
