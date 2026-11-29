package authz

import "testing"

func TestPracticeFeaturesForStudentLevels(t *testing.T) {
	for _, level := range []string{"novice", "beginner", "intermediate", "advanced"} {
		t.Run(level, func(t *testing.T) {
			actor := activeActor("student")
			actor.Enrollments = []Enrollment{{SeasonID: "season", Role: Student, State: Active, StudentLevel: level}}
			if got := actor.CanUsePracticeFeatures(); got != (level != "beginner") {
				t.Fatalf("level %s: practice enabled = %v", level, got)
			}
			actor.AccountState = Suspended
			if actor.CanUsePracticeFeatures() {
				t.Fatal("suspended student has practice access")
			}
		})
	}
}

func TestBeginnerPracticeAccessIsAdditive(t *testing.T) {
	beginner := Enrollment{SeasonID: "current", Role: Student, State: Active, StudentLevel: "beginner"}
	for _, role := range []SeasonRole{Student, Mentor, Coordinator} {
		actor := activeActor("member")
		actor.Enrollments = []Enrollment{beginner, {SeasonID: "other", Role: role, State: Active, StudentLevel: "intermediate"}}
		if !actor.CanUsePracticeFeatures() {
			t.Fatalf("active %s membership did not grant access", role)
		}
		actor.Enrollments[1].State = Completed
		if actor.CanUsePracticeFeatures() {
			t.Fatalf("historical %s bypassed the active beginner restriction", role)
		}
	}
	for _, role := range []GlobalRole{Director, SystemAdmin} {
		actor := activeActor("admin")
		actor.Enrollments = []Enrollment{beginner}
		actor.GlobalRoles[role] = true
		if !actor.CanUsePracticeFeatures() {
			t.Fatalf("%s lost practice access", role)
		}
	}
	for _, state := range []EnrollmentState{Completed, Kicked, Withdrawn} {
		actor := activeActor("former")
		actor.Enrollments = []Enrollment{beginner}
		actor.Enrollments[0].State = state
		if !actor.CanUsePracticeFeatures() {
			t.Fatalf("%s member lost personal history", state)
		}
	}
}
