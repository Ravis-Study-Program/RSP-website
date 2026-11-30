package api

import (
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/announcements"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authadmin"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/authz"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/id"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/platform/ratelimit"
)

func registerAnnouncementRoutes(mux *http.ServeMux, a *API) {
	mux.HandleFunc("GET /api/v2/announcements", a.protected(ratelimit.Read, a.listAnnouncements))
	mux.HandleFunc("GET /api/v2/announcements/summary", a.protected(ratelimit.Read, a.getAnnouncementSummary))
	mux.HandleFunc("POST /api/v2/announcements", a.protected(ratelimit.Write, a.createAnnouncement))
	mux.HandleFunc("GET /api/v2/announcements/{id}", a.protected(ratelimit.Read, announcementID(a.getAnnouncement)))
	mux.HandleFunc("PATCH /api/v2/announcements/{id}", a.protected(ratelimit.Write, announcementID(a.updateAnnouncement)))
	mux.HandleFunc("DELETE /api/v2/announcements/{id}", a.protected(ratelimit.Write, announcementID(a.deleteAnnouncement)))
	mux.HandleFunc("POST /api/v2/announcements/{id}/read", a.protected(ratelimit.Write, announcementID(a.markAnnouncementRead)))
	mux.HandleFunc("POST /api/v2/announcements/{id}/acknowledge", a.protected(ratelimit.Write, announcementID(a.acknowledgeAnnouncement)))
	mux.HandleFunc("GET /api/v2/announcements/{id}/recipients", a.protected(ratelimit.Read, announcementID(a.listAnnouncementRecipients)))
}

func announcementID(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !uuidSelection(r.PathValue("id")) {
			writeErrorResponse(w, http.StatusBadRequest, "Enter a valid announcement ID.")
			return
		}
		next(w, r)
	}
}

func toAnnouncementResponse(actor authz.Actor, row dal.AnnouncementRow) announcements.Announcement {
	seasonOnly, seasonIDs := announcements.TargetRecordScope(row.Targets)
	canManage := actor.CanManageAnnouncementScope(seasonOnly, seasonIDs)
	canViewReport := actor.CanViewAnnouncementReport(seasonOnly, seasonIDs)

	res := announcements.Announcement{
		ID:             row.ID,
		Title:          row.Title,
		BodyHTML:       row.BodyHTML,
		Author:         row.Author,
		Pinned:         row.Pinned,
		AckMode:        row.AckMode,
		AckVersion:     row.AckVersion,
		AckChallenge:   announcements.PublicChallenge(row.AckMode, row.AckConfig),
		Targets:        row.Targets,
		Targeted:       row.Targeted,
		ReadAt:         row.ReadAt,
		AcknowledgedAt: row.AcknowledgedAt,
		NeedsAction:    announcements.NeedsActionFor(row.Targeted, row.AckMode, row.ReadAt, row.AcknowledgedAt),
		CanManage:      canManage,
		CanViewReport:  canViewReport,
		CreatedAt:      row.CreatedAt,
		UpdatedAt:      row.UpdatedAt,
		EditedAt:       row.EditedAt,
	}
	if canManage {
		cfg := row.AckConfig
		res.AckConfig = &cfg
	}
	if canViewReport {
		res.Stats = &announcements.Stats{
			RecipientCount:    row.RecipientCount,
			ReadCount:         row.ReadCount,
			AcknowledgedCount: row.AcknowledgedCount,
		}
	}
	return res
}

func (a *API) listAnnouncements(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanViewAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only RSP members can view announcements.")
		return
	}
	rows, err := a.db.ListAnnouncements(r.Context(), actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	items := make([]announcements.Announcement, 0, len(rows))
	var unreadCount int64
	for _, row := range rows {
		item := toAnnouncementResponse(actor, row)
		if item.NeedsAction {
			unreadCount++
		}
		items = append(items, item)
	}
	writeJSONResponse(w, http.StatusOK, map[string]any{
		"items":       items,
		"unreadCount": unreadCount,
	})
}

func (a *API) getAnnouncementSummary(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanViewAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only RSP members can view announcements.")
		return
	}
	count, err := a.db.AnnouncementUnreadCount(r.Context(), actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, announcements.Summary{UnreadCount: count})
}

func (a *API) getAnnouncement(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanViewAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only RSP members can view announcements.")
		return
	}
	row, err := a.db.GetAnnouncement(r.Context(), r.PathValue("id"), actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, toAnnouncementResponse(actor, row))
}

