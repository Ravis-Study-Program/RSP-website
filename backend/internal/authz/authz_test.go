package authz

import (
	"testing"
	"time"
)

func activeActor(id string) Actor {
	return Actor{
		UserID:        id,
		EmailVerified: true,
		AccountState:  AccountActive,
		GlobalRoles:   map[GlobalRole]bool{},
	}
}

func TestPermissionMatrix(t *testing.T) {
	now := time.Now().UTC()
	recent := now.Add(-time.Minute)
	cases := []struct {
		name                      string
		actor                     Actor
		eligible, manage, private bool
	}{
		{"anonymous", Actor{}, false, false, false},
		{"unverified", Actor{UserID: "u", AccountState: AccountActive}, false, false, false},
		{"nonmember", activeActor("u"), false, false, false},
		{"student", func() Actor { a := activeActor("u"); a.Enrollments = []Enrollment{{"s", Student, Active}}; return a }(), true, false, false},
		{"mentor", func() Actor { a := activeActor("u"); a.Enrollments = []Enrollment{{"s", Mentor, Active}}; return a }(), true, false, true},
		{"coordinator", func() Actor {
			a := activeActor("u")
			a.Enrollments = []Enrollment{{"s", Coordinator, Active}}
			return a
		}(), true, true, true},
		{"graduate", func() Actor { a := activeActor("u"); a.Enrollments = []Enrollment{{"s", Student, Completed}}; return a }(), true, false, false},
		{"director", func() Actor { a := activeActor("u"); a.GlobalRoles[Director] = true; a.MFAAt = &recent; return a }(), false, true, true},
		{"system admin", func() Actor { a := activeActor("u"); a.GlobalRoles[SystemAdmin] = true; a.MFAAt = &recent; return a }(), false, true, true},
		{"kicked", func() Actor { a := activeActor("u"); a.Enrollments = []Enrollment{{"s", Student, Kicked}}; return a }(), false, false, false},
		{"suspended", Actor{
			UserID:        "u",
			EmailVerified: true,
			AccountState:  Suspended,
		}, false, false, false},
		{"deleted", Actor{
			UserID:        "u",
			EmailVerified: true,
			AccountState:  Deleted,
		}, false, false, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.actor.CanAccessMemberDirectory(); got != tc.eligible {
				t.Fatalf("eligible=%v", got)
			}
			if got := tc.actor.IsSeasonAdmin("s"); got != tc.manage {
				t.Fatalf("manage=%v", got)
			}
			if got := tc.actor.CanViewMemberPrivateData("target", MemberRelationship{
				SeasonID:       "s",
				TargetEnrolled: true,
				AssignedMentor: true,
			}); got != tc.private {
				t.Fatalf("private=%v", got)
			}
		})
	}
}

func TestAlumniIsDerivedOnlyFromCompletedStudent(t *testing.T) {
	for _, e := range []Enrollment{{"s", Student, Active}, {"s", Student, Kicked}, {"s", Mentor, Completed}} {
		a := activeActor("u")
		a.Enrollments = []Enrollment{e}
		if a.IsStudentAlumnus() {
			t.Fatalf("unexpected alumni for %#v", e)
		}
	}
	a := activeActor("u")
	a.Enrollments = []Enrollment{{"s", Student, Completed}}
	if !a.IsStudentAlumnus() {
		t.Fatal("completed student was not alumni")
	}
}

