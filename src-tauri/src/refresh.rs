//! Reconcile independent validated responses. No networking, settings writes, or delivery.
//!
//! Each call applies exactly one competition, so a failure or empty response from
//! one league cannot remove the other league's cached fixtures.
use crate::{
    model::{Competition, LeagueStatus, Match, Snapshot},
    provider::{self, FetchOutcome},
};
use chrono::{DateTime, Duration, Utc};

pub struct Applied {
    pub fixture_failed: bool,
    pub score_failed: bool,
    pub fixture_attempted: bool,
    pub score_attempted: bool,
    pub fixture_retry_after: Option<u64>,
    pub score_retry_after: Option<u64>,
    pub any_response: bool,
    pub score_ids: Vec<String>,
}

fn active(m: &Match) -> bool {
    matches!(m.status.as_str(), "live" | "halftime" | "suspended")
}

fn is_playing(m: &Match) -> bool {
    matches!(m.status.as_str(), "live" | "halftime")
}

fn incomplete_score(m: &Match) -> bool {
    (active(m) || m.status == "fulltime") && !m.has_score_pair()
}

fn mark_pending(m: &mut Match) {
    m.home_score = None;
    m.away_score = None;
    m.score_updated_at = None;
    m.score_stale = true;
}

fn loses_score(existing: &Match, incoming: &Match) -> bool {
    incomplete_score(incoming)
        && existing.home_score.is_some()
        && existing.away_score.is_some()
        && same_kickoff(existing, incoming)
}

fn same_kickoff(existing: &Match, incoming: &Match) -> bool {
    match (
        DateTime::parse_from_rfc3339(&existing.kickoff),
        DateTime::parse_from_rfc3339(&incoming.kickoff),
    ) {
        (Ok(a), Ok(b)) => a == b,
        _ => existing.kickoff == incoming.kickoff,
    }
}

fn valid_period(period: Option<u8>) -> Option<u8> {
    period.filter(|p| (1..=5).contains(p))
}

fn is_stale_cdn_regression(existing: &Match, incoming: &Match) -> bool {
    if !same_kickoff(existing, incoming) {
        return false;
    }
    if existing.status == "fulltime"
        && matches!(incoming.status.as_str(), "live" | "halftime" | "suspended")
    {
        return true;
    }
    if !matches!(incoming.status.as_str(), "live" | "halftime") || !active(existing) {
        return false;
    }
    if let (Some(incoming_period), Some(existing_period)) =
        (valid_period(incoming.period), valid_period(existing.period))
    {
        if incoming_period < existing_period {
            return true;
        }
    }
    if existing.status == "halftime" && incoming.status == "live" {
        if valid_period(incoming.period) == Some(1) {
            return true;
        }
        if incoming.clock_seconds.is_some_and(|clock| {
            clock <= 2700 || (clock <= 2760 && valid_period(incoming.period) != Some(2))
        }) {
            return true;
        }
    }
    if let (Some(in_clock), Some(out_clock)) = (incoming.clock_seconds, existing.clock_seconds) {
        let same_or_missing_period =
            match (valid_period(incoming.period), valid_period(existing.period)) {
                (Some(a), Some(b)) => a == b,
                _ => true,
            };
        if same_or_missing_period && in_clock.saturating_add(90) < out_clock {
            return true;
        }
    }
    false
}

fn detail_minute(detail: &str) -> Option<(u32, bool)> {
    let text = detail.trim();
    let digits: String = text.chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    let minute: u32 = digits.parse().ok()?;
    let rest = text[digits.len()..].trim_start_matches([' ', '\'', '′']);
    let has_added = rest.starts_with('+')
        && rest[1..]
            .trim_start()
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_digit());
    Some((minute, has_added))
}

fn period_consistent_with_match(period: u8, m: &Match) -> bool {
    let (minute, has_added) = match detail_minute(&m.detail) {
        Some(value) => value,
        None => match m.clock_seconds {
            Some(seconds) => (seconds / 60, false),
            None => return false,
        },
    };
    match period {
        1 => minute <= 45,
        2 => {
            if has_added {
                minute > 45 && minute <= 90
            } else {
                (45..=90).contains(&minute)
            }
        }
        3 => {
            if has_added {
                minute > 90 && minute <= 105
            } else {
                (90..=105).contains(&minute)
            }
        }
        4 => {
            if has_added {
                minute > 105
            } else {
                minute >= 105
            }
        }
        5 => minute >= 105,
        _ => false,
    }
}

// Restoring a last-confirmed observation from disk is not a new scoreboard check.
pub fn mark_cached(snapshot: &mut Snapshot) {
    for m in snapshot
        .matches
        .iter_mut()
        .chain(&mut snapshot.recent_results)
    {
        if incomplete_score(m) {
            mark_pending(m);
        } else if active(m) {
            m.score_stale = true;
        }
    }
}
fn in_window(m: &Match, now: DateTime<Utc>, league: Competition) -> bool {
    DateTime::parse_from_rfc3339(&m.kickoff)
        .ok()
        .is_some_and(|kickoff| {
            let day = kickoff.with_timezone(&Utc).date_naive();
            day >= now.date_naive() - Duration::days(2)
                && day <= now.date_naive() + Duration::days(league.lookahead_days() + 1)
        })
}

fn latest(current: Option<String>, candidate: Option<String>) -> Option<String> {
    match (current, candidate) {
        (Some(current), Some(candidate)) => Some(current.max(candidate)),
        (current, candidate) => candidate.or(current),
    }
}

fn combine(errors: impl IntoIterator<Item = String>) -> Option<String> {
    let errors: Vec<_> = errors.into_iter().collect();
    (!errors.is_empty()).then(|| errors.join("; "))
}

/// Rebuild the legacy aggregate fields from per-competition status.
fn recompute_aggregates(snapshot: &mut Snapshot) {
    if snapshot.league_status.is_empty() {
        return;
    }
    let mut updated_at = None;
    let mut fixture_updated_at = None;
    let mut fixture_errors = Vec::new();
    let mut score_errors = Vec::new();
    for league in Competition::ALL {
        let Some(status) = snapshot.league_status.get(league.slug()) else {
            continue;
        };
        updated_at = latest(updated_at, status.updated_at.clone());
        fixture_updated_at = latest(fixture_updated_at, status.fixture_updated_at.clone());
        if let Some(error) = &status.fixture_error {
            fixture_errors.push(format!("{}: {error}", league.name()));
        }
        if let Some(error) = &status.score_error {
            score_errors.push(format!("{}: {error}", league.name()));
        }
    }
    snapshot.updated_at = updated_at;
    snapshot.fixture_updated_at = fixture_updated_at;
    snapshot.fixture_error = combine(fixture_errors);
    snapshot.score_error = combine(score_errors);
    let mut errors = Vec::new();
    if let Some(error) = &snapshot.fixture_error {
        errors.push(format!("Fixtures: {error}"));
    }
    if let Some(error) = &snapshot.score_error {
        errors.push(format!("Scores: {error}"));
    }
    snapshot.error = combine(errors);
}

