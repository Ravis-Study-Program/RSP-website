package api

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/accounts"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
)

func beginnerActor() authz.Actor {
	return authz.Actor{
		UserID: "student", EmailVerified: true, AccountState: authz.AccountActive,
		Enrollments: []authz.Enrollment{{SeasonID: "season", Role: authz.Student, State: authz.Active, StudentLevel: "beginner"}},
	}
}

func TestBeginnersCannotCallPracticeOrMockEndpoints(t *testing.T) {
	for _, route := range []struct{ method, path string }{
		{"GET", "/me/problem-suggestion"},
		{"GET", "/leetcode-problems"},
		{"GET", "/leetcode-categories"},
		{"GET", "/problem-attempts"},
		{"POST", "/problem-attempts"},
		{"PATCH", "/problem-attempts/attempt"},
		{"PATCH", "/problem-attempts/attempt/review"},
		{"DELETE", "/problem-attempts/attempt"},
		{"GET", "/mock-interviews/participants"},
		{"GET", "/mock-interviews/summary"},
		{"GET", "/mock-interviews"},
		{"POST", "/mock-interviews"},
		{"PATCH", "/mock-interviews/mock"},
		{"DELETE", "/mock-interviews/mock"},
		{"POST", "/mock-interviews/mock/identity-correction"},
		{"PATCH", "/mock-interviews/mock/rounds/round/review"},
		{"PATCH", "/mock-interviews/mock/interviewee-notes"},
	} {
		t.Run(route.method+route.path, func(t *testing.T) {
			authenticator := AuthenticatorFunc(func(context.Context, string) (authz.Actor, error) {
				return beginnerActor(), nil
			})
			response := testRequest(t, testHandler(authenticator), route.method, "/api/v2"+route.path, "student", "")
			if response.Code != http.StatusForbidden || errorMessage(t, response) != "LeetCode and mock interviews are unavailable for beginners." {
				t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
			}
		})
	}
}

func TestCurrentUserPracticeCapabilityReflectsPromotion(t *testing.T) {
	actor := beginnerActor()
	if buildCurrentUserResponse(actor, accounts.User{}, nil, time.Now()).PracticeEnabled {
		t.Fatal("beginner has practice enabled")
	}
	actor.Enrollments[0].StudentLevel = "intermediate"
	if !buildCurrentUserResponse(actor, accounts.User{}, nil, time.Now()).PracticeEnabled {
		t.Fatal("promoted student still has practice disabled")
	}
}
