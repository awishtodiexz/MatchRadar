//! Provider backoff is a deadline, so UI wakes cannot bypass Retry-After.
use crate::model::{Competition, Match, Snapshot};
use chrono::{DateTime, Utc};
use std::time::{Duration, Instant};
#[derive(Default)]
pub struct RequestGate {
    deferred: Option<(Instant, Duration)>,
}
impl RequestGate {
    pub fn remaining(&self, now: Instant) -> Option<Duration> {
        self.deferred
            .and_then(|(started, delay)| delay.checked_sub(now.saturating_duration_since(started)))
            .filter(|d| !d.is_zero())
    }
    pub fn defer(&mut self, now: Instant, seconds: u64) {
        self.deferred = Some((now, Duration::from_secs(seconds)));
    }
    pub fn clear(&mut self) {
        self.deferred = None;
    }
}
// Chunk sleeping, not the server deadline: even an absurd header cannot overflow a timer.
pub fn sleep_chunk(delay: Duration) -> Duration {
    delay.min(Duration::from_secs(86400))
}
// A deferred wake must come back around promptly: each chunk re-runs
// revalidate so baselines stay inside the alert freshness windows and kickoff
// reminders are planned as their windows open mid-deferral. Sleeping the whole
// Retry-After would let a goal scored during the deferral expire unseen.
pub fn deferred_sleep(delay: Duration) -> Duration {
    delay.min(Duration::from_secs(LIVE_RETRY_FLOOR_SECONDS))
}
// The combined aggregate is the max across leagues: borrowing it for a league
// that already has its own status row suppresses that league's fixture retry for
// up to six hours when the other league alone stays fresh.
pub fn fixtures_due(snapshot: &Snapshot, league: Competition, now: DateTime<Utc>) -> bool {
    let per_league = snapshot
        .league_status
        .get(league.slug())
        .and_then(|status| status.fixture_updated_at.clone());
    let legacy = (league == Competition::PremierLeague && snapshot.league_status.is_empty())
        .then(|| snapshot.fixture_updated_at.clone())
        .flatten();
    per_league
        .or(legacy)
        .and_then(|value| DateTime::parse_from_rfc3339(&value).ok())
        .is_none_or(|updated| {
            let minutes = now
                .signed_duration_since(updated.with_timezone(&Utc))
                .num_minutes();
            // A clock rollback can put the stored timestamp in the future; treat it
            // as due instead of suppressing fixtures until the window catches up.
            !(0..360).contains(&minutes)
        })
}
#[cfg(test)]
pub fn scores_due(snapshot: &Snapshot, league: Competition, now: DateTime<Utc>) -> bool {
    let per_league = snapshot
        .league_status
        .get(league.slug())
        .and_then(|status| status.updated_at.clone());
    let legacy = (league == Competition::PremierLeague && snapshot.league_status.is_empty())
        .then(|| snapshot.updated_at.clone())
        .flatten();
    let Some(updated) = per_league.or(legacy) else {
        return true;
    };
    let Ok(updated) = DateTime::parse_from_rfc3339(&updated) else {
        return true;
    };
    let updated = updated.with_timezone(&Utc);
    if updated > now {
        return true;
    }
    let league_matches: Vec<_> = snapshot
        .matches
        .iter()
        .filter(|m| m.league == league)
        .cloned()
        .collect();
    let cadence = base_poll_seconds(&league_matches, now);
    let margin = (cadence / 5).min(5);
    now.signed_duration_since(updated).num_seconds() >= cadence.saturating_sub(margin) as i64
}
pub fn failure_delay(failures: u32, retry_after: Option<u64>) -> u64 {
    // A server-requested cooldown is honoured, but a bogus header must not freeze
    // updates for days. 60s..1h keeps Retry-After useful and recoverable.
    retry_after.map(|s| s.clamp(60, 3600)).unwrap_or_else(|| {
        60u64
            .saturating_mul(2u64.saturating_pow(failures.min(5)))
            .min(3600)
    })
}
/// Score-fetch retry delay. While matches poll at the live cadence, cap
/// transport-error backoff at 30s so retries neither hammer a down network at
/// 10s nor push the next poll past the five-minute alert baseline window.
/// A server-requested Retry-After is still honoured as-is.
pub fn score_delay(failures: u32, retry_after: Option<u64>, live_cadence: bool) -> u64 {
    let delay = failure_delay(failures, retry_after);
    if live_cadence && retry_after.is_none() {
        delay.min(LIVE_RETRY_FLOOR_SECONDS)
    } else {
        delay
    }
}
/// The 10-second cadence used while a match is live, at halftime, or a
/// kickoff has just passed unconfirmed (aligned above ESPN's 6s CDN TTL).
pub const LIVE_CADENCE_SECONDS: u64 = 10;

/// Cap for transport-error retries and rate-limit deferral re-checks while
/// matches are live: stays well inside the five-minute alert baseline window.
pub const LIVE_RETRY_FLOOR_SECONDS: u64 = 30;

/// A kickoff that has passed while the provider still reports the match as
/// scheduled is about to start (ESPN often flips state minutes late). Keep
/// polling at live cadence through this window so the start and early goals
/// are observed with a fresh baseline.
const KICKOFF_PENDING_HOURS: i64 = 3;

/// Base poll interval in seconds before reminder and retry adjustments.
pub fn base_poll_seconds(matches: &[Match], now: DateTime<Utc>) -> u64 {
    let kickoff = |m: &Match| {
        DateTime::parse_from_rfc3339(&m.kickoff)
            .ok()
            .map(|d| d.with_timezone(&Utc))
    };
    let pending_kickoff = |m: &Match| {
        m.status == "scheduled"
            && kickoff(m).is_some_and(|k| {
                k <= now && now - k <= chrono::Duration::hours(KICKOFF_PENDING_HOURS)
            })
    };
    if matches
        .iter()
        .any(|m| matches!(m.status.as_str(), "live" | "halftime") || pending_kickoff(m))
    {
        LIVE_CADENCE_SECONDS
    } else if matches.iter().any(|m| {
        // A suspended game can resume at any time; check it at the matchday rate.
        m.status == "suspended"
            || kickoff(m).is_some_and(|k| {
                let secs = (k - now).num_seconds();
                secs > 0 && secs < 24 * 3600
            })
    }) {
        300
    } else {
        1800
    }
}

