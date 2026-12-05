package jobs

import (
	"errors"
	"slices"
)

const (
	ReportReasonBadJob    = "bad_job"
	ReportReasonDuplicate = "duplicate"
	ReportReasonClosed    = "closed"
)

var ErrPositionAlreadyClosed = errors.New("this position is already closed")

type PositionReportInput struct {
	Reason string `json:"reason"`
}

type UserPositionReport struct {
	PositionID string `json:"positionId"`
	Reason     string `json:"reason"`
}

func ValidReportReason(v string) bool {
	return slices.Contains([]string{ReportReasonBadJob, ReportReasonDuplicate, ReportReasonClosed}, v)
}
