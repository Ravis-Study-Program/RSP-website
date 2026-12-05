-- +goose Up

CREATE TYPE app.announcement_ack_mode AS ENUM (
  'none',
  'button',
  'keyword',
  'reaction',
  'quiz'
);

CREATE TYPE app.announcement_target_kind AS ENUM (
  'all',
  'season_members',
  'season_students',
  'season_mentors',
  'current_mentors',
  'graduates'
);

CREATE TABLE app.announcements (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  body_html text NOT NULL CHECK (length(trim(body_html)) BETWEEN 1 AND 50000),
  author_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  pinned boolean NOT NULL DEFAULT false,
  ack_mode app.announcement_ack_mode NOT NULL DEFAULT 'none',
  ack_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  ack_version integer NOT NULL DEFAULT 1 CHECK (ack_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  edited_at timestamptz,
  deleted_at timestamptz
);

CREATE INDEX announcements_active_order
  ON app.announcements (pinned DESC, created_at DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE TRIGGER announcements_touch_updated_at
  BEFORE UPDATE ON app.announcements
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE app.announcement_targets (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  announcement_id uuid NOT NULL REFERENCES app.announcements(id) ON DELETE CASCADE,
  kind app.announcement_target_kind NOT NULL,
  season_id uuid REFERENCES app.seasons(id) ON DELETE RESTRICT,
  CONSTRAINT announcement_targets_season_required CHECK (
    (kind IN ('season_members', 'season_students', 'season_mentors') AND season_id IS NOT NULL)
    OR (kind IN ('all', 'current_mentors', 'graduates') AND season_id IS NULL)
  )
);

CREATE UNIQUE INDEX announcement_targets_unique_global
  ON app.announcement_targets (announcement_id, kind)
  WHERE season_id IS NULL;

CREATE UNIQUE INDEX announcement_targets_unique_season
  ON app.announcement_targets (announcement_id, kind, season_id)
  WHERE season_id IS NOT NULL;

CREATE INDEX announcement_targets_announcement
  ON app.announcement_targets (announcement_id);

CREATE TABLE app.announcement_recipients (
  announcement_id uuid NOT NULL REFERENCES app.announcements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE RESTRICT,
  read_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_version integer,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  email_sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (announcement_id, user_id)
);

CREATE INDEX announcement_recipients_user
  ON app.announcement_recipients (user_id, announcement_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON app.announcements, app.announcement_targets,
  app.announcement_recipients TO rsp_app;

-- +goose Down

DROP TABLE app.announcement_recipients;
DROP TABLE app.announcement_targets;
DROP TABLE app.announcements;
DROP TYPE app.announcement_target_kind;
DROP TYPE app.announcement_ack_mode;
