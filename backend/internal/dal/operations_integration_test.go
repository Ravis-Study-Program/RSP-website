//go:build integration

package dal

import (
	"context"
	"testing"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/accounts"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/id"
)

func TestStoreOperations(t *testing.T) {
	db := newPostgresFixture(t)
	ctx := context.Background()

	snapshot, err := db.ObservabilitySnapshot(ctx)
	if err != nil || snapshot.WorkerRuns["success"] != 0 {
		t.Fatalf("empty database snapshot=%#v error=%v", snapshot, err)
	}

	if err := db.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:         id.New(),
		Type:            "auth_user_created",
		AuthUserID:      "bootstrap-user",
		Email:           "admin@example.test",
		EmailVerified:   true,
		SecurityVersion: 1,
		OccurredAt:      time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.BootstrapAdmin(ctx, "bootstrap-user", "wrong@example.test"); err == nil {
		t.Fatal("bootstrap accepted an email that does not belong to the linked user")
	}
	if err := db.BootstrapAdmin(ctx, "bootstrap-user", " Admin@Example.Test "); err != nil {
		t.Fatal(err)
	}
	var state, action, auditUserID, userID string
	if err := db.pool.QueryRow(ctx, `SELECT g.state::text,a.action,a.data->>'userId',g.user_id
  FROM app.global_role_assignments g JOIN app.audit_events a ON a.subject_id=g.id::text
  WHERE g.role='system_admin'`).Scan(&state, &action, &auditUserID, &userID); err != nil {
		t.Fatal(err)
	}
	if state != "pending_mfa" || action != "system_admin.bootstrap_pending_mfa" || auditUserID != userID {
		t.Fatalf("bootstrap role=%s action=%s audit user=%s user=%s", state, action, auditUserID, userID)
	}
	if err := db.BootstrapAdmin(ctx, "bootstrap-user", "admin@example.test"); err == nil {
		t.Fatal("bootstrap created a second System Admin")
	}

	// The student is inserted before the missing mentor is detected; both must roll back.
	if err := db.Seed(ctx, SeedOptions{MentorEmail: "missing@example.test"}); err == nil {
		t.Fatal("seed accepted a missing linked mentor")
	}
	var partialUsers int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.users u JOIN app.user_profiles p ON p.user_id=u.id WHERE p.slug='dev-student'`).Scan(&partialUsers); err != nil || partialUsers != 0 {
		t.Fatalf("failed seed left %d users: %v", partialUsers, err)
	}
	if err := db.Seed(ctx, SeedOptions{}); err != nil {
		t.Fatal(err)
	}
	if err := db.Seed(ctx, SeedOptions{}); err == nil {
		t.Fatal("duplicate seed accepted without allow-existing")
	}
	if err := db.Seed(ctx, SeedOptions{AllowExisting: true}); err != nil {
		t.Fatal(err)
	}
	var referrals int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.job_referrals`).Scan(&referrals); err != nil || referrals != 0 {
		t.Fatalf("ordinary seed should not add referrals: %d, %v", referrals, err)
	}
	if err := db.Seed(ctx, SeedOptions{AllowExisting: true, IncludeJobs: true}); err != nil {
		t.Fatal(err)
	}
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.job_referrals`).Scan(&referrals); err != nil || referrals != 24 {
		t.Fatalf("fake referrals=%d error=%v", referrals, err)
	}
	var positions, applications, customApplications, statuses, initialStages, openReports int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.job_positions WHERE application_url LIKE 'https://example.invalid/rsp-fake-jobs/%'`).Scan(&positions); err != nil || positions != 24 {
		t.Fatalf("fake positions=%d error=%v", positions, err)
	}
	if err := db.pool.QueryRow(ctx, `SELECT count(*),count(*) FILTER (WHERE a.position_id IS NULL AND NOT a.share_progress),count(DISTINCT a.status),count(s.id) FROM app.job_applications a JOIN app.user_profiles p ON p.user_id=a.user_id LEFT JOIN app.job_application_stages s ON s.application_id=a.id AND s.initial WHERE p.slug='dev-student'`).Scan(&applications, &customApplications, &statuses, &initialStages); err != nil || applications != 14 || customApplications != 2 || statuses != 3 || initialStages != 14 {
		t.Fatalf("applications=%d custom=%d statuses=%d initial stages=%d error=%v", applications, customApplications, statuses, initialStages, err)
	}
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.job_position_reports WHERE status='open'`).Scan(&openReports); err != nil || openReports != 10 {
		t.Fatalf("open reports=%d error=%v", openReports, err)
	}
	// Re-running preserves manual edits and deletions rather than resetting them.
	if _, err := db.pool.Exec(ctx, `
