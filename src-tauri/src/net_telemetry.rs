//! Disabled-by-default diagnostic network telemetry.
//!
//! Enabled only when `MATCHRADAR_NET_TELEMETRY=1`. When disabled every entry
//! point is a single cached atomic load and allocates nothing. Counters carry
//! no match IDs, URLs or other provider payloads: endpoint class, outcome and
//! latency aggregates only.
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        OnceLock,
    },
    time::Instant,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Endpoint {
    ScoreboardPoll,
    RecentResults,
    StandingsHistory,
    Summary,
    Plays,
    Statistics,
    Standings,
}

impl Endpoint {
    fn index(self) -> usize {
        match self {
            Endpoint::ScoreboardPoll => 0,
            Endpoint::RecentResults => 1,
            Endpoint::StandingsHistory => 2,
            Endpoint::Summary => 3,
            Endpoint::Plays => 4,
            Endpoint::Statistics => 5,
            Endpoint::Standings => 6,
        }
    }
    const COUNT: usize = 7;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    Ok2xx,
    RateLimited,
    TransportError,
    OtherError,
}

#[derive(Default)]
struct EndpointCounters {
    attempted: AtomicU64,
    ok_2xx: AtomicU64,
    rate_limited: AtomicU64,
    transport_error: AtomicU64,
    other_error: AtomicU64,
    latency_ms_sum: AtomicU64,
    latency_ms_max: AtomicU64,
}

impl EndpointCounters {
    const fn new() -> Self {
        Self {
            attempted: AtomicU64::new(0),
            ok_2xx: AtomicU64::new(0),
            rate_limited: AtomicU64::new(0),
            transport_error: AtomicU64::new(0),
            other_error: AtomicU64::new(0),
            latency_ms_sum: AtomicU64::new(0),
            latency_ms_max: AtomicU64::new(0),
        }
    }
    #[cfg(test)]
    fn reset(&self) {
        for counter in [
            &self.attempted,
            &self.ok_2xx,
            &self.rate_limited,
            &self.transport_error,
            &self.other_error,
            &self.latency_ms_sum,
            &self.latency_ms_max,
        ] {
            counter.store(0, Ordering::Relaxed);
        }
    }
    fn load(&self) -> EndpointSnapshot {
        EndpointSnapshot {
            attempted: self.attempted.load(Ordering::Relaxed),
            ok2xx: self.ok_2xx.load(Ordering::Relaxed),
            rate_limited: self.rate_limited.load(Ordering::Relaxed),
            transport_error: self.transport_error.load(Ordering::Relaxed),
            other_error: self.other_error.load(Ordering::Relaxed),
            latency_ms_sum: self.latency_ms_sum.load(Ordering::Relaxed),
            latency_ms_max: self.latency_ms_max.load(Ordering::Relaxed),
        }
    }
}

static ENDPOINTS: [EndpointCounters; Endpoint::COUNT] = [
    EndpointCounters::new(),
    EndpointCounters::new(),
    EndpointCounters::new(),
    EndpointCounters::new(),
    EndpointCounters::new(),
    EndpointCounters::new(),
    EndpointCounters::new(),
];

static IN_FLIGHT: AtomicU64 = AtomicU64::new(0);
static PEAK_IN_FLIGHT: AtomicU64 = AtomicU64::new(0);
static SUMMARY_CACHE_HIT: AtomicU64 = AtomicU64::new(0);
static SUMMARY_DEDUP_HIT: AtomicU64 = AtomicU64::new(0);
static SUMMARY_BLOCKED_HIT: AtomicU64 = AtomicU64::new(0);
static TERRITORY_CACHE_HIT: AtomicU64 = AtomicU64::new(0);
static STANDINGS_CACHE_HIT: AtomicU64 = AtomicU64::new(0);
static STANDINGS_STALE_WAIT: AtomicU64 = AtomicU64::new(0);
static RESULTS_DUE_SKIP: AtomicU64 = AtomicU64::new(0);
static SCOREBOARD_DUE_SKIP: AtomicU64 = AtomicU64::new(0);
static SCOREBOARD_GATE_SKIP: AtomicU64 = AtomicU64::new(0);
static POLL_CYCLES: AtomicU64 = AtomicU64::new(0);
static LEAGUES_FETCHED: AtomicU64 = AtomicU64::new(0);
static SNAPSHOT_AGE_SAMPLES: AtomicU64 = AtomicU64::new(0);
static SNAPSHOT_AGE_MS_SUM: AtomicU64 = AtomicU64::new(0);
static SNAPSHOT_AGE_MS_MAX: AtomicU64 = AtomicU64::new(0);

