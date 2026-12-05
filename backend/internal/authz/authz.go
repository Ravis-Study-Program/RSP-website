// Package authz defines authorization actors and policy checks.
package authz

import "time"

type GlobalRole string

type SeasonRole string

type EnrollmentState string

type AccountState string

const (
	Director        GlobalRole      = "director"
	SystemAdmin     GlobalRole      = "system_admin"
	Student         SeasonRole      = "student"
	Mentor          SeasonRole      = "mentor"
	Coordinator     SeasonRole      = "coordinator"
	Active          EnrollmentState = "active"
	Completed       EnrollmentState = "completed"
	Kicked          EnrollmentState = "kicked"
	Withdrawn       EnrollmentState = "withdrawn"
	AccountActive   AccountState    = "active"
	Suspended       AccountState    = "suspended"
	DeletionPending AccountState    = "deletion_pending"
	Deleted         AccountState    = "deleted"
)

type Enrollment struct {
	SeasonID string
	Role     SeasonRole
	State    EnrollmentState
}

type Actor struct {
	UserID          string
	EmailVerified   bool
	AccountState    AccountState
	SecurityVersion int64
	GlobalRoles     map[GlobalRole]bool
	Enrollments     []Enrollment
	MFAAt           *time.Time
}

func (a Actor) authenticated() bool {
	return a.UserID != "" && a.EmailVerified && a.AccountState == AccountActive
}

func (a Actor) HasGlobalRole(role GlobalRole) bool { return a.GlobalRoles[role] }

func (a Actor) IsDirectorOrSystemAdmin() bool {
	return a.HasGlobalRole(Director) || a.HasGlobalRole(SystemAdmin)
}

// RecentMFAWindow is how long one MFA check covers privileged actions. The
// auth service's AUTH_MFA_MAX_AGE_SECONDS caps it too; keep the two in step.
const RecentMFAWindow = 24 * time.Hour

func (a Actor) HasRecentMFA(now time.Time) bool {
	return a.MFAAt != nil && now.Sub(a.MFAAt.UTC()) >= 0 && now.Sub(a.MFAAt.UTC()) <= RecentMFAWindow
}

func (a Actor) Enrollment(seasonID string) (Enrollment, bool) {
	for _, e := range a.Enrollments {
		if e.SeasonID == seasonID {
			return e, true
		}
	}
	return Enrollment{}, false
}

func (a Actor) IsStudentAlumnus() bool {
	for _, e := range a.Enrollments {
		if e.Role == Student && e.State == Completed {
			return true
		}
	}
	return false
}

// CanRenameSelf is false for students: their name and username come from
// their invitation, and their mentor or a coordinator changes them.
// Directors, System Admins and anyone who has mentored or coordinated keep
// the choice.
func (a Actor) CanRenameSelf() bool {
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	student := false
	for _, e := range a.Enrollments {
		switch e.Role {
		case Mentor, Coordinator:
			return true
		case Student:
			student = true
		}
	}
	return !student
}

func (a Actor) CanAccessMemberDirectory() bool {
	if !a.authenticated() {
		return false
	}
	if a.IsStudentAlumnus() {
		return true
	}
	for _, e := range a.Enrollments {
		if e.State == Active {
			return true
		}
	}
	return false
}

// ProgramAccess includes historical members whose active enrollment was
// completed by closing a season. It is intentionally broader than
// EligibleMember, which remains the directory/basic-profile policy.
func (a Actor) CanAccessProgram() bool {
	if !a.authenticated() {
		return false
	}
	for _, e := range a.Enrollments {
		if e.State == Active || e.State == Completed {
			return true
		}
	}
	return false
}

func (a Actor) CanRequestJobReferral() bool {
	if !a.authenticated() {
		return false
	}
	for _, e := range a.Enrollments {
		if e.Role == Student && (e.State == Active || e.State == Completed) {
			return true
		}
	}
	return false
}

// CanRecordActivity preserves personal recording after a member leaves a season.
func (a Actor) CanRecordActivity() bool {
	return a.authenticated() && (len(a.Enrollments) > 0 || a.IsDirectorOrSystemAdmin())
}

// CanReadSharedActivity permits program members and student alumni to read
// each other's activity. Contact details and write permissions remain separate.
func (a Actor) CanReadSharedActivity() bool {
	return a.authenticated() && (a.IsDirectorOrSystemAdmin() || a.CanAccessMemberDirectory())
}

// CanReviewSeason retains staff access to the season's historical activity.
func (a Actor) CanReviewSeason(seasonID string) bool {
	if !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	e, ok := a.Enrollment(seasonID)
	return ok && (e.State == Active || e.State == Completed) && (e.Role == Mentor || e.Role == Coordinator)
}

// CanViewSeason allows shared season browsing and former staff's own history.
func (a Actor) CanViewSeason(seasonID string) bool {
	return a.CanReadSharedActivity() || a.CanReviewSeason(seasonID)
}

// MemberRelationship contains facts loaded for a private-data access check.
type MemberRelationship struct {
	SeasonID       string
	TargetEnrolled bool
	AssignedMentor bool
}

