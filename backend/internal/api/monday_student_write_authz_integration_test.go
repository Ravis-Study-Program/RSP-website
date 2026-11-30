//go:build integration

package api

import (
	"context"
	"errors"
	"net/http"
	"testing"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
)

func TestMondayUpdateEditAndDeleteRequireActiveStudentAndOpenSeason(t *testing.T) {
	fixture := newMondayUpdateFixture(t)
	created := createMondayUpdateFor(t, fixture, "student", "<p>Initial week</p>")
	updatePath := mondayUpdatesPath() + "/" + created.ID

	// Kicked, withdrawn, and completed students cannot edit or delete their update.
	for _, state := range []authz.EnrollmentState{authz.Kicked, authz.Withdrawn, authz.Completed} {
		handler := mondayUpdateHandler(fixture.db, map[string]authz.Actor{
			"student": mondayActor(studentID, authz.Enrollment{SeasonID: seasonID, Role: authz.Student, State: state}),
		})
		editRes := testRequest(t, handler, http.MethodPatch, updatePath, "student", `{"contentHtml":"<p>Rewritten</p>","hours":10}`)
		if editRes.Code != http.StatusForbidden || errorMessage(t, editRes) != "Only an active student enrollment can edit a Monday update in this season." {
			t.Fatalf("state=%s edit status=%d body=%s", state, editRes.Code, editRes.Body)
		}
		delRes := testRequest(t, handler, http.MethodDelete, updatePath, "student", "")
		if delRes.Code != http.StatusForbidden || errorMessage(t, delRes) != "Only an active student enrollment can delete a Monday update in this season." {
			t.Fatalf("state=%s delete status=%d body=%s", state, delRes.Code, delRes.Body)
		}
	}

	// Closing the season prevents deletion even with a stale active token or direct DAL call.
	if _, err := fixture.pool.Exec(context.Background(), `UPDATE app.seasons SET status='closed',closed_at=now() WHERE id=$1`, seasonID); err != nil {
		t.Fatal(err)
	}
	if delRes := testRequest(t, fixture.handler, http.MethodDelete, updatePath, "student", ""); delRes.Code != http.StatusConflict {
		t.Fatalf("closed season delete status=%d body=%s", delRes.Code, delRes.Body)
	}
	if editRes := testRequest(t, fixture.handler, http.MethodPatch, updatePath, "student", `{"contentHtml":"<p>Closed</p>","hours":10}`); editRes.Code != http.StatusConflict {
		t.Fatalf("closed season edit status=%d body=%s", editRes.Code, editRes.Body)
	}
	if err := fixture.db.DeleteMondayUpdate(context.Background(), seasonID, created.ID, studentID, studentID); !errors.Is(err, dal.ErrConflict) {
		t.Fatalf("DeleteMondayUpdate closed season err=%v, want ErrConflict", err)
	}

	// Verify the original update was never modified or deleted.
	stored, err := fixture.db.GetMondayUpdate(context.Background(), seasonID, created.ID)
	if err != nil {
		t.Fatalf("stored update missing: %v", err)
	}
	if stored.Hours != 12.5 {
		t.Fatalf("stored hours changed unexpectedly: %v", stored.Hours)
	}
}
