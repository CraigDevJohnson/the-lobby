package main

import (
	"context"
	"errors"
	"maps"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/cloudwatch"
	"github.com/aws/aws-sdk-go-v2/service/cloudwatch/types"

	"github.com/CraigDevJohnson/the-lobby/internal/soccer"
)

// fakeCloudWatch holds hourly totals under "namespace metric option client".
// It answers one metric a page and splits the first metric's hours over two,
// as CloudWatch may.
type fakeCloudWatch struct {
	hours  map[string]map[string]float64
	status types.StatusCode // every metric's last status, Complete unless set
	err    error
	asked  *cloudwatch.GetMetricDataInput
}

func (f *fakeCloudWatch) GetMetricData(_ context.Context, in *cloudwatch.GetMetricDataInput, _ ...func(*cloudwatch.Options)) (*cloudwatch.GetMetricDataOutput, error) {
	f.asked = in
	if f.err != nil {
		return nil, f.err
	}
	var pages []types.MetricDataResult
	for _, q := range in.MetricDataQueries {
		m := q.MetricStat.Metric
		name := aws.ToString(m.Namespace) + " " + aws.ToString(m.MetricName)
		for _, d := range m.Dimensions {
			name += " " + aws.ToString(d.Name) + "=" + aws.ToString(d.Value)
		}
		var values []float64
		// In order, so that the next page goes on from this one.
		for _, hour := range slices.Sorted(maps.Keys(f.hours[name])) {
			at, err := time.Parse(time.RFC3339, hour)
			if err != nil {
				return nil, err
			}
			if !at.Before(*in.StartTime) && at.Before(*in.EndTime) {
				values = append(values, f.hours[name][hour])
			}
		}
		if len(values) > 1 {
			pages = append(pages, types.MetricDataResult{Id: q.Id, Values: values[:1], StatusCode: types.StatusCodePartialData})
			values = values[1:]
		}
		status := f.status
		if status == "" {
			status = types.StatusCodeComplete
		}
		pages = append(pages, types.MetricDataResult{Id: q.Id, Values: values, StatusCode: status})
	}
	at := len(aws.ToString(in.NextToken))
	out := &cloudwatch.GetMetricDataOutput{MetricDataResults: pages[at : at+1]}
	if at+1 < len(pages) {
		out.NextToken = aws.String(strings.Repeat("x", at+1))
	}
	return out, nil
}

// evening is 31 December in Boise and 1 January in UTC.
var evening = time.Date(2027, 1, 1, 3, 0, 0, 0, time.UTC)

func usage(t *testing.T, api *fakeCloudWatch, args ...string) (string, error) {
	t.Helper()
	var out strings.Builder
	err := run(t.Context(), api, args, evening, &out)
	return out.String(), err
}

func TestTheTotalsOfAPeriod(t *testing.T) {
	const prod = "Lobby/Site/prod SoccerCounted "
	api := &fakeCloudWatch{hours: map[string]map[string]float64{
		prod + "option=download client=none": {
			"2026-12-01T06:00:00Z": 100, // 11 PM the day before, in Boise
			"2026-12-01T07:00:00Z": 2,   // the first hour of 1 December
			"2026-12-15T19:00:00Z": 3,
			"2027-01-01T06:00:00Z": 4,   // the last hour of 31 December
			"2027-01-01T07:00:00Z": 100, // the first of January
		},
		prod + "option=session-link-fetch client=google":                    {"2026-12-02T00:00:00Z": 70, "2026-12-03T00:00:00Z": 5},
		prod + "option=session-link-fetch client=other":                     {"2026-12-02T00:00:00Z": 1},
		"Lobby/Site/dev SoccerCounted option=session-link-made client=none": {"2026-12-02T00:00:00Z": 9},
	}}
	got, err := usage(t, api, "-from", "2026-12-01", "-to", "2026-12-31")
	if err != nil {
		t.Fatal(err)
	}
	const want = `How often each calendar option of Let's Plan Soccer was used on prod,
1 December 2026 to 31 December 2026, in Boise time.

     9  download            Someone downloaded a calendar file
     0  session-link-made   Someone made a new Session link
    76  session-link-fetch  A calendar app fetched a Session link
            75  google
             0  apple
             0  outlook
             1  other
     0  member-link-fetch   A calendar app fetched a Member link
             0  google
             0  apple
             0  outlook
             0  other
     0  google-connect      A Member connected Google Calendar
`
	if !strings.HasPrefix(got, want) {
		t.Errorf("printed\n%s\nwant it to start\n%s", got, want)
	}
	for _, c := range soccer.CountedOptions {
		if strings.Count(got, "  "+string(c.Option)+" ") != 1 {
			t.Errorf("%s isn't printed once", c.Option)
		}
	}
	for _, line := range append(notCounted, limits...) {
		if !strings.Contains(got, "\n- "+line+"\n") {
			t.Errorf("the list lacks %q", line)
		}
	}

	if got, err = usage(t, api, "-env", "dev", "-from", "2026-12-01"); err != nil || !strings.Contains(got, "     9  session-link-made ") || !strings.Contains(got, "     0  download ") {
		t.Errorf("dev: %v\n%s", err, got)
	}
}

