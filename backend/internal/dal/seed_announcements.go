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

// seedAnnouncements inserts deterministic development announcements if they do
// not already exist so local fixtures showcase every acknowledgement mode
// (quiz, keyword, reaction, button, and FYI-only/none) with realistic delivery
// report progress.
func (s *Store) seedAnnouncements(ctx context.Context, now time.Time) error {
	tx, err := s.conn().Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())

	var seasonID string
	if err := tx.QueryRow(ctx, `SELECT id FROM app.seasons WHERE slug = 'dev-season' AND deleted_at IS NULL`).Scan(&seasonID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("seed announcements season: %w", err)
	}

	var authorID string
	err = tx.QueryRow(ctx, `
SELECT u.id
FROM app.users u
JOIN app.user_profiles up ON up.user_id = u.id
WHERE u.account_state = 'active'
  AND up.slug IN ('dev-site-admin', 'dev-director', 'dev-coordinator')
ORDER BY CASE up.slug WHEN 'dev-site-admin' THEN 0 WHEN 'dev-director' THEN 1 ELSE 2 END
LIMIT 1`).Scan(&authorID)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return fmt.Errorf("seed announcements author: %w", err)
	}

	type seedSpec struct {
		title     string
		bodyHTML  string
		pinned    bool
		ackMode   announcements.AckMode
		ackConfig announcements.AckConfig
		targets   []announcements.TargetInput
		age       time.Duration
		markSome  bool
	}

	specs := []seedSpec{
		{
			title: "Development Season Kickoff & Weekly Expectations",
			bodyHTML: `<p>Welcome to the season! Please review the core weekly commitments carefully before Sunday:</p>` +
				`<ul>` +
				`<li><strong>Sunday Seminars</strong> run every Sunday at <strong>2:00 PM Adelaide time</strong>.</li>` +
				`<li><strong>Monday Updates</strong> are due by <strong>Monday 11:59 PM Adelaide time</strong> for the week that just finished.</li>` +
				`<li>Students are expected to log around <strong>30 hours per week</strong> across LeetCode practice and mock interviews.</li>` +
				`</ul>` +
				`<p>Complete the short comprehension check below to confirm you have read the schedule.</p>`,
			pinned:  true,
			ackMode: announcements.AckQuiz,
			ackConfig: announcements.AckConfig{
				Questions: []announcements.QuizQuestion{
					{
						Prompt:       "When do Sunday Seminars run each week?",
						Options:      []string{"Saturday at 10:00 AM", "Sunday at 2:00 PM Adelaide time", "Monday at 6:00 PM", "Wednesday at 5:00 PM"},
						CorrectIndex: 1,
					},
					{
						Prompt:       "When is your weekly Monday Update due?",
						Options:      []string{"Sunday at 5:00 PM", "Monday at 11:59 PM Adelaide time", "Tuesday at 12:00 PM", "Friday at 11:59 PM"},
						CorrectIndex: 1,
					},
					{
						Prompt:       "What is the expected weekly study commitment for students?",
						Options:      []string{"10 hours per week", "15 hours per week", "30 hours per week", "50 hours per week"},
						CorrectIndex: 2,
					},
				},
			},
			targets:  []announcements.TargetInput{{Kind: announcements.TargetSeasonStudents, SeasonID: &seasonID}},
			age:      48 * time.Hour,
			markSome: true,
		},
		{
			title: "Mentor Marking Cadence & Unlock Guidelines",
			bodyHTML: `<p>Hi mentors, please finish marking your assigned students’ Monday updates by <strong>Wednesday evening</strong> so coordinators can review the cohort summary on Thursday morning.</p>` +
				`<p>If a student misses a week and requests an unlock, approve or decline it directly on the Monday Updates page.</p>` +
				`<p>To confirm you have read this note, type the keyword <code>mergesort</code> below.</p>`,
			pinned:    false,
			ackMode:   announcements.AckKeyword,
			ackConfig: announcements.AckConfig{Keyword: "mergesort"},
			targets:   []announcements.TargetInput{{Kind: announcements.TargetCurrentMentors}},
			age:       32 * time.Hour,
			markSome:  true,
		},
		{
			title: "Sunday Seminar Feedback & Recording Link",
			bodyHTML: `<p>Thanks everyone for joining this week’s seminar! Slides and walkthrough notes are posted under the Season resources tab.</p>` +
				`<p>Select the <strong>Rocket</strong> icon below to confirm you saw where to find the recording.</p>`,
			pinned:    false,
			ackMode:   announcements.AckReaction,
			ackConfig: announcements.AckConfig{Reaction: "rocket"},
			targets:   []announcements.TargetInput{{Kind: announcements.TargetSeasonMembers, SeasonID: &seasonID}},
			age:       20 * time.Hour,
			markSome:  true,
		},
		{
			title: "Scheduled LeetCode Catalogue Sync",
			bodyHTML: `<p>The automated LeetCode problem catalogue sync runs every Sunday at <strong>03:00 UTC</strong>. Newly added problems appear automatically after the run completes.</p>` +
				`<p>No downtime is expected and your existing practice history is unaffected.</p>`,
			pinned:    false,
			ackMode:   announcements.AckButton,
			ackConfig: announcements.AckConfig{},
			targets:   []announcements.TargetInput{{Kind: announcements.TargetAll}},
			age:       10 * time.Hour,
			markSome:  true,
		},
		{
			title: "Past Seminar Slides & Study Room Index Updated",
			bodyHTML: `<p>We have refreshed the shared index of past seminar decks, whiteboard walkthroughs, and Discord study room links for the current cohort.</p>` +
				`<p>This is an FYI-only update — no acknowledgement is required.</p>`,
			pinned:    false,
			ackMode:   announcements.AckNone,
			ackConfig: announcements.AckConfig{},
			targets:   []announcements.TargetInput{{Kind: announcements.TargetAll}},
			age:       4 * time.Hour,
			markSome:  true,
		},
	}

	utcNow := now.UTC()
	for _, spec := range specs {
		var alreadySeeded bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.announcements WHERE title = $1 AND deleted_at IS NULL)`, spec.title).Scan(&alreadySeeded); err != nil {
			return fmt.Errorf("check seeded announcement %q: %w", spec.title, err)
		}
		if alreadySeeded {
			continue
		}
		createdAt := utcNow.Add(-spec.age)
		ackJSON, err := json.Marshal(spec.ackConfig)
		if err != nil {
			return err
		}
		var announcementID string
		if err := tx.QueryRow(ctx, `