func (a *API) createAnnouncement(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanCreateAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only active coordinators, directors and system admins can post announcements.")
		return
	}
	if !actor.HasRecentMFA(time.Now()) {
		writeErrorResponse(w, http.StatusForbidden, "Complete two-factor verification before posting announcements.")
		return
	}
	var input announcements.MutationInput
	if err := decodeJSON(r.Body, &input); err != nil {
		writeErrorResponse(w, http.StatusBadRequest, "Enter valid announcement details.")
		return
	}
	if err := input.NormalizeAndValidate(a.sanitizeHTML); err != nil {
		writeErrorResponse(w, http.StatusBadRequest, err.Error())
		return
	}
	for _, t := range input.Targets {
		if t.SeasonID != nil && !uuidSelection(*t.SeasonID) {
			writeErrorResponse(w, http.StatusBadRequest, "Choose a valid season.")
			return
		}
	}
	seasonOnly, seasonIDs := announcements.TargetScope(input.Targets)
	if !actor.CanManageAnnouncementScope(seasonOnly, seasonIDs) {
		writeErrorResponse(w, http.StatusForbidden, "Coordinators can only target their own open season.")
		return
	}
	requireOpenSeasons := !actor.IsDirectorOrSystemAdmin()
	created, emailRecipients, err := a.db.CreateAnnouncement(r.Context(), actor.UserID, requireOpenSeasons, input)
	if err != nil {
		if errors.Is(err, dal.ErrAnnouncementClosedSeason) {
			writeErrorResponse(w, http.StatusForbidden, err.Error())
			return
		}
		a.writeStoreErrorResponse(w, err)
		return
	}
	res := toAnnouncementResponse(actor, created)
	if input.SendEmail {
		queued := a.sendAnnouncementEmails(r, created, emailRecipients, input.EmailNote)
		res.EmailsQueued = &queued
	}
	writeJSONResponse(w, http.StatusCreated, res)
}

func (a *API) updateAnnouncement(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanCreateAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only active coordinators, directors and system admins can edit announcements.")
		return
	}
	if !actor.HasRecentMFA(time.Now()) {
		writeErrorResponse(w, http.StatusForbidden, "Complete two-factor verification before editing announcements.")
		return
	}
	announcementID := r.PathValue("id")
	existing, err := a.db.GetAnnouncement(r.Context(), announcementID, actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	existingSeasonOnly, existingSeasonIDs := announcements.TargetRecordScope(existing.Targets)
	if !actor.CanManageAnnouncementScope(existingSeasonOnly, existingSeasonIDs) {
		writeErrorResponse(w, http.StatusForbidden, "You do not have permission to edit this announcement.")
		return
	}

	var input announcements.MutationInput
	if err := decodeJSON(r.Body, &input); err != nil {
		writeErrorResponse(w, http.StatusBadRequest, "Enter valid announcement details.")
		return
	}
	if err := input.NormalizeAndValidate(a.sanitizeHTML); err != nil {
		writeErrorResponse(w, http.StatusBadRequest, err.Error())
		return
	}
	for _, t := range input.Targets {
		if t.SeasonID != nil && !uuidSelection(*t.SeasonID) {
			writeErrorResponse(w, http.StatusBadRequest, "Choose a valid season.")
			return
		}
	}
	nextSeasonOnly, nextSeasonIDs := announcements.TargetScope(input.Targets)
	if !actor.CanManageAnnouncementScope(nextSeasonOnly, nextSeasonIDs) {
		writeErrorResponse(w, http.StatusForbidden, "Coordinators can only target their own open season.")
		return
	}
	requireOpenSeasons := !actor.IsDirectorOrSystemAdmin()
	updated, emailRecipients, err := a.db.UpdateAnnouncement(r.Context(), announcementID, actor.UserID, requireOpenSeasons, input)
	if err != nil {
		if errors.Is(err, dal.ErrAnnouncementClosedSeason) {
			writeErrorResponse(w, http.StatusForbidden, err.Error())
			return
		}
		a.writeStoreErrorResponse(w, err)
		return
	}
	res := toAnnouncementResponse(actor, updated)
	if input.SendEmail {
		queued := a.sendAnnouncementEmails(r, updated, emailRecipients, input.EmailNote)
		res.EmailsQueued = &queued
	}
	writeJSONResponse(w, http.StatusOK, res)
}