/// How long the poller sleeps. Waiting out a full matchday interval that starts
/// just before kickoff would show the match as unstarted for up to five minutes,
/// so wake at the kickoff instead. Kickoffs more than a day away never shorten it.
#[cfg(test)]
pub fn poll_delay_seconds(matches: &[Match], now: DateTime<Utc>) -> u64 {
    matches
        .iter()
        .filter(|m| m.status == "scheduled")
        .filter_map(|m| DateTime::parse_from_rfc3339(&m.kickoff).ok())
        .filter_map(|kickoff| u64::try_from((kickoff.with_timezone(&Utc) - now).num_seconds()).ok())
        .filter(|seconds| *seconds > 0)
        .map(|seconds| seconds + 1)
        .fold(base_poll_seconds(matches, now), u64::min)
}

/// Sort key: leagues with a match in play go first, so a slow or failing idle league can
/// never hold back a live score.
#[cfg(test)]
pub fn idle_league(snapshot: &Snapshot, league: Competition) -> bool {
    !snapshot
        .matches
        .iter()
        .any(|m| m.league == league && matches!(m.status.as_str(), "live" | "halftime"))
}

/// Adaptive poll intervals in seconds. Every live value stays above ESPN's
/// ~6s CDN TTL; the halftime and hidden tiers exist to cut requests that
/// cannot change the scoreboard.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PollIntervals {
    pub live_visible_secs: u64,
    pub live_halftime_secs: u64,
    pub live_hidden_followed_secs: u64,
    pub live_hidden_unfollowed_secs: u64,
    pub matchday_secs: u64,
    pub idle_secs: u64,
    pub live_retry_floor_secs: u64,
}
impl Default for PollIntervals {
    fn default() -> Self {
        Self {
            live_visible_secs: 10,
            live_halftime_secs: 25,
            live_hidden_followed_secs: 15,
            live_hidden_unfollowed_secs: 60,
            matchday_secs: 300,
            idle_secs: 1800,
            live_retry_floor_secs: 30,
        }
    }
}

/// Caller-supplied context for adaptive polling. The default is the
/// conservative visible baseline, so unconfigured callers match the fixed
/// cadence exactly.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PollContext {
    pub app_visible: bool,
    pub ticker_active: bool,
    pub open_live_match_id: Option<String>,
    pub followed_ids: Vec<String>,
    pub subscribed_match_ids: Vec<String>,
    pub consecutive_errors: u32,
    pub rate_limited: bool,
}
impl Default for PollContext {
    fn default() -> Self {
        Self {
            app_visible: true,
            ticker_active: false,
            open_live_match_id: None,
            followed_ids: Vec::new(),
            subscribed_match_ids: Vec::new(),
            consecutive_errors: 0,
            rate_limited: false,
        }
    }
}
#[cfg(test)]
impl PollContext {
    pub fn visible() -> Self {
        Self::default()
    }
    pub fn hidden() -> Self {
        Self {
            app_visible: false,
            ..Self::default()
        }
    }
}
fn kickoff_of(m: &Match) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(&m.kickoff)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}
fn pending_kickoff(m: &Match, now: DateTime<Utc>) -> bool {
    m.status == "scheduled"
        && kickoff_of(m)
            .is_some_and(|k| k <= now && now - k <= chrono::Duration::hours(KICKOFF_PENDING_HOURS))
}
fn in_play(m: &Match, now: DateTime<Utc>) -> bool {
    matches!(m.status.as_str(), "live" | "halftime") || pending_kickoff(m, now)
}
fn actively_playing(m: &Match, now: DateTime<Utc>) -> bool {
    m.status == "live" || pending_kickoff(m, now)
}
fn followed_or_subscribed(m: &Match, ctx: &PollContext) -> bool {
    ctx.subscribed_match_ids.iter().any(|id| id == &m.id)
        || ctx
            .followed_ids
            .iter()
            .any(|id| id == &m.id || id == &m.home.id || id == &m.away.id)
}
fn open_in_play(matches: &[Match], now: DateTime<Utc>, ctx: &PollContext) -> bool {
    ctx.open_live_match_id
        .as_ref()
        .is_some_and(|id| matches.iter().any(|m| &m.id == id && in_play(m, now)))
}
fn at_least_one(v: u64) -> u64 {
    v.max(1)
}

/// Adaptive base interval. Priority: rate-limit floor, error backoff, an open
/// live Match Centre, hidden-unfollowed relaxation, halftime-only relaxation,
/// hidden-followed, then the visible/ticker live cadence. The hidden-unfollowed
/// tier outranks halftime so a tray-hidden game nobody follows never polls
/// faster at 25s than it did during play at 60s, while a followed halftime
/// game still relaxes to 25s.
pub fn adaptive_base_poll_seconds(
    matches: &[Match],
    now: DateTime<Utc>,
    ctx: &PollContext,
    intervals: &PollIntervals,
) -> u64 {
    if ctx.rate_limited {
        return at_least_one(intervals.live_retry_floor_secs);
    }
    if !matches.iter().any(|m| in_play(m, now)) {
        let base = if matches.iter().any(|m| {
            m.status == "suspended"
                || kickoff_of(m).is_some_and(|k| {
                    let secs = (k - now).num_seconds();
                    secs > 0 && secs < 24 * 3600
                })
        }) {
            at_least_one(intervals.matchday_secs)
        } else {
            at_least_one(intervals.idle_secs)
        };
        return if ctx.consecutive_errors > 0 {
            failure_delay(ctx.consecutive_errors, None).max(base)
        } else {
            base
        };
    }
    if ctx.consecutive_errors > 0 {
        return score_delay(ctx.consecutive_errors, None, true)
            .max(at_least_one(intervals.live_retry_floor_secs));
    }
    if open_in_play(matches, now, ctx) {
        return at_least_one(intervals.live_visible_secs);
    }
    let visible_or_ticker = ctx.app_visible || ctx.ticker_active;
    let followed_in_play = matches
        .iter()
        .filter(|m| in_play(m, now))
        .any(|m| followed_or_subscribed(m, ctx));
    if !visible_or_ticker && !followed_in_play {
        return at_least_one(intervals.live_hidden_unfollowed_secs);
    }
    let halftime_only = matches.iter().any(|m| m.status == "halftime")
        && !matches.iter().any(|m| actively_playing(m, now));
    if halftime_only {
        return at_least_one(intervals.live_halftime_secs);
    }
    if !visible_or_ticker {
        return at_least_one(intervals.live_hidden_followed_secs);
    }
    at_least_one(intervals.live_visible_secs)
}