// CloudWatch keeps only hourly totals after 63 days.
func TestTheTotalsAreHourlySums(t *testing.T) {
	api := &fakeCloudWatch{}
	if _, err := usage(t, api); err != nil {
		t.Fatal(err)
	}
	for _, q := range api.asked.MetricDataQueries {
		if aws.ToInt32(q.MetricStat.Period) != 3600 || aws.ToString(q.MetricStat.Stat) != "Sum" {
			t.Errorf("%s asks for the %s of %ds", aws.ToString(q.Id), aws.ToString(q.MetricStat.Stat), aws.ToInt32(q.MetricStat.Period))
		}
	}
}

func TestThePeriodAskedFor(t *testing.T) {
	for args, want := range map[string]string{
		"":                                 "2 December 2026 to 31 December 2026,",
		"-from= -to=":                      "2 December 2026 to 31 December 2026,",
		"-to 2026-11-30":                   "1 November 2026 to 30 November 2026,",
		"-from 2026-12-31":                 "31 December 2026 to 31 December 2026,",
		"-from 2025-10-03 -to 2025-10-03":  "3 October 2025 to 3 October 2025,",
		"-from 2025-10-02":                 "",
		"-from 2026-12-31 -to 2026-12-30":  "",
		"-from 12/01/2026":                 "",
		"-env staging":                     "",
		"-from 2026-12-01 2026-12-31":      "",
		"-from 2026-12-01 -until tomorrow": "",
	} {
		api := &fakeCloudWatch{}
		got, err := usage(t, api, strings.Fields(args)...)
		if want == "" {
			if err == nil || got != "" || api.asked != nil {
				t.Errorf("%q: %v, printed %q", args, err, got)
			}
			continue
		}
		if err != nil || !strings.Contains(got, "\n"+want) {
			t.Errorf("%q: %v, printed %q", args, err, got)
		}
	}
}

// A total that CloudWatch couldn't give must never print as a 0.
func TestAnAnswerThatIsNotWholePrintsNothing(t *testing.T) {
	refused := errors.New("refused")
	for name, api := range map[string]*fakeCloudWatch{
		"refused":   {err: refused},
		"internal":  {status: types.StatusCodeInternalError},
		"partial":   {status: types.StatusCodePartialData},
		"forbidden": {status: types.StatusCodeForbidden},
	} {
		got, err := usage(t, api)
		if err == nil || got != "" {
			t.Errorf("%s: %v, printed %q", name, err, got)
		}
		if api.err != nil && !errors.Is(err, refused) {
			t.Errorf("%s: the reason is lost: %v", name, err)
		}
	}
}

// The command reads the metric the filter writes.
func TestTheFilterWritesTheMetricTheCommandReads(t *testing.T) {
	filter, err := os.ReadFile("../../infra/modules/site/counts.tf")
	if err != nil {
		t.Fatal(err)
	}
	asked, _ := queries("prod")
	metric := asked[0].MetricStat.Metric
	wants := []string{`"` + aws.ToString(metric.MetricName) + `"`, `"` + strings.TrimSuffix(aws.ToString(metric.Namespace), "prod") + `${var.environment}"`}
	for _, d := range metric.Dimensions {
		wants = append(wants, aws.ToString(d.Name)+` = "$.`)
	}
	for _, want := range wants {
		if !strings.Contains(string(filter), want) {
			t.Errorf("counts.tf has no %s", want)
		}
	}
}

func TestTheDocsListWhatIsAndIsNotCounted(t *testing.T) {
	docs, err := os.ReadFile("../../docs/pipeline.md")
	if err != nil {
		t.Fatal(err)
	}
	var wants []string
	for _, c := range soccer.CountedOptions {
		wants = append(wants, "| `"+string(c.Option)+"` | "+c.Use+" |")
	}
	for _, line := range append(notCounted, limits...) {
		wants = append(wants, "- "+line+"\n")
	}
	for _, want := range wants {
		if !strings.Contains(string(docs), want) {
			t.Errorf("docs/pipeline.md lacks %q", want)
		}
	}
}
