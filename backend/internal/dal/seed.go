package dal

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/worker"
)

type SeedOptions struct {
	StudentEmail     string
	MentorEmail      string
	CoordinatorEmail string
	DirectorEmail    string
	SiteAdminEmail   string
	// AdminMentorEmail is an existing verified account to make both a System
	// Admin and a mentor; empty creates a fallback one.
	AdminMentorEmail string
	AllowExisting    bool
	IncludeJobs      bool
}

type seedUser struct {
	FallbackEmail string
	Email         string
	Slug          string
	DisplayName   string
}

func resolveSeedUser(ctx context.Context, tx pgx.Tx, user seedUser) (string, error) {
	if user.Email == "" {
		var userID string
		err := tx.QueryRow(ctx, `INSERT INTO app.users(account_state) VALUES('active') RETURNING id`).Scan(&userID)
		if err != nil {
			return "", err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.user_profiles(user_id,slug,display_name) VALUES($1,$2,$3)`, userID, user.Slug, user.DisplayName); err != nil {
			return "", err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.user_preferences(user_id,timezone,timezone_configured) VALUES($1,'Australia/Adelaide',true)`, userID); err != nil {
			return "", err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.user_contacts(user_id,email) VALUES($1,$2)`, userID, user.FallbackEmail); err != nil {
			return "", err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.user_security(user_id) VALUES($1)`, userID); err != nil {
			return "", err
		}
		return userID, nil
	}

	var userID string
	err := tx.QueryRow(ctx, `
SELECT u.id
FROM app.users u
JOIN app.user_contacts c ON c.user_id=u.id
WHERE lower(c.email)=lower($1)
  AND u.account_state='active'
  AND u.deleted_at IS NULL
  AND EXISTS (
    SELECT 1 FROM app.user_auth_links l
    WHERE l.user_id=u.id AND l.active
  )
FOR UPDATE`, user.Email).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("verified active auth-linked seed user not found for %s", user.Email)
	}
	if err != nil {
		return "", err
	}

	if _, err = tx.Exec(ctx, `UPDATE app.user_profiles SET slug=$2,display_name=$3 WHERE user_id=$1`, userID, user.Slug, user.DisplayName); err != nil {
		return "", err
	}
	if _, err = tx.Exec(ctx, `UPDATE app.user_preferences SET timezone='Australia/Adelaide',timezone_configured=true WHERE user_id=$1`, userID); err != nil {
		return "", err
	}
	return userID, nil
}

