//go:build integration

package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/program"
)

func TestMondayMarkRejectsWithdrawnReassignedAndClosedSeasonMentors(t *testing.T) {
	weekStart := mondayTestDate(-6)
	weekEnd := mondayTestDate(0)
	weekFields := `"startDate":"` + weekStart + `","endDate":"` + weekEnd + `"`
	weekMarkPath := "/api/v2/seasons/" + seasonID + "/monday-week-marks"
	reportQuery := "/api/v2/seasons/" + seasonID + "/monday-mentor-reports?startDate=" + weekStart + "&endDate=" + weekEnd
	adelaide, _ := time.LoadLocation("Australia/Adelaide")
	tuesday, _ := time.ParseInLocation(time.DateOnly, mondayTestDate(-5), adelaide)
	wednesday, _ := time.ParseInLocation(time.DateOnly, mondayTestDate(-4), adelaide)

	t.Run("withdrawn mentor loses mark write and kicked-mentee read access", func(t *testing.T) {
		fixture := newMondayUpdateFixture(t)
		update := createMondayUpdateRange(t, fixture, "cohort", weekStart, weekEnd, "<p>Done</p>")

		// Mentor is withdrawn on Tuesday; former mentee is kicked on Wednesday.
		if _, err := fixture.db.RemoveEnrollment(context.Background(), dal.RemoveEnrollmentInput{
			EnrollmentID: otherMemberID, Reason: "Stepped back.", ActorID: mondayCoordinatorID, ChangedAt: tuesday.Add(10 * time.Hour),
		}); err != nil {
			t.Fatal(err)
		}
		if _, err := fixture.db.RemoveEnrollment(context.Background(), dal.RemoveEnrollmentInput{
			EnrollmentID: mondayCohortMemberID, Reason: "Stopped attending.", ActorID: mondayCoordinatorID, ChangedAt: wednesday.Add(10 * time.Hour),
		}); err != nil {
			t.Fatal(err)
		}

		// Even with an active-looking cached token, DB state rejects writes.
		updateMarkPath := mondayUpdatesPath() + "/" + update.ID + "/mark"
		for _, body := range []string{`{"mark":"at_risk","commentHtml":"<p>Stale</p>"}`, `{"mark":""}`} {
			if res := testRequest(t, fixture.handler, http.MethodPut, updateMarkPath, "mentor", body); res.Code != http.StatusForbidden {
				t.Fatalf("withdrawn mentor update mark body=%s status=%d resp=%s", body, res.Code, res.Body)
			}
		}
		for _, body := range []string{`{` + weekFields + `,"studentId":"` + mondayCohortID + `","mark":"kicked"}`, `{` + weekFields + `,"studentId":"` + mondayCohortID + `","mark":""}`} {
			if res := testRequest(t, fixture.handler, http.MethodPut, weekMarkPath, "mentor", body); res.Code != http.StatusForbidden {
				t.Fatalf("withdrawn mentor week mark body=%s status=%d resp=%s", body, res.Code, res.Body)
			}
		}
		// Updates list and mentor report omit the withdrawn mentor.
		if updates := listMondayUpdates(t, fixture, "mentor", ""); len(updates.Items) != 0 {
			t.Fatalf("withdrawn mentor updates=%+v", updates.Items)
		}
		reportRes := testRequest(t, fixture.handler, http.MethodGet, reportQuery, "coordinator", "")
		var reportPage struct{ Items []program.MondayMentorReport }
		if err := json.Unmarshal(reportRes.Body.Bytes(), &reportPage); err != nil || reportRes.Code != http.StatusOK {
			t.Fatalf("reports status=%d err=%v", reportRes.Code, err)
		}
		if len(reportPage.Items) != 0 {
			t.Fatalf("expected withdrawn mentor omitted from reports, got %+v", reportPage.Items)
		}
	})

	t.Run("kicked student's week takes the Kicked mark and a comment", func(t *testing.T) {
		fixture := newMondayUpdateFixture(t)
		if _, err := fixture.db.RemoveEnrollment(context.Background(), dal.RemoveEnrollmentInput{
			EnrollmentID: mondayCohortMemberID, Reason: "Stopped attending.", ActorID: mondayCoordinatorID, ChangedAt: wednesday.Add(10 * time.Hour),
		}); err != nil {
			t.Fatal(err)
		}
		week := `{` + weekFields + `,"studentId":"` + mondayCohortID + `",`
		for _, body := range []string{
			week + `"mark":"at_risk","commentHtml":"<p>Stopped attending.</p>"}`,
			week + `"mark":"kicked"}`,
			week + `"mark":"kicked","commentHtml":"<p> </p>"}`,
		} {
			if res := testRequest(t, fixture.handler, http.MethodPut, weekMarkPath, "mentor", body); res.Code != http.StatusBadRequest {
				t.Fatalf("kicked week mark body=%s status=%d resp=%s", body, res.Code, res.Body)
			}
		}
		if res := testRequest(t, fixture.handler, http.MethodPut, weekMarkPath, "mentor", week+`"mark":"kicked","commentHtml":"<p>Stopped attending.</p>"}`); res.Code != http.StatusOK {
			t.Fatalf("kicked week mark with comment status=%d resp=%s", res.Code, res.Body)
		}
		// Clearing the mark is still allowed.
		if res := testRequest(t, fixture.handler, http.MethodPut, weekMarkPath, "mentor", week+`"mark":""}`); res.Code != http.StatusNoContent {
			t.Fatalf("clear kicked week mark status=%d resp=%s", res.Code, res.Body)
		}
	})

	t.Run("reassigned past mentor does not regain access when mentee is later kicked", func(t *testing.T) {
		fixture := newMondayUpdateFixture(t)
		update := createMondayUpdateRange(t, fixture, "cohort", weekStart, weekEnd, "<p>Progress</p>")

		const secondMentorID = "00000000-0000-7000-8000-000000000291"
		const secondMentorMemberID = "00000000-0000-7000-8000-000000000292"
		for _, stmt := range []string{
			`INSERT INTO app.users(id,account_state) VALUES('` + secondMentorID + `','active')`,
			`INSERT INTO app.user_profiles(user_id,slug,display_name) VALUES('` + secondMentorID + `','mentor-two','Second Mentor')`,
			`INSERT INTO app.user_security(user_id,mfa_configured) VALUES('` + secondMentorID + `',false)`,
			`INSERT INTO app.enrollments(id,user_id,season_id,role,student_level,state) VALUES('` + secondMentorMemberID + `','` + secondMentorID + `','` + seasonID + `','mentor','not_applicable','active')`,
		} {
			if _, err := fixture.pool.Exec(context.Background(), stmt); err != nil {
				t.Fatal(err)
			}
		}

		// Reassign mentee from original mentor to second mentor on Tuesday.
		if _, err := fixture.db.UpdateMentorship(context.Background(), dal.UpdateMentorshipInput{
			SeasonID: seasonID, MentorshipID: mondayMentorshipID, MentorUserID: secondMentorID,
			StudentUserID: mondayCohortID, ActorID: mondayCoordinatorID, ChangedAt: tuesday.Add(12 * time.Hour),
		}); err != nil {
			t.Fatal(err)
		}
		// Kick mentee on Wednesday under the second mentor.
		if _, err := fixture.db.RemoveEnrollment(context.Background(), dal.RemoveEnrollmentInput{
			EnrollmentID: mondayCohortMemberID, Reason: "Stopped attending.", ActorID: mondayCoordinatorID, ChangedAt: wednesday.Add(12 * time.Hour),
		}); err != nil {
			t.Fatal(err)
		}

		handler := mondayUpdateHandler(fixture.db, map[string]authz.Actor{
			"oldMentor": mondayActor(otherID, authz.Enrollment{SeasonID: seasonID, Role: authz.Mentor, State: authz.Active}),
			"newMentor": mondayActor(secondMentorID, authz.Enrollment{SeasonID: seasonID, Role: authz.Mentor, State: authz.Active}),
		})
		updateMarkPath := mondayUpdatesPath() + "/" + update.ID + "/mark"

		// Former mentor cannot mark or read the kicked student's week.
		if res := testRequest(t, handler, http.MethodPut, updateMarkPath, "oldMentor", `{"mark":"at_risk"}`); res.Code != http.StatusForbidden {
			t.Fatalf("old mentor update mark status=%d body=%s", res.Code, res.Body)
		}
		if res := testRequest(t, handler, http.MethodPut, weekMarkPath, "oldMentor", `{`+weekFields+`,"studentId":"`+mondayCohortID+`","mark":"kicked"}`); res.Code != http.StatusForbidden {
			t.Fatalf("old mentor week mark status=%d body=%s", res.Code, res.Body)
		}
		oldList := testRequest(t, handler, http.MethodGet, mondayUpdatesPath()+"?startDate="+weekStart+"&endDate="+weekEnd, "oldMentor", "")
		var oldPage Page[program.MondayUpdateRecord]
		if err := json.Unmarshal(oldList.Body.Bytes(), &oldPage); err != nil || oldList.Code != http.StatusOK || len(oldPage.Items) != 0 {
			t.Fatalf("old mentor updates status=%d items=%+v err=%v", oldList.Code, oldPage.Items, err)
		}

		// Current mentor at the time of the kick retains read and mark access.
		if res := testRequest(t, handler, http.MethodPut, updateMarkPath, "newMentor", `{"mark":"kicked","commentHtml":"<p>Stopped attending.</p>"}`); res.Code != http.StatusOK {
			t.Fatalf("new mentor update mark status=%d body=%s", res.Code, res.Body)
		}
		newList := testRequest(t, handler, http.MethodGet, mondayUpdatesPath()+"?startDate="+weekStart+"&endDate="+weekEnd, "newMentor", "")
		var newPage Page[program.MondayUpdateRecord]
		if err := json.Unmarshal(newList.Body.Bytes(), &newPage); err != nil || newList.Code != http.StatusOK || len(newPage.Items) != 1 {
			t.Fatalf("new mentor updates status=%d items=%+v err=%v", newList.Code, newPage.Items, err)
		}
	})

	t.Run("completed mentor in closed season cannot write or clear marks", func(t *testing.T) {
		fixture := newMondayUpdateFixture(t)
		update := createMondayUpdateRange(t, fixture, "cohort", weekStart, weekEnd, "<p>Final week</p>")
		updateMarkPath := mondayUpdatesPath() + "/" + update.ID + "/mark"
		if res := testRequest(t, fixture.handler, http.MethodPut, updateMarkPath, "mentor", `{"mark":"on_track","commentHtml":"<p>Steady week.</p>"}`); res.Code != http.StatusOK {
			t.Fatalf("open mark status=%d body=%s", res.Code, res.Body)
		}

		// Close the season so enrollments transition to completed.
		if _, err := fixture.db.CloseSeason(context.Background(), dal.CloseSeasonInput{
			SeasonID:  seasonID,
			ActorID:   mondayCoordinatorID,
			Reason:    "Season ended.",
			ChangedAt: time.Now(),
		}); err != nil {
			t.Fatal(err)
		}

		closedHandler := mondayUpdateHandler(fixture.db, map[string]authz.Actor{
			"completedMentor": mondayActor(otherID, authz.Enrollment{SeasonID: seasonID, Role: authz.Mentor, State: authz.Completed}),
		})
		for _, body := range []string{`{"mark":"at_risk"}`, `{"mark":""}`} {
			if res := testRequest(t, closedHandler, http.MethodPut, updateMarkPath, "completedMentor", body); res.Code != http.StatusForbidden {
				t.Fatalf("completed mentor update mark body=%s status=%d resp=%s", body, res.Code, res.Body)
			}
			// Stale active token also rejected because season is closed in DB.
			if res := testRequest(t, fixture.handler, http.MethodPut, updateMarkPath, "mentor", body); res.Code != http.StatusForbidden {
				t.Fatalf("closed season stale mentor update mark body=%s status=%d resp=%s", body, res.Code, res.Body)
			}
		}
		if res := testRequest(t, closedHandler, http.MethodPut, weekMarkPath, "completedMentor", `{`+weekFields+`,"studentId":"`+mondayCohortID+`","mark":"at_risk"}`); res.Code != http.StatusForbidden {
			t.Fatalf("completed mentor week mark status=%d body=%s", res.Code, res.Body)
		}

		// Direct DAL writes also enforce lockOpenSeason (ErrConflict).
		if _, err := fixture.db.UpsertMondayUpdateMark(context.Background(), program.MondayUpdateMarkRecord{
			ID: "00000000-0000-7000-8000-000000000299", UpdateID: update.ID, Mentor: program.PersonSummary{ID: otherID}, Mark: "at_risk",
		}, otherID); !errors.Is(err, dal.ErrConflict) {
			t.Fatalf("UpsertMondayUpdateMark closed season err=%v, want ErrConflict", err)
		}
		if err := fixture.db.ClearMondayUpdateMark(context.Background(), update.ID, otherID); !errors.Is(err, dal.ErrConflict) {
			t.Fatalf("ClearMondayUpdateMark closed season err=%v, want ErrConflict", err)
		}
		if _, err := fixture.db.UpsertMondayWeekMark(context.Background(), program.MondayWeekMark{
			SeasonID: seasonID, StudentID: mondayCohortID, MentorID: otherID, StartDate: weekStart, EndDate: weekEnd, Mark: "at_risk",
		}, otherID); !errors.Is(err, dal.ErrConflict) {
			t.Fatalf("UpsertMondayWeekMark closed season err=%v, want ErrConflict", err)
		}
		if err := fixture.db.ClearMondayWeekMark(context.Background(), seasonID, mondayCohortID, otherID, weekStart); !errors.Is(err, dal.ErrConflict) {
			t.Fatalf("ClearMondayWeekMark closed season err=%v, want ErrConflict", err)
		}
	})
}
