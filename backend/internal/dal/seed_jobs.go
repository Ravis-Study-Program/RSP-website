package dal

import (
	"context"
	"fmt"
	"time"
)

// seedJobs is an additive, one-time local fixture. The transaction and marker
// preserve manual edits (including deletions) when just fake-data runs again.
func (s *Store) seedJobs(ctx context.Context, now time.Time) error {
	if err := s.seedJobsV1(ctx, now); err != nil {
		return err
	}
	return s.seedJobsV2(ctx, now)
}

func (s *Store) seedJobsV1(ctx context.Context, now time.Time) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(73194621)`); err != nil {
		return err
	}
	var exists bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.audit_events WHERE action='development_seed.jobs_v1')`).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}

	// Reuse the existing local cohort so every referral has a working profile.
	rows, err := tx.Query(ctx, `SELECT user_id FROM app.user_profiles WHERE slug IN ('dev-student','dev-mentor','dev-coordinator','dev-site-admin','dev-director','dev-admin-mentor') OR starts_with(slug,'dev-cohort-') ORDER BY slug`)
	if err != nil {
		return err
	}
	var users []string
	for rows.Next() {
		var userID string
		if err = rows.Scan(&userID); err != nil {
			rows.Close()
			return err
		}
		users = append(users, userID)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	if len(users) == 0 {
		return fmt.Errorf("seed Jobs: development users missing")
	}

	companies := []struct{ name, category string }{
		{"Google", "faang"}, {"Amazon", "faang"},
		{"Canva", "big_tech"}, {"Atlassian", "big_tech"},
		{"Optiver", "quant"}, {"Jane Street", "quant"},
		{"Dolby", "other"}, {"Bank of America", "other"},
	}
	roles := []struct {
		title, kind, eligibility, details string
		locations                         []string
	}{
		{"Software Engineering Intern", "intern", "Penultimate-year students. Available for a full-time 12-week summer placement.", "Local sample listing. Team matching happens after the interviews.\nInclude your expected graduation date and a link to one project you can explain in detail.", []string{"Sydney, Australia", "Melbourne, Australia"}},
		{"Graduate Software Engineer", "grad", "Graduating this year or within the previous two years. Australian work rights required.", "Local sample listing. Rotations across backend, infrastructure and product teams.\nThe process includes an online assessment, technical interview and team conversation.", []string{"Sydney, Australia"}},
		{"Senior Platform Engineer — Developer Infrastructure", "experienced", "Three or more years of production engineering experience. Familiarity with distributed systems and on-call operations.", "Local sample listing. Flexible hybrid arrangement; discuss office attendance with the hiring team.\nExperience with Go, observability and cloud infrastructure is useful. Applications are reviewed on a rolling basis.", []string{"Sydney, Australia", "Melbourne, Australia", "Remote, Australia"}},
	}
	referralNotes := []string{
		"Happy to refer interns and graduates. Send your CV, the listing URL and a short introduction. Please contact me before applying; I cannot attach referrals retrospectively.",
		"Backend and infrastructure roles only. Please include a project demonstrating your experience and confirm your work rights. Allow a week for a reply.",
		"Open to internship referrals for penultimate-year students. Include your graduation month and availability for the full summer placement.",
		"Experienced engineering roles only (3+ years). Send the job ID and a concise summary of why your background matches. I can review two requests per week.",
		"Graduate roles in Sydney or Melbourne. Happy to review a CV first. Please send one message with the role link, CV and preferred location.",
		"Please check all eligibility criteria first. I can refer candidates for Australian offices, but cannot answer questions about overseas hiring or sponsorship.",
	}
	var positions []string
	for c, company := range companies {
		if _, err = tx.Exec(ctx, `INSERT INTO app.job_companies(name,category) VALUES($1,$2) ON CONFLICT (lower(trim(name))) DO NOTHING`, company.name, company.category); err != nil {
			return err
		}
		var companyID string
		if err = tx.QueryRow(ctx, `SELECT id FROM app.job_companies WHERE lower(trim(name))=lower($1)`, company.name).Scan(&companyID); err != nil {
			return err
		}
		for r, role := range roles {
			status := "open"
			if c%3 == 0 && r == 2 {
				status = "closed"
			}
			url := fmt.Sprintf("https://example.invalid/rsp-fake-jobs/%d/%d", c, r)
			details := role.details
			if c == 7 && r == 0 {
				details = ""
			} // An empty Details case too.
			var positionID string
			if err = tx.QueryRow(ctx, `INSERT INTO app.job_positions(company_id,title,job_type,eligibility,application_url,normalized_url,locations,notes,status,created_by_user_id,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10,$10) RETURNING id`, companyID, role.title+" (Local Sample)", role.kind, role.eligibility, url, role.locations, details, status, users[c%len(users)], now.AddDate(0, 0, -(c*3+r))).Scan(&positionID); err != nil {
				return err
			}
			positions = append(positions, positionID)
		}
		for n := 0; n < 3; n++ {
			if _, err = tx.Exec(ctx, `INSERT INTO app.job_referrals(user_id,company_id,notes,matching_enabled) VALUES($1,$2,$3,true) ON CONFLICT(user_id,company_id) DO NOTHING`, users[(c*3+n)%len(users)], companyID, referralNotes[(c+n)%len(referralNotes)]); err != nil {
				return err
			}
		}
	}

	// Every fake login and cohort member gets twelve private applications, with
	// enough variety for pagination, filters, stage editing and reordering.
	stageTitles := []string{"Applied", "Online Assessment", "Recruiter Screen", "Technical Interview", "Team Interview"}
	stageNotes := []string{"Tailored my CV to this role and saved the application confirmation.", "Two coding questions in 90 minutes. Practise graph traversal and explain complexity clearly.", "Discussed graduation date, location preferences and team interests. Follow up next week if there is no response.", "Implemented a cache and discussed eviction strategies. Review concurrency and boundary cases before the next round.", "Talked through ownership of a university project and handling an incident. Ask about onboarding and mentorship."}
	for u, userID := range users {
		for a := 0; a < 12; a++ {
			status := "active"
			if a%4 == 2 {
				status = "inactive"
			}
			if a%4 == 3 {
				status = "offer"
			}
			start := now.AddDate(0, 0, -60+a*2)
			var applicationID string
			if err = tx.QueryRow(ctx, `INSERT INTO app.job_applications(user_id,position_id,status,created_at) VALUES($1,$2,$3,$4) RETURNING id`, userID, positions[(a+u)%len(positions)], status, start).Scan(&applicationID); err != nil {
				return err
			}
			count := 1 + a%5
			if status == "offer" {
				count = 5
			}
			for stage := 0; stage < count; stage++ {
				notes := stageNotes[stage]
				if a%3 == 0 && stage == 0 {
					notes = ""
				}
				if _, err = tx.Exec(ctx, `INSERT INTO app.job_application_stages(application_id,title,happened_on,notes,initial,sort_order) VALUES($1,$2,$3,$4,$5,$6)`, applicationID, stageTitles[stage], start.AddDate(0, 0, stage*4), notes, stage == 0, stage); err != nil {
					return err
				}
			}
			if status != "active" {
				title, notes := "Rejected", "Received the outcome by email. Requested feedback and saved this history for the next hiring cycle."
				if status == "offer" {
					title, notes = "Offer", "Written offer received. Review the start date, location and response deadline before deciding."
				}
				if _, err = tx.Exec(ctx, `INSERT INTO app.job_application_stages(application_id,title,happened_on,notes,sort_order) VALUES($1,$2,$3,$4,$5)`, applicationID, title, start.AddDate(0, 0, count*4), notes, count); err != nil {
					return err
				}
			}
		}
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.audit_events(action,subject_type,subject_id,data) VALUES('development_seed.jobs_v1','development_fixture','jobs-v1','{}')`); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// seedJobsV2 adds sample open position reports and private custom applications
// once per fixture so local testing starts with reportable counts and custom
// roles without resetting later manual clears, edits, or deletions.
func (s *Store) seedJobsV2(ctx context.Context, now time.Time) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(context.Background())
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(73194621)`); err != nil {
		return err
	}
	var exists bool
	if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.audit_events WHERE action='development_seed.jobs_v2')`).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}

	rows, err := tx.Query(ctx, `