UPDATE app.job_referrals SET notes='Edited locally';
DELETE FROM app.job_referrals WHERE id=(SELECT id FROM app.job_referrals LIMIT 1);
DELETE FROM app.job_position_reports WHERE id=(SELECT id FROM app.job_position_reports LIMIT 1)`); err != nil {
		t.Fatal(err)
	}
	if err := db.Seed(ctx, SeedOptions{AllowExisting: true, IncludeJobs: true}); err != nil {
		t.Fatal(err)
	}
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.job_referrals WHERE notes='Edited locally'`).Scan(&referrals); err != nil || referrals != 23 {
		t.Fatalf("rerun changed local referrals=%d error=%v", referrals, err)
	}
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.job_position_reports WHERE status='open'`).Scan(&openReports); err != nil || openReports != 9 {
		t.Fatalf("rerun changed local reports=%d error=%v", openReports, err)
	}
	var seasons int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.seasons WHERE slug='dev-season'`).Scan(&seasons); err != nil || seasons != 1 {
		t.Fatalf("seed seasons=%d error=%v", seasons, err)
	}
	// The seeded admin mentor is a System Admin and mentors, with a few fake students.
	var mentees int
	if err := db.pool.QueryRow(ctx, `SELECT count(*) FROM app.mentorships m
		JOIN app.enrollments me ON me.id=m.mentor_enrollment_id
		JOIN app.user_profiles p ON p.user_id=me.user_id
		WHERE p.slug='dev-admin-mentor' AND m.ended_at IS NULL`).Scan(&mentees); err != nil || mentees != 3 {
		t.Fatalf("admin mentor mentees=%d error=%v", mentees, err)
	}
	// Their students have past Monday updates, most marked by the admin, and
	// the repeated seed runs above added none twice.
	adminMenteeUpdates := func() (updates, marked int) {
		t.Helper()
		if err := db.pool.QueryRow(ctx, `SELECT count(*),count(k.id) FROM app.monday_updates u
			JOIN app.user_profiles p ON p.user_id=u.student_user_id
			LEFT JOIN app.monday_update_marks k ON k.update_id=u.id
			  AND k.mentor_user_id=(SELECT user_id FROM app.user_profiles WHERE slug='dev-admin-mentor')
			WHERE p.slug LIKE 'dev-admin-mentee-%'`).Scan(&updates, &marked); err != nil {
			t.Fatal(err)
		}
		return updates, marked
	}
	if updates, marked := adminMenteeUpdates(); updates != 15 || marked == 0 {
		t.Fatalf("admin mentee updates=%d marked=%d", updates, marked)
	}
	// A database seeded before the mentees had updates gets them on the next run.
	if _, err := db.pool.Exec(ctx, `DELETE FROM app.monday_updates WHERE student_user_id IN
		(SELECT user_id FROM app.user_profiles WHERE slug LIKE 'dev-admin-mentee-%')`); err != nil {
		t.Fatal(err)
	}
	if err := db.Seed(ctx, SeedOptions{AllowExisting: true}); err != nil {
		t.Fatal(err)
	}
	if updates, _ := adminMenteeUpdates(); updates != 15 {
		t.Fatalf("reseeded admin mentee updates=%d", updates)
	}
	// Any other student of a System Admin who mentors gets a history too, like
	// a site admin an earlier seed made a mentor.
	if _, err := db.pool.Exec(ctx, `
DELETE FROM app.monday_updates WHERE student_user_id=(SELECT user_id FROM app.user_profiles WHERE slug='dev-cohort-aisha-bello');
INSERT INTO app.mentorships(season_id,mentor_enrollment_id,student_enrollment_id)
SELECT s.season_id,me.id,s.id FROM app.enrollments s
JOIN app.user_profiles sp ON sp.user_id=s.user_id AND sp.slug='dev-cohort-aisha-bello'
JOIN app.enrollments me ON me.season_id=s.season_id AND me.role='mentor'
JOIN app.user_profiles mp ON mp.user_id=me.user_id AND mp.slug='dev-admin-mentor'`); err != nil {
		t.Fatal(err)
	}
	if err := db.Seed(ctx, SeedOptions{AllowExisting: true}); err != nil {
		t.Fatal(err)
	}
	var aishaUpdates, aishaMarked int
	if err := db.pool.QueryRow(ctx, `SELECT count(*),count(k.id) FROM app.monday_updates u
		JOIN app.user_profiles p ON p.user_id=u.student_user_id AND p.slug='dev-cohort-aisha-bello'
		LEFT JOIN app.monday_update_marks k ON k.update_id=u.id
		  AND k.mentor_user_id=(SELECT user_id FROM app.user_profiles WHERE slug='dev-admin-mentor')`).Scan(&aishaUpdates, &aishaMarked); err != nil || aishaUpdates == 0 || aishaMarked == 0 {
		t.Fatalf("admin's other student updates=%d marked=%d error=%v", aishaUpdates, aishaMarked, err)
	}
	// The season has twelve Monday-to-Sunday program weeks and six have
	// ended, so the seeded student can post a Monday update straight away.
	var weeks, ended int
	if err := db.pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE w.end_at < now())
		FROM app.season_weeks w JOIN app.seasons s ON s.id=w.season_id
		WHERE s.slug='dev-season' AND w.deleted_at IS NULL`).Scan(&weeks, &ended); err != nil || weeks != 12 || ended != 6 {
		t.Fatalf("seed weeks=%d ended=%d error=%v", weeks, ended, err)
	}

	// Seeded mocks use only the round layouts real interviews use, and the
	// interviewer leaves notes on every round.
	rows, err := db.pool.Query(ctx, `SELECT string_agg(r.kind::text, ',' ORDER BY r.position),
		bool_and(COALESCE(b.content_html, l.content_html, c.content_html, '') <> '')
		FROM app.mock_interview_rounds r
		LEFT JOIN app.behavioural_mock_interview_rounds b ON b.mock_interview_round_id=r.id
		LEFT JOIN app.leetcode_mock_interview_rounds l ON l.mock_interview_round_id=r.id
		LEFT JOIN app.custom_mock_interview_rounds c ON c.mock_interview_round_id=r.id
		GROUP BY r.mock_interview_id`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	shapes := map[string]bool{"behavioural,leetcode,leetcode": true, "behavioural": true, "custom": true, "custom,custom,custom": true}
	seeded := 0
	for rows.Next() {
		var shape string
		var noted bool
		if err := rows.Scan(&shape, &noted); err != nil {
			t.Fatal(err)
		}
		if !shapes[shape] || !noted {
			t.Fatalf("seeded mock rounds=%s every round noted=%t", shape, noted)
		}
		seeded++
	}
	if err := rows.Err(); err != nil || seeded == 0 {
		t.Fatalf("seeded mocks=%d error=%v", seeded, err)
	}
}
