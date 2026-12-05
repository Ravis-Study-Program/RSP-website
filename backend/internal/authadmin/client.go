// Package authadmin provides a client for the auth administration API.
package authadmin

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
)

type Client struct {
	BaseURL string
	Token   string
	HTTP    *http.Client
}

type SetAccountStateInput struct {
	AuthUserID  string
	State       string
	Reason      string
	ActorUserID string
}

func (c Client) SetAccountState(ctx context.Context, input SetAccountStateInput) error {
	body, err := json.Marshal(map[string]string{"state": input.State, "reason": input.Reason, "actorUserId": input.ActorUserID})
	if err != nil {
		return err
	}

	request, err := c.request(ctx, http.MethodPost, "/internal/auth/users/"+url.PathEscape(input.AuthUserID)+"/state", bytes.NewReader(body))
	if err != nil {
		return err
	}

	request.Header.Set("Content-Type", "application/json")
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}

	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("auth state update returned %d: %s", response.StatusCode, strings.TrimSpace(string(message)))
	}

	return nil
}

func (c Client) GetMFAConfigured(ctx context.Context, authUserID string) (bool, error) {
	request, err := c.request(ctx, http.MethodGet, "/internal/auth/users/"+url.PathEscape(authUserID)+"/mfa-state", nil)
	if err != nil {
		return false, err
	}

	response, err := c.httpClient().Do(request)
	if err != nil {
		return false, err
	}

	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return false, fmt.Errorf("auth MFA lookup returned %d: %s", response.StatusCode, strings.TrimSpace(string(message)))
	}

	var out struct {
		Configured bool `json:"configured"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&out); err != nil {
		return false, err
	}

	return out.Configured, nil
}

func (c Client) request(ctx context.Context, method, path string, body io.Reader) (*http.Request, error) {
	if strings.TrimSpace(c.BaseURL) == "" || strings.TrimSpace(c.Token) == "" {
		return nil, fmt.Errorf("auth administration is not configured")
	}

	request, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(c.BaseURL, "/")+path, body)
	if err != nil {
		return nil, err
	}

	request.Header.Set("Authorization", "Bearer "+c.Token)
	return request, nil
}

func (c Client) httpClient() *http.Client {
	if c.HTTP != nil {
		return c.HTTP
	}
	return http.DefaultClient
}

type InvitationEmailInput struct {
	ID     string `json:"id"`
	To     string `json:"to"`
	Name   string `json:"name"`
	Season string `json:"season"`
	Role   string `json:"role"`
	URL    string `json:"url"`
	// InviterName is shown in the email footer; empty uses the site default.
	InviterName string `json:"inviterName,omitempty"`
}

func (c Client) SendInvitation(ctx context.Context, input InvitationEmailInput) error {
	body, err := json.Marshal(input)
	if err != nil {
		return err
	}
	request, err := c.request(ctx, http.MethodPost, "/internal/auth/invitations", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("auth invitation delivery returned %d", response.StatusCode)
	}
	return nil
}

// RoleChangeEmailInput tells a season member their role there has changed.
type RoleChangeEmailInput struct {
	ID           string `json:"id"`
	To           string `json:"to"`
	Name         string `json:"name"`
	Season       string `json:"season"`
	Role         string `json:"role"`
	PreviousRole string `json:"previousRole"`
	URL          string `json:"url"`
}

func (c Client) SendRoleChange(ctx context.Context, input RoleChangeEmailInput) error {
	body, err := json.Marshal(input)
	if err != nil {
		return err
	}
	request, err := c.request(ctx, http.MethodPost, "/internal/auth/role-changes", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("auth role change delivery returned %d", response.StatusCode)
	}
	return nil
}

// SeasonAddedEmailInput tells someone who already has an account that they
// were added to a season, with nothing to accept.
type SeasonAddedEmailInput struct {
	ID     string `json:"id"`
	To     string `json:"to"`
	Name   string `json:"name"`
	Season string `json:"season"`
	Role   string `json:"role"`
	URL    string `json:"url"`
	// InviterName is shown in the email footer; empty uses the site default.
	InviterName string `json:"inviterName,omitempty"`
}

func (c Client) SendSeasonAdded(ctx context.Context, input SeasonAddedEmailInput) error {
	body, err := json.Marshal(input)
	if err != nil {
		return err
	}
	request, err := c.request(ctx, http.MethodPost, "/internal/auth/season-additions", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("auth season addition delivery returned %d", response.StatusCode)
	}
	return nil
}

// EraseAccount deletes an account at once, with no recovery period: its
// sign-in data is removed and the person becomes "Deleted member".
func (c Client) EraseAccount(ctx context.Context, authUserID string) error {
	request, err := c.request(ctx, http.MethodPost, "/internal/auth/users/"+url.PathEscape(authUserID)+"/erase", nil)
	if err != nil {
		return err
	}
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusNoContent {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		return fmt.Errorf("auth erase returned %d: %s", response.StatusCode, strings.TrimSpace(string(message)))
	}
	return nil
}

type EmailChangeInput struct {
	AuthUserID string `json:"-"`
	Email      string `json:"email"`
	DeliveryID string `json:"deliveryId"`
}

func (c Client) RequestEmailChange(ctx context.Context, input EmailChangeInput) error {
	body, err := json.Marshal(input)
	if err != nil {
		return err
	}
	request, err := c.request(ctx, http.MethodPost, "/internal/auth/users/"+url.PathEscape(input.AuthUserID)+"/email-change", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("auth email change request returned %d", response.StatusCode)
	}
	return nil
}

// AnnouncementEmailInput notifies a targeted member that a new announcement is
// waiting in their RSP inbox.
type AnnouncementEmailInput struct {
	ID         string `json:"id"`
	To         string `json:"to"`
	Name       string `json:"name"`
	Title      string `json:"title"`
	URL        string `json:"url"`
	Note       string `json:"note,omitempty"`
	SenderName string `json:"senderName,omitempty"`
}

func (c Client) SendAnnouncement(ctx context.Context, input AnnouncementEmailInput) error {
	body, err := json.Marshal(input)
	if err != nil {
		return err
	}
	request, err := c.request(ctx, http.MethodPost, "/internal/auth/announcements", bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.httpClient().Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("auth announcement delivery returned %d", response.StatusCode)
	}
	return nil
}