SELECT slug, user_id
FROM app.user_profiles
WHERE slug IN ('dev-student','dev-mentor','dev-coordinator','dev-site-admin','dev-director','dev-admin-mentor')
   OR starts_with(slug, 'dev-cohort-')
ORDER BY slug`)
	if err != nil {
		return err
	}
	var studentID string
	var loginUsers []string
	var otherReporters []string
	for rows.Next() {
		var slug, userID string
		if err = rows.Scan(&slug, &userID); err != nil {
			rows.Close()
			return err
		}
		if slug == "dev-student" {
			studentID = userID
		} else {
			otherReporters = append(otherReporters, userID)
		}
		if slug == "dev-student" || slug == "dev-mentor" || slug == "dev-coordinator" || slug == "dev-site-admin" || slug == "dev-director" || slug == "dev-admin-mentor" {
			loginUsers = append(loginUsers, userID)
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}

	posRows, err := tx.Query(ctx, `
SELECT id
FROM app.job_positions
WHERE status = 'open'
  AND application_url LIKE 'https://example.invalid/rsp-fake-jobs/%'
ORDER BY created_at DESC, id ASC
LIMIT 4`)
	if err != nil {
		return err
	}
	var openPositions []string
	for posRows.Next() {
		var positionID string
		if err = posRows.Scan(&positionID); err != nil {
			posRows.Close()
			return err
		}
		openPositions = append(openPositions, positionID)
	}
	err = posRows.Err()
	posRows.Close()
	if err != nil {
		return err
	}

	type seededReport struct {
		positionIdx int
		useStudent  bool
		reporterIdx int
		reason      string
		ageHours    int
	}
	reports := []seededReport{
		// Row 1 (newest sample position): 3 reports from other members so signed-out
		// visitors immediately see a reported row and students can add/toggle theirs.
		{positionIdx: 0, reporterIdx: 0, reason: "closed", ageHours: 18},
		{positionIdx: 0, reporterIdx: 1, reason: "closed", ageHours: 12},
		{positionIdx: 0, reporterIdx: 2, reason: "duplicate", ageHours: 6},
		// Position 1: 2 reports including one from dev-student so Student sees their
		// own highlighted flag straight away.
		{positionIdx: 1, useStudent: true, reason: "bad_job", ageHours: 24},
		{positionIdx: 1, reporterIdx: 0, reason: "duplicate", ageHours: 10},
		// Position 2: 4 reports across all three reasons so sorting by Report puts
		// a multi-reason row at the top for staff triage.
		{positionIdx: 2, reporterIdx: 0, reason: "bad_job", ageHours: 36},
		{positionIdx: 2, reporterIdx: 1, reason: "bad_job", ageHours: 30},
		{positionIdx: 2, reporterIdx: 2, reason: "duplicate", ageHours: 20},
		{positionIdx: 2, reporterIdx: 3, reason: "closed", ageHours: 8},
		// Position 3: single report.
		{positionIdx: 3, reporterIdx: 1, reason: "bad_job", ageHours: 4},
	}
	for _, r := range reports {
		if r.positionIdx >= len(openPositions) {
			continue
		}
		var reporterID string
		if r.useStudent {
			reporterID = studentID
		} else if r.reporterIdx < len(otherReporters) {
			reporterID = otherReporters[r.reporterIdx]
		}
		if reporterID == "" {
			continue
		}
		reportedAt := now.Add(-time.Duration(r.ageHours) * time.Hour)
		if _, err = tx.Exec(ctx, `
