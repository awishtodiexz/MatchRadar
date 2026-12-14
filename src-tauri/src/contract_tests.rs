//! Dual-language contract consumer: replays the exact same
//! `verification/fixtures/live-events/cases.json` as the Vitest suite in
//! `src/liveEvents.contract.test.ts` through the Rust planner.
//! See `verification/live-event-contract.md` for the normative semantics
//! and the P1-P8 intentional surface-policy codes tagged on each case.
use crate::alerts::{plan, prime_restart_baselines};
use crate::model::{Match, MatchAlert, RedCardSignatures, Snapshot};
use chrono::{DateTime, Duration, Utc};
use serde::Deserialize;

const FIXTURE_JSON: &str = include_str!("../../verification/fixtures/live-events/cases.json");
const BASE_TIME: &str = "2026-10-28T12:00:00Z";
const VALID_POLICIES: [&str; 11] = [
    "P1", "P2", "P3", "P3a", "P3b", "P3c", "P4", "P5", "P6", "P7", "P8",
];
const REQUIRED_COVERAGE: [&str; 16] = [
    "01-normal-goal",
    "02-own-goal",
    "03-penalty-goal",
    "04-",
    "05-side-flip",
    "06-disallowed",
    "07-second-yellow",
    "08-straight-red",
    "09",
    "10-overturned",
    "11-same-count",
    "12",
    "13-goal-and-fulltime",
    "14",
    "15-cold-start",
    "16-restart",
];

#[derive(Deserialize)]
struct Fixture {
    version: u64,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
struct Case {
    id: String,
    #[serde(default)]
    policies: Vec<String>,
    #[serde(default)]
    rust: Option<RustSettings>,
    #[serde(default, rename = "sentNotificationsBefore")]
    sent_notifications_before: Vec<String>,
    steps: Vec<Step>,
}

#[derive(Clone, Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct RustSettings {
    followed: Option<bool>,
    subscribed: Option<bool>,
    muted: Option<bool>,
    goals: Option<bool>,
    half_time: Option<bool>,
    full_time: Option<bool>,
    red_cards: Option<bool>,
    starts: Option<bool>,
}

#[derive(Deserialize)]
struct Step {
    #[serde(rename = "atMinutes")]
    at_minutes: f64,
    #[serde(rename = "match")]
    match_json: serde_json::Value,
    #[serde(default, rename = "redSignatures")]
    red_signatures: Option<serde_json::Value>,
    #[serde(default, rename = "primeRestartBefore")]
    prime_restart_before: Option<bool>,
    #[serde(rename = "expectRust")]
    expect_rust: Vec<String>,
    #[serde(default, rename = "rustBodyContains")]
    rust_body_contains: Option<Vec<String>>,
    #[serde(default)]
    deliver: Option<bool>,
    #[serde(default, rename = "expectBaseline")]
    expect_baseline: Option<serde_json::Value>,
    #[serde(default, rename = "expectSentAbsent")]
    expect_sent_absent: Option<Vec<String>>,
}

fn base_time() -> DateTime<Utc> {
    DateTime::parse_from_rfc3339(BASE_TIME)
        .unwrap()
        .with_timezone(&Utc)
}

fn parse_signatures(value: &serde_json::Value) -> RedCardSignatures {
    let side = |key: &str| -> Option<Vec<String>> {
        let tokens = value.get(key)?.as_array()?;
        Some(
            tokens
                .iter()
                .filter_map(|token| token.as_str().map(str::to_owned))
                .collect(),
        )
    };
    RedCardSignatures {
        home: side("home"),
        away: side("away"),
    }
}

fn build_snapshot(case: &Case) -> Snapshot {
    let first_match: Match =
        serde_json::from_value(case.steps[0].match_json.clone()).expect("fixture step 0 match");
    let settings = case.rust.clone().unwrap_or_default();
    let mut snapshot = Snapshot::default();
    snapshot.settings.goals = settings.goals.unwrap_or(true);
    snapshot.settings.half_time = settings.half_time.unwrap_or(true);
    snapshot.settings.full_time = settings.full_time.unwrap_or(true);
    snapshot.settings.red_cards = settings.red_cards.unwrap_or(true);
    snapshot.settings.starts = settings.starts.unwrap_or(true);
    snapshot.settings.reminders = false;
    if settings.followed.unwrap_or(true) {
        snapshot
            .settings
            .favorites
            .push(first_match.home.id.clone());
    }
    if settings.subscribed.unwrap_or(false) || settings.muted.unwrap_or(false) {
        snapshot.settings.match_alerts.insert(
            first_match.id.clone(),
            MatchAlert {
                enabled: settings.subscribed.unwrap_or(false) && !settings.muted.unwrap_or(false),
                expires_at: "2099-01-01T00:00:00Z".into(),
            },
        );
    }
    snapshot.sent_notifications = case.sent_notifications_before.clone();
    snapshot
}