/// A cycle fails partially only when it also produced usable data.
pub fn finish(snapshot: &mut Snapshot, any_response: bool) {
    snapshot.partial =
        any_response && (snapshot.fixture_error.is_some() || snapshot.score_error.is_some());
}

fn fixture_merge(mut base: Vec<Match>, fixtures: &mut FetchOutcome, complete: bool) -> Vec<Match> {
    let Some(mut incoming) = fixtures.matches.take() else {
        return base;
    };
    let existing: std::collections::HashMap<_, _> =
        base.iter().map(|m| ((&m.id, &m.kickoff), m)).collect();
    for m in &mut incoming {
        if let Some(&previous) = existing.get(&(&m.id, &m.kickoff)) {
            // A monthly pre-match placeholder must not erase known progress. Keep fresh
            // schedule/team metadata; explicit rescheduling/cancellation/terminal data wins.
            if (matches!(m.status.as_str(), "scheduled" | "unknown")
                && (active(previous) || previous.status == "fulltime"))
                || (active(m) && previous.status == "fulltime")
                || loses_score(previous, m)
                || (is_playing(m) && is_playing(previous) && previous.score_updated_at.is_some())
            {
                m.home_score = previous.home_score;
                m.away_score = previous.away_score;
                m.shootout = previous.shootout;
                m.red_cards = previous.red_cards;
                m.clock_seconds = previous.clock_seconds;
                m.period = previous.period;
                m.scoreboard_events = previous.scoreboard_events.clone();
                m.status = previous.status.clone();
                m.detail = previous.detail.clone();
            }
            // A batch that omits shootoutScore must not erase a known tally
            // either; the field is monotone like status and scores.
            if m.status == "fulltime" && m.shootout.is_none() && previous.shootout.is_some() {
                m.shootout = previous.shootout;
            }
            m.red_cards = m.red_cards.or(previous.red_cards);
            if m.clock_seconds.is_none() {
                m.clock_seconds = previous.clock_seconds;
            }
            if m.period.is_none()
                && previous
                    .period
                    .is_some_and(|period| period_consistent_with_match(period, m))
            {
                m.period = previous.period;
            }
            if m.scoreboard_events.is_none() {
                m.scoreboard_events = previous.scoreboard_events.clone();
            }
            if m.status == previous.status
                && m.home_score == previous.home_score
                && m.away_score == previous.away_score
                && m.shootout == previous.shootout
            {
                m.score_updated_at = previous.score_updated_at.clone();
                m.score_stale = previous.score_stale;
            } else if active(m) {
                m.score_stale = true;
            }
        } else if active(m) {
            m.score_stale = true;
        }
    }
    // Complete schedules reconcile absent upcoming fixtures. Partial month batches must
    // not delete unseen fixtures; retain active cached games until scores confirm them.
    if complete {
        base.retain(|m| active(m) || m.status == "fulltime");
    }
    provider::merge(base, incoming)
}