INSERT INTO app.announcements (title, body_html, author_user_id, pinned, ack_mode, ack_config, created_at, updated_at)
VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $7)
RETURNING id`,
			spec.title, spec.bodyHTML, authorID, spec.pinned, spec.ackMode, ackJSON, createdAt,
		).Scan(&announcementID); err != nil {
			return fmt.Errorf("seed announcement %q: %w", spec.title, err)
		}
		if err := replaceTargetsTx(ctx, tx, announcementID, spec.targets); err != nil {
			return fmt.Errorf("seed announcement targets %q: %w", spec.title, err)
		}
		if err := syncRecipientsTx(ctx, tx, announcementID, spec.targets, false); err != nil {
			return fmt.Errorf("seed announcement recipients %q: %w", spec.title, err)
		}

		// Mark some synthetic recipients (excluding the interactive fake accounts)
		// as acknowledged or read-only so delivery reports show mixed progress.
		if spec.markSome {
			readAt := createdAt.Add(2 * time.Hour)
			ackAt := readAt.Add(3 * time.Minute)
			switch spec.ackMode {
			case announcements.AckNone:
				if _, err := tx.Exec(ctx, `
WITH ranked AS (
  SELECT r.user_id, row_number() OVER (ORDER BY r.user_id) AS rn
  FROM app.announcement_recipients r
  JOIN app.user_contacts uc ON uc.user_id = r.user_id
  WHERE r.announcement_id = $1
    AND COALESCE(uc.email, '') NOT LIKE 'fake.%@rsp.local'
)
UPDATE app.announcement_recipients r
SET read_at = CASE WHEN ranked.rn % 3 IN (1, 2) THEN $2::timestamptz ELSE NULL END
FROM ranked
WHERE r.announcement_id = $1 AND r.user_id = ranked.user_id`, announcementID, readAt); err != nil {
					return fmt.Errorf("seed announcement read progress %q: %w", spec.title, err)
				}
			default:
				hasRetries := spec.ackMode != announcements.AckButton
				if _, err := tx.Exec(ctx, `
WITH ranked AS (
  SELECT r.user_id, row_number() OVER (ORDER BY r.user_id) AS rn
  FROM app.announcement_recipients r
  JOIN app.user_contacts uc ON uc.user_id = r.user_id
  WHERE r.announcement_id = $1
    AND COALESCE(uc.email, '') NOT LIKE 'fake.%@rsp.local'
)
UPDATE app.announcement_recipients r
SET read_at = CASE WHEN ranked.rn % 3 IN (1, 2) THEN $2::timestamptz ELSE NULL END,
    acknowledged_at = CASE WHEN ranked.rn % 3 = 1 THEN $3::timestamptz ELSE NULL END,
    acknowledged_version = CASE WHEN ranked.rn % 3 = 1 THEN 1 ELSE NULL END,
    failed_attempts = CASE
      WHEN NOT $4::boolean THEN 0
      WHEN ranked.rn % 3 = 1 THEN 1
      WHEN ranked.rn % 3 = 2 THEN 2
      ELSE 0
    END
FROM ranked
WHERE r.announcement_id = $1 AND r.user_id = ranked.user_id`, announcementID, readAt, ackAt, hasRetries); err != nil {
					return fmt.Errorf("seed announcement progress %q: %w", spec.title, err)
				}
			}
		}
	}

	return tx.Commit(ctx)
}
