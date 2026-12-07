package practice

import "testing"

func TestOutcomesReadAsSolvedOrUnsolved(t *testing.T) {
	for stored, public := range map[string]string{
		"independently_solved": Solved,
		"unknown":              Solved,
		"solved_with_hints":    Unsolved,
		"not_solved":           Unsolved,
	} {
		if got := PublicOutcome(stored); got != public {
			t.Errorf("PublicOutcome(%q) = %q, want %q", stored, got, public)
		}
	}
	for public, stored := range map[string]Outcome{Solved: Independent, Unsolved: NotSolved} {
		if got, ok := StoredOutcome(public); !ok || got != stored {
			t.Errorf("StoredOutcome(%q) = %q, %v; want %q", public, got, ok, stored)
		}
	}
	if _, ok := StoredOutcome("independently_solved"); ok {
		t.Error("StoredOutcome accepted a stored outcome name")
	}
}

func TestWeeklyCountTargets(t *testing.T) {
	settings := DefaultSettings()
	if !settings.ValidWeeklyCounts() {
		t.Fatalf("defaults must be valid: %+v", settings)
	}
	settings.WeeklyMocks = 0
	if !settings.ValidWeeklyCounts() {
		t.Fatal("zero means no target and must be valid")
	}
	for _, invalid := range []int{-1, MaxWeeklyCount + 1} {
		settings.WeeklyHard = invalid
		if settings.ValidWeeklyCounts() {
			t.Fatalf("weekly hard %d must be invalid", invalid)
		}
	}

	zero, three := 0, 3
	own := StudentRequirements{WeeklyEasy: &zero, WeeklyMocks: &three}
	if !own.Valid() {
		t.Fatalf("own targets must be valid: %+v", own)
	}
	applied := own.Apply(DefaultSettings())
	if applied.WeeklyEasy != 0 || applied.WeeklyMedium != 5 || applied.WeeklyHard != 2 || applied.WeeklyMocks != 3 {
		t.Fatalf("applied=%+v", applied)
	}
	tooMany := MaxWeeklyCount + 1
	if (StudentRequirements{WeeklyMedium: &tooMany}).Valid() {
		t.Fatal("weekly medium over the maximum must be invalid")
	}
}
