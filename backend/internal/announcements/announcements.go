// Package announcements defines announcement domain types, validation, and
// server-side acknowledgement verification.
package announcements

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

type AckMode string

const (
	AckNone     AckMode = "none"
	AckButton   AckMode = "button"
	AckKeyword  AckMode = "keyword"
	AckReaction AckMode = "reaction"
	AckQuiz     AckMode = "quiz"
)

type TargetKind string

const (
	TargetAll            TargetKind = "all"
	TargetSeasonMembers  TargetKind = "season_members"
	TargetSeasonStudents TargetKind = "season_students"
	TargetSeasonMentors  TargetKind = "season_mentors"
	TargetCurrentMentors TargetKind = "current_mentors"
	TargetGraduates      TargetKind = "graduates"
)

// ValidReactions lists the curated icon keys available for reaction checks.
var ValidReactions = []string{"star", "flame", "bolt", "target", "rocket", "trophy"}

const (
	MaxTitleLength     = 200
	MaxBodyLength      = 50000
	MaxKeywordLength   = 80
	MaxEmailNoteLength = 500
	MaxQuizQuestions   = 5
	MinQuizOptions     = 2
	MaxQuizOptions     = 4
	MaxPromptLength    = 300
	MaxOptionLength    = 200
)

type TargetInput struct {
	Kind     TargetKind `json:"kind"`
	SeasonID *string    `json:"seasonId,omitempty"`
}

func (t TargetInput) IsSeasonScoped() bool {
	return t.Kind == TargetSeasonMembers || t.Kind == TargetSeasonStudents || t.Kind == TargetSeasonMentors
}

type Target struct {
	Kind           TargetKind `json:"kind"`
	SeasonID       *string    `json:"seasonId"`
	SeasonName     *string    `json:"seasonName"`
	SeasonSlug     *string    `json:"seasonSlug"`
	SeasonStartsAt *time.Time `json:"seasonStartsAt"`
}

func (t Target) IsSeasonScoped() bool {
	return t.Kind == TargetSeasonMembers || t.Kind == TargetSeasonStudents || t.Kind == TargetSeasonMentors
}

type QuizQuestion struct {
	Prompt       string   `json:"prompt"`
	Options      []string `json:"options"`
	CorrectIndex int      `json:"correctIndex"`
}

type QuizQuestionPublic struct {
	Prompt  string   `json:"prompt"`
	Options []string `json:"options"`
}

type AckConfig struct {
	Keyword   string         `json:"keyword,omitempty"`
	Reaction  string         `json:"reaction,omitempty"`
	Questions []QuizQuestion `json:"questions,omitempty"`
}

type AckChallenge struct {
	ReactionOptions []string             `json:"reactionOptions,omitempty"`
	Questions       []QuizQuestionPublic `json:"questions,omitempty"`
}

type Author struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Slug      string  `json:"slug"`
	AvatarURL *string `json:"avatarUrl"`
}

type Stats struct {
	RecipientCount    int64 `json:"recipientCount"`
	ReadCount         int64 `json:"readCount"`
	AcknowledgedCount int64 `json:"acknowledgedCount"`
}

type Announcement struct {
	ID             string        `json:"id"`
	Title          string        `json:"title"`
	BodyHTML       string        `json:"bodyHtml"`
	Author         Author        `json:"author"`
	Pinned         bool          `json:"pinned"`
	AckMode        AckMode       `json:"ackMode"`
	AckVersion     int           `json:"ackVersion"`
	AckChallenge   *AckChallenge `json:"ackChallenge,omitempty"`
	AckConfig      *AckConfig    `json:"ackConfig,omitempty"`
	Targets        []Target      `json:"targets"`
	Targeted       bool          `json:"targeted"`
	ReadAt         *time.Time    `json:"readAt"`
	AcknowledgedAt *time.Time    `json:"acknowledgedAt"`
	NeedsAction    bool          `json:"needsAction"`
	CanManage      bool          `json:"canManage"`
	CanViewReport  bool          `json:"canViewReport"`
	Stats          *Stats        `json:"stats,omitempty"`
	CreatedAt      time.Time     `json:"createdAt"`
	UpdatedAt      time.Time     `json:"updatedAt"`
	EditedAt       *time.Time    `json:"editedAt"`
	EmailsQueued   *int          `json:"emailsQueued,omitempty"`
}

