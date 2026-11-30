//go:build integration

package api

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/id"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/program"
)

func TestSeasonMemberRoleChangesAndRemoval(t *testing.T) {
	for _, scenario := range []struct{ name, method, suffix, body, role, level, state, audit string }{
		{"edit role", http.MethodPatch, "", `{"role":"mentor"}`, "mentor", "not_applicable", "active", "enrollment.updated"},
		{"promote", http.MethodPost, "/promote", `{"role":"coordinator"}`, "coordinator", "not_applicable", "active", "enrollment.promoted"},
		{"remove", http.MethodPost, "/remove", `{"reason":"  no longer participating  "}`, "student", "beginner", "kicked", "enrollment.removed"},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			fixture := newPostgresFixture(t)
			now := time.Now().UTC()
			if _, err := fixture.db.CreateMentorship(context.Background(), program.MentorshipRecord{
				ID:            id.New(),
				SeasonID:      seasonID,
				MentorUserID:  otherID,
				StudentUserID: studentID,
			}, otherID, now); err != nil {
				t.Fatal(err)
			}
			handler := New(Config{DB: fixture.db, Authenticator: AuthenticatorFunc(func(context.Context, string) (authz.Actor, error) {
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					GlobalRoles:   map[authz.GlobalRole]bool{authz.Director: true},
					MFAAt:         &now,
				}, nil
			})}).Handler()
			response := testRequest(t, handler, scenario.method, "/api/v2/seasons/"+seasonID+"/members/"+studentMemberID+scenario.suffix, "admin", scenario.body)
			if response.Code != http.StatusOK {
				t.Fatalf("status=%d body=%s", response.Code, response.Body)
			}
			var member program.EnrollmentRecord
			if err := json.Unmarshal(response.Body.Bytes(), &member); err != nil {
				t.Fatal(err)
			}
			if member.Role != scenario.role || member.StudentLevel != scenario.level || member.State != scenario.state {
				t.Fatalf("member=%+v", member)
			}
			stored, err := fixture.db.GetEnrollment(context.Background(), studentMemberID)
			if err != nil || stored.Role != member.Role || stored.State != member.State {
				t.Fatalf("stored=%+v err=%v", stored, err)
			}
			var activeLinks, events int
			if err := fixture.pool.QueryRow(context.Background(), `SELECT count(*) FROM app.mentorships WHERE ended_at IS NULL`).Scan(&activeLinks); err != nil {
				t.Fatal(err)
			}
			if err := fixture.pool.QueryRow(context.Background(), `SELECT count(*) FROM app.audit_events WHERE action=$1 AND subject_id=$2`, scenario.audit, studentMemberID).Scan(&events); err != nil {
				t.Fatal(err)
			}
			if activeLinks != 0 || events != 1 {
				t.Fatalf("active mentorships=%d audit events=%d", activeLinks, events)
			}
			if scenario.state == "kicked" && (stored.RemovalReason == nil || *stored.RemovalReason != "no longer participating") {
				t.Fatalf("reason=%v", stored.RemovalReason)
			}
			if scenario.role == "coordinator" && stored.AssignmentState != "pending_mfa" {
				t.Fatalf("coordinator state=%s", stored.AssignmentState)
			}
		})
	}
}

