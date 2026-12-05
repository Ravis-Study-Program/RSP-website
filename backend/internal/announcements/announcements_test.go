package announcements_test

import (
	"strings"
	"testing"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/announcements"
)

func strPtr(s string) *string { return &s }

func TestNormalizeAndValidate(t *testing.T) {
	seasonID := "00000000-0000-7000-8000-000000000103"

	t.Run("normalizes all target and strips redundant targets", func(t *testing.T) {
		in := announcements.MutationInput{
			Title:    "  Kickoff Notice  ",
			BodyHTML: "<p>Welcome everyone</p>",
			Targets: []announcements.TargetInput{
				{Kind: announcements.TargetGraduates},
				{Kind: announcements.TargetAll},
			},
			AckMode:   announcements.AckButton,
			SendEmail: false,
			EmailNote: "ignored when sendEmail is false",
		}
		if err := in.NormalizeAndValidate(nil); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if in.Title != "Kickoff Notice" {
			t.Fatalf("title = %q, want trimmed", in.Title)
		}
		if len(in.Targets) != 1 || in.Targets[0].Kind != announcements.TargetAll {
			t.Fatalf("targets = %+v, want single all target", in.Targets)
		}
		if in.EmailNote != "" {
			t.Fatalf("emailNote = %q, want cleared when sendEmail is false", in.EmailNote)
		}
	})

	t.Run("rejects blank HTML body", func(t *testing.T) {
		in := announcements.MutationInput{
			Title:    "Empty",
			BodyHTML: "<p>&nbsp;  </p>",
			Targets:  []announcements.TargetInput{{Kind: announcements.TargetAll}},
			AckMode:  announcements.AckNone,
		}
		if err := in.NormalizeAndValidate(nil); err == nil {
			t.Fatal("expected error for blank HTML body")
		}
	})

	t.Run("requires season for season-scoped target", func(t *testing.T) {
		in := announcements.MutationInput{
			Title:    "Students",
			BodyHTML: "<p>Hello</p>",
			Targets:  []announcements.TargetInput{{Kind: announcements.TargetSeasonStudents}},
			AckMode:  announcements.AckNone,
		}
		if err := in.NormalizeAndValidate(nil); err == nil {
			t.Fatal("expected error for missing seasonId")
		}
	})

	t.Run("forbids season on global targets", func(t *testing.T) {
		in := announcements.MutationInput{
			Title:    "Graduates",
			BodyHTML: "<p>Hello</p>",
			Targets:  []announcements.TargetInput{{Kind: announcements.TargetGraduates, SeasonID: strPtr(seasonID)}},
			AckMode:  announcements.AckNone,
		}
		if err := in.NormalizeAndValidate(nil); err == nil {
			t.Fatal("expected error for seasonId on graduates target")
		}
	})

	t.Run("validates quiz bounds and cleans options", func(t *testing.T) {
		in := announcements.MutationInput{
			Title:    "Quiz Post",
			BodyHTML: "<p>Details</p>",
			Targets:  []announcements.TargetInput{{Kind: announcements.TargetSeasonStudents, SeasonID: strPtr(seasonID)}},
			AckMode:  announcements.AckQuiz,
			AckConfig: announcements.AckConfig{
				Questions: []announcements.QuizQuestion{
					{Prompt: " Q1? ", Options: []string{" A ", " B ", " C ", " D "}, CorrectIndex: 2},
				},
			},
		}
		if err := in.NormalizeAndValidate(nil); err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if in.AckConfig.Questions[0].Prompt != "Q1?" || in.AckConfig.Questions[0].Options[2] != "C" {
			t.Fatalf("quiz not normalized: %+v", in.AckConfig.Questions[0])
		}

		bad := in
		bad.AckConfig.Questions = []announcements.QuizQuestion{
			{Prompt: "Q1", Options: []string{"Only one"}, CorrectIndex: 0},
		}
		if err := bad.NormalizeAndValidate(nil); err == nil {
			t.Fatal("expected error for <2 options")
		}

		badIdx := in
		badIdx.AckConfig.Questions = []announcements.QuizQuestion{
			{Prompt: "Q1", Options: []string{"A", "B"}, CorrectIndex: 3},
		}
		if err := badIdx.NormalizeAndValidate(nil); err == nil {
			t.Fatal("expected error for out-of-range correctIndex")
		}
	})
}

