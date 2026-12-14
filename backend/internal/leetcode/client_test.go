package leetcode

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type recordingSink struct{ problems []Problem }

func (s *recordingSink) UpsertProblem(_ context.Context, problem Problem) error {
	s.problems = append(s.problems, problem)
	return nil
}

func TestSyncHandlesPartialCatalogFailure(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost || r.Header.Get("Content-Type") != "application/json" {
			t.Fatalf("unexpected request: %s %s", r.Method, r.Header.Get("Content-Type"))
		}
		_, _ = w.Write([]byte(`{"data":{"problemsetQuestionList":{"total":2,"questions":[{"questionId":"1","title":"Two Sum","titleSlug":"two-sum","difficulty":"Easy","premium":false,"topicTags":[{"name":"Array"}]},{"questionId":"x","title":"bad","titleSlug":"bad","difficulty":"Impossible","premium":false,"topicTags":[]}]}}}`))
	}))
	defer server.Close()
	sink := &recordingSink{}
	report, err := Client{URL: server.URL, Sink: sink}.SyncCatalogue(context.Background())
	if err != nil || report.Fetched != 2 || report.Applied != 1 || report.Failed != 1 {
		t.Fatalf("report=%#v err=%v", report, err)
	}
	if len(sink.problems) != 1 || sink.problems[0].Slug != "two-sum" || sink.problems[0].Difficulty != "easy" {
		t.Fatalf("sink=%#v", sink.problems)
	}
}

func TestSyncRequiresDurableSink(t *testing.T) {
	if _, err := (Client{}).SyncCatalogue(context.Background()); err == nil {
		t.Fatal("expected missing sink error")
	}
}

// pagedCatalogue serves total questions numbered from 1, at most pageSize per
// request like LeetCode, and records the skips it was asked for. With short
// set it stops one page early, as if LeetCode lost the last page.
func pagedCatalogue(t *testing.T, total int, short bool, skips *[]int) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Variables struct {
				Skip  int `json:"skip"`
				Limit int `json:"limit"`
			} `json:"variables"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Errorf("decode request: %v", err)
		}
		*skips = append(*skips, body.Variables.Skip)
		end := min(body.Variables.Skip+min(body.Variables.Limit, pageSize), total)
		if short && end == total {
			end = body.Variables.Skip
		}
		questions := []string{}
		for number := body.Variables.Skip + 1; number <= end; number++ {
			questions = append(questions, fmt.Sprintf(`{"questionId":"%d","title":"Problem %d","titleSlug":"problem-%d","difficulty":"Medium","premium":false,"topicTags":[]}`, number, number, number))
		}
		_, _ = fmt.Fprintf(w, `{"data":{"problemsetQuestionList":{"total":%d,"questions":[%s]}}}`, total, strings.Join(questions, ","))
	}))
}

func TestSyncReadsEveryPage(t *testing.T) {
	var skips []int
	server := pagedCatalogue(t, 250, false, &skips)
	defer server.Close()
	sink := &recordingSink{}
	report, err := Client{URL: server.URL, Sink: sink, PageDelay: time.Nanosecond}.SyncCatalogue(context.Background())
	if err != nil || report.Fetched != 250 || report.Applied != 250 || report.Failed != 0 {
		t.Fatalf("report=%#v err=%v", report, err)
	}
	if fmt.Sprint(skips) != "[0 100 200]" {
		t.Fatalf("skips=%v", skips)
	}
	if last := sink.problems[len(sink.problems)-1]; last.Number != 250 {
		t.Fatalf("last problem=%#v", last)
	}
}

func TestSyncFailsOnShortCatalogue(t *testing.T) {
	var skips []int
	server := pagedCatalogue(t, 250, true, &skips)
	defer server.Close()
	sink := &recordingSink{}
	_, err := Client{URL: server.URL, Sink: sink, PageDelay: time.Nanosecond}.SyncCatalogue(context.Background())
	if err == nil || !strings.Contains(err.Error(), "200 of 250") {
		t.Fatalf("err=%v", err)
	}
	if len(sink.problems) != 0 {
		t.Fatalf("a short read applied %d problems", len(sink.problems))
	}
}
