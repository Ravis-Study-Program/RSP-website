//go:build integration

package dal

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"github.com/pressly/goose/v3"
	"github.com/testcontainers/testcontainers-go"
	postgrescontainer "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/accounts"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/leetcode"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/mockinterviews"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/audit"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/practice"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/program"
)

func TestPostgres18MigrationsAndDAL(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	container, err := postgrescontainer.Run(ctx, "postgres:18.6-alpine3.24",
		postgrescontainer.WithDatabase("rsp"),
		postgrescontainer.WithUsername("rsp"),
		postgrescontainer.WithPassword("rsp-00000000-0000-7000-8000-000000000022"),
		testcontainers.WithWaitStrategy(wait.ForLog("database system is ready to accept connections").WithOccurrence(2).WithStartupTimeout(90*time.Second)),
	)
	if err != nil {
		t.Fatal(err)
	}

	t.Cleanup(func() { _ = testcontainers.TerminateContainer(container) })

	dsn, err := container.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}

	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}

	defer db.Close()
	if err := goose.SetDialect("postgres"); err != nil {
		t.Fatal(err)
	}

	migrations, err := filepath.Abs("../../../db/migrations")
	if err != nil {
		t.Fatal(err)
	}
	if err := goose.Up(db, migrations); err != nil {
		t.Fatal(err)
	}

	repository, err := Open(ctx, dsn+"&options=-c%20role%3Drsp_app%20-c%20search_path%3Dapp")
	if err != nil {
		t.Fatal(err)
	}

	defer repository.Close()
	createdAt := time.Now().UTC()
	if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:         "00000000-0000-7000-8000-000000000010",
		Type:            "auth_user_created",
		AuthUserID:      "auth-unverified",
		Email:           "unverified@rsp.local",
		EmailVerified:   false,
		SecurityVersion: 1,
		OccurredAt:      createdAt,
	}); err != nil {
		t.Fatalf("unverified auth user creation: %v", err)
	}
	if _, err := repository.ResolveAuthSubject(ctx, "auth-unverified"); err != ErrNotFound {
		t.Fatalf("unverified inactive link resolved: %v", err)
	}
	// A new account's profile takes the name given at sign-up, and falls back
	// to the email's local part without one.
	// Its slug comes from that name, numbered when the name is taken.
	for _, account := range []struct{ event, subject, email, name, want, slug string }{
		{"00000000-0000-7000-8000-0000000000a1", "auth-named", "test10@rsp.local", "  Maddie Reiter ", "Maddie Reiter", "maddie-reiter"},
		{"00000000-0000-7000-8000-0000000000a2", "auth-unnamed", "jordan.lee@rsp.local", "", "jordan.lee", "jordan-lee"},
		{"00000000-0000-7000-8000-0000000000a3", "auth-named-again", "maddie@rsp.local", "Maddie Reiter", "Maddie Reiter", "maddie-reiter2"},
		{"00000000-0000-7000-8000-0000000000a4", "auth-named-third", "m.r@rsp.local", "maddie reiter", "maddie reiter", "maddie-reiter3"},
	} {
		if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
			EventID: account.event, Type: "auth_user_created", AuthUserID: account.subject,
			Email: account.email, Name: account.name, EmailVerified: true,
			SecurityVersion: 1, OccurredAt: createdAt,
		}); err != nil {
			t.Fatalf("create %s: %v", account.subject, err)
		}
		var name, slug string
		if err := repository.pool.QueryRow(ctx, `SELECT p.display_name, p.slug FROM app.user_profiles p JOIN app.user_auth_links l ON l.user_id=p.user_id WHERE l.auth_subject=$1`, account.subject).Scan(&name, &slug); err != nil || name != account.want || slug != account.slug {
			t.Fatalf("%s profile = %q @%s, %v; want %q @%s", account.subject, name, slug, err, account.want, account.slug)
		}
	}
	if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:         "00000000-0000-7000-8000-000000000006",
		Type:            "email_verified",
		AuthUserID:      "auth-unverified",
		SecurityVersion: 2,
		OccurredAt:      createdAt.Add(time.Second),
	}); err != nil {
		t.Fatalf("email verification activation: %v", err)
	}
	if actor, err := repository.ResolveAuthSubject(ctx, "auth-unverified"); err != nil || !actor.EmailVerified || actor.SecurityVersion != 2 {
		t.Fatalf("verified auth link actor=%#v err=%v", actor, err)
	}

	_, err = repository.pool.Exec(context.Background(), `INSERT INTO app.users(id,account_state) VALUES('00000000-0000-7000-8000-000000000033','active')`)
	if err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{
		`INSERT INTO app.user_profiles(user_id,slug,display_name) VALUES('00000000-0000-7000-8000-000000000033','00000000-0000-7000-8000-000000000033','Integration User')`,
		`INSERT INTO app.user_preferences(user_id) VALUES('00000000-0000-7000-8000-000000000033')`,
		`INSERT INTO app.user_contacts(user_id,email) VALUES('00000000-0000-7000-8000-000000000033','integration@rsp.local')`,
		`INSERT INTO app.user_security(user_id) VALUES('00000000-0000-7000-8000-000000000033')`,
	} {
		if _, err := repository.pool.Exec(context.Background(), query); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.user_auth_links(auth_subject,user_id,provider,provider_account_id) VALUES('auth-integration','00000000-0000-7000-8000-000000000033','better_auth','auth-integration')`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.global_role_assignments(id,user_id,role,state) VALUES('00000000-0000-7000-8000-000000000032','00000000-0000-7000-8000-000000000033','director','pending_mfa')`); err != nil {
		t.Fatal(err)
	}
	if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:         "00000000-0000-7000-8000-000000000014",
		Type:            "mfa_configured",
		AuthUserID:      "auth-integration",
		SecurityVersion: 2,
		OccurredAt:      time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}

	actor, err := repository.ResolveAuthSubject(ctx, "auth-integration")
	if err != nil || !actor.HasGlobalRole("director") || actor.SecurityVersion != 2 {
		t.Fatalf("MFA role activation: actor=%#v err=%v", actor, err)
	}

	var activatedAudits int
	if err := repository.pool.QueryRow(context.Background(), `SELECT count(*) FROM app.audit_events WHERE action='global_role.activated' AND subject_id='00000000-0000-7000-8000-000000000032'`).Scan(&activatedAudits); err != nil || activatedAudits != 1 {
		t.Fatalf("activation audit count=%d err=%v", activatedAudits, err)
	}
	if err := repository.QueueLeetCodeSync(ctx, actor.UserID, "integration-request"); err != nil {
		t.Fatalf("queue LeetCode sync: %v", err)
	}
	var storedRequestID string
	if err := repository.pool.QueryRow(context.Background(), `SELECT request_id FROM app.audit_events WHERE action='leetcode.sync_requested' ORDER BY occurred_at DESC LIMIT 1`).Scan(&storedRequestID); err != nil || storedRequestID != "integration-request" {
		t.Fatalf("queued sync request id=%q err=%v", storedRequestID, err)
	}
	t.Run("LeetCode worker manual and scheduled runs", func(t *testing.T) {
		testLeetCodeWorkerRuns(t, ctx, repository, actor.UserID)
	})

	t.Run("worker sessions exclude concurrent syncs", func(t *testing.T) {
		first, err := repository.OpenWorkerSession(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer first.Close()
		second, err := repository.OpenWorkerSession(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer second.Close()
		const lockKey = 7277500199
		if locked, err := first.TryLock(ctx, lockKey); err != nil || !locked {
			t.Fatalf("first lock=%v error=%v", locked, err)
		}
		defer first.Unlock(context.Background(), lockKey)
		if locked, err := second.TryLock(ctx, lockKey); err != nil || locked {
			t.Fatalf("concurrent lock=%v error=%v", locked, err)
		}
		if err := first.Unlock(ctx, lockKey); err != nil {
			t.Fatal(err)
		}
		if locked, err := second.TryLock(ctx, lockKey); err != nil || !locked {
			t.Fatalf("released lock=%v error=%v", locked, err)
		}
		defer second.Unlock(context.Background(), lockKey)
	})
	sink, err := repository.OpenWorkerSession(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer sink.Close()

	problem := leetcode.Problem{
		Number:     999,
		Title:      "Integration Problem",
		Slug:       "integration-problem",
		Difficulty: "medium",
		Categories: []string{"Graphs", "Graphs"},
	}
	if err := sink.UpsertProblem(ctx, problem); err != nil {
		t.Fatalf("create LeetCode catalogue item: %v", err)
	}
	problem.Title = "Updated Integration Problem"
	problem.Categories = []string{"Dynamic Programming"}
	if err := sink.UpsertProblem(ctx, problem); err != nil {
		t.Fatalf("update LeetCode catalogue item: %v", err)
	}
	var categoryCount int
	if err := repository.pool.QueryRow(context.Background(), `SELECT count(*) FROM app.leetcode_problem_category_mappings m JOIN app.leetcode_problems l ON l.id=m.leetcode_problem_id WHERE l.leetcode_number=999`).Scan(&categoryCount); err != nil || categoryCount != 1 {
		t.Fatalf("LeetCode category count=%d err=%v", categoryCount, err)
	}
	if _, err := repository.pool.Exec(context.Background(), `UPDATE app.problems p SET deleted_at=now() FROM app.leetcode_problems l WHERE l.problem_id=p.id AND l.leetcode_number=999`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `UPDATE app.leetcode_problems SET deleted_at=now() WHERE leetcode_number=999`); err != nil {
		t.Fatal(err)
	}
	if snapshot, err := repository.ObservabilitySnapshot(ctx); err != nil {
		t.Fatalf("observability snapshot=%#v err=%v", snapshot, err)
	}

	deadline := time.Now().UTC().Add(30 * 24 * time.Hour)
	if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:          "00000000-0000-7000-8000-000000000008",
		Type:             "deletion_requested",
		AuthUserID:       "auth-integration",
		SecurityVersion:  3,
		OccurredAt:       time.Now().UTC(),
		RecoveryDeadline: &deadline,
	}); err != nil {
		t.Fatal(err)
	}
	if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:         "00000000-0000-7000-8000-000000000007",
		Type:            "deletion_cancelled",
		AuthUserID:      "auth-integration",
		SecurityVersion: 4,
		OccurredAt:      time.Now().UTC(),
	}); err != nil {
		t.Fatal(err)
	}
	if err := repository.ApplyIdentityEvent(ctx, accounts.IdentityEvent{
		EventID:          "00000000-0000-7000-8000-000000000001",
		Type:             "deletion_requested",
		AuthUserID:       "auth-integration",
		SecurityVersion:  3,
		OccurredAt:       time.Now().UTC(),
		RecoveryDeadline: &deadline,
	}); err != nil {
		t.Fatal(err)
	}

	actor, err = repository.ResolveAuthSubject(ctx, "auth-integration")
	if err != nil || actor.AccountState != "active" || actor.SecurityVersion != 4 {
		t.Fatalf("stale lifecycle event applied: actor=%#v err=%v", actor, err)
	}

	// Anchor the season on whole Australia/Adelaide calendar days spanning today
	// so migration 00039_program_dates_adelaide never shifts start_at past
	// legacyDate when CI runs within 3 hours of Adelaide midnight.
	adelaide, err := time.LoadLocation("Australia/Adelaide")
	if err != nil {
		t.Fatal(err)
	}
	nowAdelaide := time.Now().In(adelaide)
	seasonStart := time.Date(nowAdelaide.Year(), nowAdelaide.Month(), nowAdelaide.Day()-1, 0, 0, 0, 0, adelaide).UTC()
	seasonEnd := time.Date(nowAdelaide.Year(), nowAdelaide.Month(), nowAdelaide.Day()+2, 0, 0, 0, 0, adelaide).Add(-time.Second).UTC()

	season, err := repository.CreateSeason(ctx, program.SeasonRecord{
		ID:      "00000000-0000-7000-8000-000000000028",
		Slug:    "00000000-0000-7000-8000-000000000028",
		Name:    "Integration Season",
		Status:  "open",
		StartAt: seasonStart,
		EndAt:   seasonEnd,
	}, "00000000-0000-7000-8000-000000000033", time.Now())
	if err != nil {
		t.Fatalf("create season: %#v %v", season, err)
	}

	settings, err := repository.GetPracticeSettings(ctx, "00000000-0000-7000-8000-000000000033")
	if err != nil || !settings.GoalsEnabled || settings.EasyMinutes != 10 || settings.MediumMinutes != 25 || settings.HardMinutes != 40 || settings.WeeklyHours != 30 ||
		settings.WeeklyEasy != 3 || settings.WeeklyMedium != 5 || settings.WeeklyHard != 2 || settings.WeeklyMocks != 4 {
		t.Fatalf("default practice settings=%#v err=%v", settings, err)
	}

	if _, err := repository.pool.Exec(ctx, `INSERT INTO app.practice_goals(user_id,enabled,easy_minutes,medium_minutes,hard_minutes) VALUES($1,false,25,40,60)`, "00000000-0000-7000-8000-000000000033"); err != nil {
		t.Fatal(err)
	}
	settings, err = repository.GetPracticeSettings(ctx, "00000000-0000-7000-8000-000000000033")
	if err != nil || !settings.GoalsEnabled || settings.EasyMinutes != 10 || settings.MediumMinutes != 25 || settings.HardMinutes != 40 {
		t.Fatalf("legacy preferences must not override program goals: %#v err=%v", settings, err)
	}
	changed := practice.PracticeSettings{GoalsEnabled: true, EasyMinutes: 15, MediumMinutes: 30, HardMinutes: 45, WeeklyHours: 25,
		WeeklyEasy: 4, WeeklyMedium: 0, WeeklyHard: 1, WeeklyMocks: 3}
	if saved, err := repository.SetPracticeSettings(ctx, "00000000-0000-7000-8000-000000000033", changed, time.Now().UTC()); err != nil || saved != changed {
		t.Fatalf("set practice settings=%#v err=%v", saved, err)
	}
	if settings, err = repository.GetPracticeSettings(ctx, "00000000-0000-7000-8000-000000000033"); err != nil || settings != changed {
		t.Fatalf("program goals apply to every member: %#v err=%v", settings, err)
	}

	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.users(id,account_state) VALUES
		('00000000-0000-7000-8000-000000000027','active'),
		('00000000-0000-7000-8000-000000000017','active'),
		('00000000-0000-7000-8000-000000000023','active'),
		('00000000-0000-7000-8000-000000000026','active')`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.user_profiles(user_id,slug,display_name) VALUES
		('00000000-0000-7000-8000-000000000027','00000000-0000-7000-8000-000000000027','Integration Mentor'),
		('00000000-0000-7000-8000-000000000017','00000000-0000-7000-8000-000000000017','Integration Coordinator'),
		('00000000-0000-7000-8000-000000000023','00000000-0000-7000-8000-000000000023','Integration Promoted'),
		('00000000-0000-7000-8000-000000000026','00000000-0000-7000-8000-000000000026','Integration Kicked')`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.user_preferences(user_id) VALUES
		('00000000-0000-7000-8000-000000000027'),('00000000-0000-7000-8000-000000000017'),
		('00000000-0000-7000-8000-000000000023'),('00000000-0000-7000-8000-000000000026')`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.user_contacts(user_id,email) VALUES
		('00000000-0000-7000-8000-000000000027','mentor@rsp.local'),
		('00000000-0000-7000-8000-000000000017','coordinator@rsp.local'),
		('00000000-0000-7000-8000-000000000023','promoted@rsp.local'),
		('00000000-0000-7000-8000-000000000026','kicked@rsp.local')`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.user_security(user_id,mfa_configured) VALUES
		('00000000-0000-7000-8000-000000000027',false),('00000000-0000-7000-8000-000000000017',true),
		('00000000-0000-7000-8000-000000000023',true),('00000000-0000-7000-8000-000000000026',false)`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.global_role_assignments(id,user_id,role,state,activated_at) VALUES('00000000-0000-7000-8000-000000000018','00000000-0000-7000-8000-000000000026','director','active',now())`); err != nil {
		t.Fatal(err)
	}

	var assignmentState string
	var assignmentActivatedAt *time.Time
	if err := repository.pool.QueryRow(context.Background(), `SELECT state::text,activated_at FROM app.global_role_assignments WHERE id='00000000-0000-7000-8000-000000000018'`).Scan(&assignmentState, &assignmentActivatedAt); err != nil || assignmentState != "pending_mfa" || assignmentActivatedAt != nil {
		t.Fatalf("non-MFA global role state=%q activatedAt=%v err=%v", assignmentState, assignmentActivatedAt, err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.global_role_assignments(id,user_id,role,state) VALUES('00000000-0000-7000-8000-000000000004','00000000-0000-7000-8000-000000000017','system_admin','pending_mfa')`); err != nil {
		t.Fatal(err)
	}
	if err := repository.pool.QueryRow(context.Background(), `SELECT state::text,activated_at FROM app.global_role_assignments WHERE id='00000000-0000-7000-8000-000000000004'`).Scan(&assignmentState, &assignmentActivatedAt); err != nil || assignmentState != "active" || assignmentActivatedAt == nil {
		t.Fatalf("preconfigured-MFA global role state=%q activatedAt=%v err=%v", assignmentState, assignmentActivatedAt, err)
	}
	if _, err := repository.CreateEnrollment(ctx, program.EnrollmentRecord{
		ID:       "00000000-0000-7000-8000-000000000009",
		SeasonID: season.ID,
		UserID:   "00000000-0000-7000-8000-000000000033",
		Role:     "student",
		State:    "active",
	}, "00000000-0000-7000-8000-000000000033", time.Now()); err != nil {
		t.Fatal(err)
	}
	if users, _, _, err := repository.ListUsers(ctx, UserQuery{Limit: 25, Direction: "forward"}); err != nil || len(users) == 0 {
		t.Fatalf("empty-cursor user list=%#v err=%v", users, err)
	}
	if users, _, _, err := repository.ListAdminUsers(ctx, AdminUserQuery{Limit: 25, Direction: "forward"}); err != nil || len(users) == 0 {
		t.Fatalf("empty-cursor admin user list=%#v err=%v", users, err)
	}
	if seasons, _, _, err := repository.ListSeasons(ctx, SeasonQuery{Limit: 25, Direction: "forward"}); err != nil || len(seasons) == 0 {
		t.Fatalf("empty-cursor season list=%#v err=%v", seasons, err)
	}
	if _, _, _, err := repository.ListEnrollmentCandidates(ctx, EnrollmentCandidateQuery{
		SeasonID:  season.ID,
		Limit:     25,
		Direction: "forward",
	}); err != nil {
		t.Fatalf("empty-cursor enrollment candidate list: %v", err)
	}
	if _, err := repository.CreateEnrollment(ctx, program.EnrollmentRecord{
		ID:       "00000000-0000-7000-8000-000000000012",
		SeasonID: season.ID,
		UserID:   "00000000-0000-7000-8000-000000000027",
		Role:     "mentor",
		State:    "active",
	}, "00000000-0000-7000-8000-000000000033", time.Now()); err != nil {
		t.Fatal(err)
	}

	coordinatorEnrollment, err := repository.CreateEnrollment(ctx, program.EnrollmentRecord{
		ID:       "00000000-0000-7000-8000-000000000002",
		SeasonID: season.ID,
		UserID:   "00000000-0000-7000-8000-000000000017",
		Role:     "coordinator",
		State:    "active",
	}, "00000000-0000-7000-8000-000000000033", time.Now())
	if err != nil || coordinatorEnrollment.AssignmentState != "active" {
		t.Fatalf("preconfigured coordinator create=%#v err=%v", coordinatorEnrollment, err)
	}
	if _, err := repository.CreateEnrollment(ctx, program.EnrollmentRecord{
		ID:       "00000000-0000-7000-8000-000000000005",
		SeasonID: season.ID,
		UserID:   "00000000-0000-7000-8000-000000000023",
		Role:     "student",
		State:    "active",
	}, "00000000-0000-7000-8000-000000000033", time.Now()); err != nil {
		t.Fatal(err)
	}

	promotedEnrollment, err := repository.PromoteEnrollment(ctx, PromoteEnrollmentInput{
		EnrollmentID: "00000000-0000-7000-8000-000000000005",
		Role:         "coordinator",
		ActorID:      "00000000-0000-7000-8000-000000000033",
		ChangedAt:    time.Now(),
	})
	if err != nil || promotedEnrollment.AssignmentState != "active" {
		t.Fatalf("preconfigured coordinator promotion=%#v err=%v", promotedEnrollment, err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.enrollments(id,user_id,season_id,role,student_level,state,assignment_state,activated_at) VALUES('00000000-0000-7000-8000-000000000011','00000000-0000-7000-8000-000000000026',$1,'student','beginner','kicked','revoked',NULL)`, season.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.CreateWeek(ctx, program.WeekRecord{
		ID:            "00000000-0000-7000-8000-000000000034",
		SeasonID:      season.ID,
		Number:        1,
		StartAt:       season.StartAt,
		EndAt:         season.EndAt,
		ResourcesHTML: "<p>Week notes</p>",
	}, "00000000-0000-7000-8000-000000000033", time.Now()); err != nil {
		t.Fatal(err)
	}
	updatedWeek, err := repository.UpdateWeekResources(ctx, UpdateWeekResourcesInput{
		SeasonID:  season.ID,
		WeekID:    "00000000-0000-7000-8000-000000000034",
		HTML:      "<h2>Reading</h2>",
		ActorID:   "00000000-0000-7000-8000-000000000033",
		ChangedAt: time.Now(),
	})
	if err != nil || updatedWeek.ResourcesHTML != "<h2>Reading</h2>" {
		t.Fatalf("week resources after update=%+v err=%v", updatedWeek, err)
	}
	if _, err := repository.UpdateWeekResources(ctx, UpdateWeekResourcesInput{
		SeasonID: season.ID, WeekID: "00000000-0000-7000-8000-0000000000ff",
		HTML: "<p>x</p>", ActorID: "00000000-0000-7000-8000-000000000033", ChangedAt: time.Now(),
	}); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown week resources update err=%v", err)
	}
	if _, err := repository.CreateMentorship(ctx, program.MentorshipRecord{
		ID:            "00000000-0000-7000-8000-000000000020",
		SeasonID:      season.ID,
		MentorUserID:  "00000000-0000-7000-8000-000000000027",
		StudentUserID: "00000000-0000-7000-8000-000000000033",
	}, "00000000-0000-7000-8000-000000000033", time.Now()); err != nil {
		t.Fatal(err)
	}
	if assigned, err := repository.IsMentorAssigned(ctx, season.ID, "00000000-0000-7000-8000-000000000027", "00000000-0000-7000-8000-000000000033"); err != nil || !assigned {
		t.Fatalf("mentorship assigned=%v err=%v", assigned, err)
	}

	closed, err := repository.CloseSeason(ctx, CloseSeasonInput{
		SeasonID:  season.ID,
		ActorID:   "00000000-0000-7000-8000-000000000033",
		Reason:    "complete",
		ChangedAt: time.Now().UTC(),
	})
	if err != nil || closed.Status != "closed" {
		t.Fatalf("close=%#v err=%v", closed, err)
	}

	studentEnrollment, err := repository.GetEnrollment(ctx, "00000000-0000-7000-8000-000000000009")
	if err != nil || studentEnrollment.State != "completed" {
		t.Fatalf("completed enrollment=%#v err=%v", studentEnrollment, err)
	}

	reopened, err := repository.ReopenSeason(ctx, ReopenSeasonInput{
		SeasonID:  season.ID,
		ActorID:   "00000000-0000-7000-8000-000000000033",
		Reason:    "correction",
		ChangedAt: time.Now().UTC(),
	})
	if err != nil || reopened.Status != "open" {
		t.Fatalf("reopen=%#v err=%v", reopened, err)
	}

	studentEnrollment, err = repository.GetEnrollment(ctx, "00000000-0000-7000-8000-000000000009")
	if err != nil || studentEnrollment.State != "active" {
		t.Fatalf("restored enrollment=%#v err=%v", studentEnrollment, err)
	}

	coordinatorEnrollment, err = repository.GetEnrollment(ctx, "00000000-0000-7000-8000-000000000002")
	if err != nil || coordinatorEnrollment.State != "active" || coordinatorEnrollment.AssignmentState != "active" {
		t.Fatalf("restored coordinator enrollment=%#v err=%v", coordinatorEnrollment, err)
	}

	invalidScore := 7
	invalidMock := mockinterviews.Interview{
		ID:              "00000000-0000-7000-8000-000000000003",
		InterviewerID:   "00000000-0000-7000-8000-000000000027",
		IntervieweeID:   "00000000-0000-7000-8000-000000000026",
		SeasonID:        &season.ID,
		OccurredAt:      season.StartAt.Add(time.Hour),
		DurationMinutes: 60,
		Rounds:          []mockinterviews.Round{{ID: "00000000-0000-7000-8000-000000000016", Type: mockinterviews.Behavioural, Scores: mockinterviews.Scores{Behavioural: &invalidScore}}},
	}
	if record, err := repository.CreateMockInterview(ctx, invalidMock, "00000000-0000-7000-8000-000000000027", time.Now().UTC()); err != nil || record.SeasonID != nil {
		t.Fatalf("former participant personal mock=%#v err=%v", record, err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.problems(id,title,url) VALUES('00000000-0000-7000-8000-000000000019','Two Sum','https://leetcode.com/problems/two-sum/')`); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `INSERT INTO app.leetcode_problems(id,problem_id,leetcode_number,difficulty,is_premium) VALUES('00000000-0000-7000-8000-000000000025','00000000-0000-7000-8000-000000000019',1,'easy',false)`); err != nil {
		t.Fatal(err)
	}
	if problems, _, _, err := repository.ListProblems(ctx, ProblemQuery{Limit: 25, Direction: "forward"}); err != nil || len(problems) != 1 {
		t.Fatalf("empty-cursor problem list=%#v err=%v", problems, err)
	}

	_, err = repository.CreateAttempt(ctx, practice.AttemptRecord{
		ID:          "00000000-0000-7000-8000-000000000024",
		UserID:      "00000000-0000-7000-8000-000000000033",
		ProblemID:   "00000000-0000-7000-8000-000000000025",
		Outcome:     "independently_solved",
		Minutes:     12,
		AttemptedAt: time.Now().UTC(),
	})
	if err != nil {
		t.Fatal(err)
	}
	if attempts, _, _, err := repository.ListAttempts(ctx, AttemptQuery{
		UserID:    "00000000-0000-7000-8000-000000000033",
		Limit:     25,
		Direction: "forward",
	}); err != nil || len(attempts) != 1 {
		t.Fatalf("empty-cursor attempt list=%#v err=%v", attempts, err)
	}

	score := 7
	interview := mockinterviews.Interview{
		ID:              "00000000-0000-7000-8000-000000000031",
		InterviewerID:   "00000000-0000-7000-8000-000000000027",
		IntervieweeID:   "00000000-0000-7000-8000-000000000033",
		SeasonID:        &season.ID,
		OccurredAt:      time.Now().UTC(),
		DurationMinutes: 60,
		Notes:           "notes",
		Rounds:          []mockinterviews.Round{{ID: "00000000-0000-7000-8000-000000000030", Type: mockinterviews.Behavioural, Scores: mockinterviews.Scores{Behavioural: &score}}},
	}
	if _, err := repository.CreateMockInterview(ctx, interview, "00000000-0000-7000-8000-000000000027", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}

	loadedInterview, err := repository.GetMockInterview(ctx, interview.ID)
	if err != nil || len(loadedInterview.Rounds) != 1 {
		t.Fatalf("mock=%#v err=%v", loadedInterview, err)
	}
	if interviews, _, _, err := repository.ListMockInterviews(ctx, MockInterviewQuery{
		ViewerID:   "00000000-0000-7000-8000-000000000027",
		Visibility: MockInterviewsRelated,
		Limit:      25,
		SortBy:     "id:asc",
		Direction:  "forward",
	}); err != nil || len(interviews) != 2 {
		t.Fatalf("relationship-scoped mock list=%#v err=%v", interviews, err)
	}

	loadedInterview.Notes = "updated"
	if _, err := repository.UpdateMockInterview(ctx, loadedInterview, "00000000-0000-7000-8000-000000000027", time.Now().UTC()); err != nil {
		t.Fatal(err)
	}

	var versionCount int
	if err := repository.pool.QueryRow(context.Background(), `SELECT count(*) FROM app.mock_interview_versions WHERE mock_interview_id='00000000-0000-7000-8000-000000000031'`).Scan(&versionCount); err != nil || versionCount != 2 {
		t.Fatalf("mock versions=%d err=%v", versionCount, err)
	}

	updatedSeason, err := repository.UpdateSeasonDefinition(ctx, UpdateSeasonDefinitionInput{
		SeasonID:     season.ID,
		Name:         season.Name,
		Slug:         season.Slug,
		StartAt:      season.StartAt,
		EndAt:        season.EndAt,
		Location:     "Updated Adelaide",
		ImageURL:     season.ImageURL,
		ResourcesURL: season.ResourcesURL,
		ActorID:      "00000000-0000-7000-8000-000000000033",
		ChangedAt:    time.Now().UTC(),
	})
	if err != nil || updatedSeason.Location != "Updated Adelaide" {
		t.Fatalf("enum-backed season update=%#v err=%v", updatedSeason, err)
	}

	auditEvent := audit.Event{
		ID:          "00000000-0000-7000-8000-000000000029",
		Action:      "integration.test",
		SubjectType: "season",
		SubjectID:   season.ID,
		Data:        map[string]any{},
		OccurredAt:  time.Now().UTC(),
	}
	if err := repository.AppendAudit(ctx, auditEvent); err != nil {
		t.Fatal(err)
	}
	if _, err := repository.pool.Exec(context.Background(), `UPDATE app.audit_events SET action='tampered' WHERE id='00000000-0000-7000-8000-000000000029'`); err == nil {
		t.Fatal("append-only audit update unexpectedly succeeded")
	}
	// Upgrade existing data: a legacy link supplies a join-date lower bound
	// when its activity predates the enrollment's import/creation timestamp.
	if err := goose.DownTo(db, migrations, 3); err != nil {
		t.Fatal(err)
	}
	legacyDate := season.StartAt.Add(2 * time.Hour)
	if _, err := db.ExecContext(ctx, `UPDATE app.problem_attempts SET enrollment_id='00000000-0000-7000-8000-000000000009',attempted_at=$1 WHERE id='00000000-0000-7000-8000-000000000024'`, legacyDate); err != nil {
		t.Fatal(err)
	}
	if err := goose.Up(db, migrations); err != nil {
		t.Fatal(err)
	}
	legacy, err := repository.GetAttempt(ctx, "00000000-0000-7000-8000-000000000024")
	if err != nil || legacy.SeasonID == nil || *legacy.SeasonID != season.ID {
		t.Fatalf("legacy activity scope=%#v err=%v", legacy, err)
	}
	if err := goose.DownTo(db, migrations, 0); err != nil {
		t.Fatal(err)
	}
	if err := goose.Up(db, migrations); err != nil {
		t.Fatal(err)
	}
}

func intPointer(v int) *int { return &v }
