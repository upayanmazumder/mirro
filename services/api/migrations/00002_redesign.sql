-- +goose Up
ALTER TABLE workspaces
  ADD COLUMN icon text CHECK (icon IS NULL OR char_length(icon) <= 8),
  ADD COLUMN color text NOT NULL DEFAULT 'tomato'
    CHECK (color IN ('tomato', 'butter', 'mint', 'sky', 'lilac', 'sand'));

CREATE TABLE board_previews (
  board_id uuid PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/webp', 'image/png')),
  data bytea NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE comment_reactions (
  comment_id uuid NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reaction text NOT NULL CHECK (reaction IN ('thumbs_up', 'heart', 'tada', 'smile', 'thinking', 'eyes')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id, reaction)
);
CREATE INDEX comment_reactions_user_idx ON comment_reactions(user_id);

-- +goose Down
DROP TABLE comment_reactions;
DROP TABLE board_previews;
ALTER TABLE workspaces DROP COLUMN color, DROP COLUMN icon;