func TestStudentsCannotEditTheirOwnName(t *testing.T) {
	for _, tc := range []struct {
		name        string
		enrollments []Enrollment
		global      GlobalRole
		want        bool
	}{
		{"no enrollments", nil, "", true},
		{"active student", []Enrollment{{"s", Student, Active}}, "", false},
		{"student alumnus", []Enrollment{{"s", Student, Completed}}, "", false},
		{"withdrawn student", []Enrollment{{"s", Student, Withdrawn}}, "", false},
		{"mentor", []Enrollment{{"s", Mentor, Active}}, "", true},
		{"student turned mentor", []Enrollment{{"a", Student, Completed}, {"b", Mentor, Active}}, "", true},
		{"student and coordinator", []Enrollment{{"a", Student, Active}, {"b", Coordinator, Active}}, "", true},
		{"student and director", []Enrollment{{"s", Student, Active}}, Director, true},
		{"student and system admin", []Enrollment{{"s", Student, Active}}, SystemAdmin, true},
	} {
		a := activeActor("u")
		a.Enrollments = tc.enrollments
		if tc.global != "" {
			a.GlobalRoles[tc.global] = true
		}
		if got := a.CanRenameSelf(); got != tc.want {
			t.Errorf("%s: CanRenameSelf()=%v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestSeasonAdminIsSeasonSpecificAndIndependentOfMFA(t *testing.T) {
	actor := activeActor("coordinator")
	actor.Enrollments = []Enrollment{{
		SeasonID: "managed",
		Role:     Coordinator,
		State:    Active,
	}, {
		SeasonID: "historical",
		Role:     Coordinator,
		State:    Completed,
	}}
	if !actor.IsSeasonAdmin("managed") || actor.IsSeasonAdmin("another") || actor.IsSeasonAdmin("historical") {
		t.Fatal("season admin role scope was not respected")
	}
	if actor.HasRecentMFA(time.Now()) {
		t.Fatal("fixture unexpectedly has MFA")
	}
	actor.AccountState = Suspended
	if actor.IsSeasonAdmin("managed") {
		t.Fatal("suspended coordinator may administer season")
	}
}

func TestPracticeGoalsAreSetByCoordinatorsAndAdmins(t *testing.T) {
	enrolled := func(role SeasonRole, state EnrollmentState) Actor {
		a := activeActor("u")
		a.Enrollments = []Enrollment{{"s", role, state}}
		return a
	}
	admin := activeActor("u")
	admin.GlobalRoles[SystemAdmin] = true
	director := activeActor("u")
	director.GlobalRoles[Director] = true
	for name, tc := range map[string]struct {
		actor Actor
		want  bool
	}{
		"system admin":          {admin, true},
		"director":              {director, true},
		"active coordinator":    {enrolled(Coordinator, Active), true},
		"completed coordinator": {enrolled(Coordinator, Completed), false},
		"mentor":                {enrolled(Mentor, Active), false},
		"student":               {enrolled(Student, Active), false},
		"anonymous":             {Actor{}, false},
	} {
		if got := tc.actor.CanSetPracticeGoals(); got != tc.want {
			t.Errorf("%s: CanSetPracticeGoals() = %v, want %v", name, got, tc.want)
		}
	}
}

func TestCanManageMockInterviews(t *testing.T) {
	season, other := "season", "other"
	for _, tc := range []struct {
		name    string
		role    SeasonRole
		state   EnrollmentState
		season  *string
		manages bool
	}{
		{"active mentor in the season", Mentor, Active, &season, true},
		{"active coordinator in the season", Coordinator, Active, &season, true},
		{"student in the season", Student, Active, &season, false},
		{"mentor of another season", Mentor, Active, &other, false},
		{"former mentor", Mentor, Completed, &season, false},
		{"mock outside any season", Mentor, Active, nil, false},
	} {
		actor := activeActor("member")
		actor.Enrollments = []Enrollment{{SeasonID: season, Role: tc.role, State: tc.state}}
		if got := actor.CanManageMockInterviews(tc.season); got != tc.manages {
			t.Errorf("%s: CanManageMockInterviews = %v, want %v", tc.name, got, tc.manages)
		}
	}
	director := activeActor("director")
	director.GlobalRoles = map[GlobalRole]bool{Director: true}
	if !director.CanManageMockInterviews(nil) {
		t.Error("a director manages every mock interview")
	}
}

func TestCanReinstateMember(t *testing.T) {
	enrolled := func(season string, role SeasonRole, state EnrollmentState) Actor {
		a := activeActor("u")
		a.Enrollments = []Enrollment{{SeasonID: season, Role: role, State: state}}
		return a
	}
	director := activeActor("director")
	director.GlobalRoles[Director] = true
	sysAdmin := activeActor("admin")
	sysAdmin.GlobalRoles[SystemAdmin] = true

	for _, tc := range []struct {
		name   string
		actor  Actor
		target EnrollmentState
		want   bool
	}{
		{"anonymous", Actor{}, Kicked, false},
		{"unverified", Actor{UserID: "u", AccountState: AccountActive, GlobalRoles: map[GlobalRole]bool{Director: true}}, Kicked, false},
		{"nonmember", activeActor("u"), Kicked, false},
		{"student", enrolled("s", Student, Active), Kicked, false},
		{"mentor", enrolled("s", Mentor, Active), Kicked, false},
		{"graduate", enrolled("s", Student, Completed), Kicked, false},
		{"kicked member", enrolled("s", Student, Kicked), Kicked, false},
		{"suspended admin", Actor{UserID: "u", EmailVerified: true, AccountState: Suspended, GlobalRoles: map[GlobalRole]bool{SystemAdmin: true}}, Kicked, false},
		{"deleted admin", Actor{UserID: "u", EmailVerified: true, AccountState: Deleted, GlobalRoles: map[GlobalRole]bool{SystemAdmin: true}}, Kicked, false},
		{"coordinator of another season", enrolled("other", Coordinator, Active), Kicked, false},
		{"completed coordinator", enrolled("s", Coordinator, Completed), Kicked, false},
		{"active coordinator reinstates kicked student", enrolled("s", Coordinator, Active), Kicked, true},
		{"active coordinator reinstates withdrawn staff", enrolled("s", Coordinator, Active), Withdrawn, true},
		{"director reinstates kicked student", director, Kicked, true},
		{"director reinstates withdrawn staff", director, Withdrawn, true},
		{"system admin reinstates kicked student", sysAdmin, Kicked, true},
		{"cannot reinstate active member", sysAdmin, Active, false},
		{"cannot reinstate completed member", sysAdmin, Completed, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := tc.actor.CanReinstateMember("s", tc.target); got != tc.want {
				t.Errorf("CanReinstateMember(s, %s) = %v, want %v", tc.target, got, tc.want)
			}
		})
	}
}