func TestVerifyAcknowledgement(t *testing.T) {
	t.Run("none rejects acknowledgement", func(t *testing.T) {
		if _, err := announcements.VerifyAcknowledgement(announcements.AckNone, announcements.AckConfig{}, announcements.AckSubmission{}); err == nil {
			t.Fatal("expected error for none ack mode")
		}
	})

	t.Run("button always passes", func(t *testing.T) {
		res, err := announcements.VerifyAcknowledgement(announcements.AckButton, announcements.AckConfig{}, announcements.AckSubmission{})
		if err != nil || !res.Acknowledged {
			t.Fatalf("got (%+v, %v), want acknowledged", res, err)
		}
	})

	t.Run("keyword is case-insensitive and never leaks secret", func(t *testing.T) {
		cfg := announcements.AckConfig{Keyword: "MergeSort"}
		fail, err := announcements.VerifyAcknowledgement(announcements.AckKeyword, cfg, announcements.AckSubmission{Keyword: "quicksort"})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if fail.Acknowledged {
			t.Fatal("expected mismatch to fail")
		}
		if strings.Contains(strings.ToLower(fail.Message), "mergesort") {
			t.Fatalf("failure message leaked keyword: %q", fail.Message)
		}

		pass, err := announcements.VerifyAcknowledgement(announcements.AckKeyword, cfg, announcements.AckSubmission{Keyword: "  mergesort  "})
		if err != nil || !pass.Acknowledged {
			t.Fatalf("expected trimmed case-insensitive match to pass: (%+v, %v)", pass, err)
		}
	})

	t.Run("reaction checks exact icon", func(t *testing.T) {
		cfg := announcements.AckConfig{Reaction: "rocket"}
		fail, err := announcements.VerifyAcknowledgement(announcements.AckReaction, cfg, announcements.AckSubmission{Reaction: "star"})
		if err != nil || fail.Acknowledged {
			t.Fatalf("expected wrong reaction to fail: (%+v, %v)", fail, err)
		}
		pass, err := announcements.VerifyAcknowledgement(announcements.AckReaction, cfg, announcements.AckSubmission{Reaction: "rocket"})
		if err != nil || !pass.Acknowledged {
			t.Fatalf("expected matching reaction to pass: (%+v, %v)", pass, err)
		}
		if _, err := announcements.VerifyAcknowledgement(announcements.AckReaction, cfg, announcements.AckSubmission{Reaction: "invalid"}); err == nil {
			t.Fatal("expected error for invalid reaction key")
		}
	})

	t.Run("quiz requires all answers correct", func(t *testing.T) {
		cfg := announcements.AckConfig{
			Questions: []announcements.QuizQuestion{
				{Prompt: "Q1", Options: []string{"A", "B", "C", "D"}, CorrectIndex: 1},
				{Prompt: "Q2", Options: []string{"A", "B", "C", "D"}, CorrectIndex: 0},
				{Prompt: "Q3", Options: []string{"A", "B", "C", "D"}, CorrectIndex: 3},
			},
		}
		fail, err := announcements.VerifyAcknowledgement(announcements.AckQuiz, cfg, announcements.AckSubmission{Answers: []int{1, 2, 3}})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if fail.Acknowledged || fail.CorrectCount != 2 || fail.TotalCount != 3 {
			t.Fatalf("got %+v, want 2/3 failed", fail)
		}

		pass, err := announcements.VerifyAcknowledgement(announcements.AckQuiz, cfg, announcements.AckSubmission{Answers: []int{1, 0, 3}})
		if err != nil || !pass.Acknowledged || pass.CorrectCount != 3 || pass.TotalCount != 3 {
			t.Fatalf("got (%+v, %v), want 3/3 passed", pass, err)
		}

		if _, err := announcements.VerifyAcknowledgement(announcements.AckQuiz, cfg, announcements.AckSubmission{Answers: []int{1, 0}}); err == nil {
			t.Fatal("expected error for incomplete answer slice")
		}
	})
}

func TestPublicChallengeAndNeedsAction(t *testing.T) {
	ch := announcements.PublicChallenge(announcements.AckQuiz, announcements.AckConfig{
		Questions: []announcements.QuizQuestion{
			{Prompt: "Q1", Options: []string{"A", "B"}, CorrectIndex: 1},
		},
	})
	if ch == nil || len(ch.Questions) != 1 || ch.Questions[0].Prompt != "Q1" {
		t.Fatalf("unexpected public challenge: %+v", ch)
	}
	if announcements.PublicChallenge(announcements.AckKeyword, announcements.AckConfig{Keyword: "secret"}) != nil {
		t.Fatal("keyword mode should not expose ackChallenge")
	}

	now := time.Now()
	if announcements.NeedsActionFor(false, announcements.AckQuiz, nil, nil) {
		t.Fatal("untargeted viewer should never need action")
	}
	if !announcements.NeedsActionFor(true, announcements.AckNone, nil, nil) {
		t.Fatal("unread targeted FYI announcement should need action")
	}
	if announcements.NeedsActionFor(true, announcements.AckNone, &now, nil) {
		t.Fatal("read targeted FYI announcement should not need action")
	}
	if !announcements.NeedsActionFor(true, announcements.AckQuiz, &now, nil) {
		t.Fatal("read but unacknowledged quiz should still need action")
	}
	if announcements.NeedsActionFor(true, announcements.AckQuiz, &now, &now) {
		t.Fatal("acknowledged quiz should not need action")
	}
}