/// Like [`poll_delay_seconds`], but on the adaptive base, so an imminent
/// kickoff still wakes the poller promptly instead of a full interval later.
pub fn adaptive_poll_delay_seconds(
    matches: &[Match],
    now: DateTime<Utc>,
    ctx: &PollContext,
    intervals: &PollIntervals,
) -> u64 {
    matches
        .iter()
        .filter(|m| m.status == "scheduled")
        .filter_map(|m| DateTime::parse_from_rfc3339(&m.kickoff).ok())
        .filter_map(|kickoff| u64::try_from((kickoff.with_timezone(&Utc) - now).num_seconds()).ok())
        .filter(|seconds| *seconds > 0)
        .map(|seconds| seconds + 1)
        .fold(
            adaptive_base_poll_seconds(matches, now, ctx, intervals),
            u64::min,
        )
}

pub fn reminder_delay(snapshot: &Snapshot, m: &Match, now: DateTime<Utc>) -> Option<Duration> {
    if m.status != "scheduled" || m.detail == "Delayed" || m.score_stale {
        return None;
    }
    let settings = &snapshot.settings;
    let enabled = settings.match_alerts.get(&m.id).map_or_else(
        || {
            settings.reminders
                && (settings.favorites.contains(&m.home.id)
                    || settings.favorites.contains(&m.away.id))
        },
        |alert| alert.enabled,
    );
    if !enabled {
        return None;
    }
    let kickoff = kickoff_of(m)?;
    if kickoff <= now {
        return None;
    }
    let planned = snapshot
        .alert_baselines
        .get(&m.id)
        .and_then(|baseline| baseline.reminder_kickoff.as_deref());
    if planned
        .and_then(|at| DateTime::parse_from_rfc3339(at).ok())
        .is_some_and(|at| at == kickoff)
        || (planned.is_none()
            && snapshot
                .sent_notifications
                .contains(&format!("{}:reminder", m.id)))
    {
        return None;
    }
    let window = chrono::Duration::minutes(i64::from(settings.reminder_minutes.min(120)));
    Some((kickoff - now - window).to_std().unwrap_or_default())
}

pub fn score_checks(
    snapshot: &Snapshot,
    now: DateTime<Utc>,
    ctx: &PollContext,
    intervals: &PollIntervals,
    failures: &[u32; Competition::ALL.len()],
) -> [bool; Competition::ALL.len()] {
    let mut ctx = ctx.clone();
    std::array::from_fn(|index| {
        ctx.consecutive_errors = failures[index];
        adaptive_scores_due(snapshot, Competition::ALL[index], now, &ctx, intervals)
    })
}

/// Per-league due check on the adaptive cadence. A rate-limited host never
/// reports due, so the caller's `RequestGate` deferral is the only clock.
pub fn adaptive_scores_due(
    snapshot: &Snapshot,
    league: Competition,
    now: DateTime<Utc>,
    ctx: &PollContext,
    intervals: &PollIntervals,
) -> bool {
    if ctx.rate_limited {
        return false;
    }
    let per_league = snapshot
        .league_status
        .get(league.slug())
        .and_then(|status| status.updated_at.clone());
    let legacy = (league == Competition::PremierLeague && snapshot.league_status.is_empty())
        .then(|| snapshot.updated_at.clone())
        .flatten();
    let Some(updated) = per_league.or(legacy) else {
        return true;
    };
    let Ok(updated) = DateTime::parse_from_rfc3339(&updated) else {
        return true;
    };
    let updated = updated.with_timezone(&Utc);
    if updated > now {
        return true;
    }
    let league_matches: Vec<_> = snapshot
        .matches
        .iter()
        .filter(|m| m.league == league)
        .cloned()
        .collect();
    let cadence = adaptive_base_poll_seconds(&league_matches, now, ctx, intervals);
    let margin = (cadence / 5).min(5);
    now.signed_duration_since(updated).num_seconds() >= cadence.saturating_sub(margin) as i64
}