func (s *Store) Seed(ctx context.Context, options SeedOptions) error {
	tx, err := s.conn().Begin(ctx)
	if err != nil {
		return err
	}

	defer tx.Rollback(context.Background())
	// The worker may populate the catalogue as soon as the test stack starts.
	// Use its lock so the fixture can safely reuse problem 1 instead of racing
	// the catalogue sync into a unique-key violation.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, worker.LeetCodeAdvisoryLock); err != nil {
		return err
	}
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.seasons WHERE slug='dev-season')`).Scan(&exists); err != nil {
		return err
	}

	if exists {
		if !options.AllowExisting {
			return errors.New("seed data already exists")
		}
		// Release the catalogue lock before the Monday update seed takes it.
		if err := tx.Rollback(ctx); err != nil {
			return err
		}
		return s.seedExtras(ctx, options)

	}

	studentID, err := resolveSeedUser(ctx, tx, seedUser{
		FallbackEmail: "student@rsp.local",
		Email:         options.StudentEmail,
		Slug:          "dev-student",
		DisplayName:   "Dev Student",
	})
	if err != nil {
		return err
	}

	mentorID, err := resolveSeedUser(ctx, tx, seedUser{
		FallbackEmail: "mentor@rsp.local",
		Email:         options.MentorEmail,
		Slug:          "dev-mentor",
		DisplayName:   "Dev Mentor",
	})
	if err != nil {
		return err
	}

	coordinatorID, err := resolveSeedUser(ctx, tx, seedUser{
		FallbackEmail: "coordinator@rsp.local",
		Email:         options.CoordinatorEmail,
		Slug:          "dev-coordinator",
		DisplayName:   "Dev Coordinator",
	})
	if err != nil {
		return err
	}

	privileged := seedUser{
		FallbackEmail: "director@rsp.local",
		Email:         options.DirectorEmail,
		Slug:          "dev-director",
		DisplayName:   "Dev Director",
	}
	privilegedRole := "director"
	privilegedAuditAction := "development_seed.director_granted"
	if options.SiteAdminEmail != "" {
		privileged = seedUser{
			FallbackEmail: "site-admin@rsp.local",
			Email:         options.SiteAdminEmail,
			Slug:          "dev-site-admin",
			DisplayName:   "Dev Site Admin",
		}
		privilegedRole = "system_admin"
		privilegedAuditAction = "development_seed.site_admin_granted"
	}

	privilegedID, err := resolveSeedUser(ctx, tx, privileged)
	if err != nil {
		return err
	}

	now := time.Now().UTC()
	// The season is open and under way: program weeks run Monday to Sunday,
	// and it started on the Monday six weeks ago and runs for six more, so six
	// weeks have ended and have Monday updates to write.
	adelaide, err := time.LoadLocation("Australia/Adelaide")
	if err != nil {
		return fmt.Errorf("seed season: %w", err)
	}
	local := now.In(adelaide)
	monday := time.Date(local.Year(), local.Month(), local.Day()-(int(local.Weekday())+6)%7, 0, 0, 0, 0, adelaide)
	seasonStart, weeksEnd := monday.AddDate(0, 0, -42), monday.AddDate(0, 0, 42).Add(-time.Second)
	// The season runs a fortnight past its twelfth week, so a thirteenth can be
	// added to it.
	seasonEnd := weeksEnd.AddDate(0, 0, 14)
	var seasonID string
	if err := tx.QueryRow(ctx, `INSERT INTO app.seasons(slug,name,status,start_at,end_at,location,image_url,resources_url) VALUES('dev-season','Development Season','open',$1,$2,'Adelaide','https://example.invalid/rsp-season','https://example.invalid/rsp-resources') RETURNING id`, seasonStart, seasonEnd).Scan(&seasonID); err != nil {
		return fmt.Errorf("seed season: %w", err)
	}
	if err := seedSeasonWeeks(ctx, tx, seasonID, seasonStart, weeksEnd); err != nil {
		return fmt.Errorf("seed season weeks: %w", err)
	}

	var studentEnrollmentID, mentorEnrollmentID, coordinatorEnrollmentID string
	for _, item := range []struct {
		userID, role, level string
		out                 *string
	}{
		{studentID, "student", "beginner", &studentEnrollmentID},
		{mentorID, "mentor", "not_applicable", &mentorEnrollmentID},
		{coordinatorID, "coordinator", "not_applicable", &coordinatorEnrollmentID},
	} {
		if err := tx.QueryRow(ctx, `INSERT INTO app.enrollments(user_id,season_id,role,student_level,state) VALUES($1,$2,$3,$4,'active') RETURNING id`, item.userID, seasonID, item.role, item.level).Scan(item.out); err != nil {
			return fmt.Errorf("seed enrollment: %w", err)
		}
	}
	// The coordinator insert trigger starts every new coordinator assignment in
	// pending_mfa. These users completed MFA before the seed ran, so reconcile
	// the fixture without waiting for another identity event.
	if _, err := tx.Exec(ctx, `
