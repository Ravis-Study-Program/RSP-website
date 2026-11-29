package api

import (
	"context"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/accounts"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
)

type currentUserSeasonRole struct {
	SeasonID   string `json:"seasonId"`
	SeasonSlug string `json:"seasonSlug"`
	Role       string `json:"role"`
	State      string `json:"state"`
}

type currentUserResponse struct {
	accounts.User
	EmailVerified   bool                    `json:"emailVerified"`
	MFAVerified     bool                    `json:"mfaVerified"`
	SeasonRoles     []currentUserSeasonRole `json:"seasonRoles"`
	Alumni          bool                    `json:"alumni"`
	PracticeEnabled bool                    `json:"practiceEnabled"`
}

func (a *API) loadCurrentUserSeasonRoles(ctx context.Context, enrollments []authz.Enrollment) ([]currentUserSeasonRole, error) {
	roles := make([]currentUserSeasonRole, 0, len(enrollments))
	for _, enrollment := range enrollments {
		season, err := a.db.GetSeason(ctx, enrollment.SeasonID)
		if err != nil {
			return nil, err
		}

		roles = append(roles, currentUserSeasonRole{
			SeasonID:   enrollment.SeasonID,
			SeasonSlug: season.Slug,
			Role:       string(enrollment.Role),
			State:      string(enrollment.State),
		})
	}
	sort.Slice(roles, func(i, j int) bool { return roles[i].SeasonSlug < roles[j].SeasonSlug })
	return roles, nil
}

func buildCurrentUserResponse(actor authz.Actor, user accounts.User, roles []currentUserSeasonRole, now time.Time) currentUserResponse {
	return currentUserResponse{
		User:            user,
		EmailVerified:   actor.EmailVerified,
		MFAVerified:     actor.HasRecentMFA(now),
		SeasonRoles:     roles,
		Alumni:          actor.IsStudentAlumnus(),
		PracticeEnabled: actor.CanUsePracticeFeatures(),
	}
}

func (a *API) getCurrentUser(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	user, err := a.db.GetUser(r.Context(), actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}

	roles, err := a.loadCurrentUserSeasonRoles(r.Context(), actor.Enrollments)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}

	response := buildCurrentUserResponse(actor, user, roles, time.Now())
	writeJSONResponse(w, http.StatusOK, response)
}

func (a *API) suggestCurrentUserSlug(w http.ResponseWriter, r *http.Request) {
	slug, err := a.db.SuggestUserSlug(r.Context(), actorFrom(r.Context()).UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}

	writeJSONResponse(w, http.StatusOK, map[string]string{"slug": slug})
}

// studentRenameRefusal answers a student who tries to change their own name
// or username.
const studentRenameRefusal = "Ask your mentor to change your name or username."

type updateCurrentUserRequest struct {
	Name     string  `json:"name"`
	Slug     *string `json:"slug"`
	Timezone string  `json:"timezone"`
}

func (a *API) updateCurrentUser(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	var request updateCurrentUserRequest
	if err := decodeJSON(r.Body, &request); err != nil {
		writeErrorResponse(w, http.StatusBadRequest, err.Error())
		return
	}
	if strings.TrimSpace(request.Name) == "" {
		writeErrorResponse(w, http.StatusBadRequest, "name is required")
		return
	}
	if _, err := time.LoadLocation(request.Timezone); err != nil {
		writeErrorResponse(w, http.StatusBadRequest, "timezone must be an IANA timezone")
		return
	}
	if !actor.CanRenameSelf() {
		current, err := a.db.GetUser(r.Context(), actor.UserID)
		if err != nil {
			a.writeStoreErrorResponse(w, err)
			return
		}
		renamed := strings.TrimSpace(current.Name) != strings.TrimSpace(request.Name)
		if request.Slug != nil && strings.ToLower(strings.TrimSpace(*request.Slug)) != current.Slug {
			renamed = true
		}
		if renamed {
			writeErrorResponse(w, http.StatusForbidden, studentRenameRefusal)
			return
		}
	}

	if request.Slug != nil {
		slug := strings.ToLower(strings.TrimSpace(*request.Slug))
		if len(slug) < 2 || len(slug) > 50 || !validSlug(slug) {
			writeErrorResponse(w, http.StatusBadRequest, "username must be 2-50 lowercase letters, numbers, or hyphens")
			return
		}
		request.Slug = &slug
	}

	updated, err := a.db.UpdateUserProfile(r.Context(), dal.UpdateUserProfileInput{
		UserID:    actor.UserID,
		Name:      strings.TrimSpace(request.Name),
		Slug:      request.Slug,
		Timezone:  request.Timezone,
		ActorID:   actor.UserID,
		ChangedAt: time.Now().UTC(),
	})
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}

	roles, err := a.loadCurrentUserSeasonRoles(r.Context(), actor.Enrollments)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}

	response := buildCurrentUserResponse(actor, updated, roles, time.Now())
	writeJSONResponse(w, http.StatusOK, response)
}

func validSlug(slug string) bool {
	if slug[0] == '-' || slug[len(slug)-1] == '-' {
		return false
	}
	for _, ch := range slug {
		if (ch < 'a' || ch > 'z') && (ch < '0' || ch > '9') && ch != '-' {
			return false
		}
	}
	return true
}