func (a *API) deleteAnnouncement(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanCreateAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only active coordinators, directors and system admins can delete announcements.")
		return
	}
	if !actor.HasRecentMFA(time.Now()) {
		writeErrorResponse(w, http.StatusForbidden, "Complete two-factor verification before deleting announcements.")
		return
	}
	announcementID := r.PathValue("id")
	existing, err := a.db.GetAnnouncement(r.Context(), announcementID, actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	existingSeasonOnly, existingSeasonIDs := announcements.TargetRecordScope(existing.Targets)
	if !actor.CanManageAnnouncementScope(existingSeasonOnly, existingSeasonIDs) {
		writeErrorResponse(w, http.StatusForbidden, "You do not have permission to delete this announcement.")
		return
	}
	if err := a.db.DeleteAnnouncement(r.Context(), announcementID, actor.UserID); err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) markAnnouncementRead(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanViewAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only RSP members can view announcements.")
		return
	}
	if err := a.db.MarkAnnouncementRead(r.Context(), r.PathValue("id"), actor.UserID); err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (a *API) acknowledgeAnnouncement(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanViewAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only RSP members can acknowledge announcements.")
		return
	}
	announcementID := r.PathValue("id")
	row, err := a.db.GetAnnouncement(r.Context(), announcementID, actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	if !row.Targeted {
		writeErrorResponse(w, http.StatusForbidden, "Only targeted recipients can acknowledge this announcement.")
		return
	}
	if row.AcknowledgedAt != nil {
		writeJSONResponse(w, http.StatusOK, announcements.AckResult{
			Acknowledged:   true,
			AcknowledgedAt: row.AcknowledgedAt,
		})
		return
	}
	var sub announcements.AckSubmission
	if r.Body != nil {
		if err := decodeJSON(r.Body, &sub); err != nil && !errors.Is(err, io.EOF) {
			writeErrorResponse(w, http.StatusBadRequest, "Enter a valid acknowledgement response.")
			return
		}
	}
	result, err := announcements.VerifyAcknowledgement(row.AckMode, row.AckConfig, sub)
	if err != nil {
		writeErrorResponse(w, http.StatusBadRequest, err.Error())
		return
	}
	if !result.Acknowledged {
		if err := a.db.IncrementAnnouncementFailedAttempt(r.Context(), row.ID, actor.UserID); err != nil && !errors.Is(err, dal.ErrNotFound) {
			a.logger.Warn("announcement failed attempt update failed", "requestId", requestIDFrom(r.Context()), "error", err)
		}
		writeJSONResponse(w, http.StatusOK, result)
		return
	}
	ackAt, err := a.db.RecordAnnouncementAcknowledgement(r.Context(), row.ID, actor.UserID, row.AckVersion)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	result.AcknowledgedAt = &ackAt
	writeJSONResponse(w, http.StatusOK, result)
}

func (a *API) listAnnouncementRecipients(w http.ResponseWriter, r *http.Request) {
	actor := actorFrom(r.Context())
	if !actor.CanViewAnnouncements() {
		writeErrorResponse(w, http.StatusForbidden, "Only RSP members can view announcements.")
		return
	}
	announcementID := r.PathValue("id")
	row, err := a.db.GetAnnouncement(r.Context(), announcementID, actor.UserID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	seasonOnly, seasonIDs := announcements.TargetRecordScope(row.Targets)
	if !actor.CanViewAnnouncementReport(seasonOnly, seasonIDs) {
		writeErrorResponse(w, http.StatusForbidden, "You do not have permission to view recipient reports for this announcement.")
		return
	}
	recipients, err := a.db.ListAnnouncementRecipients(r.Context(), announcementID)
	if err != nil {
		a.writeStoreErrorResponse(w, err)
		return
	}
	writeJSONResponse(w, http.StatusOK, map[string]any{"items": recipients})
}

func (a *API) sendAnnouncementEmails(r *http.Request, row dal.AnnouncementRow, recipients []announcements.EmailRecipient, note string) int {
	if a.sendAnnouncement == nil || len(recipients) == 0 {
		return 0
	}
	targetURL := strings.TrimRight(a.publicOrigin, "/") + "/announcements/" + row.ID
	queued := 0
	for _, rec := range recipients {
		if strings.TrimSpace(rec.Email) == "" {
			continue
		}
		err := a.sendAnnouncement(r.Context(), authadmin.AnnouncementEmailInput{
			ID:         id.New(),
			To:         rec.Email,
			Name:       rec.Name,
			Title:      row.Title,
			URL:        targetURL,
			Note:       note,
			SenderName: row.Author.Name,
		})
		if err != nil {
			a.logger.Warn("announcement notification delivery failed",
				"requestId", requestIDFrom(r.Context()),
				"announcementId", row.ID,
				"userId", rec.UserID,
				"error", err,
			)
			continue
		}
		queued++
		if err := a.db.MarkAnnouncementEmailSent(r.Context(), row.ID, rec.UserID); err != nil {
			a.logger.Warn("announcement email_sent_at update failed",
				"requestId", requestIDFrom(r.Context()),
				"announcementId", row.ID,
				"userId", rec.UserID,
				"error", err,
			)
		}
	}
	return queued
}
