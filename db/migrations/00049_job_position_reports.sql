-- +goose Up
CREATE TABLE app.job_position_reports (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  position_id uuid NOT NULL REFERENCES app.job_positions(id) ON DELETE CASCADE,
  reporter_user_id uuid NOT NULL REFERENCES app.users(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('bad_job', 'duplicate', 'closed')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  resolved_by_user_id uuid REFERENCES app.users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (status = 'open' AND resolved_at IS NULL AND resolved_by_user_id IS NULL)
    OR (status <> 'open' AND resolved_at IS NOT NULL)
  )
);

-- At most one open report per (position, reporter) so each member contributes
-- at most 1 to a position's report counts and can switch or withdraw their flag.
CREATE UNIQUE INDEX job_position_reports_open_unique
  ON app.job_position_reports (position_id, reporter_user_id)
  WHERE status = 'open';
CREATE INDEX job_position_reports_position_status
  ON app.job_position_reports (position_id, status);

GRANT SELECT, INSERT, UPDATE, DELETE ON app.job_position_reports TO rsp_app;

-- +goose Down
DROP TABLE app.job_position_reports;