type Recipient struct {
	UserID         string     `json:"userId"`
	Name           string     `json:"name"`
	Slug           string     `json:"slug"`
	AvatarURL      *string    `json:"avatarUrl"`
	Status         string     `json:"status"`
	ReadAt         *time.Time `json:"readAt"`
	AcknowledgedAt *time.Time `json:"acknowledgedAt"`
	FailedAttempts int        `json:"failedAttempts"`
}

type EmailRecipient struct {
	UserID string
	Name   string
	Email  string
}

type MutationInput struct {
	Title                string        `json:"title"`
	BodyHTML             string        `json:"bodyHtml"`
	Pinned               bool          `json:"pinned"`
	Targets              []TargetInput `json:"targets"`
	AckMode              AckMode       `json:"ackMode"`
	AckConfig            AckConfig     `json:"ackConfig"`
	RequireReacknowledge bool          `json:"requireReacknowledge,omitempty"`
	SendEmail            bool          `json:"sendEmail,omitempty"`
	EmailNote            string        `json:"emailNote,omitempty"`
}

type AckSubmission struct {
	Keyword  string `json:"keyword,omitempty"`
	Reaction string `json:"reaction,omitempty"`
	Answers  []int  `json:"answers,omitempty"`
}

type AckResult struct {
	Acknowledged   bool       `json:"acknowledged"`
	AcknowledgedAt *time.Time `json:"acknowledgedAt"`
	CorrectCount   int        `json:"correctCount,omitempty"`
	TotalCount     int        `json:"totalCount,omitempty"`
	Message        string     `json:"message,omitempty"`
}

type Summary struct {
	UnreadCount int64 `json:"unreadCount"`
}

// PublicChallenge derives the non-secret challenge fields shown to readers.
func PublicChallenge(mode AckMode, cfg AckConfig) *AckChallenge {
	switch mode {
	case AckReaction:
		options := make([]string, len(ValidReactions))
		copy(options, ValidReactions)
		return &AckChallenge{ReactionOptions: options}
	case AckQuiz:
		questions := make([]QuizQuestionPublic, 0, len(cfg.Questions))
		for _, q := range cfg.Questions {
			opts := make([]string, len(q.Options))
			copy(opts, q.Options)
			questions = append(questions, QuizQuestionPublic{
				Prompt:  q.Prompt,
				Options: opts,
			})
		}
		return &AckChallenge{Questions: questions}
	default:
		return nil
	}
}

// NeedsActionFor returns whether an announcement should light up the unread
// badge and action indicator for a viewer.
func NeedsActionFor(targeted bool, mode AckMode, readAt, acknowledgedAt *time.Time) bool {
	if !targeted {
		return false
	}
	if mode == AckNone {
		return readAt == nil
	}
	return acknowledgedAt == nil
}

// NormalizeAndValidate validates and cleans a create/update payload.
func (in *MutationInput) NormalizeAndValidate(sanitizeHTML func(string) string) error {
	in.Title = strings.TrimSpace(in.Title)
	if in.Title == "" || utf8.RuneCountInString(in.Title) > MaxTitleLength {
		return fmt.Errorf("enter a title up to %d characters", MaxTitleLength)
	}
	if sanitizeHTML != nil {
		in.BodyHTML = sanitizeHTML(in.BodyHTML)
	}
	in.BodyHTML = strings.TrimSpace(in.BodyHTML)
	if isBlankHTML(in.BodyHTML) {
		return errors.New("enter announcement content")
	}
	if utf8.RuneCountInString(in.BodyHTML) > MaxBodyLength {
		return fmt.Errorf("announcement content must be %d characters or fewer", MaxBodyLength)
	}
	in.EmailNote = strings.TrimSpace(in.EmailNote)
	if utf8.RuneCountInString(in.EmailNote) > MaxEmailNoteLength {
		return fmt.Errorf("email note must be %d characters or fewer", MaxEmailNoteLength)
	}
	if !in.SendEmail {
		in.EmailNote = ""
	}
	if err := validateTargets(&in.Targets); err != nil {
		return err
	}
	if err := validateAck(in.AckMode, &in.AckConfig); err != nil {
		return err
	}
	return nil
}

