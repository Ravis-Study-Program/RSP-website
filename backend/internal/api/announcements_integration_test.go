//go:build integration

package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/announcements"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authadmin"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/ratelimit"
)

func announcementFixture(t *testing.T) (postgresFixture, http.Handler, *[]authadmin.AnnouncementEmailInput) {
	t.Helper()
	f := newPostgresFixture(t)
	now := time.Now()
	var sentEmails []authadmin.AnnouncementEmailInput

	h := New(Config{
		DB:           f.db,
		PublicOrigin: "https://rsp.test",
		CursorSecret: []byte("announcements-integration-cursor-secret"),
		RateLimits:   ratelimit.Limits{Read: 1000, Write: 1000},
		SendAnnouncement: func(_ context.Context, input authadmin.AnnouncementEmailInput) error {
			sentEmails = append(sentEmails, input)
			return nil
		},
		Authenticator: AuthenticatorFunc(func(_ context.Context, token string) (authz.Actor, error) {
			switch token {
			case "student":
				return authz.Actor{
					UserID:        studentID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					Enrollments:   []authz.Enrollment{{SeasonID: seasonID, Role: authz.Student, State: authz.Active}},
				}, nil
			case "mentor":
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					Enrollments:   []authz.Enrollment{{SeasonID: seasonID, Role: authz.Mentor, State: authz.Active}},
				}, nil
			case "coordinator":
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					Enrollments:   []authz.Enrollment{{SeasonID: seasonID, Role: authz.Coordinator, State: authz.Active}},
					MFAAt:         &now,
				}, nil
			case "coordinator-no-mfa":
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					Enrollments:   []authz.Enrollment{{SeasonID: seasonID, Role: authz.Coordinator, State: authz.Active}},
				}, nil
			case "director":
				return authz.Actor{
					UserID:        otherID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
					GlobalRoles:   map[authz.GlobalRole]bool{authz.Director: true},
					MFAAt:         &now,
				}, nil
			case "nonmember":
				return authz.Actor{
					UserID:        studentID,
					EmailVerified: true,
					AccountState:  authz.AccountActive,
				}, nil
			default:
				return authz.Actor{}, fmt.Errorf("unknown token %q", token)
			}
		}),
	}).Handler()

	return f, h, &sentEmails
}

