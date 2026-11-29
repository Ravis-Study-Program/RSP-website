package dal

import (
	"context"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/jobs"
	"github.com/jackc/pgx/v5"
)

func (p *Store) ListUserJobPositionReports(ctx context.Context, userID string) ([]jobs.UserPositionReport, error) {
	rows, err := p.pool.Query(ctx, `SELECT r.position_id,r.reason
 FROM app.job_position_reports r
 JOIN app.job_positions p ON p.id=r.position_id AND p.merged_into_id IS NULL
 WHERE r.reporter_user_id=$1 AND r.status='open'
 ORDER BY r.position_id`, userID)
	if err != nil {
		return nil, err
	}
	items, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (jobs.UserPositionReport, error) {
		var v jobs.UserPositionReport
		err := row.Scan(&v.PositionID, &v.Reason)
		return v, err
	})
	if items == nil {
		items = []jobs.UserPositionReport{}
	}
	return items, err
}

func (p *Store) UpsertJobPositionReport(ctx context.Context, userID, positionID, reason string) error {
	tx, err := p.beginJobs(ctx, userID)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	canonical, err := jobCanonicalID(ctx, tx, positionID)
	if err != nil {
		return err
	}
	var status string
	if err = tx.QueryRow(ctx, `SELECT status FROM app.job_positions WHERE id=$1`, canonical).Scan(&status); err != nil {
		return noRows(err)
	}
	if reason == jobs.ReportReasonClosed && status == "closed" {
		return jobs.ErrPositionAlreadyClosed
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.job_position_reports(position_id,reporter_user_id,reason)
 VALUES($1,$2,$3)
 ON CONFLICT (position_id, reporter_user_id) WHERE status='open'
 DO UPDATE SET reason=EXCLUDED.reason,updated_at=now()`, canonical, userID, reason); err != nil {
		return mapDatabaseError(err)
	}
	return tx.Commit(ctx)
}

func (p *Store) DeleteUserJobPositionReport(ctx context.Context, userID, positionID string) error {
	tx, err := p.beginJobs(ctx, userID)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	canonical, err := jobCanonicalID(ctx, tx, positionID)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `DELETE FROM app.job_position_reports WHERE position_id=$1 AND reporter_user_id=$2 AND status='open'`, canonical, userID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (p *Store) ClearJobPositionReports(ctx context.Context, actorID, positionID string) error {
	tx, err := p.beginJobs(ctx, actorID)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	canonical, err := jobCanonicalID(ctx, tx, positionID)
	if err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE app.job_position_reports
 SET status='dismissed',resolved_by_user_id=$1,resolved_at=now(),updated_at=now()
 WHERE position_id=$2 AND status='open'`, actorID, canonical)
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		if err = appendAuditTx(ctx, tx, newAudit(actorID, "job_position_reports.cleared", "job_position", canonical, map[string]any{"clearedCount": tag.RowsAffected()}, time.Now().UTC())); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