pub fn apply_league(
    snapshot: &mut Snapshot,
    league: Competition,
    mut fixtures: FetchOutcome,
    scores: FetchOutcome,
    now: DateTime<Utc>,
) -> Applied {
    let any_response = fixtures.matches.is_some() || scores.matches.is_some();
    let fixture_attempted = fixtures.matches.is_some() || fixtures.error.is_some();
    let score_attempted = scores.matches.is_some() || scores.error.is_some();
    let fixture_failed = fixtures.error.is_some();
    let score_failed = scores.error.is_some();
    let fixture_retry_after = fixtures.error.as_ref().and_then(|e| e.retry_after);
    let score_retry_after = scores.error.as_ref().and_then(|e| e.retry_after);
    let fixtures_complete = fixtures.matches.is_some() && fixtures.error.is_none();
    let scores_received = scores.matches.is_some();
    let mut score_ids = Vec::new();
    // Raw dismissal counts from this cycle's incoming batches, captured
    // before merges carry earlier (possibly reconciled) values forward.
    // Daily scores win over the fixture batch for the same match.
    let mut raw_red_counts: std::collections::HashMap<String, Option<crate::model::RedCards>> =
        fixtures
            .matches
            .as_ref()
            .map(|rows| {
                rows.iter()
                    .map(|m| (m.id.clone(), m.red_cards))
                    .collect::<std::collections::HashMap<_, _>>()
            })
            .unwrap_or_default();
    if let Some(rows) = &scores.matches {
        for m in rows {
            raw_red_counts.insert(m.id.clone(), m.red_cards);
        }
    }
    // Identity signatures travel beside the counts the same way (daily wins):
    // a same-count replacement dismissal must invalidate its guard even
    // though the coarse count it carries forward looks unchanged.
    let mut raw_red_signatures: std::collections::HashMap<
        String,
        Option<crate::model::RedCardSignatures>,
    > = fixtures
        .matches
        .as_ref()
        .map(|rows| {
            rows.iter()
                .map(|m| (m.id.clone(), m.red_card_signatures.clone()))
                .collect::<std::collections::HashMap<_, _>>()
        })
        .unwrap_or_default();
    if let Some(rows) = &scores.matches {
        for m in rows {
            raw_red_signatures.insert(m.id.clone(), m.red_card_signatures.clone());
        }
    }

    // Seed legacy top-level freshness into the Premier League status once, so an
    // upgrade keeps showing the last known source times and failures.
    if snapshot.league_status.is_empty() && league == Competition::PremierLeague {
        snapshot.league_status.insert(
            league.slug().into(),
            LeagueStatus {
                fixture_updated_at: snapshot.fixture_updated_at.clone(),
                updated_at: snapshot.updated_at.clone(),
                fixture_error: snapshot.fixture_error.clone(),
                score_error: snapshot.score_error.clone(),
                ..LeagueStatus::default()
            },
        );
    }

    let (mut base, mut others): (Vec<Match>, Vec<Match>) = std::mem::take(&mut snapshot.matches)
        .into_iter()
        .partition(|m| m.league == league);

    base = fixture_merge(base, &mut fixtures, fixtures_complete);
    if let Some(updates) = scores.matches {
        // The daily scoreboard can omit shootoutScore where the month query had
        // it; capture known tallies before the id-keyed merge replaces records.
        let tallies: std::collections::HashMap<(String, String), crate::model::Shootout> = base
            .iter()
            .filter_map(|m| m.shootout.map(|s| ((m.id.clone(), m.kickoff.clone()), s)))
            .collect();
        let cards: std::collections::HashMap<(String, String), crate::model::RedCards> = base
            .iter()
            .filter_map(|m| m.red_cards.map(|c| ((m.id.clone(), m.kickoff.clone()), c)))
            .collect();
        let clocks: std::collections::HashMap<(String, String), u32> = base
            .iter()
            .filter_map(|m| {
                m.clock_seconds
                    .map(|c| ((m.id.clone(), m.kickoff.clone()), c))
            })
            .collect();
        let periods: std::collections::HashMap<(String, String), u8> = base
            .iter()
            .filter_map(|m| m.period.map(|c| ((m.id.clone(), m.kickoff.clone()), c)))
            .collect();
        let scoreboard_events: std::collections::HashMap<
            (String, String),
            Vec<crate::model::ScoreboardEvent>,
        > = base
            .iter()
            .filter_map(|m| {
                m.scoreboard_events
                    .as_ref()
                    .map(|events| ((m.id.clone(), m.kickoff.clone()), events.clone()))
            })
            .collect();
        // Do not let a stale yesterday scheduled record overwrite a match that
        // was already postponed/cancelled or rescheduled to a future kickoff.
        let existing_by_id: std::collections::HashMap<&str, &Match> =
            base.iter().map(|m| (m.id.as_str(), m)).collect();
        let filtered_updates: Vec<Match> = updates
            .into_iter()
            .filter(|update| {
                if existing_by_id
                    .get(update.id.as_str())
                    .is_some_and(|existing| {
                        loses_score(existing, update) || is_stale_cdn_regression(existing, update)
                    })
                {
                    return false;
                }
                if !matches!(update.status.as_str(), "scheduled" | "unknown") {
                    return true;
                }
                let Some(existing) = existing_by_id.get(update.id.as_str()) else {
                    return true;
                };
                let (Ok(existing_kickoff), Ok(update_kickoff)) = (
                    DateTime::parse_from_rfc3339(&existing.kickoff),
                    DateTime::parse_from_rfc3339(&update.kickoff),
                ) else {
                    return true;
                };
                let existing_kickoff = existing_kickoff.with_timezone(&Utc);
                let update_kickoff = update_kickoff.with_timezone(&Utc);
                if (active(existing) || existing.status == "fulltime")
                    && update_kickoff == existing_kickoff
                {
                    return false;
                }
                if matches!(existing.status.as_str(), "postponed" | "cancelled")
                    && update_kickoff <= existing_kickoff
                {
                    return false;
                }
                !(update_kickoff < now && existing_kickoff > now)
            })
            .collect();
        score_ids.extend(
            filtered_updates
                .iter()
                .filter(|m| !incomplete_score(m))
                .map(|m| m.id.clone()),
        );
        base = provider::merge(base, filtered_updates);
        for m in &mut base {
            if m.red_cards.is_none() && (active(m) || m.status == "fulltime") {
                m.red_cards = cards.get(&(m.id.clone(), m.kickoff.clone())).copied();
            }
            if m.status == "fulltime" && m.shootout.is_none() {
                if let Some(tally) = tallies.get(&(m.id.clone(), m.kickoff.clone())) {
                    m.shootout = Some(*tally);
                }
            }
            let key = (m.id.clone(), m.kickoff.clone());
            if m.clock_seconds.is_none() {
                m.clock_seconds = clocks.get(&key).copied();
            }
            if m.period.is_none()
                && periods
                    .get(&key)
                    .copied()
                    .is_some_and(|period| period_consistent_with_match(period, m))
            {
                m.period = periods.get(&key).copied();
            }
            if m.scoreboard_events.is_none() {
                m.scoreboard_events = scoreboard_events.get(&key).cloned();
            }
        }
    }
    if any_response {
        base.retain(|m| in_window(m, now, league));
    }
    for m in &mut base {
        if incomplete_score(m) {
            mark_pending(m);
            continue;
        }
        if score_attempted {
            m.score_stale = active(m) && !score_ids.contains(&m.id);
        } else if !active(m) {
            m.score_stale = false;
        }
        if score_ids.contains(&m.id) {
            m.score_updated_at = Some(now.to_rfc3339());
        }
    }
    others.append(&mut base);
    snapshot.matches = provider::merge(others, Vec::new());
    // Replay summary-reconciled dismissal guards over the merged records so
    // a coarse scoreboard batch cannot clobber a verified count; a changed
    // raw count invalidates that side back to provisional (see red_cards).
    crate::red_cards::apply_guards(snapshot, &raw_red_counts, &raw_red_signatures);

    let status = snapshot
        .league_status
        .entry(league.slug().into())
        .or_default();
    if fixture_attempted {
        status.fixture_error = fixtures.error.as_ref().map(|e| e.message.clone());
    }
    if fixtures_complete {
        status.fixture_updated_at = Some(now.to_rfc3339());
    }
    if score_attempted {
        status.score_error = scores.error.as_ref().map(|e| e.message.clone());
    }
    // updated_at remains the last fully successful daily-score batch, never a
    // fixture-only success.
    if scores_received && scores.error.is_none() {
        status.updated_at = Some(now.to_rfc3339());
    }
    recompute_aggregates(snapshot);

    Applied {
        fixture_failed,
        score_failed,
        fixture_attempted,
        score_attempted,
        fixture_retry_after,
        score_retry_after,
        any_response,
        score_ids,
    }
}

pub fn notification_view(snapshot: &Snapshot, score_ids: &[String]) -> Snapshot {
    alert_view(snapshot, |m| {
        m.status == "scheduled" || score_ids.contains(&m.id)
    })
}