INSERT INTO app.job_position_reports(position_id, reporter_user_id, reason, status, created_at, updated_at)
VALUES($1, $2, $3, 'open', $4, $4)
ON CONFLICT (position_id, reporter_user_id) WHERE status = 'open' DO NOTHING`,
			openPositions[r.positionIdx], reporterID, r.reason, reportedAt); err != nil {
			return err
		}
	}

	customRoles := []struct {
		companyName, companyCategory, title, jobType, url, notes string
		locations                                                []string
		stages                                                   []struct {
			title, notes string
			dayOffset    int
		}
	}{
		{
			companyName:     "Acme Robotics (Private)",
			companyCategory: "other",
			title:           "Embedded Systems Intern",
			jobType:         "intern",
			url:             "",
			locations:       []string{"Sydney, Australia"},
			notes:           "Private application tracked outside the shared Positions board. Met the hiring manager at a university careers fair.",
			stages: []struct {
				title, notes string
				dayOffset    int
			}{
				{title: "Applied", notes: "Sent CV and firmware project portfolio directly by email.", dayOffset: -10},
				{title: "Technical Interview", notes: "Discussed C++, RTOS scheduling, and debugging an SPI driver.", dayOffset: -4},
			},
		},
		{
			companyName:     "Stealth FinTech",
			companyCategory: "quant",
			title:           "Graduate Backend Engineer",
			jobType:         "grad",
			url:             "https://example.invalid/private-custom-role",
			locations:       []string{"Melbourne, Australia", "Remote, Australia"},
			notes:           "Keeping this application private in My Applications.",
			stages: []struct {
				title, notes string
				dayOffset    int
			}{
				{title: "Applied", notes: "Submitted application through referral link.", dayOffset: -3},
			},
		},
	}
	for _, userID := range loginUsers {
		for _, role := range customRoles {
			createdAt := now.AddDate(0, 0, role.stages[0].dayOffset)
			var applicationID string
			if err = tx.QueryRow(ctx, `
INSERT INTO app.job_applications(
  user_id, position_id, status, share_progress,
  custom_company_name, custom_company_category, custom_title,
  custom_job_type, custom_application_url, custom_locations, custom_notes,
  created_at
)
VALUES($1, NULL, 'active', false, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING id`,
				userID, role.companyName, role.companyCategory, role.title,
				role.jobType, role.url, role.locations, role.notes, createdAt,
			).Scan(&applicationID); err != nil {
				return err
			}
			for i, stage := range role.stages {
				if _, err = tx.Exec(ctx, `
INSERT INTO app.job_application_stages(application_id, title, happened_on, notes, initial, sort_order)
VALUES($1, $2, $3, $4, $5, $6)`,
					applicationID, stage.title, now.AddDate(0, 0, stage.dayOffset), stage.notes, i == 0, i,
				); err != nil {
					return err
				}
			}
		}
	}

	if _, err = tx.Exec(ctx, `INSERT INTO app.audit_events(action,subject_type,subject_id,data) VALUES('development_seed.jobs_v2','development_fixture','jobs-v2','{}')`); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
