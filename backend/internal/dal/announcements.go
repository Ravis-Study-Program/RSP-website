package dal

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/announcements"
)

// AnnouncementRow carries the persisted announcement plus viewer-specific state
// and aggregate receipt counts so the API layer can apply role-based visibility
// without extra round-trips.
type AnnouncementRow struct {
	ID                string
	Title             string
	BodyHTML          string
	Author            announcements.Author
	Pinned            bool
	AckMode           announcements.AckMode
	AckConfig         announcements.AckConfig
	AckVersion        int
	Targets           []announcements.Target
	Targeted          bool
	ReadAt            *time.Time
	AcknowledgedAt    *time.Time
	RecipientCount    int64
	ReadCount         int64
	AcknowledgedCount int64
	CreatedAt         time.Time
	UpdatedAt         time.Time
	EditedAt          *time.Time
}

var ErrAnnouncementClosedSeason = errors.New("coordinators can only target open seasons")

func (p *Store) ListAnnouncements(ctx context.Context, viewerID string) ([]AnnouncementRow, error) {
	rows, err := p.conn().Query(ctx, `
SELECT a.id, a.title, a.body_html,
       a.author_user_id, up.display_name, up.slug, up.avatar_url,
       a.pinned, a.ack_mode, a.ack_config, a.ack_version,
       (vr.user_id IS NOT NULL) AS targeted,
       vr.read_at, vr.acknowledged_at,
       COALESCE(stats.recipient_count, 0),
       COALESCE(stats.read_count, 0),
       COALESCE(stats.acknowledged_count, 0),
       a.created_at, a.updated_at, a.edited_at
FROM app.announcements a
JOIN app.user_profiles up ON up.user_id = a.author_user_id
LEFT JOIN app.announcement_recipients vr
  ON vr.announcement_id = a.id AND vr.user_id = $1
LEFT JOIN LATERAL (
  SELECT count(*) AS recipient_count,
         count(r.read_at) AS read_count,
         count(r.acknowledged_at) AS acknowledged_count
  FROM app.announcement_recipients r
  JOIN app.users u ON u.id = r.user_id AND u.account_state = 'active'
  WHERE r.announcement_id = a.id
) stats ON true
WHERE a.deleted_at IS NULL
ORDER BY a.pinned DESC, a.created_at DESC, a.id DESC`, viewerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []AnnouncementRow{}
	ids := []string{}
	indexByID := map[string]int{}
	for rows.Next() {
		row, err := scanAnnouncementRow(rows)
		if err != nil {
			return nil, err
		}
		indexByID[row.ID] = len(out)
		ids = append(ids, row.ID)
		out = append(out, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(ids) == 0 {
		return out, nil
	}

	targetsByAnnouncement, err := loadAnnouncementTargets(ctx, p.conn(), ids)
	if err != nil {
		return nil, err
	}
	for id, targets := range targetsByAnnouncement {
		if idx, ok := indexByID[id]; ok {
			out[idx].Targets = targets
		}
	}
	return out, nil
}

func (p *Store) GetAnnouncement(ctx context.Context, announcementID, viewerID string) (AnnouncementRow, error) {
	return getAnnouncementTx(ctx, p.conn(), announcementID, viewerID)
}

func getAnnouncementTx(ctx context.Context, q queryer, announcementID, viewerID string) (AnnouncementRow, error) {
	row, err := scanAnnouncementRow(q.QueryRow(ctx, `
SELECT a.id, a.title, a.body_html,
       a.author_user_id, up.display_name, up.slug, up.avatar_url,
       a.pinned, a.ack_mode, a.ack_config, a.ack_version,
       (vr.user_id IS NOT NULL) AS targeted,
       vr.read_at, vr.acknowledged_at,
       COALESCE(stats.recipient_count, 0),
       COALESCE(stats.read_count, 0),
       COALESCE(stats.acknowledged_count, 0),
       a.created_at, a.updated_at, a.edited_at
FROM app.announcements a
JOIN app.user_profiles up ON up.user_id = a.author_user_id
LEFT JOIN app.announcement_recipients vr
  ON vr.announcement_id = a.id AND vr.user_id = $2
LEFT JOIN LATERAL (
  SELECT count(*) AS recipient_count,
         count(r.read_at) AS read_count,
         count(r.acknowledged_at) AS acknowledged_count
  FROM app.announcement_recipients r
  JOIN app.users u ON u.id = r.user_id AND u.account_state = 'active'
  WHERE r.announcement_id = a.id
) stats ON true
WHERE a.id = $1 AND a.deleted_at IS NULL`, announcementID, viewerID))
	if err != nil {
		return AnnouncementRow{}, noRows(err)
	}
	targetsByAnnouncement, err := loadAnnouncementTargets(ctx, q, []string{row.ID})
	if err != nil {
		return AnnouncementRow{}, err
	}
	row.Targets = targetsByAnnouncement[row.ID]
	if row.Targets == nil {
		row.Targets = []announcements.Target{}
	}
	return row, nil
}

type rowScanner interface {
	Scan(dest ...any) error
}

func scanAnnouncementRow(s rowScanner) (AnnouncementRow, error) {
	var row AnnouncementRow
	var ackConfigRaw []byte
	if err := s.Scan(
		&row.ID, &row.Title, &row.BodyHTML,
		&row.Author.ID, &row.Author.Name, &row.Author.Slug, &row.Author.AvatarURL,
		&row.Pinned, &row.AckMode, &ackConfigRaw, &row.AckVersion,
		&row.Targeted, &row.ReadAt, &row.AcknowledgedAt,
		&row.RecipientCount, &row.ReadCount, &row.AcknowledgedCount,
		&row.CreatedAt, &row.UpdatedAt, &row.EditedAt,
	); err != nil {
		return AnnouncementRow{}, err
	}
	if len(ackConfigRaw) > 0 {
		if err := json.Unmarshal(ackConfigRaw, &row.AckConfig); err != nil {
			return AnnouncementRow{}, fmt.Errorf("decode announcement ack_config: %w", err)
		}
	}
	row.Targets = []announcements.Target{}
	return row, nil
}

func loadAnnouncementTargets(ctx context.Context, q queryer, announcementIDs []string) (map[string][]announcements.Target, error) {
	rows, err := q.Query(ctx, `
SELECT t.announcement_id, t.kind, t.season_id, s.name, s.slug, s.start_at
FROM app.announcement_targets t
LEFT JOIN app.seasons s ON s.id = t.season_id
WHERE t.announcement_id = ANY($1::uuid[])
ORDER BY t.kind, s.start_at DESC NULLS LAST, t.id`, announcementIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := make(map[string][]announcements.Target, len(announcementIDs))
	for rows.Next() {
		var announcementID string
		var target announcements.Target
		if err := rows.Scan(&announcementID, &target.Kind, &target.SeasonID, &target.SeasonName, &target.SeasonSlug, &target.SeasonStartsAt); err != nil {
			return nil, err
		}
		out[announcementID] = append(out[announcementID], target)
	}
	return out, rows.Err()
}

// AnnouncementUnreadCount counts active announcements targeted at viewerID that
// still need action (unacknowledged if ack_mode <> 'none', else unread).
func (p *Store) AnnouncementUnreadCount(ctx context.Context, viewerID string) (int64, error) {
	var count int64
	err := p.conn().QueryRow(ctx, `
SELECT count(*)
FROM app.announcement_recipients r
JOIN app.announcements a ON a.id = r.announcement_id AND a.deleted_at IS NULL
WHERE r.user_id = $1
  AND (
    (a.ack_mode = 'none' AND r.read_at IS NULL)
    OR (a.ack_mode <> 'none' AND r.acknowledged_at IS NULL)
  )`, viewerID).Scan(&count)
	return count, err
}

func (p *Store) CreateAnnouncement(ctx context.Context, actorID string, requireOpenSeasons bool, input announcements.MutationInput) (AnnouncementRow, []announcements.EmailRecipient, error) {
	tx, err := p.conn().Begin(ctx)
	if err != nil {
		return AnnouncementRow{}, nil, err
	}
	defer tx.Rollback(context.Background())

	if err := validateTargetSeasonsTx(ctx, tx, input.Targets, requireOpenSeasons); err != nil {
		return AnnouncementRow{}, nil, err
	}
	ackJSON, err := json.Marshal(input.AckConfig)
	if err != nil {
		return AnnouncementRow{}, nil, err
	}

	var announcementID string
	err = tx.QueryRow(ctx, `
INSERT INTO app.announcements (title, body_html, author_user_id, pinned, ack_mode, ack_config)
VALUES ($1, $2, $3, $4, $5, $6::jsonb)
RETURNING id`,
		input.Title, input.BodyHTML, actorID, input.Pinned, input.AckMode, ackJSON,
	).Scan(&announcementID)
	if err != nil {
		return AnnouncementRow{}, nil, mapDatabaseError(err)
	}

	if err := replaceTargetsTx(ctx, tx, announcementID, input.Targets); err != nil {
		return AnnouncementRow{}, nil, err
	}
	if err := syncRecipientsTx(ctx, tx, announcementID, input.Targets, false); err != nil {
		return AnnouncementRow{}, nil, err
	}

	var emailRecipients []announcements.EmailRecipient
	if input.SendEmail {
		emailRecipients, err = listEmailRecipientsTx(ctx, tx, announcementID)
		if err != nil {
			return AnnouncementRow{}, nil, err
		}
	}

	if err := appendAuditTx(ctx, tx, newAudit(actorID, "announcement.created", "announcement", announcementID, map[string]any{
		"title":     input.Title,
		"ackMode":   string(input.AckMode),
		"pinned":    input.Pinned,
		"sendEmail": input.SendEmail,
	}, time.Now().UTC())); err != nil {
		return AnnouncementRow{}, nil, err
	}

	created, err := getAnnouncementTx(ctx, tx, announcementID, actorID)
	if err != nil {
		return AnnouncementRow{}, nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return AnnouncementRow{}, nil, err
	}
	return created, emailRecipients, nil
}

func (p *Store) UpdateAnnouncement(ctx context.Context, announcementID, actorID string, requireOpenSeasons bool, input announcements.MutationInput) (AnnouncementRow, []announcements.EmailRecipient, error) {
	tx, err := p.conn().Begin(ctx)
	if err != nil {
		return AnnouncementRow{}, nil, err
	}
	defer tx.Rollback(context.Background())

	var prevMode announcements.AckMode
	var prevVersion int
	err = tx.QueryRow(ctx, `
SELECT ack_mode, ack_version
FROM app.announcements
WHERE id = $1 AND deleted_at IS NULL
FOR UPDATE`, announcementID).Scan(&prevMode, &prevVersion)
	if err != nil {
		return AnnouncementRow{}, nil, noRows(err)
	}

	if err := validateTargetSeasonsTx(ctx, tx, input.Targets, requireOpenSeasons); err != nil {
		return AnnouncementRow{}, nil, err
	}

	resetAck := input.RequireReacknowledge || (input.AckMode != announcements.AckNone && prevMode != input.AckMode)
	nextVersion := prevVersion
	if resetAck {
		nextVersion++
	}
	ackJSON, err := json.Marshal(input.AckConfig)
	if err != nil {
		return AnnouncementRow{}, nil, err
	}

	_, err = tx.Exec(ctx, `
UPDATE app.announcements
SET title = $1,
    body_html = $2,
    pinned = $3,
    ack_mode = $4,
    ack_config = $5::jsonb,
    ack_version = $6,
    edited_at = now()
WHERE id = $7`,
		input.Title, input.BodyHTML, input.Pinned, input.AckMode, ackJSON, nextVersion, announcementID,
	)
	if err != nil {
		return AnnouncementRow{}, nil, mapDatabaseError(err)
	}

	if err := replaceTargetsTx(ctx, tx, announcementID, input.Targets); err != nil {
		return AnnouncementRow{}, nil, err
	}
	if err := syncRecipientsTx(ctx, tx, announcementID, input.Targets, resetAck || input.AckMode == announcements.AckNone); err != nil {
		return AnnouncementRow{}, nil, err
	}

	var emailRecipients []announcements.EmailRecipient
	if input.SendEmail {
		emailRecipients, err = listEmailRecipientsTx(ctx, tx, announcementID)
		if err != nil {
			return AnnouncementRow{}, nil, err
		}
	}

	if err := appendAuditTx(ctx, tx, newAudit(actorID, "announcement.updated", "announcement", announcementID, map[string]any{
		"title":                input.Title,
		"ackMode":              string(input.AckMode),
		"pinned":               input.Pinned,
		"requireReacknowledge": resetAck,
		"sendEmail":            input.SendEmail,
	}, time.Now().UTC())); err != nil {
		return AnnouncementRow{}, nil, err
	}

	updated, err := getAnnouncementTx(ctx, tx, announcementID, actorID)
	if err != nil {
		return AnnouncementRow{}, nil, err
	}
	if err := tx.Commit(ctx); err != nil {
		return AnnouncementRow{}, nil, err
	}
	return updated, emailRecipients, nil
}

func (p *Store) DeleteAnnouncement(ctx context.Context, announcementID, actorID string) error {
	tx, err := p.conn().Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())

	tag, err := tx.Exec(ctx, `
UPDATE app.announcements
SET deleted_at = now()
WHERE id = $1 AND deleted_at IS NULL`, announcementID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	if err := appendAuditTx(ctx, tx, newAudit(actorID, "announcement.deleted", "announcement", announcementID, nil, time.Now().UTC())); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (p *Store) MarkAnnouncementRead(ctx context.Context, announcementID, userID string) error {
	var exists bool
	if err := p.conn().QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.announcements WHERE id = $1 AND deleted_at IS NULL)`, announcementID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrNotFound
	}
	_, err := p.conn().Exec(ctx, `
UPDATE app.announcement_recipients
SET read_at = COALESCE(read_at, now())
WHERE announcement_id = $1 AND user_id = $2`, announcementID, userID)
	return err
}

func (p *Store) RecordAnnouncementAcknowledgement(ctx context.Context, announcementID, userID string, ackVersion int) (time.Time, error) {
	var ackAt time.Time
	err := p.conn().QueryRow(ctx, `
UPDATE app.announcement_recipients
SET read_at = COALESCE(read_at, now()),
    acknowledged_at = COALESCE(acknowledged_at, now()),
    acknowledged_version = $3
WHERE announcement_id = $1 AND user_id = $2
RETURNING acknowledged_at`, announcementID, userID, ackVersion).Scan(&ackAt)
	return ackAt, noRows(err)
}

func (p *Store) IncrementAnnouncementFailedAttempt(ctx context.Context, announcementID, userID string) error {
	tag, err := p.conn().Exec(ctx, `
UPDATE app.announcement_recipients
SET read_at = COALESCE(read_at, now()),
    failed_attempts = failed_attempts + 1
WHERE announcement_id = $1 AND user_id = $2`, announcementID, userID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (p *Store) MarkAnnouncementEmailSent(ctx context.Context, announcementID, userID string) error {
	_, err := p.conn().Exec(ctx, `
UPDATE app.announcement_recipients
SET email_sent_at = now()
WHERE announcement_id = $1 AND user_id = $2`, announcementID, userID)
	return err
}

func (p *Store) ListAnnouncementRecipients(ctx context.Context, announcementID string) ([]announcements.Recipient, error) {
	rows, err := p.conn().Query(ctx, `
SELECT r.user_id, up.display_name, up.slug, up.avatar_url,
       r.read_at, r.acknowledged_at, r.failed_attempts
FROM app.announcement_recipients r
JOIN app.users u ON u.id = r.user_id AND u.account_state = 'active'
JOIN app.user_profiles up ON up.user_id = r.user_id
WHERE r.announcement_id = $1
ORDER BY (r.acknowledged_at IS NOT NULL) ASC, (r.read_at IS NOT NULL) ASC, lower(up.display_name), r.user_id`, announcementID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []announcements.Recipient{}
	for rows.Next() {
		var rec announcements.Recipient
		if err := rows.Scan(&rec.UserID, &rec.Name, &rec.Slug, &rec.AvatarURL, &rec.ReadAt, &rec.AcknowledgedAt, &rec.FailedAttempts); err != nil {
			return nil, err
		}
		switch {
		case rec.AcknowledgedAt != nil:
			rec.Status = "acknowledged"
		case rec.ReadAt != nil:
			rec.Status = "read"
		default:
			rec.Status = "unread"
		}
		out = append(out, rec)
	}
	return out, rows.Err()
}

func validateTargetSeasonsTx(ctx context.Context, tx pgx.Tx, targets []announcements.TargetInput, requireOpenSeasons bool) error {
	seen := map[string]bool{}
	for _, t := range targets {
		if t.SeasonID == nil || seen[*t.SeasonID] {
			continue
		}
		seen[*t.SeasonID] = true
		var status string
		err := tx.QueryRow(ctx, `SELECT status FROM app.seasons WHERE id = $1 AND deleted_at IS NULL`, *t.SeasonID).Scan(&status)
		if err != nil {
			return noRows(err)
		}
		if requireOpenSeasons && status != "open" {
			return ErrAnnouncementClosedSeason
		}
	}
	return nil
}

func replaceTargetsTx(ctx context.Context, tx pgx.Tx, announcementID string, targets []announcements.TargetInput) error {
	if _, err := tx.Exec(ctx, `DELETE FROM app.announcement_targets WHERE announcement_id = $1`, announcementID); err != nil {
		return err
	}
	for _, t := range targets {
		if _, err := tx.Exec(ctx, `
INSERT INTO app.announcement_targets (announcement_id, kind, season_id)
VALUES ($1, $2, $3)`, announcementID, t.Kind, t.SeasonID); err != nil {
			return mapDatabaseError(err)
		}
	}
	return nil
}

func syncRecipientsTx(ctx context.Context, tx pgx.Tx, announcementID string, targets []announcements.TargetInput, resetAck bool) error {
	userIDs, err := resolveTargetUserIDsTx(ctx, tx, targets)
	if err != nil {
		return err
	}
	if len(userIDs) == 0 {
		if _, err := tx.Exec(ctx, `DELETE FROM app.announcement_recipients WHERE announcement_id = $1`, announcementID); err != nil {
			return err
		}
		return nil
	}
	if _, err := tx.Exec(ctx, `
DELETE FROM app.announcement_recipients
WHERE announcement_id = $1 AND NOT (user_id = ANY($2::uuid[]))`, announcementID, userIDs); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
INSERT INTO app.announcement_recipients (announcement_id, user_id)
SELECT $1, unnest($2::uuid[])
ON CONFLICT (announcement_id, user_id) DO NOTHING`, announcementID, userIDs); err != nil {
		return err
	}
	if resetAck {
		if _, err := tx.Exec(ctx, `
UPDATE app.announcement_recipients
SET acknowledged_at = NULL,
    acknowledged_version = NULL,
    failed_attempts = 0
WHERE announcement_id = $1`, announcementID); err != nil {
			return err
		}
	}
	return nil
}

func resolveTargetUserIDsTx(ctx context.Context, tx pgx.Tx, targets []announcements.TargetInput) ([]string, error) {
	seen := map[string]bool{}
	out := []string{}
	addRows := func(rows pgx.Rows, err error) error {
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var uid string
			if err := rows.Scan(&uid); err != nil {
				return err
			}
			if !seen[uid] {
				seen[uid] = true
				out = append(out, uid)
			}
		}
		return rows.Err()
	}

	for _, t := range targets {
		switch t.Kind {
		case announcements.TargetAll:
			rows, err := tx.Query(ctx, `
SELECT DISTINCT u.id
FROM app.users u
WHERE u.account_state = 'active'
  AND (
    EXISTS (
      SELECT 1 FROM app.global_role_assignments g
      WHERE g.user_id = u.id AND g.state = 'active'
    )
    OR EXISTS (
      SELECT 1 FROM app.enrollments e
      WHERE e.user_id = u.id AND e.deleted_at IS NULL
        AND (e.state = 'active' OR (e.role = 'student' AND e.state = 'completed'))
    )
  )`)
			if err := addRows(rows, err); err != nil {
				return nil, err
			}
		case announcements.TargetSeasonMembers:
			rows, err := tx.Query(ctx, `
SELECT DISTINCT e.user_id
FROM app.enrollments e
JOIN app.users u ON u.id = e.user_id AND u.account_state = 'active'
WHERE e.season_id = $1 AND e.deleted_at IS NULL AND e.state IN ('active', 'completed')`, *t.SeasonID)
			if err := addRows(rows, err); err != nil {
				return nil, err
			}
		case announcements.TargetSeasonStudents:
			rows, err := tx.Query(ctx, `
SELECT DISTINCT e.user_id
FROM app.enrollments e
JOIN app.users u ON u.id = e.user_id AND u.account_state = 'active'
WHERE e.season_id = $1 AND e.role = 'student' AND e.deleted_at IS NULL AND e.state IN ('active', 'completed')`, *t.SeasonID)
			if err := addRows(rows, err); err != nil {
				return nil, err
			}
		case announcements.TargetSeasonMentors:
			rows, err := tx.Query(ctx, `
SELECT DISTINCT e.user_id
FROM app.enrollments e
JOIN app.users u ON u.id = e.user_id AND u.account_state = 'active'
WHERE e.season_id = $1 AND e.role = 'mentor' AND e.deleted_at IS NULL AND e.state IN ('active', 'completed')`, *t.SeasonID)
			if err := addRows(rows, err); err != nil {
				return nil, err
			}
		case announcements.TargetCurrentMentors:
			rows, err := tx.Query(ctx, `
SELECT DISTINCT e.user_id
FROM app.enrollments e
JOIN app.seasons s ON s.id = e.season_id AND s.status = 'open' AND s.deleted_at IS NULL
JOIN app.users u ON u.id = e.user_id AND u.account_state = 'active'
WHERE e.role = 'mentor' AND e.state = 'active' AND e.deleted_at IS NULL`)
			if err := addRows(rows, err); err != nil {
				return nil, err
			}
		case announcements.TargetGraduates:
			rows, err := tx.Query(ctx, `
SELECT DISTINCT e.user_id
FROM app.enrollments e
JOIN app.users u ON u.id = e.user_id AND u.account_state = 'active'
WHERE e.role = 'student' AND e.state = 'completed' AND e.deleted_at IS NULL`)
			if err := addRows(rows, err); err != nil {
				return nil, err
			}
		}
	}
	return out, nil
}

func listEmailRecipientsTx(ctx context.Context, tx pgx.Tx, announcementID string) ([]announcements.EmailRecipient, error) {
	rows, err := tx.Query(ctx, `
SELECT r.user_id, up.display_name, uc.email
FROM app.announcement_recipients r
JOIN app.users u ON u.id = r.user_id AND u.account_state = 'active'
JOIN app.user_profiles up ON up.user_id = r.user_id
JOIN app.user_contacts uc ON uc.user_id = r.user_id
WHERE r.announcement_id = $1 AND uc.email IS NOT NULL AND length(trim(uc.email)) > 0`, announcementID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	out := []announcements.EmailRecipient{}
	for rows.Next() {
		var rec announcements.EmailRecipient
		if err := rows.Scan(&rec.UserID, &rec.Name, &rec.Email); err != nil {
			return nil, err
		}
		out = append(out, rec)
	}
	return out, rows.Err()
}