func validateTargets(targets *[]TargetInput) error {
	if len(*targets) == 0 {
		return errors.New("choose at least one target audience")
	}
	seen := make(map[string]bool, len(*targets))
	normalized := make([]TargetInput, 0, len(*targets))
	hasAll := false
	for _, raw := range *targets {
		var seasonID *string
		if raw.SeasonID != nil {
			trimmed := strings.TrimSpace(*raw.SeasonID)
			if trimmed != "" {
				seasonID = &trimmed
			}
		}
		t := TargetInput{Kind: raw.Kind, SeasonID: seasonID}
		switch t.Kind {
		case TargetAll:
			if t.SeasonID != nil {
				return errors.New("all-member targeting cannot specify a season")
			}
			hasAll = true
		case TargetCurrentMentors, TargetGraduates:
			if t.SeasonID != nil {
				return errors.New("this audience cannot specify a season")
			}
		case TargetSeasonMembers, TargetSeasonStudents, TargetSeasonMentors:
			if t.SeasonID == nil {
				return errors.New("choose a season for season-scoped audiences")
			}
		default:
			return errors.New("choose a valid target audience")
		}
		key := string(t.Kind)
		if t.SeasonID != nil {
			key += ":" + *t.SeasonID
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		normalized = append(normalized, t)
	}
	if hasAll {
		*targets = []TargetInput{{Kind: TargetAll}}
		return nil
	}
	*targets = normalized
	return nil
}

func validateAck(mode AckMode, cfg *AckConfig) error {
	switch mode {
	case AckNone, AckButton:
		*cfg = AckConfig{}
		return nil
	case AckKeyword:
		kw := strings.TrimSpace(cfg.Keyword)
		if kw == "" || utf8.RuneCountInString(kw) > MaxKeywordLength {
			return fmt.Errorf("enter a keyword up to %d characters", MaxKeywordLength)
		}
		*cfg = AckConfig{Keyword: kw}
		return nil
	case AckReaction:
		reaction := strings.TrimSpace(strings.ToLower(cfg.Reaction))
		if !slices.Contains(ValidReactions, reaction) {
			return errors.New("choose a valid target reaction icon")
		}
		*cfg = AckConfig{Reaction: reaction}
		return nil
	case AckQuiz:
		if len(cfg.Questions) < 1 || len(cfg.Questions) > MaxQuizQuestions {
			return fmt.Errorf("add between 1 and %d quiz questions", MaxQuizQuestions)
		}
		cleaned := make([]QuizQuestion, 0, len(cfg.Questions))
		for i, q := range cfg.Questions {
			prompt := strings.TrimSpace(q.Prompt)
			if prompt == "" || utf8.RuneCountInString(prompt) > MaxPromptLength {
				return fmt.Errorf("question %d must be between 1 and %d characters", i+1, MaxPromptLength)
			}
			if len(q.Options) < MinQuizOptions || len(q.Options) > MaxQuizOptions {
				return fmt.Errorf("question %d must have between %d and %d options", i+1, MinQuizOptions, MaxQuizOptions)
			}
			opts := make([]string, 0, len(q.Options))
			for j, opt := range q.Options {
				trimmed := strings.TrimSpace(opt)
				if trimmed == "" || utf8.RuneCountInString(trimmed) > MaxOptionLength {
					return fmt.Errorf("question %d option %d must be between 1 and %d characters", i+1, j+1, MaxOptionLength)
				}
				opts = append(opts, trimmed)
			}
			if q.CorrectIndex < 0 || q.CorrectIndex >= len(opts) {
				return fmt.Errorf("choose the correct option for question %d", i+1)
			}
			cleaned = append(cleaned, QuizQuestion{
				Prompt:       prompt,
				Options:      opts,
				CorrectIndex: q.CorrectIndex,
			})
		}
		*cfg = AckConfig{Questions: cleaned}
		return nil
	default:
		return errors.New("choose a valid acknowledgement mode")
	}
}

// VerifyAcknowledgement checks a recipient's acknowledgement attempt without
// leaking expected answers.
func VerifyAcknowledgement(mode AckMode, cfg AckConfig, sub AckSubmission) (AckResult, error) {
	switch mode {
	case AckNone:
		return AckResult{}, errors.New("this announcement does not require acknowledgement")
	case AckButton:
		return AckResult{Acknowledged: true}, nil
	case AckKeyword:
		candidate := strings.TrimSpace(sub.Keyword)
		if candidate == "" {
			return AckResult{}, errors.New("enter the keyword from the announcement")
		}
		if strings.EqualFold(candidate, strings.TrimSpace(cfg.Keyword)) {
			return AckResult{Acknowledged: true}, nil
		}
		return AckResult{
			Acknowledged: false,
			Message:      "That keyword does not match. Check the announcement and try again.",
		}, nil
	case AckReaction:
		candidate := strings.TrimSpace(strings.ToLower(sub.Reaction))
		if !slices.Contains(ValidReactions, candidate) {
			return AckResult{}, errors.New("choose a reaction icon")
		}
		if candidate == cfg.Reaction {
			return AckResult{Acknowledged: true}, nil
		}
		return AckResult{
			Acknowledged: false,
			Message:      "Not that icon. Re-read the announcement to find the right reaction.",
		}, nil
	case AckQuiz:
		total := len(cfg.Questions)
		if total == 0 {
			return AckResult{}, errors.New("this quiz has no configured questions")
		}
		if len(sub.Answers) != total {
			return AckResult{}, errors.New("answer every question before submitting")
		}
		correct := 0
		for i, q := range cfg.Questions {
			ans := sub.Answers[i]
			if ans < 0 || ans >= len(q.Options) {
				return AckResult{}, fmt.Errorf("choose a valid option for question %d", i+1)
			}
			if ans == q.CorrectIndex {
				correct++
			}
		}
		if correct == total {
			return AckResult{
				Acknowledged: true,
				CorrectCount: correct,
				TotalCount:   total,
			}, nil
		}
		return AckResult{
			Acknowledged: false,
			CorrectCount: correct,
			TotalCount:   total,
			Message:      fmt.Sprintf("%d of %d correct. Re-read the announcement and try again.", correct, total),
		}, nil
	default:
		return AckResult{}, errors.New("unsupported acknowledgement mode")
	}
}

// TargetScope summarizes whether a target list is restricted to specific seasons.
func TargetScope(targets []TargetInput) (seasonOnly bool, seasonIDs []string) {
	if len(targets) == 0 {
		return false, nil
	}
	seen := map[string]bool{}
	for _, t := range targets {
		if !t.IsSeasonScoped() || t.SeasonID == nil {
			return false, nil
		}
		if !seen[*t.SeasonID] {
			seen[*t.SeasonID] = true
			seasonIDs = append(seasonIDs, *t.SeasonID)
		}
	}
	return true, seasonIDs
}

// TargetRecordScope summarizes the season scope of persisted targets.
func TargetRecordScope(targets []Target) (seasonOnly bool, seasonIDs []string) {
	if len(targets) == 0 {
		return false, nil
	}
	seen := map[string]bool{}
	for _, t := range targets {
		if !t.IsSeasonScoped() || t.SeasonID == nil {
			return false, nil
		}
		if !seen[*t.SeasonID] {
			seen[*t.SeasonID] = true
			seasonIDs = append(seasonIDs, *t.SeasonID)
		}
	}
	return true, seasonIDs
}

func isBlankHTML(html string) bool {
	var b strings.Builder
	inTag := false
	for _, r := range html {
		switch r {
		case '<':
			inTag = true
		case '>':
			inTag = false
			b.WriteByte(' ')
		default:
			if !inTag {
				b.WriteRune(r)
			}
		}
	}
	text := strings.ReplaceAll(b.String(), "&nbsp;", " ")
	return strings.TrimSpace(text) == ""
}