// CanViewPrivate includes historical mentor/coordinator relationships after a
// season closes. TargetEnrolled means an active or completed target enrollment.
func (a Actor) CanViewMemberPrivateData(targetID string, relationship MemberRelationship) bool {
	if !a.authenticated() {
		return false
	}
	if a.UserID == targetID || a.IsDirectorOrSystemAdmin() {
		return true
	}
	e, ok := a.Enrollment(relationship.SeasonID)
	if !ok || (e.State != Active && e.State != Completed) {
		return false
	}
	return (e.Role == Mentor && relationship.AssignedMentor) ||
		(e.Role == Coordinator && relationship.TargetEnrolled)
}

func (a Actor) IsSeasonAdmin(seasonID string) bool {
	if !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	e, ok := a.Enrollment(seasonID)
	return ok && e.State == Active && e.Role == Coordinator
}

func (a Actor) CanCloseSeason(seasonID string) bool { return a.IsSeasonAdmin(seasonID) }

// CanManageMockInterviews reports whether the actor may edit or delete any
// mock interview in a season, not only their own: its active mentors and
// coordinators, and directors and system admins. A mock outside any season
// is managed only by directors and system admins (and its interviewer).
func (a Actor) CanManageMockInterviews(seasonID *string) bool {
	if !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	if seasonID == nil {
		return false
	}
	e, ok := a.Enrollment(*seasonID)
	return ok && e.State == Active && (e.Role == Mentor || e.Role == Coordinator)
}

// CanSetPracticeGoals reports whether the actor may change the program's
// practice time goals, which apply to every member: directors, system
// admins and active coordinators of any season.
func (a Actor) CanSetPracticeGoals() bool {
	if !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	for _, e := range a.Enrollments {
		if e.State == Active && e.Role == Coordinator {
			return true
		}
	}
	return false
}

func (a Actor) CanSetStudentLevel(seasonID string) bool {
	if !a.authenticated() {
		return false
	}
	if a.IsSeasonAdmin(seasonID) {
		return true
	}
	e, ok := a.Enrollment(seasonID)
	return ok && e.State == Active && e.Role == Mentor
}

func (a Actor) CanReopenSeason(now time.Time) bool {
	return a.authenticated() && a.IsDirectorOrSystemAdmin() && a.HasRecentMFA(now)
}

func (a Actor) CanPromoteOrRemoveStudent(seasonID string, assignedMentee, targetActive bool) bool {
	if !targetActive || !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	e, ok := a.Enrollment(seasonID)
	if !ok || e.State != Active {
		return false
	}
	return e.Role == Coordinator || (e.Role == Mentor && assignedMentee)
}

func (a Actor) CanReinstateMember(seasonID string, targetState EnrollmentState) bool {
	if (targetState != Kicked && targetState != Withdrawn) || !a.authenticated() {
		return false
	}
	return a.IsSeasonAdmin(seasonID)
}

// CanViewAnnouncements permits active members, student alumni, completed staff,
// directors, and system admins to browse the announcements inbox.
func (a Actor) CanViewAnnouncements() bool {
	return a.authenticated() && (a.IsDirectorOrSystemAdmin() || a.CanAccessMemberDirectory() || a.CanAccessProgram())
}

// ActiveCoordinatorSeasonIDs returns the season IDs where the actor currently
// holds an active coordinator enrollment.
func (a Actor) ActiveCoordinatorSeasonIDs() []string {
	var ids []string
	for _, e := range a.Enrollments {
		if e.Role == Coordinator && e.State == Active {
			ids = append(ids, e.SeasonID)
		}
	}
	return ids
}

// CanCreateAnnouncements reports whether the actor may publish announcements:
// directors, system admins, and active coordinators.
func (a Actor) CanCreateAnnouncements() bool {
	return a.authenticated() && (a.IsDirectorOrSystemAdmin() || len(a.ActiveCoordinatorSeasonIDs()) > 0)
}

// CanManageAnnouncementScope reports whether the actor may create, edit, pin,
// or delete an announcement with the supplied target scope. Directors and
// system admins can manage any scope; active coordinators can manage
// announcements targeted strictly at seasons they actively coordinate.
func (a Actor) CanManageAnnouncementScope(seasonOnly bool, seasonIDs []string) bool {
	if !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	if !seasonOnly || len(seasonIDs) == 0 {
		return false
	}
	for _, sid := range seasonIDs {
		e, ok := a.Enrollment(sid)
		if !ok || e.Role != Coordinator || e.State != Active {
			return false
		}
	}
	return true
}

// CanViewAnnouncementReport reports whether the actor may view read and
// acknowledgement counts and recipient lists for an announcement. Completed
// coordinators retain read-only visibility for seasons they coordinated.
func (a Actor) CanViewAnnouncementReport(seasonOnly bool, seasonIDs []string) bool {
	if !a.authenticated() {
		return false
	}
	if a.IsDirectorOrSystemAdmin() {
		return true
	}
	if !seasonOnly || len(seasonIDs) == 0 {
		return false
	}
	for _, sid := range seasonIDs {
		e, ok := a.Enrollment(sid)
		if !ok || e.Role != Coordinator || (e.State != Active && e.State != Completed) {
			return false
		}
	}
	return true
}
