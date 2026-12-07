package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authadmin"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/mockinterviews"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/id"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/observability"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/ratelimit"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/sanitize"
)

type requestIDKey struct{}

var safeRequestID = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)

const maxRequestBodyBytes int64 = 1 << 20

// Config contains the dependencies needed by the HTTP API.
type Config struct {
	RequestEmailChange func(context.Context, authadmin.EmailChangeInput) error
	SendInvitation     func(context.Context, authadmin.InvitationEmailInput) error
	SendRoleChange     func(context.Context, authadmin.RoleChangeEmailInput) error
	SendSeasonAdded    func(context.Context, authadmin.SeasonAddedEmailInput) error
	SendAnnouncement   func(context.Context, authadmin.AnnouncementEmailInput) error
	EraseAccount       func(context.Context, string) error
	DB                 *dal.Store
	Authenticator      Authenticator
	PublicOrigin       string
	CursorSecret       []byte
	Logger             *slog.Logger
	Ready              func() error
	QueueLeetCodeSync  func(context.Context, string, string) error
	SetAccountState    func(context.Context, authadmin.SetAccountStateInput) error
	GetMFAConfigured   func(context.Context, string) (bool, error)
	// RateLimits overrides the per-account limits; zero fields use defaults.
	RateLimits ratelimit.Limits
	// Canary enables self-service role changes for pre-production testing.
	Canary bool
	// MondayLateLock is experimental: it locks a Monday update past its due
	// date until the student's mentor unlocks it. Off, late weeks stay open
	// and the unlock endpoints answer 404.
	MondayLateLock bool
}

// API connects HTTP handlers to authentication, application services, and storage.
type API struct {
	requestEmailChange   func(context.Context, authadmin.EmailChangeInput) error
	sendInvitation       func(context.Context, authadmin.InvitationEmailInput) error
	sendRoleChange       func(context.Context, authadmin.RoleChangeEmailInput) error
	sendSeasonAdded      func(context.Context, authadmin.SeasonAddedEmailInput) error
	sendAnnouncement     func(context.Context, authadmin.AnnouncementEmailInput) error
	eraseAccount         func(context.Context, string) error
	db                   *dal.Store
	auth                 Authenticator
	publicOrigin         string
	cursorSecret         []byte
	logger               *slog.Logger
	limiter              *ratelimit.Limiter
	ready                func() error
	queueLeetCodeSyncRun func(context.Context, string, string) error
	setAccountState      func(context.Context, authadmin.SetAccountStateInput) error
	getMFAConfigured     func(context.Context, string) (bool, error)
	telemetry            *apiMetrics
	mockRules            mockinterviews.Service
	sanitizeHTML         func(string) string
	canary               bool
	mondayLateLock       bool
	// afterCommit, set while an import runs in one transaction, collects the
	// emails to send once it has been saved.
	afterCommit *[]func(*API)
}

// New constructs the HTTP API from its dependencies.
func New(c Config) *API {
	logger := c.Logger
	if logger == nil {
		logger = slog.Default()
	}
	secret := c.CursorSecret
	if len(secret) < 16 {
		secret = []byte("development-cursor-secret-change-me")
	}
	cleaner := sanitize.New()
	return &API{
		requestEmailChange:   c.RequestEmailChange,
		sendInvitation:       c.SendInvitation,
		sendRoleChange:       c.SendRoleChange,
		sendSeasonAdded:      c.SendSeasonAdded,
		sendAnnouncement:     c.SendAnnouncement,
		eraseAccount:         c.EraseAccount,
		db:                   c.DB,
		auth:                 c.Authenticator,
		publicOrigin:         c.PublicOrigin,
		cursorSecret:         secret,
		logger:               logger,
		limiter:              ratelimit.NewWithLimits(c.RateLimits),
		ready:                c.Ready,
		queueLeetCodeSyncRun: c.QueueLeetCodeSync,
		setAccountState:      c.SetAccountState,
		getMFAConfigured:     c.GetMFAConfigured,
		telemetry:            newAPIMetrics(),
		mockRules:            mockinterviews.Service{Sanitize: cleaner.String},
		sanitizeHTML:         cleaner.String,
		canary:               c.Canary,
		mondayLateLock:       c.MondayLateLock,
	}
}

