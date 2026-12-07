package practice

import "time"

// Outcome is the result of a problem attempt.
type Outcome string

// Stored outcomes. The database keeps all four, but the API only speaks
// Solved and Unsolved (see PublicOutcome).
const (
	Independent Outcome = "independently_solved"
	WithHints   Outcome = "solved_with_hints"
	NotSolved   Outcome = "not_solved"
	Unknown     Outcome = "unknown"
)

// Outcomes as the API reads and writes them.
const (
	Solved   = "solved"
	Unsolved = "unsolved"
)

// SolvedOutcomes are the stored outcomes that count as solving a problem:
// independently solved, and older attempts whose outcome was never recorded.
// Solving with hints counts as unsolved.
func SolvedOutcomes() []Outcome { return []Outcome{Independent, Unknown} }

// UnsolvedOutcomes are the stored outcomes that read as Unsolved.
func UnsolvedOutcomes() []Outcome { return []Outcome{WithHints, NotSolved} }

// PublicOutcome maps a stored outcome to the API's Solved or Unsolved.
func PublicOutcome(stored string) string {
	for _, outcome := range SolvedOutcomes() {
		if stored == string(outcome) {
			return Solved
		}
	}
	return Unsolved
}

// StoredOutcome maps the API's Solved or Unsolved to the outcome saved for a
// new or edited attempt.
func StoredOutcome(public string) (Outcome, bool) {
	switch public {
	case Solved:
		return Independent, true
	case Unsolved:
		return NotSolved, true
	}
	return "", false
}

// OutcomeNames lists outcomes as strings, for SQL parameters.
func OutcomeNames(outcomes []Outcome) []string {
	names := make([]string, len(outcomes))
	for i, outcome := range outcomes {
		names[i] = string(outcome)
	}
	return names
}

// PracticeSettings describes the program's practice time goals, which
// apply to every member.
type PracticeSettings struct {
	GoalsEnabled  bool `json:"goalsEnabled"`
	EasyMinutes   int  `json:"easyMinutes"`
	MediumMinutes int  `json:"mediumMinutes"`
	HardMinutes   int  `json:"hardMinutes"`
	// WeeklyHours is the hours a week the program expects of each student.
	WeeklyHours int `json:"weeklyHours"`
	// WeeklyEasy, WeeklyMedium and WeeklyHard are the LeetCode problems of
	// each difficulty a student is expected to solve in a week, and
	// WeeklyMocks the mock interviews they are expected to do. Zero means no
	// target. The database defaults (migration 00036) match these.
	WeeklyEasy   int `json:"weeklyEasy"`
	WeeklyMedium int `json:"weeklyMedium"`
	WeeklyHard   int `json:"weeklyHard"`
	WeeklyMocks  int `json:"weeklyMocks"`
}

// DefaultSettings are the program's goals until someone changes them.
func DefaultSettings() PracticeSettings {
	return PracticeSettings{GoalsEnabled: true, EasyMinutes: 10, MediumMinutes: 25, HardMinutes: 40, WeeklyHours: 30,
		WeeklyEasy: 3, WeeklyMedium: 5, WeeklyHard: 2, WeeklyMocks: 4}
}

// MaxGoalMinutes is the longest practice time goal that can be set.
const MaxGoalMinutes = 180

// Valid reports whether every goal is a whole number of minutes from 1 to
// MaxGoalMinutes.
func (s PracticeSettings) Valid() bool {
	for _, minutes := range []int{s.EasyMinutes, s.MediumMinutes, s.HardMinutes} {
		if minutes < 1 || minutes > MaxGoalMinutes {
			return false
		}
	}
	return true
}

// MaxWeeklyHours is the most hours a week that can be required: every hour
// of the week.
const MaxWeeklyHours = 168

// ValidWeeklyHours reports whether the weekly hours are a whole number from 1
// to MaxWeeklyHours.
func (s PracticeSettings) ValidWeeklyHours() bool {
	return s.WeeklyHours >= 1 && s.WeeklyHours <= MaxWeeklyHours
}

// MaxWeeklyCount is the most LeetCode problems of one difficulty, or mock
// interviews, that can be expected in a week.
const MaxWeeklyCount = 50

