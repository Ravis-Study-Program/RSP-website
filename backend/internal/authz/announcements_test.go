package authz_test

import (
	"testing"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
)

func TestAnnouncementPermissions(t *testing.T) {
	seasonA := "season-a"
	seasonB := "season-b"

	anonymous := authz.Actor{}
	unverified := authz.Actor{UserID: "u1", AccountState: authz.AccountActive, EmailVerified: false, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Student, State: authz.Active}}}
	suspended := authz.Actor{UserID: "u2", AccountState: authz.Suspended, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Student, State: authz.Active}}}
	nonmember := authz.Actor{UserID: "u3", AccountState: authz.AccountActive, EmailVerified: true}
	kickedOnly := authz.Actor{UserID: "u4", AccountState: authz.AccountActive, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Student, State: authz.Kicked}}}
	student := authz.Actor{UserID: "u5", AccountState: authz.AccountActive, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Student, State: authz.Active}}}
	graduate := authz.Actor{UserID: "u6", AccountState: authz.AccountActive, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Student, State: authz.Completed}}}
	mentor := authz.Actor{UserID: "u7", AccountState: authz.AccountActive, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Mentor, State: authz.Active}}}
	coordinator := authz.Actor{UserID: "u8", AccountState: authz.AccountActive, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Coordinator, State: authz.Active}}}
	completedCoordinator := authz.Actor{UserID: "u9", AccountState: authz.AccountActive, EmailVerified: true, Enrollments: []authz.Enrollment{{SeasonID: seasonA, Role: authz.Coordinator, State: authz.Completed}}}
	director := authz.Actor{UserID: "u10", AccountState: authz.AccountActive, EmailVerified: true, GlobalRoles: map[authz.GlobalRole]bool{authz.Director: true}}
	sysAdmin := authz.Actor{UserID: "u11", AccountState: authz.AccountActive, EmailVerified: true, GlobalRoles: map[authz.GlobalRole]bool{authz.SystemAdmin: true}}

	for name, actor := range map[string]authz.Actor{
		"anonymous":  anonymous,
		"unverified": unverified,
		"suspended":  suspended,
		"nonmember":  nonmember,
		"kickedOnly": kickedOnly,
	} {
		if actor.CanViewAnnouncements() {
			t.Errorf("%s should not view announcements", name)
		}
		if actor.CanCreateAnnouncements() {
			t.Errorf("%s should not create announcements", name)
		}
	}

	for name, actor := range map[string]authz.Actor{
		"student":              student,
		"graduate":             graduate,
		"mentor":               mentor,
		"coordinator":          coordinator,
		"completedCoordinator": completedCoordinator,
		"director":             director,
		"sysAdmin":             sysAdmin,
	} {
		if !actor.CanViewAnnouncements() {
			t.Errorf("%s should view announcements", name)
		}
	}

	if student.CanCreateAnnouncements() || mentor.CanCreateAnnouncements() || graduate.CanCreateAnnouncements() || completedCoordinator.CanCreateAnnouncements() {
		t.Error("non-active-coordinator members should not create announcements")
	}
	if !coordinator.CanCreateAnnouncements() || !director.CanCreateAnnouncements() || !sysAdmin.CanCreateAnnouncements() {
		t.Error("active coordinators, directors, and system admins should create announcements")
	}

	// Coordinator scope checks
	if !coordinator.CanManageAnnouncementScope(true, []string{seasonA}) {
		t.Error("active coordinator should manage own season scope")
	}
	if coordinator.CanManageAnnouncementScope(true, []string{seasonB}) {
		t.Error("active coordinator must not manage another season")
	}
	if coordinator.CanManageAnnouncementScope(false, nil) {
		t.Error("active coordinator must not manage global scope")
	}
	if coordinator.CanManageAnnouncementScope(true, []string{seasonA, seasonB}) {
		t.Error("active coordinator must not manage mixed seasons including another season")
	}

	// Completed coordinator retains report visibility for their past season only
	if completedCoordinator.CanManageAnnouncementScope(true, []string{seasonA}) {
		t.Error("completed coordinator must not edit/delete announcements")
	}
	if !completedCoordinator.CanViewAnnouncementReport(true, []string{seasonA}) {
		t.Error("completed coordinator should retain report access for their own season")
	}
	if completedCoordinator.CanViewAnnouncementReport(true, []string{seasonB}) || completedCoordinator.CanViewAnnouncementReport(false, nil) {
		t.Error("completed coordinator must not view reports outside their season")
	}

	// Directors and system admins manage any scope
	for _, actor := range []authz.Actor{director, sysAdmin} {
		if !actor.CanManageAnnouncementScope(false, nil) || !actor.CanManageAnnouncementScope(true, []string{seasonB}) {
			t.Error("global admin should manage any announcement scope")
		}
		if !actor.CanViewAnnouncementReport(false, nil) || !actor.CanViewAnnouncementReport(true, []string{seasonB}) {
			t.Error("global admin should view any announcement report")
		}
	}
}