static ENV_ENABLED: OnceLock<bool> = OnceLock::new();
#[cfg(test)]
static TEST_OVERRIDE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
#[cfg(test)]
static TEST_OVERRIDE_SET: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Serializes tests that flip the telemetry override; production code never
/// touches it.
#[cfg(test)]
pub(crate) static TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[cfg(test)]
pub(crate) fn set_test_enabled(value: bool) {
    TEST_OVERRIDE.store(value, Ordering::Relaxed);
    TEST_OVERRIDE_SET.store(true, Ordering::Relaxed);
}

#[cfg(test)]
pub(crate) fn reset_for_test() {
    for counters in &ENDPOINTS {
        counters.reset();
    }
    for counter in [
        &IN_FLIGHT,
        &PEAK_IN_FLIGHT,
        &SUMMARY_CACHE_HIT,
        &SUMMARY_DEDUP_HIT,
        &SUMMARY_BLOCKED_HIT,
        &TERRITORY_CACHE_HIT,
        &STANDINGS_CACHE_HIT,
        &STANDINGS_STALE_WAIT,
        &RESULTS_DUE_SKIP,
        &SCOREBOARD_DUE_SKIP,
        &SCOREBOARD_GATE_SKIP,
        &POLL_CYCLES,
        &LEAGUES_FETCHED,
        &SNAPSHOT_AGE_SAMPLES,
        &SNAPSHOT_AGE_MS_SUM,
        &SNAPSHOT_AGE_MS_MAX,
    ] {
        counter.store(0, Ordering::Relaxed);
    }
}

pub fn enabled() -> bool {
    #[cfg(test)]
    if TEST_OVERRIDE_SET.load(Ordering::Relaxed) {
        return TEST_OVERRIDE.load(Ordering::Relaxed);
    }
    *ENV_ENABLED.get_or_init(|| {
        std::env::var("MATCHRADAR_NET_TELEMETRY").is_ok_and(|value| value.trim() == "1")
    })
}

/// RAII guard around one HTTP send. `begin` records the attempt and raises the
/// in-flight gauge; `finish` records the outcome and latency. Dropping without
/// `finish` (an early `?` return) records a transport error, so every attempt
/// is accounted exactly once.
pub struct RequestGuard {
    endpoint: Endpoint,
    started: Instant,
    active: bool,
    finished: bool,
}

pub fn begin(endpoint: Endpoint) -> RequestGuard {
    let active = enabled();
    if active {
        ENDPOINTS[endpoint.index()]
            .attempted
            .fetch_add(1, Ordering::Relaxed);
        let current = IN_FLIGHT.fetch_add(1, Ordering::Relaxed) + 1;
        PEAK_IN_FLIGHT.fetch_max(current, Ordering::Relaxed);
    }
    RequestGuard {
        endpoint,
        started: Instant::now(),
        active,
        finished: false,
    }
}

impl RequestGuard {
    pub fn finish(mut self, outcome: Outcome) {
        self.record(outcome);
    }

    fn record(&mut self, outcome: Outcome) {
        if self.finished {
            return;
        }
        self.finished = true;
        if !self.active {
            return;
        }
        let counters = &ENDPOINTS[self.endpoint.index()];
        match outcome {
            Outcome::Ok2xx => {
                counters.ok_2xx.fetch_add(1, Ordering::Relaxed);
            }
            Outcome::RateLimited => {
                counters.rate_limited.fetch_add(1, Ordering::Relaxed);
            }
            Outcome::TransportError => {
                counters.transport_error.fetch_add(1, Ordering::Relaxed);
            }
            Outcome::OtherError => {
                counters.other_error.fetch_add(1, Ordering::Relaxed);
            }
        }
        let latency_ms = self.started.elapsed().as_millis() as u64;
        counters
            .latency_ms_sum
            .fetch_add(latency_ms, Ordering::Relaxed);
        counters
            .latency_ms_max
            .fetch_max(latency_ms, Ordering::Relaxed);
        IN_FLIGHT.fetch_sub(1, Ordering::Relaxed);
    }
}

impl Drop for RequestGuard {
    fn drop(&mut self) {
        if !self.finished {
            self.record(Outcome::TransportError);
        }
    }
}

fn inc(counter: &AtomicU64) {
    if enabled() {
        counter.fetch_add(1, Ordering::Relaxed);
    }
}

pub fn summary_cache_hit() {
    inc(&SUMMARY_CACHE_HIT);
}

pub fn summary_dedup_hit() {
    inc(&SUMMARY_DEDUP_HIT);
}

pub fn summary_blocked_hit() {
    inc(&SUMMARY_BLOCKED_HIT);
}

pub fn territory_cache_hit() {
    inc(&TERRITORY_CACHE_HIT);
}