// ValidWeeklyCounts reports whether every weekly LeetCode and mock
// interview target is a whole number from 0 to MaxWeeklyCount.
func (s PracticeSettings) ValidWeeklyCounts() bool {
	for _, count := range []int{s.WeeklyEasy, s.WeeklyMedium, s.WeeklyHard, s.WeeklyMocks} {
		if count < 0 || count > MaxWeeklyCount {
			return false
		}
	}
	return true
}

// ProblemRecord is the persisted and HTTP-facing problem representation.
type ProblemRecord struct {
	ID         string   `json:"id"`
	Number     int      `json:"number"`
	Title      string   `json:"title"`
	Slug       string   `json:"slug"`
	Link       string   `json:"link"`
	Difficulty string   `json:"difficulty"`
	Categories []string `json:"categories"`
	Premium    bool     `json:"premium"`
}

// AttemptRecord is the persisted and HTTP-facing attempt representation.
type AttemptRecord struct {
	ID        string `json:"id"`
	UserID    string `json:"-"`
	ProblemID string `json:"problemId"`
	// Problem is attached for responses; it is not persisted with the attempt.
	Problem *ProblemRecord `json:"problem,omitempty"`
	// Outcome is Solved or Unsolved, mapped from the stored outcome on read.
	Outcome string `json:"outcome"`
	Minutes int    `json:"minutes"`
	// Reviewed is set by the attempt's owner once they have reviewed it.
	Reviewed    bool       `json:"reviewed"`
	Notes       string     `json:"notes"`
	AttemptedAt time.Time  `json:"attemptedAt"`
	SeasonID    *string    `json:"seasonId,omitempty"`
	WeekID      *string    `json:"weekId,omitempty"`
	DeletedAt   *time.Time `json:"-"`
}

// StudentRequirements are one student's own goals, weekly hours and weekly
// LeetCode and mock interview targets. A nil value follows the program's
// default.
type StudentRequirements struct {
	EasyMinutes   *int `json:"easyMinutes"`
	MediumMinutes *int `json:"mediumMinutes"`
	HardMinutes   *int `json:"hardMinutes"`
	WeeklyHours   *int `json:"weeklyHours"`
	WeeklyEasy    *int `json:"weeklyEasy"`
	WeeklyMedium  *int `json:"weeklyMedium"`
	WeeklyHard    *int `json:"weeklyHard"`
	WeeklyMocks   *int `json:"weeklyMocks"`
}

// Valid reports whether every value set is in range.
func (r StudentRequirements) Valid() bool {
	for _, minutes := range []*int{r.EasyMinutes, r.MediumMinutes, r.HardMinutes} {
		if minutes != nil && (*minutes < 1 || *minutes > MaxGoalMinutes) {
			return false
		}
	}
	for _, count := range []*int{r.WeeklyEasy, r.WeeklyMedium, r.WeeklyHard, r.WeeklyMocks} {
		if count != nil && (*count < 0 || *count > MaxWeeklyCount) {
			return false
		}
	}
	return r.WeeklyHours == nil || (*r.WeeklyHours >= 1 && *r.WeeklyHours <= MaxWeeklyHours)
}

// Apply returns the settings with the student's own values in place of the
// program's.
func (r StudentRequirements) Apply(settings PracticeSettings) PracticeSettings {
	if r.EasyMinutes != nil {
		settings.EasyMinutes = *r.EasyMinutes
	}
	if r.MediumMinutes != nil {
		settings.MediumMinutes = *r.MediumMinutes
	}
	if r.HardMinutes != nil {
		settings.HardMinutes = *r.HardMinutes
	}
	if r.WeeklyHours != nil {
		settings.WeeklyHours = *r.WeeklyHours
	}
	if r.WeeklyEasy != nil {
		settings.WeeklyEasy = *r.WeeklyEasy
	}
	if r.WeeklyMedium != nil {
		settings.WeeklyMedium = *r.WeeklyMedium
	}
	if r.WeeklyHard != nil {
		settings.WeeklyHard = *r.WeeklyHard
	}
	if r.WeeklyMocks != nil {
		settings.WeeklyMocks = *r.WeeklyMocks
	}
	return settings
}