pub(crate) fn alert_view(snapshot: &Snapshot, include: impl Fn(&Match) -> bool) -> Snapshot {
    Snapshot {
        settings: snapshot.settings.clone(),
        alert_baselines: snapshot.alert_baselines.clone(),
        sent_notifications: snapshot.sent_notifications.clone(),
        matches: snapshot
            .matches
            .iter()
            .filter(|m| include(m))
            .cloned()
            .collect(),
        ..Snapshot::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::FetchError;

    fn now() -> DateTime<Utc> {
        DateTime::parse_from_rfc3339("2026-10-28T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc)
    }
    fn fixture(id: &str, status: &str, day: i64, score: u32) -> Match {
        let mut m = crate::demo::mock().remove(0);
        m.id = id.into();
        m.kickoff = (now() + Duration::days(day)).to_rfc3339();
        m.status = status.into();
        m.home_score = Some(score);
        m.detail = status.into();
        m
    }
    fn ucl(mut m: Match) -> Match {
        m.league = Competition::ChampionsLeague;
        m.competition = Competition::ChampionsLeague.name().into();
        m
    }
    fn good(matches: Vec<Match>) -> FetchOutcome {
        FetchOutcome {
            matches: Some(matches),
            error: None,
        }
    }
    fn bad(source: &str) -> FetchOutcome {
        FetchOutcome::failed(FetchError {
            message: format!("{source} HTTP 500"),
            retry_after: None,
        })
    }
    fn cached() -> Snapshot {
        Snapshot {
            matches: vec![
                fixture("live", "live", 0, 2),
                fixture("cached", "scheduled", 2, 0),
            ],
            updated_at: Some("2026-10-28T11:59:00Z".into()),
            fixture_updated_at: Some("2026-10-28T06:00:00Z".into()),
            ..Snapshot::default()
        }
    }
    fn apply(
        snapshot: &mut Snapshot,
        league: Competition,
        fixtures: FetchOutcome,
        scores: FetchOutcome,
    ) -> Applied {
        let applied = apply_league(snapshot, league, fixtures, scores, now());
        finish(snapshot, applied.any_response);
        applied
    }

    #[test]
    fn all_four_outcomes_preserve_data_and_advance_only_successful_source_times() {
        for fixture_ok in [false, true] {
            for scores_ok in [false, true] {
                let mut snapshot = cached();
                let settings = snapshot.settings.clone();
                let fixtures = if fixture_ok {
                    good(vec![
                        fixture("live", "scheduled", 0, 0),
                        fixture("cached", "scheduled", 2, 0),
                        fixture("new", "scheduled", 3, 0),
                    ])
                } else {
                    bad("month")
                };
                let scores = if scores_ok {
                    good(vec![fixture("live", "live", 0, 3)])
                } else {
                    bad("day")
                };
                let applied = apply(&mut snapshot, Competition::PremierLeague, fixtures, scores);
                assert_eq!(snapshot.matches.len(), if fixture_ok { 3 } else { 2 });
                let live = snapshot.matches.iter().find(|m| m.id == "live").unwrap();
                assert_eq!(live.status, "live");
                assert_eq!(live.home_score, Some(if scores_ok { 3 } else { 2 }));
                assert_eq!(live.score_stale, !scores_ok);
                assert_eq!(
                    snapshot.fixture_updated_at,
                    Some(if fixture_ok {
                        now().to_rfc3339()
                    } else {
                        "2026-10-28T06:00:00Z".into()
                    })
                );
                assert_eq!(
                    snapshot.updated_at,
                    Some(if scores_ok {
                        now().to_rfc3339()
                    } else {
                        "2026-10-28T11:59:00Z".into()
                    })
                );
                assert_eq!(snapshot.partial, fixture_ok != scores_ok);
                assert_eq!(
                    applied.fixture_failed || applied.score_failed,
                    !(fixture_ok && scores_ok)
                );
                assert_eq!(
                    snapshot.error.is_some(),
                    applied.fixture_failed || applied.score_failed
                );
                assert_eq!(snapshot.settings, settings);
            }
        }
    }

    #[test]
    fn first_fixture_success_is_visible_even_when_scores_fail() {
        let mut s = Snapshot::default();
        apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![fixture("new", "scheduled", 2, 0)]),
            bad("day"),
        );
        assert_eq!(s.matches[0].id, "new");
        assert!(s.updated_at.is_none());
        assert_eq!(s.fixture_updated_at, Some(now().to_rfc3339()));
        assert!(s.partial);
        assert!(s.error.unwrap().starts_with("Scores:"));
    }

    #[test]
    fn restart_marks_cached_live_scores_saved_without_advancing_source_times() {
        let mut s = cached();
        let times = (s.updated_at.clone(), s.fixture_updated_at.clone());
        mark_cached(&mut s);
        assert!(
            s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .score_stale
        );
        assert!(
            !s.matches
                .iter()
                .find(|m| m.id == "cached")
                .unwrap()
                .score_stale
        );
        assert_eq!((s.updated_at.clone(), s.fixture_updated_at.clone()), times);
        let observed = notification_view(&s, &[]);
        assert!(!observed.matches.iter().any(|m| m.id == "live"));
        apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![fixture("live", "live", 0, 3)]),
        );
        assert!(
            !s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .score_stale
        );
    }

    #[test]
    fn fresh_reschedule_or_cancellation_is_not_overwritten_by_cached_live_state() {
        for status in ["scheduled", "postponed", "cancelled", "fulltime"] {
            let mut s = cached();
            let mut fresh = fixture("live", status, if status == "scheduled" { 2 } else { 0 }, 0);
            fresh.home.name = "Updated club name".into();
            apply(
                &mut s,
                Competition::PremierLeague,
                good(vec![fresh]),
                bad("day"),
            );
            let m = s.matches.iter().find(|m| m.id == "live").unwrap();
            assert_eq!(m.status, status);
            assert_eq!(m.home.name, "Updated club name");
            assert_eq!(m.home_score, Some(0));
        }
    }

    #[test]
    fn valid_empty_responses_are_success_not_network_failure() {
        let mut s = cached();
        s.matches.retain(|m| m.status == "scheduled");
        apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![]),
            good(vec![]),
        );
        assert!(s.matches.is_empty());
        assert!(s.error.is_none());
        assert!(!s.partial);
        assert_eq!(s.fixture_updated_at, Some(now().to_rfc3339()));
        assert_eq!(s.updated_at, Some(now().to_rfc3339()));
    }

    #[test]
    fn successful_fixture_cycle_clears_a_previous_fixture_error() {
        let mut s = cached();
        let first = apply(
            &mut s,
            Competition::PremierLeague,
            bad("month"),
            good(vec![]),
        );
        assert!(first.fixture_failed && !first.score_failed);
        assert!(s.fixture_error.is_some() && s.partial);

        let second = apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![fixture("live", "scheduled", 0, 0)]),
            good(vec![]),
        );
        assert!(!second.fixture_failed && !second.score_failed);
        assert!(s.fixture_error.is_none());
        assert!(!s.partial);
    }

    #[test]
    fn fixture_and_score_failures_are_reported_independently() {
        let mut s = cached();
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            bad("month"),
            good(vec![fixture("live", "live", 0, 3)]),
        );
        assert!(applied.fixture_failed && !applied.score_failed);
        assert!(applied.fixture_attempted && applied.score_attempted);
        assert_eq!(
            s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .home_score,
            Some(3)
        );

        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![fixture("live", "scheduled", 0, 0)]),
            bad("day"),
        );
        assert!(!applied.fixture_failed && applied.score_failed);
        assert!(s.fixture_error.is_none() && s.score_error.is_some());
    }

    #[test]
    fn partial_month_or_day_batches_keep_successes_and_unseen_cached_fixtures() {
        let mut s = cached();
        let mut fixtures = good(vec![fixture("new", "scheduled", 3, 0)]);
        fixtures.error = bad("other month").error;
        let mut scores = good(vec![fixture("live", "live", 0, 3)]);
        scores.error = Some(FetchError {
            message: "Yesterday HTTP 429".into(),
            retry_after: Some(600),
        });
        let applied = apply(&mut s, Competition::PremierLeague, fixtures, scores);
        assert_eq!(s.matches.len(), 3);
        assert_eq!(s.updated_at.as_deref(), Some("2026-10-28T11:59:00Z"));
        assert_eq!(
            s.fixture_updated_at.as_deref(),
            Some("2026-10-28T06:00:00Z")
        );
        assert_eq!(applied.score_retry_after, Some(600));
        assert_eq!(applied.score_ids, vec!["live"]);
        assert!(
            !s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .score_stale
        );
        assert!(s.partial && s.fixture_error.is_some() && s.score_error.is_some());
    }

    #[test]
    fn skipped_month_does_not_refresh_its_timestamp_or_clear_its_last_failure() {
        let mut s = cached();
        s.fixture_error = Some("Previous month failure".into());
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![]),
        );
        assert!(!applied.fixture_failed && !applied.score_failed);
        assert!(s.partial);
        assert!(s.fixture_error.is_some());
        assert_eq!(
            s.fixture_updated_at.as_deref(),
            Some("2026-10-28T06:00:00Z")
        );
        assert_eq!(s.matches.len(), 2);
    }

    #[test]
    fn cached_scores_do_not_advance_notification_observations_on_partial_success() {
        let mut s = cached();
        let seen = (now() - Duration::minutes(1)).to_rfc3339();
        s.alert_baselines.insert(
            "live".into(),
            crate::model::AlertBaseline {
                priming: false,
                status: "live".into(),
                home: Some(1),
                away: Some(1),
                high_water: 2,
                seen_at: seen.clone(),
                reminder_kickoff: None,
                ..Default::default()
            },
        );
        s.settings.goals = true;
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![fixture("new", "scheduled", 3, 0)]),
            bad("day"),
        );
        let mut observed = notification_view(&s, &applied.score_ids);
        assert!(crate::alerts::plan(&mut observed, now()).is_empty());
        assert_eq!(observed.alert_baselines["live"].seen_at, seen);
        assert!(
            s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .score_stale
        );
    }

    #[test]
    fn successful_updates_remain_deduplicated_and_inside_existing_utc_window() {
        let mut s = cached();
        let update = fixture("live", "halftime", 0, 3);
        apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![fixture("far", "scheduled", 16, 0)]),
            good(vec![update.clone(), update]),
        );
        assert_eq!(s.matches.len(), 1);
        assert_eq!(s.matches[0].status, "halftime");
        assert_eq!(s.matches[0].home_score, Some(3));
    }

    #[test]
    fn competitions_merge_chronologically_and_fail_independently() {
        let mut s = Snapshot::default();
        let pl = fixture("pl-1", "scheduled", 2, 0);
        let ucl_match = ucl(fixture("ucl-1", "scheduled", 1, 0));
        let ucl_later = ucl(fixture("ucl-2", "scheduled", 20, 0));
        apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![pl]),
            good(vec![]),
        );
        apply(
            &mut s,
            Competition::ChampionsLeague,
            good(vec![ucl_match, ucl_later]),
            good(vec![]),
        );
        assert_eq!(s.matches.len(), 3);
        assert!(s.matches.windows(2).all(|w| w[0].kickoff <= w[1].kickoff));
        assert_eq!(
            s.matches
                .iter()
                .filter(|m| m.league == Competition::ChampionsLeague)
                .count(),
            2
        );

        // A UCL failure must not erase UCL cache or PL data.
        apply(
            &mut s,
            Competition::ChampionsLeague,
            bad("month"),
            bad("day"),
        );
        assert_eq!(s.matches.len(), 3);
        assert!(s.error.as_deref().unwrap().contains("Champions League"));
        assert!(s
            .league_status
            .get(Competition::ChampionsLeague.slug())
            .unwrap()
            .score_error
            .is_some());
        assert!(s
            .league_status
            .get(Competition::PremierLeague.slug())
            .unwrap()
            .score_error
            .is_none());
        assert!(!s.partial, "a total failure is not a partial update");
    }

    #[test]
    fn empty_success_for_one_competition_does_not_delete_the_other() {
        let mut s = Snapshot {
            matches: vec![
                fixture("pl-1", "scheduled", 2, 0),
                ucl(fixture("ucl-1", "scheduled", 1, 0)),
                ucl(fixture("ucl-live", "live", 0, 2)),
            ],
            ..Snapshot::default()
        };
        // UCL completes with no upcoming games; its active game is retained until
        // scores confirm it, while the Premier League fixture is untouched.
        apply(
            &mut s,
            Competition::ChampionsLeague,
            good(vec![]),
            good(vec![]),
        );
        assert!(s.matches.iter().any(|m| m.id == "pl-1"));
        assert!(!s.matches.iter().any(|m| m.id == "ucl-1"));
        assert!(s.matches.iter().any(|m| m.id == "ucl-live"));
    }

    #[test]
    fn champions_league_keeps_a_thirty_day_window() {
        let mut s = Snapshot {
            matches: vec![
                ucl(fixture("ucl-25", "scheduled", 25, 0)),
                ucl(fixture("ucl-32", "scheduled", 32, 0)),
            ],
            ..Snapshot::default()
        };
        apply(
            &mut s,
            Competition::ChampionsLeague,
            FetchOutcome::default(),
            good(vec![]),
        );
        assert!(s.matches.iter().any(|m| m.id == "ucl-25"));
        assert!(!s.matches.iter().any(|m| m.id == "ucl-32"));
    }
    #[test]
    fn red_cards_survive_omission_and_clear_when_overturned() {
        use crate::model::RedCards;
        let with = |cards: Option<RedCards>| {
            let mut m = fixture("live", "live", 0, 1);
            m.red_cards = cards;
            m
        };
        let sent_off = Some(RedCards { home: 0, away: 1 });
        let none = Some(RedCards { home: 0, away: 0 });
        let mut s = Snapshot {
            matches: vec![],
            ..Snapshot::default()
        };
        let mut poll = |fixtures: Option<Match>, scores: Option<Match>| {
            let outcome =
                |m: Option<Match>| m.map_or_else(FetchOutcome::default, |m| good(vec![m]));
            apply_league(
                &mut s,
                Competition::PremierLeague,
                outcome(fixtures),
                outcome(scores),
                now(),
            );
            s.matches[0].red_cards
        };
        assert_eq!(poll(None, Some(with(sent_off))), sent_off);
        assert_eq!(poll(None, Some(with(None))), sent_off);
        assert_eq!(poll(Some(with(none)), None), sent_off);
        assert_eq!(poll(None, Some(with(none))), none);
    }
    #[test]
    fn only_confirmed_daily_scores_advance_individual_freshness() {
        let mut s = Snapshot::default();
        let m = fixture("123", "fulltime", 0, 1);
        apply_league(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![m.clone()]),
            now(),
        );
        assert_eq!(s.matches[0].score_updated_at, Some(now().to_rfc3339()));
        apply_league(
            &mut s,
            Competition::PremierLeague,
            good(vec![m.clone()]),
            FetchOutcome::default(),
            now() + Duration::minutes(1),
        );
        assert_eq!(s.matches[0].score_updated_at, Some(now().to_rfc3339()));
        let mut corrected = m;
        corrected.home_score = Some(2);
        apply_league(
            &mut s,
            Competition::PremierLeague,
            good(vec![corrected]),
            FetchOutcome::default(),
            now() + Duration::minutes(2),
        );
        assert_eq!(s.matches[0].score_updated_at, None);
    }
    #[test]
    fn fixture_merge_keeps_a_known_shootout_tally_when_the_batch_omits_it() {
        let mut previous = fixture("pen", "fulltime", 0, 1);
        previous.away_score = Some(1);
        previous.shootout = Some(crate::model::Shootout { home: 4, away: 3 });
        let mut stripped = previous.clone();
        stripped.shootout = None;
        let merged = fixture_merge(vec![previous], &mut good(vec![stripped]), true);
        assert_eq!(
            merged[0].shootout,
            Some(crate::model::Shootout { home: 4, away: 3 })
        );
    }
    #[test]
    fn score_merge_keeps_a_known_shootout_tally_when_the_day_omits_it() {
        // The fixture-path carry is lost if the daily scoreboard merge that
        // follows it in the same apply call replaces the record wholesale.
        let mut previous = fixture("pen", "fulltime", 0, 1);
        previous.away_score = Some(1);
        previous.shootout = Some(crate::model::Shootout { home: 4, away: 3 });
        let mut s = Snapshot {
            matches: vec![previous.clone()],
            ..Snapshot::default()
        };
        let mut stripped = previous;
        stripped.shootout = None;
        apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![stripped]),
        );
        assert_eq!(
            s.matches.iter().find(|m| m.id == "pen").unwrap().shootout,
            Some(crate::model::Shootout { home: 4, away: 3 })
        );
    }
    #[test]
    fn monthly_live_copy_cannot_replace_the_last_confirmed_daily_score() {
        let mut snapshot = cached();
        let league = Competition::PremierLeague;
        apply(
            &mut snapshot,
            league,
            FetchOutcome::default(),
            good(vec![fixture("live", "live", 0, 3)]),
        );
        let confirmed = snapshot
            .matches
            .iter()
            .find(|m| m.id == "live")
            .unwrap()
            .score_updated_at
            .clone();
        apply(
            &mut snapshot,
            league,
            good(vec![fixture("live", "live", 0, 1)]),
            bad("day"),
        );
        let saved = snapshot.matches.iter().find(|m| m.id == "live").unwrap();
        assert_eq!(saved.home_score, Some(3));
        assert_eq!(saved.score_updated_at, confirmed);
        assert!(saved.score_stale);
    }

    fn scoreboard_event(id: &str) -> crate::model::ScoreboardEvent {
        crate::model::ScoreboardEvent {
            id: id.into(),
            kind: "goal".into(),
            team_id: "1".into(),
            player: Some("Scorer".into()),
            minute: "10'".into(),
            seconds: 600,
            own_goal: false,
            penalty: false,
            shootout: false,
        }
    }
    fn with_live_fields(mut m: Match) -> Match {
        m.clock_seconds = Some(2400);
        m.period = Some(1);
        m.scoreboard_events = Some(vec![scoreboard_event("goal:1:10:600")]);
        m
    }

    #[test]
    fn fixture_merge_preserves_live_fields_through_regressions_and_omissions() {
        let mut previous = with_live_fields(fixture("live", "live", 0, 2));
        previous.score_updated_at = Some(now().to_rfc3339());
        for incoming_status in ["scheduled", "live", "fulltime"] {
            let mut incoming = fixture("live", incoming_status, 0, 0);
            incoming.scoreboard_events = None;
            incoming.clock_seconds = None;
            incoming.period = None;
            let merged = fixture_merge(vec![previous.clone()], &mut good(vec![incoming]), true);
            assert_eq!(merged[0].clock_seconds, Some(2400), "{incoming_status}");
            assert_eq!(merged[0].period, Some(1), "{incoming_status}");
            assert_eq!(
                merged[0].scoreboard_events,
                Some(vec![scoreboard_event("goal:1:10:600")]),
                "{incoming_status}"
            );
        }
    }

    #[test]
    fn score_merge_preserves_live_fields_when_daily_batch_omits_details() {
        let previous = with_live_fields(fixture("live", "live", 0, 2));
        let mut s = Snapshot {
            matches: vec![previous],
            ..Snapshot::default()
        };
        let mut stripped = fixture("live", "live", 0, 3);
        stripped.scoreboard_events = None;
        stripped.clock_seconds = None;
        stripped.period = None;
        apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![stripped]),
        );
        let saved = s.matches.iter().find(|m| m.id == "live").unwrap();
        assert_eq!(saved.home_score, Some(3));
        assert_eq!(saved.clock_seconds, Some(2400));
        assert_eq!(saved.period, Some(1));
        assert_eq!(
            saved.scoreboard_events,
            Some(vec![scoreboard_event("goal:1:10:600")])
        );
    }

    #[test]
    fn daily_placeholders_do_not_rewind_or_confirm_a_played_match() {
        for status in ["live", "halftime", "suspended", "fulltime"] {
            for placeholder in ["scheduled", "unknown"] {
                let mut played = fixture("match", status, 0, 3);
                played.score_updated_at = Some((now() - Duration::minutes(2)).to_rfc3339());
                let mut snapshot = Snapshot {
                    matches: vec![played.clone()],
                    ..Snapshot::default()
                };
                let applied = apply(
                    &mut snapshot,
                    Competition::PremierLeague,
                    FetchOutcome::default(),
                    good(vec![fixture("match", placeholder, 0, 0)]),
                );
                let saved = &snapshot.matches[0];
                assert_eq!(saved.status, status);
                assert_eq!(saved.home_score, Some(3));
                assert_eq!(saved.score_stale, active(&played));
                assert_eq!(saved.score_updated_at, played.score_updated_at);
                assert!(applied.score_ids.is_empty());
            }
        }
    }

    #[test]
    fn stale_yesterday_scheduled_daily_record_does_not_overwrite_rescheduled_fixture() {
        let rescheduled = fixture("resched", "scheduled", 5, 0);
        let mut stale_yesterday = rescheduled.clone();
        stale_yesterday.kickoff = (now() - Duration::hours(12)).to_rfc3339();
        let mut s = Snapshot::default();
        let applied = apply_league(
            &mut s,
            Competition::PremierLeague,
            good(vec![rescheduled.clone()]),
            good(vec![stale_yesterday]),
            now(),
        );
        let saved = s.matches.iter().find(|m| m.id == "resched").unwrap();
        assert_eq!(saved.kickoff, rescheduled.kickoff);
        assert_eq!(saved.status, "scheduled");
        assert!(saved.score_updated_at.is_none());
        assert!(applied.score_ids.is_empty());
    }

    #[test]
    fn fixture_only_refresh_preserves_confirmed_live_score_freshness() {
        let mut s = cached();
        let live = fixture("live", "live", 0, 2);
        apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![live]),
        );
        assert!(
            !s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .score_stale
        );
        apply(
            &mut s,
            Competition::PremierLeague,
            good(vec![
                fixture("live", "scheduled", 0, 0),
                fixture("new", "scheduled", 3, 0),
            ]),
            FetchOutcome::default(),
        );
        assert!(
            !s.matches
                .iter()
                .find(|m| m.id == "live")
                .unwrap()
                .score_stale
        );
    }

    fn clocked(
        id: &str,
        status: &str,
        score: u32,
        clock_seconds: Option<u32>,
        period: Option<u8>,
        detail: &str,
    ) -> Match {
        let mut m = fixture(id, status, 0, score);
        m.clock_seconds = clock_seconds;
        m.period = period;
        m.detail = detail.into();
        m
    }

    #[test]
    fn alert_planning_ignores_the_results_archive() {
        let mut snapshot = cached();
        snapshot.recent_results = vec![fixture("old", "fulltime", -2, 1); 154];
        let view = notification_view(&snapshot, &["live".into()]);
        assert_eq!(view.matches.len(), 2);
        assert!(view.recent_results.is_empty());
    }

    #[test]
    fn restored_partial_scores_are_pending_in_both_caches() {
        let mut s = Snapshot::default();
        let mut partial = fixture("incomplete", "fulltime", -1, 2);
        partial.away_score = None;
        partial.score_updated_at = Some(now().to_rfc3339());
        s.matches.push(partial.clone());
        s.recent_results.push(partial);
        mark_cached(&mut s);
        for row in [&s.matches[0], &s.recent_results[0]] {
            assert!(row.score_stale && row.score_updated_at.is_none());
            assert_eq!((row.home_score, row.away_score), (None, None));
        }
    }

    #[test]
    fn first_incomplete_score_is_not_confirmed_and_recovers_with_a_real_zero() {
        for status in ["live", "halftime", "fulltime"] {
            let mut s = Snapshot::default();
            let mut row = fixture("partial", status, 0, 2);
            row.away_score = None;
            let received = apply(
                &mut s,
                Competition::PremierLeague,
                FetchOutcome::default(),
                good(vec![row.clone()]),
            );
            assert!(received.score_ids.is_empty(), "{status}");
            let saved = &s.matches[0];
            assert!(saved.score_stale && saved.score_updated_at.is_none());
            assert_eq!((saved.home_score, saved.away_score), (None, None));
            row.away_score = Some(0);
            let complete = apply(
                &mut s,
                Competition::PremierLeague,
                FetchOutcome::default(),
                good(vec![row]),
            );
            assert_eq!(complete.score_ids, ["partial"]);
            assert_eq!(
                (s.matches[0].home_score, s.matches[0].away_score),
                (Some(2), Some(0))
            );
            assert!(!s.matches[0].score_stale);
        }
    }

    #[test]
    fn incomplete_live_score_does_not_erase_the_last_score_or_confirm_a_partial_pair() {
        let mut s = cached();
        let previous = s.matches[0].clone();
        let mut partial = previous.clone();
        partial.home_score = None;
        partial.away_score = Some(4);
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![partial]),
        );
        let row = s.matches.iter().find(|m| m.id == previous.id).unwrap();
        assert_eq!(
            (row.home_score, row.away_score),
            (previous.home_score, previous.away_score)
        );
        assert!(row.score_stale);
        assert!(!applied.score_ids.contains(&previous.id));
    }

    #[test]
    fn second_half_goal_in_the_first_minute_is_not_treated_as_first_half_data() {
        let mut s = Snapshot {
            matches: vec![clocked("m", "halftime", 1, Some(2700), Some(1), "HT")],
            ..Snapshot::default()
        };
        let update = clocked("m", "live", 2, Some(2730), Some(2), "46'");
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![update]),
        );
        assert_eq!(s.matches[0].home_score, Some(2));
        assert_eq!(applied.score_ids, ["m"]);
    }

    #[test]
    fn stale_cdn_regression_helper_covers_period_ht_and_clock_rules() {
        let existing = clocked("m", "live", 2, Some(4800), Some(2), "80'");
        let period_regressed = clocked("m", "live", 2, Some(4800), Some(1), "80'");
        assert!(is_stale_cdn_regression(&existing, &period_regressed));
        let clock_regressed = clocked("m", "live", 2, Some(3600), Some(2), "60'");
        assert!(is_stale_cdn_regression(&existing, &clock_regressed));
        let small_jitter = clocked("m", "live", 2, Some(4740), Some(2), "79'");
        assert!(!is_stale_cdn_regression(&existing, &small_jitter));

        let halftime = clocked("m", "halftime", 1, Some(2700), Some(2), "HT");
        let ht_live_early = clocked("m", "live", 1, Some(2700), Some(2), "45'");
        assert!(is_stale_cdn_regression(&halftime, &ht_live_early));
        let ht_live_period_one = clocked("m", "live", 1, Some(2820), Some(1), "47'");
        assert!(is_stale_cdn_regression(&halftime, &ht_live_period_one));
        let second_half = clocked("m", "live", 1, Some(2820), Some(2), "47'");
        assert!(!is_stale_cdn_regression(&halftime, &second_half));

        let fulltime = clocked("m", "fulltime", 3, Some(5400), Some(2), "FT");
        for status in ["live", "halftime", "suspended"] {
            let incoming = clocked("m", status, 1, Some(2000), Some(1), "33'");
            assert!(is_stale_cdn_regression(&fulltime, &incoming), "{status}");
        }
        let var_disallowed = clocked("m", "live", 0, Some(2460), Some(1), "41'");
        let live_first_half = clocked("m", "live", 1, Some(2400), Some(1), "40'");
        assert!(!is_stale_cdn_regression(&live_first_half, &var_disallowed));
    }

    #[test]
    fn stale_daily_live_record_does_not_rewind_confirmed_match_or_restamp_freshness() {
        let mut existing = clocked("live", "live", 2, Some(4800), Some(2), "80'");
        existing.score_updated_at = Some((now() - Duration::minutes(2)).to_rfc3339());
        let confirmed_at = existing.score_updated_at.clone();
        let mut s = Snapshot {
            matches: vec![existing],
            ..Snapshot::default()
        };
        let stale = clocked("live", "live", 2, Some(3600), Some(2), "60'");
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![stale]),
        );
        let saved = s.matches.iter().find(|m| m.id == "live").unwrap();
        assert_eq!(saved.home_score, Some(2));
        assert_eq!(saved.clock_seconds, Some(4800));
        assert_eq!(saved.period, Some(2));
        assert_eq!(saved.score_updated_at, confirmed_at);
        assert!(saved.score_stale);
        assert!(applied.score_ids.is_empty());
    }

    #[test]
    fn stale_daily_live_record_does_not_rewind_fulltime_or_restamp_freshness() {
        let mut existing = clocked("live", "fulltime", 3, Some(5400), Some(2), "FT");
        existing.score_updated_at = Some((now() - Duration::minutes(2)).to_rfc3339());
        let confirmed_at = existing.score_updated_at.clone();
        let mut s = Snapshot {
            matches: vec![existing],
            ..Snapshot::default()
        };
        let stale = clocked("live", "live", 1, Some(2000), Some(1), "33'");
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![stale]),
        );
        let saved = s.matches.iter().find(|m| m.id == "live").unwrap();
        assert_eq!(saved.status, "fulltime");
        assert_eq!(saved.home_score, Some(3));
        assert_eq!(saved.score_updated_at, confirmed_at);
        assert!(applied.score_ids.is_empty());
    }

    #[test]
    fn var_disallowed_goal_with_advancing_clock_is_accepted_not_treated_as_stale() {
        for incoming_clock in [2400, 2460] {
            let mut existing = clocked("live", "live", 1, Some(2400), Some(1), "40'");
            existing.score_updated_at = Some((now() - Duration::minutes(2)).to_rfc3339());
            let mut s = Snapshot {
                matches: vec![existing],
                ..Snapshot::default()
            };
            let disallowed = clocked("live", "live", 0, Some(incoming_clock), Some(1), "41'");
            let applied = apply(
                &mut s,
                Competition::PremierLeague,
                FetchOutcome::default(),
                good(vec![disallowed]),
            );
            let saved = s.matches.iter().find(|m| m.id == "live").unwrap();
            assert_eq!(saved.home_score, Some(0), "clock {incoming_clock}");
            assert_eq!(applied.score_ids, vec!["live"]);
            assert_eq!(saved.score_updated_at, Some(now().to_rfc3339()));
            assert!(!saved.score_stale);
        }
    }

    #[test]
    fn stale_guard_ignores_a_different_kickoff_for_the_same_id() {
        let existing = clocked("live", "fulltime", 3, Some(5400), Some(2), "FT");
        let mut s = Snapshot {
            matches: vec![existing],
            ..Snapshot::default()
        };
        let mut incoming = clocked("live", "live", 1, Some(2000), Some(1), "33'");
        incoming.kickoff = (now() + Duration::days(1)).to_rfc3339();
        let applied = apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![incoming]),
        );
        assert_eq!(applied.score_ids, vec!["live"]);
        assert_eq!(s.matches[0].status, "live");
    }

    #[test]
    fn period_carry_forward_respects_minute_bands_in_daily_scores() {
        let cases = [
            (Some(1), Some(2400), "40'", Some(2760), "46'", None),
            (Some(2), Some(3600), "60'", Some(3720), "62'", Some(2)),
            (Some(4), Some(6600), "110'", Some(6720), "112'", Some(4)),
            (Some(3), Some(6300), "105'", Some(6360), "106'", None),
        ];
        for (prev_period, prev_clock, prev_detail, clock, detail, expected) in cases {
            let previous = clocked("live", "live", 2, prev_clock, prev_period, prev_detail);
            let mut s = Snapshot {
                matches: vec![previous],
                ..Snapshot::default()
            };
            let incoming = clocked("live", "live", 2, clock, None, detail);
            apply(
                &mut s,
                Competition::PremierLeague,
                FetchOutcome::default(),
                good(vec![incoming]),
            );
            assert_eq!(
                s.matches[0].period, expected,
                "period {prev_period:?} onto {detail}"
            );
        }
        let previous = clocked("live", "live", 2, Some(3600), Some(2), "60'");
        let mut s = Snapshot {
            matches: vec![previous],
            ..Snapshot::default()
        };
        let incoming = clocked("live", "live", 2, None, None, "live");
        apply(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            good(vec![incoming]),
        );
        assert_eq!(s.matches[0].period, Some(2));
    }

    #[test]
    fn period_carry_forward_respects_minute_bands_in_fixture_merge() {
        let previous = clocked("live", "live", 2, Some(6300), Some(3), "105'");
        let incoming = clocked("live", "live", 2, Some(6360), None, "106'");
        let merged = fixture_merge(vec![previous], &mut good(vec![incoming]), true);
        assert_eq!(merged[0].period, None);

        let previous = clocked("live", "live", 2, Some(6300), Some(3), "105'");
        let incoming = clocked("live", "live", 2, Some(6240), None, "104'");
        let merged = fixture_merge(vec![previous], &mut good(vec![incoming]), true);
        assert_eq!(merged[0].period, Some(3));
    }
}