/// Sort key for poll order, ascending: (0) league of the open live Match
/// Centre, (1) league with a followed/subscribed live match, (2) any other
/// live/halftime league, (3) idle league (second element mirrors
/// [`idle_league`]).
pub fn league_priority_key(
    snapshot: &Snapshot,
    league: Competition,
    ctx: &PollContext,
) -> (u8, bool) {
    let live: Vec<&Match> = snapshot
        .matches
        .iter()
        .filter(|m| m.league == league && matches!(m.status.as_str(), "live" | "halftime"))
        .collect();
    if ctx
        .open_live_match_id
        .as_ref()
        .is_some_and(|id| live.iter().any(|m| &m.id == id))
    {
        return (0, false);
    }
    if live.iter().any(|m| followed_or_subscribed(m, ctx)) {
        return (1, false);
    }
    if !live.is_empty() {
        return (2, false);
    }
    (3, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn at(status: &str, minutes_from_now: i64, now: DateTime<Utc>) -> Match {
        let mut m = crate::demo::mock().remove(0);
        m.status = status.into();
        m.kickoff = (now + chrono::Duration::minutes(minutes_from_now)).to_rfc3339();
        m
    }
    #[test]
    fn passed_kickoff_still_marked_scheduled_polls_at_live_cadence() {
        let now = Utc::now();
        // Regression: this used to fall through to the 30-minute idle interval.
        assert_eq!(base_poll_seconds(&[at("scheduled", -2, now)], now), 10);
        assert_eq!(base_poll_seconds(&[at("scheduled", -170, now)], now), 10);
        assert_eq!(base_poll_seconds(&[at("scheduled", 0, now)], now), 10);
        // A stale leftover far past kickoff does not pin the poller at 60s.
        assert_eq!(base_poll_seconds(&[at("scheduled", -200, now)], now), 1800);
        // Postponed games are not about to start.
        assert_eq!(base_poll_seconds(&[at("postponed", -2, now)], now), 1800);
    }
    #[test]
    fn the_poller_wakes_at_the_next_kickoff_instead_of_a_full_interval_later() {
        let now = Utc::now();
        // Regression: a poll two minutes before kickoff slept 300s and showed the
        // match as unstarted until three minutes in.
        let wait = poll_delay_seconds(&[at("scheduled", 2, now)], now);
        assert!((119..=121).contains(&wait), "{wait}");
        assert_eq!(poll_delay_seconds(&[at("scheduled", 120, now)], now), 300);
        assert_eq!(poll_delay_seconds(&[at("postponed", 2, now)], now), 300);
        assert_eq!(poll_delay_seconds(&[at("scheduled", -2, now)], now), 10);
        assert_eq!(
            poll_delay_seconds(&[at("live", -20, now), at("scheduled", 2, now)], now),
            10
        );
    }
    #[test]
    fn leagues_in_play_are_fetched_before_idle_ones() {
        let now = Utc::now();
        let mut playing = at("live", -20, now);
        playing.league = Competition::Ligue1;
        let s = Snapshot {
            matches: vec![playing, at("scheduled", 120, now)],
            ..Snapshot::default()
        };
        let mut order = Competition::ALL;
        order.sort_by_key(|league| idle_league(&s, *league));
        assert_eq!(order[0], Competition::Ligue1);
    }
    #[test]
    fn all_competitions_polls_every_live_league_at_live_cadence() {
        let now = Utc::now();
        let mut s = Snapshot::default();
        s.settings.competition_view = crate::model::CompetitionView::All;
        s.settings.favorites.clear();
        let live = [
            Competition::LaLiga,
            Competition::Ligue1,
            Competition::SerieA,
        ];
        s.matches = live
            .iter()
            .map(|league| {
                let mut m = at("live", -20, now);
                m.id = league.slug().into();
                m.league = *league;
                m
            })
            .collect();
        for league in Competition::ALL {
            s.league_status.insert(
                league.slug().into(),
                crate::model::LeagueStatus {
                    updated_at: Some((now - chrono::Duration::seconds(60)).to_rfc3339()),
                    ..crate::model::LeagueStatus::default()
                },
            );
        }
        let due: Vec<_> = Competition::ALL
            .into_iter()
            .filter(|league| crate::league_expansion::should_poll(*league, &s))
            .filter(|league| scores_due(&s, *league, now))
            .collect();
        assert_eq!(due.len(), live.len());
        assert!(live.iter().all(|league| due.contains(league)));
    }
    #[test]
    fn base_cadence_by_state() {
        let now = Utc::now();
        assert_eq!(base_poll_seconds(&[at("live", -20, now)], now), 10);
        assert_eq!(base_poll_seconds(&[at("halftime", -50, now)], now), 10);
        assert_eq!(base_poll_seconds(&[at("scheduled", 120, now)], now), 300);
        assert_eq!(base_poll_seconds(&[at("suspended", -300, now)], now), 300);
        assert_eq!(
            base_poll_seconds(&[at("scheduled", 3 * 24 * 60, now)], now),
            1800
        );
        assert_eq!(base_poll_seconds(&[at("fulltime", -120, now)], now), 1800);
        assert_eq!(base_poll_seconds(&[], now), 1800);
    }
    #[test]
    fn scores_due_uses_each_leagues_own_cadence() {
        let now = Utc::now();
        let mut s = Snapshot::default();
        let mut ucl = at("live", -20, now);
        ucl.league = Competition::ChampionsLeague;
        let pl = at("fulltime", -120, now);
        s.matches = vec![ucl, pl];
        for league in Competition::ALL {
            s.league_status.insert(
                league.slug().into(),
                crate::model::LeagueStatus {
                    updated_at: Some(now.to_rfc3339()),
                    ..crate::model::LeagueStatus::default()
                },
            );
        }
        assert!(!scores_due(
            &s,
            Competition::ChampionsLeague,
            now + chrono::Duration::seconds(5)
        ));
        assert!(scores_due(
            &s,
            Competition::ChampionsLeague,
            now + chrono::Duration::seconds(10)
        ));
        assert!(!scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(60)
        ));
        assert!(!scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(1790)
        ));
        assert!(scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(1800)
        ));
    }

    #[test]
    fn scores_due_uses_matchday_cadence_and_recovers_bad_timestamps() {
        let now = Utc::now();
        let mut s = Snapshot::default();
        assert!(scores_due(&s, Competition::PremierLeague, now));
        s.matches = vec![at("scheduled", 120, now)];
        s.league_status.insert(
            Competition::PremierLeague.slug().into(),
            crate::model::LeagueStatus {
                updated_at: Some(now.to_rfc3339()),
                ..crate::model::LeagueStatus::default()
            },
        );
        assert!(!scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(240)
        ));
        assert!(scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(300)
        ));
        s.league_status
            .get_mut(Competition::PremierLeague.slug())
            .unwrap()
            .updated_at = Some("not a timestamp".into());
        assert!(scores_due(&s, Competition::PremierLeague, now));
        s.league_status
            .get_mut(Competition::PremierLeague.slug())
            .unwrap()
            .updated_at = Some((now + chrono::Duration::minutes(1)).to_rfc3339());
        assert!(scores_due(&s, Competition::PremierLeague, now));
    }

    #[test]
    fn scores_due_uses_legacy_premier_league_timestamp_only_without_rows() {
        let now = Utc::now();
        let s = Snapshot {
            updated_at: Some(now.to_rfc3339()),
            ..Snapshot::default()
        };
        assert!(!scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(60)
        ));
        assert!(scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(1800)
        ));
        assert!(scores_due(
            &s,
            Competition::ChampionsLeague,
            now + chrono::Duration::seconds(1800)
        ));
    }

    #[test]
    fn wakes_and_mode_changes_do_not_advance_deadline() {
        let now = Instant::now();
        let mut gate = RequestGate::default();
        gate.defer(now, 7200);
        assert_eq!(
            gate.remaining(now + Duration::from_secs(60)),
            Some(Duration::from_secs(7140))
        );
        assert!(gate.remaining(now + Duration::from_secs(7200)).is_none());
        gate.clear();
        assert!(gate.remaining(now).is_none());
    }
    #[test]
    fn backoff_is_bounded_but_server_deadline_is_not_shortened() {
        assert_eq!(failure_delay(1, None), 120);
        assert_eq!(failure_delay(100, None), 1920);
        assert_eq!(failure_delay(2, Some(600)), 600);
        assert_eq!(failure_delay(2, Some(7200)), 3600);
        assert_eq!(failure_delay(2, Some(0)), 60);
    }
    #[test]
    fn fixtures_due_ignores_the_other_leagues_freshness() {
        let now = Utc::now();
        let mut s = Snapshot::default();
        s.league_status.insert(
            Competition::PremierLeague.slug().into(),
            crate::model::LeagueStatus::default(),
        );
        // The combined aggregate is fresh from UCL, but PL's own row has no
        // fixture timestamp after its month query failed. The aggregate must
        // not suppress PL's retry for the six-hour fixture window.
        s.fixture_updated_at = Some((now - chrono::Duration::minutes(1)).to_rfc3339());
        assert!(fixtures_due(&s, Competition::PremierLeague, now));
    }
    #[test]
    fn live_score_backoff_stays_within_alert_baseline_window() {
        // Regression: two transport failures used to back scores off 120s then
        // 240s, pushing the next poll past alerts::fresh_score's five-minute
        // baseline and swallowing a goal scored during the outage.
        assert_eq!(score_delay(1, None, true), 30);
        assert_eq!(score_delay(2, None, true), 30);
        // Off the live cadence the full backoff still applies.
        assert_eq!(score_delay(2, None, false), 240);
        // A server-requested cooldown is honoured even while live.
        assert_eq!(score_delay(1, Some(600), true), 600);
    }
    #[test]
    fn deferred_wakes_rechunk_to_the_live_cadence() {
        // A long Retry-After must still return to the deferred branch every
        // minute so baselines re-warm and reminder windows get planned; sleeping
        // the whole deferral let a mid-deferral goal expire unseen.
        assert_eq!(
            deferred_sleep(Duration::from_secs(3600)),
            Duration::from_secs(30)
        );
        assert_eq!(
            deferred_sleep(Duration::from_secs(300)),
            Duration::from_secs(30)
        );
        // The tail of a deferral sleeps only what remains, never past the deadline.
        assert_eq!(
            deferred_sleep(Duration::from_secs(20)),
            Duration::from_secs(20)
        );
    }
    #[test]
    fn huge_headers_do_not_overflow_timers_or_erase_cooldown() {
        let now = Instant::now();
        let mut gate = RequestGate::default();
        gate.defer(now, u64::MAX);
        assert!(gate.remaining(now).is_some());
        assert_eq!(
            sleep_chunk(gate.remaining(now).unwrap()),
            Duration::from_secs(86400)
        );
    }
    fn league_match(
        league: Competition,
        id: &str,
        status: &str,
        now: DateTime<Utc>,
        home_id: &str,
    ) -> Match {
        let mut m = at(status, -20, now);
        m.league = league;
        m.id = id.into();
        m.home.id = home_id.into();
        m
    }
    #[test]
    fn adaptive_defaults_match_the_spec_and_default_context_is_visible() {
        let iv = PollIntervals::default();
        assert_eq!(iv.live_visible_secs, 10);
        assert_eq!(iv.live_halftime_secs, 25);
        assert_eq!(iv.live_hidden_followed_secs, 15);
        assert_eq!(iv.live_hidden_unfollowed_secs, 60);
        assert_eq!(iv.matchday_secs, 300);
        assert_eq!(iv.idle_secs, 1800);
        assert_eq!(iv.live_retry_floor_secs, 30);
        assert!(PollContext::default().app_visible);
        assert!(PollContext::visible().app_visible);
        assert!(!PollContext::hidden().app_visible);
        // Every live tier stays above ESPN's ~6s CDN TTL.
        assert!(iv.live_visible_secs > 6 && iv.live_hidden_followed_secs > 6);
    }
    #[test]
    fn adaptive_visible_ticker_and_open_centre_stay_at_live_cadence() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        let live = [league_match(
            Competition::PremierLeague,
            "a",
            "live",
            now,
            "h1",
        )];
        assert_eq!(
            adaptive_base_poll_seconds(&live, now, &PollContext::visible(), &iv),
            10
        );
        let mut ticker = PollContext::hidden();
        ticker.ticker_active = true;
        assert_eq!(adaptive_base_poll_seconds(&live, now, &ticker, &iv), 10);
        let mut open = PollContext::hidden();
        open.open_live_match_id = Some("a".into());
        assert_eq!(adaptive_base_poll_seconds(&live, now, &open, &iv), 10);
        // An open halftime Match Centre is not relaxed to the halftime tier.
        let ht = [league_match(
            Competition::PremierLeague,
            "a",
            "halftime",
            now,
            "h1",
        )];
        assert_eq!(adaptive_base_poll_seconds(&ht, now, &open, &iv), 10);
    }
    #[test]
    fn adaptive_halftime_only_relaxes_unless_play_or_pending_kickoff() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        let ctx = PollContext::visible();
        let ht = [league_match(
            Competition::PremierLeague,
            "a",
            "halftime",
            now,
            "h1",
        )];
        assert_eq!(adaptive_base_poll_seconds(&ht, now, &ctx, &iv), 25);
        let mixed = [
            league_match(Competition::PremierLeague, "a", "halftime", now, "h1"),
            league_match(Competition::LaLiga, "b", "live", now, "h2"),
        ];
        assert_eq!(adaptive_base_poll_seconds(&mixed, now, &ctx, &iv), 10);
        let pending = [
            league_match(Competition::PremierLeague, "a", "halftime", now, "h1"),
            at("scheduled", -2, now),
        ];
        assert_eq!(adaptive_base_poll_seconds(&pending, now, &ctx, &iv), 10);
    }
    #[test]
    fn adaptive_hidden_tiers_split_on_followed_and_subscribed() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        let live = [league_match(
            Competition::PremierLeague,
            "a",
            "live",
            now,
            "fav",
        )];
        assert_eq!(
            adaptive_base_poll_seconds(&live, now, &PollContext::hidden(), &iv),
            60
        );
        let mut followed = PollContext::hidden();
        followed.followed_ids = vec!["fav".into()];
        assert_eq!(adaptive_base_poll_seconds(&live, now, &followed, &iv), 15);
        let mut subscribed = PollContext::hidden();
        subscribed.subscribed_match_ids = vec!["a".into()];
        assert_eq!(adaptive_base_poll_seconds(&live, now, &subscribed, &iv), 15);
        // Hidden followed relaxes at halftime; hidden unfollowed never speeds up.
        let ht = [league_match(
            Competition::PremierLeague,
            "a",
            "halftime",
            now,
            "fav",
        )];
        assert_eq!(adaptive_base_poll_seconds(&ht, now, &followed, &iv), 25);
        assert_eq!(
            adaptive_base_poll_seconds(&ht, now, &PollContext::hidden(), &iv),
            60
        );
    }
    #[test]
    fn adaptive_non_live_uses_matchday_and_idle_intervals() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        assert_eq!(
            adaptive_base_poll_seconds(
                &[at("scheduled", 120, now)],
                now,
                &PollContext::hidden(),
                &iv
            ),
            300
        );
        assert_eq!(
            adaptive_base_poll_seconds(
                &[at("suspended", -30, now)],
                now,
                &PollContext::visible(),
                &iv
            ),
            300
        );
        assert_eq!(
            adaptive_base_poll_seconds(
                &[at("scheduled", 3 * 24 * 60, now)],
                now,
                &PollContext::visible(),
                &iv
            ),
            1800
        );
        assert_eq!(
            adaptive_base_poll_seconds(&[], now, &PollContext::visible(), &iv),
            1800
        );
    }
    #[test]
    fn adaptive_poll_delay_still_wakes_for_imminent_kickoff() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        let wait = adaptive_poll_delay_seconds(
            &[at("scheduled", 2, now)],
            now,
            &PollContext::visible(),
            &iv,
        );
        assert!((119..=121).contains(&wait), "{wait}");
        assert_eq!(
            adaptive_poll_delay_seconds(
                &[league_match(
                    Competition::PremierLeague,
                    "a",
                    "live",
                    now,
                    "h"
                )],
                now,
                &PollContext::visible(),
                &iv,
            ),
            10
        );
        // Halftime relaxation must not swallow a kickoff seconds away.
        let mut soon = at("scheduled", 0, now);
        soon.kickoff = (now + chrono::Duration::seconds(10)).to_rfc3339();
        let ht = [
            league_match(Competition::PremierLeague, "a", "halftime", now, "h"),
            soon,
        ];
        assert_eq!(
            adaptive_poll_delay_seconds(&ht, now, &PollContext::visible(), &iv),
            11
        );
    }
    #[test]
    fn a_failed_league_does_not_slow_the_other_live_matches() {
        let now = Utc::now();
        let mut snapshot = Snapshot::default();
        for league in Competition::ALL {
            snapshot
                .matches
                .push(league_match(league, league.slug(), "live", now, "h"));
            snapshot.league_status.insert(
                league.slug().into(),
                crate::model::LeagueStatus {
                    updated_at: Some((now - chrono::Duration::seconds(10)).to_rfc3339()),
                    ..Default::default()
                },
            );
        }
        let checks = score_checks(
            &snapshot,
            now,
            &PollContext::visible(),
            &PollIntervals::default(),
            &[0, 0, 0, 3, 0, 0],
        );
        assert_eq!(checks, [true, true, true, false, true, true]);
    }

    #[test]
    fn five_minute_reminders_wake_at_the_window_even_between_matchday_polls() {
        let now = Utc::now();
        let mut snapshot = Snapshot::default();
        let m = at("scheduled", 7, now);
        snapshot.settings.reminder_minutes = 5;
        snapshot.settings.reminders = true;
        snapshot.settings.favorites = vec![m.home.id.clone()];
        snapshot.matches.push(m);
        assert_eq!(
            reminder_delay(&snapshot, &snapshot.matches[0], now),
            Some(Duration::from_secs(120))
        );
        snapshot.settings.reminders = false;
        assert_eq!(reminder_delay(&snapshot, &snapshot.matches[0], now), None);
    }

    #[test]
    fn adaptive_error_backoff_and_rate_limit_defer_scores() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        let live = [league_match(
            Competition::PremierLeague,
            "a",
            "live",
            now,
            "fav",
        )];
        let mut err = PollContext::visible();
        err.consecutive_errors = 1;
        assert_eq!(adaptive_base_poll_seconds(&live, now, &err, &iv), 30);
        err.consecutive_errors = 9;
        assert_eq!(adaptive_base_poll_seconds(&live, now, &err, &iv), 30);
        let mut limited = PollContext::visible();
        limited.rate_limited = true;
        assert_eq!(adaptive_base_poll_seconds(&live, now, &limited, &iv), 30);
        let custom = PollIntervals {
            live_retry_floor_secs: 45,
            ..PollIntervals::default()
        };
        assert_eq!(
            adaptive_base_poll_seconds(&live, now, &limited, &custom),
            45
        );
        let mut s = Snapshot {
            matches: live.to_vec(),
            ..Snapshot::default()
        };
        s.league_status.insert(
            Competition::PremierLeague.slug().into(),
            crate::model::LeagueStatus {
                updated_at: Some((now - chrono::Duration::minutes(10)).to_rfc3339()),
                ..crate::model::LeagueStatus::default()
            },
        );
        assert!(!adaptive_scores_due(
            &s,
            Competition::PremierLeague,
            now,
            &limited,
            &iv
        ));
        let mut s2 = Snapshot {
            matches: live.to_vec(),
            ..Snapshot::default()
        };
        s2.league_status.insert(
            Competition::PremierLeague.slug().into(),
            crate::model::LeagueStatus {
                updated_at: Some(now.to_rfc3339()),
                ..crate::model::LeagueStatus::default()
            },
        );
        assert!(!adaptive_scores_due(
            &s2,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(10),
            &err,
            &iv
        ));
        assert!(adaptive_scores_due(
            &s2,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(30),
            &err,
            &iv
        ));
    }
    #[test]
    fn adaptive_scores_due_uses_hidden_and_halftime_cadence_per_league() {
        let now = Utc::now();
        let iv = PollIntervals::default();
        let mut s = Snapshot {
            matches: vec![league_match(
                Competition::PremierLeague,
                "a",
                "halftime",
                now,
                "h",
            )],
            ..Snapshot::default()
        };
        s.league_status.insert(
            Competition::PremierLeague.slug().into(),
            crate::model::LeagueStatus {
                updated_at: Some(now.to_rfc3339()),
                ..crate::model::LeagueStatus::default()
            },
        );
        assert!(!adaptive_scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(10),
            &PollContext::visible(),
            &iv
        ));
        assert!(adaptive_scores_due(
            &s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(25),
            &PollContext::visible(),
            &iv
        ));
        let mut live_s = Snapshot {
            matches: vec![league_match(
                Competition::PremierLeague,
                "a",
                "live",
                now,
                "h",
            )],
            ..Snapshot::default()
        };
        live_s.league_status.insert(
            Competition::PremierLeague.slug().into(),
            crate::model::LeagueStatus {
                updated_at: Some(now.to_rfc3339()),
                ..crate::model::LeagueStatus::default()
            },
        );
        assert!(!adaptive_scores_due(
            &live_s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(30),
            &PollContext::hidden(),
            &iv
        ));
        assert!(adaptive_scores_due(
            &live_s,
            Competition::PremierLeague,
            now + chrono::Duration::seconds(60),
            &PollContext::hidden(),
            &iv
        ));
    }
    #[test]
    fn adaptive_custom_intervals_are_respected() {
        let now = Utc::now();
        let iv = PollIntervals {
            live_visible_secs: 12,
            live_halftime_secs: 40,
            live_hidden_followed_secs: 18,
            live_hidden_unfollowed_secs: 90,
            ..PollIntervals::default()
        };
        let live = [league_match(
            Competition::PremierLeague,
            "a",
            "live",
            now,
            "fav",
        )];
        assert_eq!(
            adaptive_base_poll_seconds(&live, now, &PollContext::visible(), &iv),
            12
        );
        assert_eq!(
            adaptive_base_poll_seconds(&live, now, &PollContext::hidden(), &iv),
            90
        );
        let mut followed = PollContext::hidden();
        followed.followed_ids = vec!["fav".into()];
        assert_eq!(adaptive_base_poll_seconds(&live, now, &followed, &iv), 18);
        let ht = [league_match(
            Competition::PremierLeague,
            "a",
            "halftime",
            now,
            "fav",
        )];
        assert_eq!(
            adaptive_base_poll_seconds(&ht, now, &PollContext::visible(), &iv),
            40
        );
    }
    #[test]
    fn league_priority_orders_open_then_followed_then_live_then_idle() {
        let now = Utc::now();
        let mut s = Snapshot {
            matches: vec![
                league_match(Competition::PremierLeague, "open", "live", now, "h1"),
                league_match(Competition::ChampionsLeague, "fav", "live", now, "favhome"),
                league_match(Competition::LaLiga, "other", "halftime", now, "h3"),
                league_match(Competition::SerieA, "idle", "scheduled", now, "h4"),
            ],
            ..Snapshot::default()
        };
        // Move the idle match's kickoff far out so it is plainly idle.
        s.matches[3].kickoff = (now + chrono::Duration::days(3)).to_rfc3339();
        let mut ctx = PollContext::visible();
        ctx.open_live_match_id = Some("open".into());
        ctx.followed_ids = vec!["favhome".into()];
        assert_eq!(
            league_priority_key(&s, Competition::PremierLeague, &ctx),
            (0, false)
        );
        assert_eq!(
            league_priority_key(&s, Competition::ChampionsLeague, &ctx),
            (1, false)
        );
        assert_eq!(
            league_priority_key(&s, Competition::LaLiga, &ctx),
            (2, false)
        );
        assert_eq!(
            league_priority_key(&s, Competition::SerieA, &ctx),
            (3, true)
        );
        let mut order = Competition::ALL;
        order.sort_by_key(|league| league_priority_key(&s, *league, &ctx));
        let named: Vec<_> = order
            .iter()
            .filter(|league| {
                [
                    Competition::PremierLeague,
                    Competition::ChampionsLeague,
                    Competition::LaLiga,
                    Competition::SerieA,
                ]
                .contains(league)
            })
            .copied()
            .collect();
        assert_eq!(
            named,
            vec![
                Competition::PremierLeague,
                Competition::ChampionsLeague,
                Competition::LaLiga,
                Competition::SerieA
            ]
        );
        // Subscribed (per-match alert) counts like followed for priority 1.
        let mut sub = PollContext::visible();
        sub.subscribed_match_ids = vec!["fav".into()];
        assert_eq!(
            league_priority_key(&s, Competition::ChampionsLeague, &sub),
            (1, false)
        );
    }
    #[test]
    fn adaptive_request_volume_simulation_60_minutes() {
        // Deterministic simulation: an attempt at t=0, then each attempt's
        // outcome sets consecutive_errors before the sleep is computed.
        // Baseline steps by the fixed base_poll_seconds; adaptive steps by
        // adaptive_base_poll_seconds. Counts are per-league scoreboard
        // requests (every due league is fetched at each wake).
        fn simulate<F, G, H>(
            start: DateTime<Utc>,
            leagues: u64,
            matches_at: F,
            ctx_at: G,
            outage: H,
        ) -> (u64, u64)
        where
            F: Fn(i64) -> Vec<Match>,
            G: Fn(i64, u32) -> PollContext,
            H: Fn(i64) -> bool,
        {
            let iv = PollIntervals::default();
            let mut baseline = 0u64;
            let mut t = 0i64;
            while t < 3600 {
                baseline += leagues;
                let now = start + chrono::Duration::seconds(t);
                t += base_poll_seconds(&matches_at(t), now) as i64;
            }
            let mut adaptive = 0u64;
            let mut errors = 0u32;
            let mut t = 0i64;
            while t < 3600 {
                adaptive += leagues;
                if outage(t) {
                    errors = errors.saturating_add(1);
                } else {
                    errors = 0;
                }
                let now = start + chrono::Duration::seconds(t);
                let ctx = ctx_at(t, errors);
                t += adaptive_base_poll_seconds(&matches_at(t), now, &ctx, &iv) as i64;
            }
            (baseline, adaptive)
        }
        let start = Utc::now();
        let never = |_: i64| false;
        // 1. Visible matchday, 2 live leagues: 45m play + 15m halftime.
        let (b1, a1) = simulate(
            start,
            2,
            |t| {
                let now = start + chrono::Duration::seconds(t);
                let status = if t < 2700 { "live" } else { "halftime" };
                vec![
                    league_match(Competition::PremierLeague, "p1", status, now, "hp"),
                    league_match(Competition::ChampionsLeague, "u1", status, now, "hu"),
                ]
            },
            |_, errors| PollContext {
                consecutive_errors: errors,
                ..PollContext::visible()
            },
            never,
        );
        // 2. Hidden in tray, non-followed live match for 60m, 1 league.
        let (b2, a2) = simulate(
            start,
            1,
            |t| {
                vec![league_match(
                    Competition::PremierLeague,
                    "p1",
                    "live",
                    start + chrono::Duration::seconds(t),
                    "hp",
                )]
            },
            |_, errors| PollContext {
                consecutive_errors: errors,
                ..PollContext::hidden()
            },
            never,
        );
        // 3. Hidden in tray, 1 followed live match: 45m play + 15m halftime.
        let (b3, a3) = simulate(
            start,
            1,
            |t| {
                let status = if t < 2700 { "live" } else { "halftime" };
                vec![league_match(
                    Competition::PremierLeague,
                    "p1",
                    status,
                    start + chrono::Duration::seconds(t),
                    "fav",
                )]
            },
            |_, errors| PollContext {
                followed_ids: vec!["fav".into()],
                consecutive_errors: errors,
                ..PollContext::hidden()
            },
            never,
        );
        // 4. Slim Ticker active with a live match for 60m.
        let (b4, a4) = simulate(
            start,
            1,
            |t| {
                vec![league_match(
                    Competition::PremierLeague,
                    "p1",
                    "live",
                    start + chrono::Duration::seconds(t),
                    "hp",
                )]
            },
            |_, errors| PollContext {
                ticker_active: true,
                consecutive_errors: errors,
                ..PollContext::visible()
            },
            never,
        );
        // 5. Visible live match, network outage 10m..20m then recovery.
        let (b5, a5) = simulate(
            start,
            1,
            |t| {
                vec![league_match(
                    Competition::PremierLeague,
                    "p1",
                    "live",
                    start + chrono::Duration::seconds(t),
                    "hp",
                )]
            },
            |_, errors| PollContext {
                consecutive_errors: errors,
                ..PollContext::visible()
            },
            |t| (600..1200).contains(&t),
        );
        let saving = |b: u64, a: u64| 100.0 * (b - a) as f64 / b as f64;
        println!(
            "scenario 1 visible 2-league 45m+HT: baseline={b1} adaptive={a1} saving={:.1}%",
            saving(b1, a1)
        );
        println!(
            "scenario 2 hidden unfollowed 60m: baseline={b2} adaptive={a2} saving={:.1}%",
            saving(b2, a2)
        );
        println!(
            "scenario 3 hidden followed 45m+HT: baseline={b3} adaptive={a3} saving={:.1}%",
            saving(b3, a3)
        );
        println!(
            "scenario 4 ticker live 60m: baseline={b4} adaptive={a4} saving={:.1}%",
            saving(b4, a4)
        );
        println!(
            "scenario 5 outage 10m + recovery: baseline={b5} adaptive={a5} saving={:.1}%",
            saving(b5, a5)
        );
        assert_eq!((b1, a1), (720, 612));
        assert_eq!((b2, a2), (360, 60));
        assert_eq!((b3, a3), (360, 216));
        assert_eq!((b4, a4), (360, 360));
        assert_eq!((b5, a5), (360, 320));
    }
}