UPDATE app.enrollments e
SET assignment_state='active',activated_at=$2,id=e.id
FROM app.users u
JOIN app.user_security us ON us.user_id=u.id
WHERE e.id=$1
  AND e.user_id=u.id
  AND e.role='coordinator'
  AND e.state='active'
  AND e.assignment_state='pending_mfa'
  AND us.mfa_configured`, coordinatorEnrollmentID, now); err != nil {
		return fmt.Errorf("seed coordinator role: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.mentorships(season_id,mentor_enrollment_id,student_enrollment_id) VALUES($1,$2,$3)`, seasonID, mentorEnrollmentID, studentEnrollmentID); err != nil {
		return fmt.Errorf("seed mentorship: %w", err)
	}
	if err := seedLeetcodeProblem(ctx, tx); err != nil {
		return fmt.Errorf("seed leetcode problem: %w", err)
	}

	var privilegedAssignmentID string
	if err := tx.QueryRow(ctx, `
INSERT INTO app.global_role_assignments(user_id,role,state,granted_by_user_id,granted_at,activated_at)
SELECT $1,$2::app.global_role,'pending_mfa'::app.assignment_state,NULL,$3::timestamptz,NULL::timestamptz
FROM app.users
WHERE id=$1
RETURNING id`, privilegedID, privilegedRole, now).Scan(&privilegedAssignmentID); err != nil {
		return fmt.Errorf("seed privileged role: %w", err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO app.audit_events(actor_user_id,action,subject_type,subject_id,data,occurred_at) VALUES(NULL,'development_seed.coordinator_granted','enrollment',$1,jsonb_build_object('userId',$2::text,'seasonId',$3::text),$4), (NULL,$5,'global_role_assignment',$6,jsonb_build_object('userId',$7::text),$4)`, coordinatorEnrollmentID, coordinatorID, seasonID, now, privilegedAuditAction, privilegedAssignmentID, privilegedID); err != nil {
		return fmt.Errorf("seed audit: %w", err)
	}

	if err := tx.Commit(ctx); err != nil {
		return err
	}
	return s.seedExtras(ctx, options)

}

func seedLeetcodeProblem(ctx context.Context, tx pgx.Tx) error {
	const leetcodeNumber = 1
	var problemID, leetcodeID string
	err := tx.QueryRow(ctx, `
SELECT p.id, l.id
FROM app.leetcode_problems AS l
JOIN app.problems AS p ON p.id=l.problem_id
WHERE l.leetcode_number=$1
FOR UPDATE OF p, l`, leetcodeNumber).Scan(&problemID, &leetcodeID)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		if err := tx.QueryRow(ctx, `INSERT INTO app.problems(title,url) VALUES('Two Sum','https://leetcode.com/problems/two-sum/') RETURNING id`).Scan(&problemID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO app.leetcode_problems(problem_id,leetcode_number,difficulty,is_premium) VALUES($1,$2,'easy',false)`, problemID, leetcodeNumber)
		return err
	case err != nil:
		return err
	default:
		if _, err := tx.Exec(ctx, `UPDATE app.problems SET title='Two Sum',url='https://leetcode.com/problems/two-sum/',deleted_at=NULL WHERE id=$1`, problemID); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE app.leetcode_problems SET difficulty='easy',is_premium=false,deleted_at=NULL WHERE id=$1`, leetcodeID)
		return err
	}
}

// seedSeasonWeeks fills a season with back-to-back seven-day program weeks,
// each from midnight to the last second of its seventh day.
// Monday updates are posted against a week once it has ended, so a season
// without weeks gives students nothing to submit.
func seedSeasonWeeks(ctx context.Context, tx pgx.Tx, seasonID string, seasonStart, seasonEnd time.Time) error {
	for number, start := 1, seasonStart; ; number, start = number+1, start.AddDate(0, 0, 7) {
		end := start.AddDate(0, 0, 7).Add(-time.Second)
		if end.After(seasonEnd) {
			return nil
		}
		if _, err := tx.Exec(ctx, `INSERT INTO app.season_weeks(season_id,week_number,start_at,end_at,resources_html) VALUES($1,$2,$3,$4,$5)`,
			seasonID, number, start, end, fmt.Sprintf(`<h2>Week %d Resources</h2><p>Reading and practice for the week.</p><ul><li><a href="https://example.invalid/rsp-week-%d">Week %d reading</a></li></ul>`, number, number, number)); err != nil {
			return err
		}
	}
}

// Jobs fixtures are opt-in for just fake-data, leaving the ordinary seed unchanged.
func (s *Store) seedExtras(ctx context.Context, options SeedOptions) error {
	if err := s.seedMondayUpdates(ctx, time.Now(), options.AdminMentorEmail); err != nil {
		return err
	}
	if err := s.seedAnnouncements(ctx, time.Now()); err != nil {
		return err
	}
	if options.IncludeJobs {
		return s.seedJobs(ctx, time.Now())
	}
	return nil
}
