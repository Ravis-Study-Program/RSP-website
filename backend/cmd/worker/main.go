// Package main runs scheduled backend workers.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/Ravis-Study-Program/RSP-website/backend/internal/dal"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/leetcode"
	"github.com/Ravis-Study-Program/RSP-website/backend/internal/worker"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	databaseURL := os.Getenv("DATABASE_URL")
	if databaseURL == "" {
		logger.Error("DATABASE_URL is required")
		os.Exit(1)
	}

	syncURL, err := resolvedSyncURL(os.Getenv("LEETCODE_SYNC_URL"), os.Getenv("APP_ENV"))
	if err != nil {
		logger.Error("invalid worker configuration", "error", err)
		os.Exit(1)
	}

	store, err := dal.Open(ctx, databaseURL)
	if err != nil {
		logger.Error("database connection failed", "error", err)
		os.Exit(1)
	}

	defer store.Close()
	workerSession, err := store.OpenWorkerSession(ctx)
	if err != nil {
		logger.Error("database connection acquisition failed", "error", err)
		os.Exit(1)
	}
	defer workerSession.Close()
	scheduler := worker.LeetCodeScheduler{
		Locker:      workerSession,
		State:       workerSession,
		Syncer:      leetcode.Client{URL: syncURL, Sink: workerSession},
		MaxAttempts: 3,
		// The whole catalogue is about 42 pages and 4,000 upserts.
		Timeout: 10 * time.Minute,
	}
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()

	run := func() {
		runID, err := workerSession.PendingManualRunID(ctx)
		ran := false
		if err == nil {
			if runID != "" {
				ran = true
				err = scheduler.RunManual(ctx, runID)
			} else {
				ran, err = scheduler.RunDue(ctx)
			}
		}
		if err != nil {
			slog.Error("scheduled sync failed", "error", err)
		} else if ran {
			slog.Info("scheduled sync completed")
		}
	}
	run()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			run()
		}
	}
}

func resolvedSyncURL(raw, appEnvironment string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		raw = leetcode.DefaultURL
	}

	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" || parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", errors.New("LEETCODE_SYNC_URL must be an absolute HTTP or HTTPS URL without credentials or a fragment")
	}

	if appEnvironment == "production" && parsed.Scheme != "https" {
		return "", errors.New("LEETCODE_SYNC_URL must use HTTPS in production")
	}

	return parsed.String(), nil
}