// Handler builds the request pipeline once when the server starts.
//
// Requests flow through requestContext, the body-size limit, the route mux,
// and finally the selected endpoint handler.
func (a *API) Handler() http.Handler {
	routes := http.NewServeMux()
	registerRoutes(routes, a)
	routes.HandleFunc("POST /internal/auth/lifecycle-events", a.receiveIdentityLifecycleEvent)
	routes.HandleFunc("POST /internal/auth/invitation-email", a.checkInvitationEmail)
	routes.HandleFunc("POST /internal/auth/unclaimed-member", a.findUnclaimedMember)

	handler := a.limitRequestBody(routes)
	return requestContext(a.logger, a.telemetry.observeHTTP, handler)
}

// requestContext is the outermost middleware, so it runs once for every request.
// It attaches the request ID and records the final status and duration after the
// selected endpoint handler returns.
func requestContext(logger *slog.Logger, observe func(int, time.Duration), next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		started := time.Now()

		// Reuse a safe caller-provided ID; otherwise generate one for this request.
		requestID := r.Header.Get("X-Request-ID")
		if !safeRequestID.MatchString(requestID) {
			requestID = id.New()
		}
		r = r.WithContext(context.WithValue(r.Context(), requestIDKey{}, requestID))
		w.Header().Set("X-Request-ID", requestID)
		response := &statusWriter{ResponseWriter: w}

		// Deferred work runs after the selected endpoint returns or panics.
		defer func() {
			if recovered := recover(); recovered != nil {
				writeErrorResponse(response, http.StatusInternalServerError, "The request could not be completed.")
				logger.Error("request panic", "requestId", requestID, "error", fmt.Sprint(recovered))
			}
			if response.status == 0 {
				response.status = http.StatusOK
			}
			elapsed := time.Since(started)
			observe(response.status, elapsed)
			logger.Info("request", "requestId", requestID, "method", r.Method, "path", r.URL.Path, "statusClass", statusClass(response.status), "durationMs", elapsed.Milliseconds())
		}()

		next.ServeHTTP(response, r)
	})
}

func requestIDFrom(ctx context.Context) string {
	requestID, _ := ctx.Value(requestIDKey{}).(string)
	return requestID
}

// writeJSONResponse sends one JSON response with the supplied HTTP status.
func writeJSONResponse(w http.ResponseWriter, status int, body any) {
	encoded, err := json.Marshal(body)
	if err != nil {
		slog.Error("response encoding failed", "error", err)
		writeErrorResponse(w, http.StatusInternalServerError, "The request could not be completed.")
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if _, err := w.Write(append(encoded, '\n')); err != nil {
		slog.Error("response write failed", "error", err)
	}
}

// limitRequestBody rejects requests larger than the API accepts and also caps
// streaming bodies whose size was not declared in Content-Length.
func (a *API) limitRequestBody(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Body == nil {
			next.ServeHTTP(w, r)
			return
		}
		if r.ContentLength > maxRequestBodyBytes {
			writeErrorResponse(w, http.StatusBadRequest, "The request body is too large or unreadable.")
			return
		}

		r.Body = http.MaxBytesReader(w, r.Body, maxRequestBodyBytes)
		next.ServeHTTP(w, r)
	})
}

// decodeJSON accepts exactly one JSON value and rejects unknown object fields.
func decodeJSON(body io.Reader, destination any) error {
	dec := json.NewDecoder(body)
	dec.DisallowUnknownFields()
	if err := dec.Decode(destination); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		if err == nil {
			return fmt.Errorf("multiple JSON values")
		}
		return fmt.Errorf("malformed trailing JSON: %w", err)
	}
	return nil
}

func (a *API) checkLiveness(w http.ResponseWriter, _ *http.Request) {
	writeJSONResponse(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (a *API) checkReadiness(w http.ResponseWriter, r *http.Request) {
	if a.ready != nil {
		if err := a.ready(); err != nil {
			writeErrorResponse(w, http.StatusServiceUnavailable, "A required dependency is unavailable.")
			return
		}
	}
	writeJSONResponse(w, http.StatusOK, map[string]string{"status": "ready"})
}

func (a *API) getMetrics(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	snapshot := observability.Snapshot{}
	snapshotOK := true
	if a.db != nil {
		var err error
		snapshot, err = a.db.ObservabilitySnapshot(r.Context())
		if err != nil {
			a.logger.Error("metrics snapshot failed", "error", err)
			snapshot = observability.Snapshot{}
			snapshotOK = false
		}
	}
	body := formatMetrics(a.telemetry.snapshot(), snapshot, snapshotOK)
	if _, err := io.WriteString(w, body); err != nil {
		a.logger.Error("metrics response failed", "error", err)
	}
}