fn check_baseline(
    case_id: &str,
    step_index: usize,
    snapshot: &Snapshot,
    expected: &serde_json::Value,
) {
    let Some(baseline) = snapshot.alert_baselines.get("m1") else {
        panic!("{case_id} step {step_index}: no Rust baseline recorded");
    };
    let where_context = format!("{case_id} step {step_index} baseline");
    if let Some(value) = expected.get("priming") {
        assert_eq!(
            baseline.priming,
            value.as_bool().expect("priming bool"),
            "{where_context}"
        );
    }
    if let Some(value) = expected.get("homeHighWater") {
        assert_eq!(
            baseline.home_high_water,
            value.as_u64().map(|n| n as u32),
            "{where_context} homeHighWater"
        );
    }
    if let Some(value) = expected.get("awayHighWater") {
        assert_eq!(
            baseline.away_high_water,
            value.as_u64().map(|n| n as u32),
            "{where_context} awayHighWater"
        );
    }
    if let Some(value) = expected.get("redCardsHome") {
        assert_eq!(
            baseline.red_cards_home,
            value.as_u64().expect("redCardsHome number") as u32,
            "{where_context} redCardsHome"
        );
    }
    if let Some(value) = expected.get("redCardsAway") {
        assert_eq!(
            baseline.red_cards_away,
            value.as_u64().expect("redCardsAway number") as u32,
            "{where_context} redCardsAway"
        );
    }
    if let Some(value) = expected.get("homeRedSignature") {
        assert_eq!(
            baseline.home_red_signature.as_deref(),
            value.as_str(),
            "{where_context} homeRedSignature"
        );
    }
    if let Some(value) = expected.get("awayRedSignature") {
        assert_eq!(
            baseline.away_red_signature.as_deref(),
            value.as_str(),
            "{where_context} awayRedSignature"
        );
    }
}

#[test]
fn contract_fixture_covers_required_sequences_and_documented_policies() {
    let fixture: Fixture = serde_json::from_str(FIXTURE_JSON).expect("fixture parses");
    assert_eq!(fixture.version, 1);
    assert!(
        fixture.cases.len() >= 16,
        "expected at least the 16 required sequences, got {}",
        fixture.cases.len()
    );
    let ids: Vec<&str> = fixture.cases.iter().map(|c| c.id.as_str()).collect();
    for token in REQUIRED_COVERAGE {
        assert!(
            ids.iter().any(|id| id.contains(token)),
            "missing coverage token {token} in {ids:?}"
        );
    }
    for case in &fixture.cases {
        assert!(!case.steps.is_empty(), "{} has no steps", case.id);
        for policy in &case.policies {
            assert!(
                VALID_POLICIES.contains(&policy.as_str()),
                "{} uses undocumented policy {policy}",
                case.id
            );
        }
    }
}

#[test]
fn contract_fixture_replays_through_rust_planner() {
    let fixture: Fixture = serde_json::from_str(FIXTURE_JSON).expect("fixture parses");
    let base = base_time();
    for case in &fixture.cases {
        let mut snapshot = build_snapshot(case);
        for (index, step) in case.steps.iter().enumerate() {
            let where_context = format!("{} step {index} (t+{}m)", case.id, step.at_minutes);
            let mut current: Match = serde_json::from_value(step.match_json.clone())
                .unwrap_or_else(|e| panic!("{where_context}: match does not deserialize: {e}"));
            if let Some(signatures) = &step.red_signatures {
                current.red_card_signatures = Some(parse_signatures(signatures));
            }
            snapshot.matches = vec![current];
            if step.prime_restart_before.unwrap_or(false) {
                prime_restart_baselines(&mut snapshot);
            }
            let now = base
                + Duration::try_milliseconds((step.at_minutes * 60_000.0) as i64)
                    .expect("step offset in range");
            let alerts = plan(&mut snapshot, now);
            let ids: Vec<&str> = alerts.iter().map(|(id, _)| id.as_str()).collect();
            let expected: Vec<&str> = step.expect_rust.iter().map(String::as_str).collect();
            assert_eq!(ids, expected, "{where_context}: Rust plan IDs");
            if let Some(parts) = &step.rust_body_contains {
                let bodies = alerts
                    .iter()
                    .map(|(_, body)| body.as_str())
                    .collect::<Vec<_>>()
                    .join("\n");
                for part in parts {
                    assert!(
                        bodies.contains(part.as_str()),
                        "{where_context}: Rust body missing {part:?} in {bodies:?}"
                    );
                }
            }
            if step.deliver.unwrap_or(false) {
                snapshot
                    .sent_notifications
                    .extend(alerts.iter().map(|(id, _)| id.clone()));
            }
            if let Some(expected_baseline) = &step.expect_baseline {
                check_baseline(&case.id, index, &snapshot, expected_baseline);
            }
            if let Some(absent) = &step.expect_sent_absent {
                for id in absent {
                    assert!(
                        !snapshot.sent_notifications.contains(id),
                        "{where_context}: {id} should have been removed from sent"
                    );
                }
            }
        }
    }
}