func TestReinstateSeasonMember(t *testing.T) {
	t.Run("kicked student regains active access while preserving removal history and reopening participation", func(t *testing.T) {
		fixture := newPostgresFixture(t)
		ctx := context.Background()
		now := time.Now().UTC()

		// Assign a mentorship and kick the student.
		if _, err := fixture.db.CreateMentorship(ctx, program.MentorshipRecord{
			ID:            id.New(),
			SeasonID:      seasonID,
			MentorUserID:  otherID,
			StudentUserID: studentID,
		}, otherID, now); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.db.RemoveEnrollment(ctx, dal.RemoveEnrollmentInput{
			EnrollmentID: studentMemberID,
			Reason:       "Stopped attending",
			ActorID:      otherID,
			ChangedAt:    now.Add(-time.Hour),
		}); err != nil {
			t.Fatal(err)
		}

		// Promote otherID to active coordinator for seasonID to test coordinator access.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.enrollments SET role='coordinator',student_level='not_applicable',assignment_state='active',activated_at=now() WHERE id=$1`, otherMemberID); err != nil {
			t.Fatal(err)
		}

		handler := New(Config{DB: fixture.db, Authenticator: AuthenticatorFunc(func(_ context.Context, token string) (authz.Actor, error) {
			switch token {
			case "coordinator":
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					Enrollments:   []authz.Enrollment{{SeasonID: seasonID, Role: authz.Coordinator, State: authz.Active}},
					MFAAt:         &now,
				}, nil
			case "director":
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					GlobalRoles:   map[authz.GlobalRole]bool{authz.Director: true},
					MFAAt:         &now,
				}, nil
			default:
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					Enrollments:   []authz.Enrollment{{SeasonID: seasonID, Role: authz.Mentor, State: authz.Active}},
					MFAAt:         &now,
				}, nil
			}
		})}).Handler()

		path := "/api/v2/seasons/" + seasonID + "/members/" + studentMemberID + "/reinstate"

		// Mentor cannot reinstate.
		if res := testRequest(t, handler, http.MethodPost, path, "mentor", `{"reason":"Returning"}`); res.Code != http.StatusForbidden {
			t.Fatalf("mentor reinstate status=%d body=%s", res.Code, res.Body)
		}

		// Closed season rejects reinstatement.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.seasons SET status='closed',closed_at=now() WHERE id=$1`, seasonID); err != nil {
			t.Fatal(err)
		}
		if res := testRequest(t, handler, http.MethodPost, path, "coordinator", `{"reason":"Returning"}`); res.Code != http.StatusConflict {
			t.Fatalf("closed season status=%d body=%s", res.Code, res.Body)
		}
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.seasons SET status='open',closed_at=NULL WHERE id=$1`, seasonID); err != nil {
			t.Fatal(err)
		}

		// Cross-season member ID returns 404.
		otherSeasonID := id.New()
		if _, err := fixture.pool.Exec(ctx, `INSERT INTO app.seasons(id,slug,name,start_at,end_at) VALUES($1,'other-season','Other Season','2026-01-01','2026-12-31')`, otherSeasonID); err != nil {
			t.Fatal(err)
		}
		if res := testRequest(t, handler, http.MethodPost, "/api/v2/seasons/"+otherSeasonID+"/members/"+studentMemberID+"/reinstate", "director", `{"reason":"Wrong season"}`); res.Code != http.StatusNotFound {
			t.Fatalf("cross-season status=%d body=%s", res.Code, res.Body)
		}

		// Coordinator reinstates kicked student.
		res := testRequest(t, handler, http.MethodPost, path, "coordinator", `{"reason":"  Returned after leave  "}`)
		if res.Code != http.StatusOK {
			t.Fatalf("reinstate status=%d body=%s", res.Code, res.Body)
		}
		var member program.EnrollmentRecord
		if err := json.Unmarshal(res.Body.Bytes(), &member); err != nil {
			t.Fatal(err)
		}
		if member.State != "active" || member.AssignmentState != "active" || member.RemovalReason != nil {
			t.Fatalf("reinstated member=%+v", member)
		}

		// Removal event stays intact, new participation period opened, audit written,
		// and previous mentorship stays ended.
		var removals, openPeriods, totalPeriods, audits, activeMentorships int
		if err := fixture.pool.QueryRow(ctx, `SELECT
			(SELECT count(*) FROM app.enrollment_removal_events WHERE enrollment_id=$1),
			(SELECT count(*) FROM app.enrollment_participation WHERE enrollment_id=$1 AND ended_at IS NULL),
			(SELECT count(*) FROM app.enrollment_participation WHERE enrollment_id=$1),
			(SELECT count(*) FROM app.audit_events WHERE action='enrollment.reinstated' AND subject_id=$2 AND data->>'reason'='Returned after leave' AND data->>'previousState'='kicked'),
			(SELECT count(*) FROM app.mentorships WHERE student_enrollment_id=$1 AND ended_at IS NULL)`,
			studentMemberID, studentMemberID).Scan(&removals, &openPeriods, &totalPeriods, &audits, &activeMentorships); err != nil {
			t.Fatal(err)
		}
		if removals != 1 || openPeriods != 1 || totalPeriods != 2 || audits != 1 || activeMentorships != 0 {
			t.Fatalf("removals=%d openPeriods=%d totalPeriods=%d audits=%d activeMentorships=%d", removals, openPeriods, totalPeriods, audits, activeMentorships)
		}

		// Reinstating an already-active enrollment returns 409.
		if res := testRequest(t, handler, http.MethodPost, path, "coordinator", `{"reason":"Already active"}`); res.Code != http.StatusConflict {
			t.Fatalf("already active status=%d body=%s", res.Code, res.Body)
		}

		// A new mentorship can now be assigned to the reinstated student.
		if _, err := fixture.db.CreateMentorship(ctx, program.MentorshipRecord{
			ID:            id.New(),
			SeasonID:      seasonID,
			MentorUserID:  otherID,
			StudentUserID: studentID,
		}, otherID, now); err != nil {
			t.Fatalf("assign mentor after reinstate: %v", err)
		}
	})

	t.Run("reinstates legacy soft-deleted kicked enrollment and withdrawn staff respecting coordinator MFA", func(t *testing.T) {
		fixture := newPostgresFixture(t)
		ctx := context.Background()
		now := time.Now().UTC()

		handler := New(Config{DB: fixture.db, Authenticator: AuthenticatorFunc(func(context.Context, string) (authz.Actor, error) {
			return authz.Actor{
				UserID:        otherID,
				EmailVerified: true,
				AccountState:  authz.AccountActive,
				GlobalRoles:   map[authz.GlobalRole]bool{authz.SystemAdmin: true},
				MFAAt:         &now,
			}, nil
		})}).Handler()

		// Legacy soft-deleted kicked enrollment clears deleted_at on reinstate.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.enrollments SET state='kicked',assignment_state='revoked',activated_at=NULL,state_changed_at=$2,deleted_at=$2 WHERE id=$1`, studentMemberID, now.Add(-time.Hour)); err != nil {
			t.Fatal(err)
		}
		res := testRequest(t, handler, http.MethodPost, "/api/v2/seasons/"+seasonID+"/members/"+studentMemberID+"/reinstate", "admin", `{"reason":"Legacy restore"}`)
		if res.Code != http.StatusOK {
			t.Fatalf("legacy reinstate status=%d body=%s", res.Code, res.Body)
		}
		var deletedAt *time.Time
		if err := fixture.pool.QueryRow(ctx, `SELECT deleted_at FROM app.enrollments WHERE id=$1`, studentMemberID).Scan(&deletedAt); err != nil || deletedAt != nil {
			t.Fatalf("deleted_at=%v err=%v", deletedAt, err)
		}

		// Withdrawn coordinator without MFA returns pending_mfa.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.enrollments SET role='coordinator',student_level='not_applicable',state='withdrawn',assignment_state='revoked',activated_at=NULL,state_changed_at=$2 WHERE id=$1`, otherMemberID, now.Add(-time.Hour)); err != nil {
			t.Fatal(err)
		}
		res = testRequest(t, handler, http.MethodPost, "/api/v2/seasons/"+seasonID+"/members/"+otherMemberID+"/reinstate", "admin", `{"reason":"Back as coordinator"}`)
		if res.Code != http.StatusOK {
			t.Fatalf("coordinator reinstate status=%d body=%s", res.Code, res.Body)
		}
		var coord program.EnrollmentRecord
		if err := json.Unmarshal(res.Body.Bytes(), &coord); err != nil {
			t.Fatal(err)
		}
		if coord.State != "active" || coord.AssignmentState != "pending_mfa" {
			t.Fatalf("coordinator without MFA=%+v", coord)
		}

		// Withdrawn coordinator with MFA configured returns active assignmentState.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.user_security SET mfa_configured=true WHERE user_id=$1`, otherID); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.enrollments SET state='withdrawn',assignment_state='revoked',activated_at=NULL,state_changed_at=$2 WHERE id=$1`, otherMemberID, now.Add(-30*time.Minute)); err != nil {
			t.Fatal(err)
		}
		res = testRequest(t, handler, http.MethodPost, "/api/v2/seasons/"+seasonID+"/members/"+otherMemberID+"/reinstate", "admin", `{"reason":"Back with MFA"}`)
		if res.Code != http.StatusOK {
			t.Fatalf("coordinator MFA reinstate status=%d body=%s", res.Code, res.Body)
		}
		if err := json.Unmarshal(res.Body.Bytes(), &coord); err != nil {
			t.Fatal(err)
		}
		if coord.State != "active" || coord.AssignmentState != "active" {
			t.Fatalf("coordinator with MFA=%+v", coord)
		}

		// Suspended target account cannot be reinstated.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.enrollments SET state='kicked',assignment_state='revoked',activated_at=NULL,state_changed_at=$2 WHERE id=$1`, studentMemberID, now.Add(-15*time.Minute)); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.users SET account_state='suspended' WHERE id=$1`, studentID); err != nil {
			t.Fatal(err)
		}
		if res := testRequest(t, handler, http.MethodPost, "/api/v2/seasons/"+seasonID+"/members/"+studentMemberID+"/reinstate", "admin", `{"reason":"Try suspended"}`); res.Code != http.StatusConflict {
			t.Fatalf("suspended account status=%d body=%s", res.Code, res.Body)
		}

		// Completed enrollment cannot be reinstated.
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.users SET account_state='active' WHERE id=$1`, studentID); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.pool.Exec(ctx, `UPDATE app.enrollments SET state='completed',assignment_state='revoked',activated_at=NULL,state_changed_at=$2 WHERE id=$1`, studentMemberID, now.Add(-10*time.Minute)); err != nil {
			t.Fatal(err)
		}
		if res := testRequest(t, handler, http.MethodPost, "/api/v2/seasons/"+seasonID+"/members/"+studentMemberID+"/reinstate", "admin", `{"reason":"Try completed"}`); res.Code != http.StatusConflict {
			t.Fatalf("completed enrollment status=%d body=%s", res.Code, res.Body)
		}
	})
}