pub fn standings_cache_hit() {
    inc(&STANDINGS_CACHE_HIT);
}

pub fn standings_stale_wait() {
    inc(&STANDINGS_STALE_WAIT);
}

pub fn results_due_skip() {
    inc(&RESULTS_DUE_SKIP);
}

pub fn scoreboard_due_skip() {
    inc(&SCOREBOARD_DUE_SKIP);
}

pub fn scoreboard_gate_skip() {
    inc(&SCOREBOARD_GATE_SKIP);
}

pub fn record_poll_cycle(leagues_fetched: u64) {
    if !enabled() {
        return;
    }
    POLL_CYCLES.fetch_add(1, Ordering::Relaxed);
    LEAGUES_FETCHED.fetch_add(leagues_fetched, Ordering::Relaxed);
}

pub fn record_snapshot_age_ms(age_ms: u64) {
    if !enabled() {
        return;
    }
    SNAPSHOT_AGE_SAMPLES.fetch_add(1, Ordering::Relaxed);
    SNAPSHOT_AGE_MS_SUM.fetch_add(age_ms, Ordering::Relaxed);
    SNAPSHOT_AGE_MS_MAX.fetch_max(age_ms, Ordering::Relaxed);
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EndpointSnapshot {
    pub attempted: u64,
    pub ok2xx: u64,
    pub rate_limited: u64,
    pub transport_error: u64,
    pub other_error: u64,
    pub latency_ms_sum: u64,
    pub latency_ms_max: u64,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TelemetrySnapshot {
    pub enabled: bool,
    pub scoreboard_poll: EndpointSnapshot,
    pub recent_results: EndpointSnapshot,
    pub standings_history: EndpointSnapshot,
    pub summary: EndpointSnapshot,
    pub plays: EndpointSnapshot,
    pub statistics: EndpointSnapshot,
    pub standings: EndpointSnapshot,
    pub in_flight: u64,
    pub peak_in_flight: u64,
    pub summary_cache_hit: u64,
    pub summary_dedup_hit: u64,
    pub summary_blocked_hit: u64,
    pub territory_cache_hit: u64,
    pub standings_cache_hit: u64,
    pub standings_stale_wait: u64,
    pub results_due_skip: u64,
    pub scoreboard_due_skip: u64,
    pub scoreboard_gate_skip: u64,
    pub poll_cycles: u64,
    pub leagues_fetched: u64,
    pub snapshot_age_samples: u64,
    pub snapshot_age_ms_sum: u64,
    pub snapshot_age_ms_max: u64,
}

pub fn snapshot() -> TelemetrySnapshot {
    if !enabled() {
        return TelemetrySnapshot::default();
    }
    TelemetrySnapshot {
        enabled: true,
        scoreboard_poll: ENDPOINTS[Endpoint::ScoreboardPoll.index()].load(),
        recent_results: ENDPOINTS[Endpoint::RecentResults.index()].load(),
        standings_history: ENDPOINTS[Endpoint::StandingsHistory.index()].load(),
        summary: ENDPOINTS[Endpoint::Summary.index()].load(),
        plays: ENDPOINTS[Endpoint::Plays.index()].load(),
        statistics: ENDPOINTS[Endpoint::Statistics.index()].load(),
        standings: ENDPOINTS[Endpoint::Standings.index()].load(),
        in_flight: IN_FLIGHT.load(Ordering::Relaxed),
        peak_in_flight: PEAK_IN_FLIGHT.load(Ordering::Relaxed),
        summary_cache_hit: SUMMARY_CACHE_HIT.load(Ordering::Relaxed),
        summary_dedup_hit: SUMMARY_DEDUP_HIT.load(Ordering::Relaxed),
        summary_blocked_hit: SUMMARY_BLOCKED_HIT.load(Ordering::Relaxed),
        territory_cache_hit: TERRITORY_CACHE_HIT.load(Ordering::Relaxed),
        standings_cache_hit: STANDINGS_CACHE_HIT.load(Ordering::Relaxed),
        standings_stale_wait: STANDINGS_STALE_WAIT.load(Ordering::Relaxed),
        results_due_skip: RESULTS_DUE_SKIP.load(Ordering::Relaxed),
        scoreboard_due_skip: SCOREBOARD_DUE_SKIP.load(Ordering::Relaxed),
        scoreboard_gate_skip: SCOREBOARD_GATE_SKIP.load(Ordering::Relaxed),
        poll_cycles: POLL_CYCLES.load(Ordering::Relaxed),
        leagues_fetched: LEAGUES_FETCHED.load(Ordering::Relaxed),
        snapshot_age_samples: SNAPSHOT_AGE_SAMPLES.load(Ordering::Relaxed),
        snapshot_age_ms_sum: SNAPSHOT_AGE_MS_SUM.load(Ordering::Relaxed),
        snapshot_age_ms_max: SNAPSHOT_AGE_MS_MAX.load(Ordering::Relaxed),
    }
}

/// One compact aggregate line per poll cycle; silent unless telemetry is on.
pub fn log_cycle_summary() {
    if !enabled() {
        return;
    }
    if let Ok(line) = serde_json::to_string(&snapshot()) {
        eprintln!("MatchRadar net_telemetry cycle {line}");
    }
}

#[tauri::command]
pub fn get_network_telemetry() -> TelemetrySnapshot {
    snapshot()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn enable() -> std::sync::MutexGuard<'static, ()> {
        let guard = TEST_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        reset_for_test();
        set_test_enabled(true);
        guard
    }

    #[test]
    fn disabled_records_nothing_and_snapshots_zero() {
        let _guard = TEST_LOCK
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        reset_for_test();
        set_test_enabled(false);
        begin(Endpoint::Summary).finish(Outcome::Ok2xx);
        summary_cache_hit();
        record_poll_cycle(2);
        let snap = snapshot();
        assert!(!snap.enabled);
        assert_eq!(snap.summary.attempted, 0);
        assert_eq!(snap.summary_cache_hit, 0);
        assert_eq!(snap.poll_cycles, 0);
        // Restore the default posture for any later env-driven reads.
        set_test_enabled(false);
    }

    #[test]
    fn enabled_counts_outcomes_attempts_and_latency() {
        let _guard = enable();
        begin(Endpoint::Summary).finish(Outcome::Ok2xx);
        begin(Endpoint::Plays).finish(Outcome::RateLimited);
        begin(Endpoint::Plays).finish(Outcome::OtherError);
        // Dropped without finish: the early-return path counts as transport.
        let _dropped = begin(Endpoint::Statistics);
        drop(_dropped);
        let snap = snapshot();
        assert!(snap.enabled);
        assert_eq!(snap.summary.attempted, 1);
        assert_eq!(snap.summary.ok2xx, 1);
        assert_eq!(snap.plays.attempted, 2);
        assert_eq!(snap.plays.rate_limited, 1);
        assert_eq!(snap.plays.other_error, 1);
        assert_eq!(snap.statistics.transport_error, 1);
        assert!(snap.summary.latency_ms_max >= snap.summary.latency_ms_sum);
        set_test_enabled(false);
    }

    #[test]
    fn in_flight_gauge_and_peak_track_live_guards() {
        let _guard = enable();
        let first = begin(Endpoint::ScoreboardPoll);
        let second = begin(Endpoint::ScoreboardPoll);
        let during = snapshot();
        assert!(during.in_flight >= 2);
        assert!(during.peak_in_flight >= 2);
        first.finish(Outcome::Ok2xx);
        second.finish(Outcome::Ok2xx);
        assert!(snapshot().peak_in_flight >= 2);
        set_test_enabled(false);
    }

    #[test]
    fn poll_cycle_snapshot_age_and_skip_counters_accumulate() {
        let _guard = enable();
        record_poll_cycle(2);
        record_poll_cycle(1);
        record_snapshot_age_ms(250);
        standings_cache_hit();
        standings_stale_wait();
        scoreboard_gate_skip();
        let snap = snapshot();
        assert_eq!(snap.poll_cycles, 2);
        assert_eq!(snap.leagues_fetched, 3);
        assert_eq!(snap.snapshot_age_samples, 1);
        assert_eq!(snap.snapshot_age_ms_sum, 250);
        assert_eq!(snap.snapshot_age_ms_max, 250);
        assert_eq!(snap.standings_cache_hit, 1);
        assert_eq!(snap.standings_stale_wait, 1);
        assert_eq!(snap.scoreboard_gate_skip, 1);
        set_test_enabled(false);
    }

    #[test]
    fn snapshot_serializes_with_camel_case_keys() {
        let _guard = enable();
        let value = serde_json::to_value(snapshot()).unwrap();
        for key in [
            "enabled",
            "scoreboardPoll",
            "recentResults",
            "standingsHistory",
            "summary",
            "plays",
            "statistics",
            "standings",
            "peakInFlight",
            "summaryCacheHit",
            "pollCycles",
            "snapshotAgeMsSum",
        ] {
            assert!(value.get(key).is_some(), "missing key {key}");
        }
        let summary = value["summary"].clone();
        for key in [
            "attempted",
            "ok2xx",
            "rateLimited",
            "transportError",
            "otherError",
            "latencyMsSum",
            "latencyMsMax",
        ] {
            assert!(summary.get(key).is_some(), "missing endpoint key {key}");
        }
        set_test_enabled(false);
    }
}