func TestAnnouncementsLifecycleQuizAndScoping(t *testing.T) {
	_, h, sentEmails := announcementFixture(t)
	sID := seasonID

	// Nonmember cannot list or summarize announcements.
	jobCall(t, h, "GET", "/announcements", "nonmember", nil, http.StatusForbidden)
	jobCall(t, h, "GET", "/announcements/summary", "nonmember", nil, http.StatusForbidden)

	// Coordinator without MFA is rejected.
	jobCall(t, h, "POST", "/announcements", "coordinator-no-mfa", announcements.MutationInput{
		Title:    "No MFA",
		BodyHTML: "<p>Blocked</p>",
		Targets:  []announcements.TargetInput{{Kind: announcements.TargetSeasonStudents, SeasonID: &sID}},
		AckMode:  announcements.AckNone,
	}, http.StatusForbidden)

	// Coordinator cannot target global audiences.
	jobCall(t, h, "POST", "/announcements", "coordinator", announcements.MutationInput{
		Title:    "Global Attempt",
		BodyHTML: "<p>Blocked</p>",
		Targets:  []announcements.TargetInput{{Kind: announcements.TargetAll}},
		AckMode:  announcements.AckNone,
	}, http.StatusForbidden)

	// Coordinator publishes a 3-question quiz to season students with email notification.
	createRes := jobCall(t, h, "POST", "/announcements", "coordinator", announcements.MutationInput{
		Title:    "Week 1 Kickoff",
		BodyHTML: "<p>Seminar is Sunday 2pm. Updates due Monday.</p>",
		Pinned:   true,
		Targets:  []announcements.TargetInput{{Kind: announcements.TargetSeasonStudents, SeasonID: &sID}},
		AckMode:  announcements.AckQuiz,
		AckConfig: announcements.AckConfig{
			Questions: []announcements.QuizQuestion{
				{Prompt: "Day?", Options: []string{"Sat", "Sun", "Mon", "Tue"}, CorrectIndex: 1},
				{Prompt: "Update due?", Options: []string{"Sun", "Mon", "Tue", "Wed"}, CorrectIndex: 1},
				{Prompt: "Program?", Options: []string{"RSP", "Other"}, CorrectIndex: 0},
			},
		},
		SendEmail: true,
		EmailNote: "Please complete before Sunday.",
	}, http.StatusCreated)
	var created announcements.Announcement
	if err := json.Unmarshal(createRes.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	if created.AckConfig == nil || len(created.AckConfig.Questions) != 3 {
		t.Fatalf("creator should receive ackConfig, got %+v", created.AckConfig)
	}
	if len(*sentEmails) != 1 || (*sentEmails)[0].Note != "Please complete before Sunday." {
		t.Fatalf("expected 1 email queued for student, got %+v", *sentEmails)
	}

	// Student sees unreadCount=1 and does NOT receive ackConfig answers.
	summaryRes := jobCall(t, h, "GET", "/announcements/summary", "student", nil, http.StatusOK)
	var studentSummary announcements.Summary
	if err := json.Unmarshal(summaryRes.Body.Bytes(), &studentSummary); err != nil {
		t.Fatal(err)
	}
	if studentSummary.UnreadCount != 1 {
		t.Fatalf("student unreadCount = %d, want 1", studentSummary.UnreadCount)
	}

	// Mentor is NOT targeted: can see the announcement, but unreadCount=0 and cannot acknowledge.
	mentorSummaryRes := jobCall(t, h, "GET", "/announcements/summary", "mentor", nil, http.StatusOK)
	var mentorSummary announcements.Summary
	if err := json.Unmarshal(mentorSummaryRes.Body.Bytes(), &mentorSummary); err != nil {
		t.Fatal(err)
	}
	if mentorSummary.UnreadCount != 0 {
		t.Fatalf("mentor unreadCount = %d, want 0", mentorSummary.UnreadCount)
	}
	jobCall(t, h, "POST", "/announcements/"+created.ID+"/acknowledge", "mentor", announcements.AckSubmission{
		Answers: []int{1, 1, 0},
	}, http.StatusForbidden)

	// Student fetches detail: AckConfig must be stripped, AckChallenge populated.
	detailRes := jobCall(t, h, "GET", "/announcements/"+created.ID, "student", nil, http.StatusOK)
	var studentView announcements.Announcement
	if err := json.Unmarshal(detailRes.Body.Bytes(), &studentView); err != nil {
		t.Fatal(err)
	}
	if studentView.AckConfig != nil || studentView.Stats != nil {
		t.Fatalf("student should not see ackConfig or stats: %+v", studentView)
	}
	if studentView.AckChallenge == nil || len(studentView.AckChallenge.Questions) != 3 {
		t.Fatalf("student should see 3 public quiz questions, got %+v", studentView.AckChallenge)
	}
	if !studentView.Targeted || !studentView.NeedsAction {
		t.Fatalf("student should be targeted and need action")
	}

	// Student marks read, submits wrong quiz attempt, then passes.
	jobCall(t, h, "POST", "/announcements/"+created.ID+"/read", "student", nil, http.StatusNoContent)
	failRes := jobCall(t, h, "POST", "/announcements/"+created.ID+"/acknowledge", "student", announcements.AckSubmission{
		Answers: []int{1, 0, 0},
	}, http.StatusOK)
	var failAck announcements.AckResult
	if err := json.Unmarshal(failRes.Body.Bytes(), &failAck); err != nil {
		t.Fatal(err)
	}
	if failAck.Acknowledged || failAck.CorrectCount != 2 || failAck.TotalCount != 3 {
		t.Fatalf("expected 2/3 failed quiz result, got %+v", failAck)
	}

	passRes := jobCall(t, h, "POST", "/announcements/"+created.ID+"/acknowledge", "student", announcements.AckSubmission{
		Answers: []int{1, 1, 0},
	}, http.StatusOK)
	var passAck announcements.AckResult
	if err := json.Unmarshal(passRes.Body.Bytes(), &passAck); err != nil {
		t.Fatal(err)
	}
	if !passAck.Acknowledged || passAck.AcknowledgedAt == nil {
		t.Fatalf("expected passed quiz result, got %+v", passAck)
	}

	// Student unreadCount drops to 0.
	summaryAfter := jobCall(t, h, "GET", "/announcements/summary", "student", nil, http.StatusOK)
	if err := json.Unmarshal(summaryAfter.Body.Bytes(), &studentSummary); err != nil {
		t.Fatal(err)
	}
	if studentSummary.UnreadCount != 0 {
		t.Fatalf("student unreadCount after ack = %d, want 0", studentSummary.UnreadCount)
	}

	// Coordinator views per-person recipients report; student is forbidden.
	jobCall(t, h, "GET", "/announcements/"+created.ID+"/recipients", "student", nil, http.StatusForbidden)
	recRes := jobCall(t, h, "GET", "/announcements/"+created.ID+"/recipients", "coordinator", nil, http.StatusOK)
	var recList struct {
		Items []announcements.Recipient `json:"items"`
	}
	if err := json.Unmarshal(recRes.Body.Bytes(), &recList); err != nil {
		t.Fatal(err)
	}
	if len(recList.Items) != 1 || recList.Items[0].Status != "acknowledged" || recList.Items[0].FailedAttempts != 1 {
		t.Fatalf("unexpected recipients report: %+v", recList.Items)
	}

	// Director edits and requires re-acknowledgement -> student unreadCount returns to 1.
	jobCall(t, h, "PATCH", "/announcements/"+created.ID, "director", announcements.MutationInput{
		Title:                "Week 1 Kickoff (Updated)",
		BodyHTML:             "<p>Updated time: 3pm.</p>",
		Pinned:               false,
		Targets:              []announcements.TargetInput{{Kind: announcements.TargetSeasonStudents, SeasonID: &sID}},
		AckMode:              announcements.AckKeyword,
		AckConfig:            announcements.AckConfig{Keyword: "binary"},
		RequireReacknowledge: true,
	}, http.StatusOK)

	summaryReack := jobCall(t, h, "GET", "/announcements/summary", "student", nil, http.StatusOK)
	if err := json.Unmarshal(summaryReack.Body.Bytes(), &studentSummary); err != nil {
		t.Fatal(err)
	}
	if studentSummary.UnreadCount != 1 {
		t.Fatalf("student unreadCount after re-ack edit = %d, want 1", studentSummary.UnreadCount)
	}

	// Director deletes announcement -> 404 thereafter.
	jobCall(t, h, "DELETE", "/announcements/"+created.ID, "director", nil, http.StatusNoContent)
	jobCall(t, h, "GET", "/announcements/"+created.ID, "student", nil, http.StatusNotFound)
}
