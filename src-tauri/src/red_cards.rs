//! Summary-to-scoreboard dismissal reconciliation.
//!
//! The scoreboard feed counts every distinct player row flagged `redCard`,
//! including players sent off after being substituted off or from the bench.
//! A Match Summary carries rosters and substitutions, so it can prove which
//! dismissals actually reduced a side. This module stores those proven
//! per-side counts on the snapshot and replays them after every scoreboard
//! merge: a later coarse refresh reuses the verified count until the raw
//! scoreboard dismissal set itself changes — either the count moves (a new
//! dismissal, or a row dropped by an overturn) or, at the same count, the
//! per-side identity signature does (one dismissal overturned and a
//! different player sent off) — and the stale guard for that side is
//! invalidated back to provisional instead of frozen forever. Repeated polls
//! of the same dismissals carry the same signature, so they never clobber
//! or spuriously invalidate a guard; when a side's rows carry no usable
//! athlete identity the signature is absent and the raw count alone decides,
//! exactly as legacy saves without a stored signature behave.
//!
//! No extra ESPN requests are made here. Reconciliation only runs when a
//! summary was already fetched or restored from the detail cache.
use crate::details::Details;
use crate::model::{Match, ReconciledRedCards, RedCardSignatures, RedCards, Snapshot};
use std::collections::HashMap;

/// Compose a match's displayed counts from its guard and the raw scoreboard
/// counts already merged into it. Unknown sides keep the raw value.
fn compose(m: &mut Match, guard: &ReconciledRedCards) {
    let raw = m.red_cards;
    m.red_cards = match (guard.home, guard.away, raw) {
        (Some(home), Some(away), _) => Some(RedCards { home, away }),
        (Some(home), None, Some(raw)) => Some(RedCards {
            home,
            away: raw.away,
        }),
        (None, Some(away), Some(raw)) => Some(RedCards {
            home: raw.home,
            away,
        }),
        // One proven side with no raw counterpart cannot be shown without
        // inventing a zero for the other side, so the count stays absent.
        _ => raw,
    };
}

fn side_invalidated(guard_raw: Option<u32>, incoming: Option<u32>) -> bool {
    matches!(
        (guard_raw, incoming),
        (Some(known), Some(now)) if known != now
    )
}

/// Same-count identity change: both signatures present and different. Either
/// side absent (legacy guard, omitted details, unnamed rows) never
/// invalidates on identity alone — the raw count check above still applies.
fn signature_invalidated(stored: &Option<Vec<String>>, incoming: &Option<Vec<String>>) -> bool {
    matches!((stored, incoming), (Some(known), Some(now)) if known != now)
}

/// Replay guards over both match lists after a refresh. `raw_counts` and
/// `raw_signatures` hold the counts and dismissal identities from this
/// cycle's incoming scoreboard batches (daily scores win over fixture
/// batches), keyed by match ID; matches with no incoming batch this cycle
/// keep their guard untouched, and a batch whose counts are absent (no
/// `details`) never invalidates on identity either.
pub fn apply_guards(
    snapshot: &mut Snapshot,
    raw_counts: &HashMap<String, Option<RedCards>>,
    raw_signatures: &HashMap<String, Option<RedCardSignatures>>,
) {
    let known_ids: std::collections::HashSet<String> = snapshot
        .matches
        .iter()
        .chain(snapshot.recent_results.iter())
        .map(|m| m.id.clone())
        .collect();
    snapshot
        .reconciled_red_cards
        .retain(|id, _| known_ids.contains(id));
    for m in snapshot
        .matches
        .iter_mut()
        .chain(snapshot.recent_results.iter_mut())
    {
        let Some(guard) = snapshot.reconciled_red_cards.get(&m.id).cloned() else {
            continue;
        };
        let mut guard = guard;
        if let Some(Some(raw)) = raw_counts.get(&m.id) {
            let incoming = raw_signatures.get(&m.id).and_then(Option::as_ref);
            let (home_sig, away_sig) = match incoming {
                Some(signatures) => (&signatures.home, &signatures.away),
                None => (&None, &None),
            };
            if side_invalidated(guard.raw_home, Some(raw.home))
                || signature_invalidated(&guard.raw_home_signature, home_sig)
            {
                guard.home = None;
                guard.home_players.clear();
                guard.raw_home = Some(raw.home);
                guard.raw_home_signature = home_sig.clone();
            } else if guard.raw_home_signature.is_none() {
                // Legacy or pre-signature guard with an unchanged count:
                // adopt this poll's identity as the baseline from now on.
                guard.raw_home_signature = home_sig.clone();
            }
            if side_invalidated(guard.raw_away, Some(raw.away))
                || signature_invalidated(&guard.raw_away_signature, away_sig)
            {
                guard.away = None;
                guard.away_players.clear();
                guard.raw_away = Some(raw.away);
                guard.raw_away_signature = away_sig.clone();
            } else if guard.raw_away_signature.is_none() {
                guard.raw_away_signature = away_sig.clone();
            }
            if guard.home.is_none() && guard.away.is_none() {
                snapshot.reconciled_red_cards.remove(&m.id);
                continue;
            }
            snapshot
                .reconciled_red_cards
                .insert(m.id.clone(), guard.clone());
        }
        compose(m, &guard);
    }
}

/// Reconcile one summary into the snapshot: store its proven per-side counts
/// as guards and update the cached matches immediately. Returns true when a
/// displayed count or guard changed. Sides the summary cannot prove keep
/// any earlier guard, and a summary that proves nothing changes nothing.
pub fn reconcile(snapshot: &mut Snapshot, details: &Details) -> bool {
    let Some(current) = snapshot.preferred_match(&details.match_id) else {
        return false;
    };
    let Some(derived) = details.reconcile_red_cards(&current.home.id, &current.away.id) else {
        return false;
    };
    if !derived.home.known && !derived.away.known {
        return false;
    }
    let previous = snapshot
        .reconciled_red_cards
        .get(&details.match_id)
        .cloned();
    let mut guard = previous.clone().unwrap_or_default();
    // Capture the scoreboard identity behind the current raw count so a
    // later same-count replacement is detectable. The signature is
    // runtime-only on the snapshot match, so a guard rebuilt from cache
    // after a restart has none to capture: keep the persisted one while
    // the raw count it was recorded against is unchanged.
    // The snapshot match may already carry this guard's composed count
    // (a re-reconcile, or a guard rebuilt from cache after a restart), in
    // which case its count is the proven value, not a raw observation:
    // keep the recorded raw baseline instead of mistaking the display
    // count for it. A genuinely new candidate replaces the baseline,
    // with the incoming signature when the side has one.
    let baseline = |previous_raw: Option<u32>,
                    previous_sig: &Option<Vec<String>>,
                    previous_proven: Option<u32>,
                    candidate: Option<u32>,
                    incoming: &Option<Vec<String>>|
     -> (Option<u32>, Option<Vec<String>>) {
        if previous_raw.is_some()
            && previous_proven.is_some_and(|proven| Some(proven) == candidate)
            && previous_raw != candidate
        {
            (
                previous_raw,
                incoming.clone().or_else(|| previous_sig.clone()),
            )
        } else {
            (
                candidate,
                incoming.clone().or_else(|| {
                    (previous_raw == candidate)
                        .then(|| previous_sig.clone())
                        .flatten()
                }),
            )
        }
    };
    let previous_home = previous
        .as_ref()
        .map(|p| (p.raw_home, p.home, &p.raw_home_signature));
    let previous_away = previous
        .as_ref()
        .map(|p| (p.raw_away, p.away, &p.raw_away_signature));
    if derived.home.known {
        guard.home = Some(derived.home.on_field);
        guard.home_players = derived.home.players.clone();
        let candidate = current
            .red_cards
            .map(|c| c.home)
            .or(if derived.home.all_named {
                Some(derived.home.total)
            } else {
                None
            });
        let incoming = current
            .red_card_signatures
            .as_ref()
            .and_then(|s| s.home.clone());
        let (prev_raw, prev_proven, prev_sig) = previous_home.unwrap_or((None, None, &None));
        let (raw_home, signature) = baseline(prev_raw, prev_sig, prev_proven, candidate, &incoming);
        guard.raw_home = raw_home;
        guard.raw_home_signature = signature;
    }
    if derived.away.known {
        guard.away = Some(derived.away.on_field);
        guard.away_players = derived.away.players.clone();
        let candidate = current
            .red_cards
            .map(|c| c.away)
            .or(if derived.away.all_named {
                Some(derived.away.total)
            } else {
                None
            });
        let incoming = current
            .red_card_signatures
            .as_ref()
            .and_then(|s| s.away.clone());
        let (prev_raw, prev_proven, prev_sig) = previous_away.unwrap_or((None, None, &None));
        let (raw_away, signature) = baseline(prev_raw, prev_sig, prev_proven, candidate, &incoming);
        guard.raw_away = raw_away;
        guard.raw_away_signature = signature;
    }
    guard.summary_max_seconds = derived.max_seconds;
    guard.updated_at = details.updated_at.clone();
    let changed = previous.as_ref() != Some(&guard);
    snapshot
        .reconciled_red_cards
        .insert(details.match_id.clone(), guard.clone());
    let mut list_changed = false;
    for m in snapshot
        .matches
        .iter_mut()
        .chain(snapshot.recent_results.iter_mut())
        .filter(|m| m.id == details.match_id)
    {
        let before = m.red_cards;
        compose(m, &guard);
        // A guard side with no raw counterpart yet must not invent a zero
        // for the unproven side: compose only fills both when a raw exists,
        // or when both sides are proven.
        if before != m.red_cards {
            list_changed = true;
        }
    }
    changed || list_changed
}

/// Rebuild guards from summaries restored from the detail cache at startup,
/// so a restart cannot regress verified counts to provisional ones.
pub fn reconcile_from_cache(snapshot: &mut Snapshot) {
    let cached: Vec<Details> = snapshot.detail_cache.clone();
    for details in &cached {
        reconcile(snapshot, details);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::Competition;
    use crate::provider::FetchOutcome;
    use chrono::{DateTime, Utc};
    use serde_json::json;

    fn now() -> DateTime<Utc> {
        DateTime::parse_from_rfc3339("2026-10-28T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc)
    }

    fn match_row(id: &str, status: &str, cards: Option<RedCards>) -> Match {
        let mut m = crate::demo::mock().remove(0);
        m.id = id.into();
        m.status = status.into();
        m.kickoff = now().to_rfc3339();
        m.detail = "60'".into();
        m.red_cards = cards;
        m
    }

    /// Minimal summary JSON: home "359" vs away "357", one event feed the
    /// caller shapes per scenario.
    fn summary(
        events: Vec<serde_json::Value>,
        _subs: Vec<serde_json::Value>,
        roster: Vec<serde_json::Value>,
    ) -> Details {
        let v = json!({
            "header": {
                "id": "401879268",
                "competitions": [{
                    "status": {"type": {"state": "in"}},
                    "competitors": [
                        {"team": {"id": "359", "displayName": "Arsenal"}},
                        {"team": {"id": "357", "displayName": "Leeds United"}}
                    ]
                }]
            },
            "keyEvents": events,
            "commentary": [],
            "rosters": [
                {"team": {"id": "359"}, "roster": roster},
                {"team": {"id": "357"}, "roster": [
                    {"starter": true, "position": {"abbreviation": "GK"}, "athlete": {"displayName": "Away Keeper"}}
                ]}
            ],
            "boxscore": {"teams": []}
        });
        crate::details::normalize(&v, "401879268", Competition::PremierLeague).unwrap()
    }

    fn card(
        id: &str,
        seconds: f64,
        minute: &str,
        team: &str,
        kind: &str,
        text: &str,
        player: &str,
    ) -> serde_json::Value {
        json!({
            "id": id,
            "type": {"type": kind},
            "text": text,
            "period": {"number": 2},
            "clock": {"value": seconds, "displayValue": minute},
            "team": {"id": team},
            "participants": [{"athlete": {"displayName": player}}]
        })
    }

    fn starter(name: &str) -> serde_json::Value {
        json!({"starter": true, "position": {"abbreviation": "FW"}, "athlete": {"displayName": name}})
    }

    fn sub(
        team: &str,
        minute: &str,
        seconds: f64,
        in_name: &str,
        out_name: &str,
    ) -> serde_json::Value {
        let _ = seconds;
        json!({
            "id": format!("sub-{minute}-{in_name}"),
            "type": {"type": "substitution"},
            "text": format!("Substitution, Team. {in_name} replaces {out_name}."),
            "period": {"number": 2},
            "clock": {"value": minute_seconds_for(minute), "displayValue": minute},
            "team": {"id": team},
            "participants": [
                {"athlete": {"displayName": in_name}},
                {"athlete": {"displayName": out_name}}
            ]
        })
    }

    fn minute_seconds_for(minute: &str) -> f64 {
        crate::details::minute_seconds(minute).unwrap_or(0.0)
    }

    fn snapshot_with(cards: Option<RedCards>) -> Snapshot {
        let mut m = match_row("401879268", "live", cards);
        m.home.id = "359".into();
        m.away.id = "357".into();
        Snapshot {
            matches: vec![m],
            ..Snapshot::default()
        }
    }

    fn raw_map(rows: &[(&str, Option<RedCards>)]) -> HashMap<String, Option<RedCards>> {
        rows.iter()
            .map(|(id, cards)| ((*id).to_owned(), *cards))
            .collect()
    }

    fn sig_map(
        rows: &[(&str, Option<RedCardSignatures>)],
    ) -> HashMap<String, Option<RedCardSignatures>> {
        rows.iter()
            .map(|(id, sigs)| ((*id).to_owned(), sigs.clone()))
            .collect()
    }

    fn signatures(home: &[&str], away: &[&str]) -> RedCardSignatures {
        RedCardSignatures {
            home: Some(home.iter().map(|t| (*t).to_owned()).collect()),
            away: Some(away.iter().map(|t| (*t).to_owned()).collect()),
        }
    }

    /// Summary where the home red is a bench dismissal (on-field guard 0
    /// against a raw scoreboard count of 1).
    fn bench_summary() -> Details {
        summary(
            vec![
                sub("359", "60'", 3600.0, "Replacement Player", "Player One"),
                card(
                    "e2",
                    4200.0,
                    "70'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        )
    }

    fn guarded_snapshot() -> Snapshot {
        let mut s = snapshot_with(Some(RedCards { home: 1, away: 0 }));
        s.matches[0].red_card_signatures = Some(signatures(&["a265919@4200"], &[]));
        assert!(reconcile(&mut s, &bench_summary()));
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        let guard = &s.reconciled_red_cards["401879268"];
        assert_eq!(guard.home, Some(0));
        assert_eq!(
            guard.raw_home_signature.clone(),
            Some(vec!["a265919@4200".to_owned()])
        );
        s
    }

    #[test]
    fn direct_red_to_starter_counts_once() {
        let d = summary(
            vec![card(
                "e1",
                3000.0,
                "50'",
                "359",
                "red-card",
                "Player One (Arsenal) is shown the red card for violent conduct.",
                "Player One",
            )],
            vec![],
            vec![starter("Player One")],
        );
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert!(r.home.known && r.away.known);
        assert_eq!((r.home.on_field, r.home.total, r.away.on_field), (1, 1, 0));
    }

    #[test]
    fn second_yellow_is_one_dismissal_not_a_duplicate_red() {
        let d = summary(
            vec![
                card(
                    "e1",
                    2400.0,
                    "40'",
                    "359",
                    "yellow-card",
                    "Player One (Arsenal) is shown the yellow card for a foul.",
                    "Player One",
                ),
                card(
                    "e2",
                    3300.0,
                    "55'",
                    "359",
                    "second-yellow-card",
                    "Second yellow card to Player One (Arsenal) for dissent.",
                    "Player One",
                ),
                card(
                    "e3",
                    3300.0,
                    "55'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        );
        let dismissals: Vec<_> = d
            .events
            .iter()
            .filter(|e| e.kind.contains("second-yellow") || e.kind == "red-card")
            .collect();
        assert_eq!(
            dismissals.len(),
            1,
            "duplicate dismissal rows collapse in the timeline"
        );
        assert_eq!(dismissals[0].kind, "second-yellow-card");
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert_eq!((r.home.on_field, r.home.total), (1, 1));
    }

    #[test]
    fn red_after_substituted_off_is_bench_not_ten_man() {
        let d = summary(
            vec![
                sub("359", "60'", 3600.0, "Replacement Player", "Player One"),
                card(
                    "e2",
                    4200.0,
                    "70'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card from the bench.",
                    "Player One",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        );
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert!(r.home.known);
        assert_eq!((r.home.on_field, r.home.total), (0, 1));
        assert!(d.events.iter().any(|e| e.bench_dismissal));
        assert_eq!(d.substitutions.len(), 1);
    }

    #[test]
    fn red_to_unused_substitute_is_bench() {
        let d = summary(
            vec![card(
                "e1",
                4200.0,
                "70'",
                "359",
                "red-card",
                "Bench Player (Arsenal) is shown the red card.",
                "Bench Player",
            )],
            vec![],
            vec![
                starter("Player One"),
                json!({"starter": false, "subbedIn": false, "position": {"abbreviation": "SUB"}, "athlete": {"displayName": "Bench Player"}}),
            ],
        );
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert!(r.home.known);
        assert_eq!((r.home.on_field, r.home.total), (0, 1));
    }

    #[test]
    fn overturned_red_is_removed_from_the_active_count() {
        let d = summary(
            vec![card("e1", 3000.0, "50'", "359", "red-card", "Player One (Arsenal) is shown the red card. The red card is overturned after VAR review.", "Player One")],
            vec![],
            vec![starter("Player One")],
        );
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert_eq!((r.home.on_field, r.home.total), (0, 0));
    }

    #[test]
    fn multiple_dismissals_mixed_on_field_and_bench_both_sides() {
        let d = summary(
            vec![
                card(
                    "e1",
                    1800.0,
                    "30'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
                sub("359", "65'", 3900.0, "Replacement Player", "Second Player"),
                card(
                    "e2",
                    4500.0,
                    "75'",
                    "359",
                    "red-card",
                    "Second Player (Arsenal) is shown the red card.",
                    "Second Player",
                ),
                card(
                    "e3",
                    4800.0,
                    "80'",
                    "357",
                    "second-yellow-card",
                    "Second yellow card to Away Player (Leeds United) for dissent.",
                    "Away Player",
                ),
            ],
            vec![],
            vec![starter("Player One"), starter("Second Player")],
        );
        let away_roster_fix = d.reconcile_red_cards("359", "357").unwrap();
        // Away Player is not in the away roster fixture, so that side stays
        // honestly unknown rather than guessed.
        assert!(away_roster_fix.home.known);
        assert_eq!(
            (away_roster_fix.home.on_field, away_roster_fix.home.total),
            (1, 2)
        );
        assert!(!away_roster_fix.away.known);
        assert_eq!(away_roster_fix.away.total, 1);
    }

    #[test]
    fn missing_roster_evidence_never_invents_a_classification() {
        let d = summary(
            vec![card(
                "e1",
                3000.0,
                "50'",
                "359",
                "red-card",
                "Unknown Player (Arsenal) is shown the red card.",
                "Unknown Player",
            )],
            vec![sub("359", "20'", 1200.0, "Other In", "Other Out")],
            vec![starter("Player One")],
        );
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert!(!r.home.known, "no roster row for the player means no guess");
        assert_eq!(r.home.total, 1);
        // The unproven home side keeps its provisional scoreboard count; only
        // the clean away side (feed present, no dismissals) is guarded.
        let mut s = snapshot_with(Some(RedCards { home: 1, away: 0 }));
        assert!(reconcile(&mut s, &d));
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 1, away: 0 }));
        let guard = &s.reconciled_red_cards["401879268"];
        assert_eq!(guard.home, None);
        assert_eq!(guard.away, Some(0));
    }

    #[test]
    fn empty_feed_proves_nothing_in_either_direction() {
        let d = summary(vec![], vec![], vec![starter("Player One")]);
        assert!(d.events.is_empty());
        let r = d.reconcile_red_cards("359", "357").unwrap();
        assert!(!r.home.known && !r.away.known);
    }

    #[test]
    fn scoreboard_count_is_corrected_once_summary_arrives() {
        let d = summary(
            vec![
                sub("359", "60'", 3600.0, "Replacement Player", "Player One"),
                card(
                    "e2",
                    4200.0,
                    "70'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        );
        let mut s = snapshot_with(Some(RedCards { home: 1, away: 0 }));
        assert!(reconcile(&mut s, &d));
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        assert_eq!(s.reconciled_red_cards["401879268"].raw_home, Some(1));
    }

    #[test]
    fn stale_scoreboard_refresh_cannot_clobber_and_new_red_invalidates() {
        let d = summary(
            vec![
                sub("359", "60'", 3600.0, "Replacement Player", "Player One"),
                card(
                    "e2",
                    4200.0,
                    "70'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        );
        let mut s = snapshot_with(Some(RedCards { home: 1, away: 0 }));
        assert!(reconcile(&mut s, &d));
        // A coarser refresh repeats the same raw count: guard holds.
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 1, away: 0 }))]),
            &sig_map(&[]),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        // A genuinely newer dismissal raises the raw count: the home guard
        // invalidates and the provisional scoreboard value shows again.
        s.matches[0].red_cards = Some(RedCards { home: 2, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 2, away: 0 }))]),
            &sig_map(&[]),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 2, away: 0 }));
        assert_eq!(s.reconciled_red_cards["401879268"].home, None);
        // An overturned row dropping the raw count also invalidates.
        let mut s2 = snapshot_with(Some(RedCards { home: 1, away: 0 }));
        assert!(reconcile(&mut s2, &d));
        s2.matches[0].red_cards = Some(RedCards { home: 0, away: 0 });
        apply_guards(
            &mut s2,
            &raw_map(&[("401879268", Some(RedCards { home: 0, away: 0 }))]),
            &sig_map(&[]),
        );
        assert_eq!(s2.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        assert_eq!(s2.reconciled_red_cards["401879268"].home, None);
    }

    #[test]
    fn refresh_path_preserves_reconciled_count_and_restart_roundtrips() {
        let d = summary(
            vec![
                sub("359", "60'", 3600.0, "Replacement Player", "Player One"),
                card(
                    "e2",
                    4200.0,
                    "70'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        );
        let mut s = snapshot_with(Some(RedCards { home: 1, away: 0 }));
        assert!(reconcile(&mut s, &d));
        // A restart must keep the guard: serialize through the snapshot.
        let restored: Snapshot = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert_eq!(restored.reconciled_red_cards["401879268"].home, Some(0));
        // The real refresh path with the same raw scoreboard count keeps it.
        let mut incoming = match_row("401879268", "live", Some(RedCards { home: 1, away: 0 }));
        incoming.home.id = "359".into();
        incoming.away.id = "357".into();
        incoming.kickoff = s.matches[0].kickoff.clone();
        crate::refresh::apply_league(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            FetchOutcome {
                matches: Some(vec![incoming]),
                error: None,
            },
            now(),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
    }

    #[test]
    fn unproven_side_keeps_scoreboard_value_while_proven_side_updates() {
        let d = summary(
            vec![
                card(
                    "e1",
                    3000.0,
                    "50'",
                    "359",
                    "red-card",
                    "Player One (Arsenal) is shown the red card.",
                    "Player One",
                ),
                card(
                    "e2",
                    3300.0,
                    "55'",
                    "357",
                    "red-card",
                    "Mystery Player (Leeds United) is shown the red card.",
                    "Mystery Player",
                ),
            ],
            vec![],
            vec![starter("Player One")],
        );
        let mut s = snapshot_with(Some(RedCards { home: 0, away: 3 }));
        assert!(reconcile(&mut s, &d));
        // Home proven 1; away unproven keeps its provisional scoreboard 3.
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 1, away: 3 }));
    }

    #[test]
    fn same_count_different_player_invalidates_identity_guard() {
        let mut s = guarded_snapshot();
        // Player One's dismissal is overturned and Another Player is sent
        // off instead: raw count stays 1, identity signature changes.
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 1, away: 0 }))]),
            &sig_map(&[("401879268", Some(signatures(&["a999999@4800"], &[])))]),
        );
        // The new dismissal is not hidden behind the bench verdict: the
        // provisional scoreboard count shows again.
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 1, away: 0 }));
        let guard = &s.reconciled_red_cards["401879268"];
        assert_eq!(guard.home, None);
        assert_eq!(guard.away, Some(0), "untouched side keeps its guard");
        assert_eq!(
            guard.raw_home_signature.clone(),
            Some(vec!["a999999@4800".to_owned()])
        );
        // Same player re-issued at a new clock is also a new signature.
        let mut s = guarded_snapshot();
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 1, away: 0 }))]),
            &sig_map(&[("401879268", Some(signatures(&["a265919@5100"], &[])))]),
        );
        assert_eq!(s.reconciled_red_cards["401879268"].home, None);
    }

    #[test]
    fn same_count_same_identity_repeated_polls_keep_the_guard() {
        let mut s = guarded_snapshot();
        for _ in 0..2 {
            s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
            apply_guards(
                &mut s,
                &raw_map(&[("401879268", Some(RedCards { home: 1, away: 0 }))]),
                &sig_map(&[("401879268", Some(signatures(&["a265919@4200"], &[])))]),
            );
            assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
            assert_eq!(s.reconciled_red_cards["401879268"].home, Some(0));
        }
        // The real refresh path carries the signature through too: a stale
        // poll with the same identity cannot clobber, a replaced dismissal
        // at the same count invalidates instead of staying hidden.
        let mut incoming = match_row("401879268", "live", Some(RedCards { home: 1, away: 0 }));
        incoming.home.id = "359".into();
        incoming.away.id = "357".into();
        incoming.kickoff = s.matches[0].kickoff.clone();
        incoming.red_card_signatures = Some(signatures(&["a999999@4800"], &[]));
        crate::refresh::apply_league(
            &mut s,
            Competition::PremierLeague,
            FetchOutcome::default(),
            FetchOutcome {
                matches: Some(vec![incoming]),
                error: None,
            },
            now(),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 1, away: 0 }));
        assert_eq!(s.reconciled_red_cards["401879268"].home, None);
    }

    #[test]
    fn legacy_guard_without_signature_deserializes_and_falls_back_to_count() {
        // A persisted guard from before signatures existed: no signature
        // fields at all in the JSON.
        let legacy: ReconciledRedCards = serde_json::from_str(
            r#"{"home":0,"away":0,"homePlayers":["Player One"],"awayPlayers":[],"rawHome":1,"rawAway":0,"summaryMaxSeconds":4200.0,"updatedAt":"2026-10-28T12:00:00Z"}"#,
        )
        .unwrap();
        assert_eq!(legacy.raw_home_signature, None);
        assert_eq!(legacy.raw_away_signature, None);
        let mut s = guarded_snapshot();
        s.reconciled_red_cards.insert("401879268".into(), legacy);
        // Same count, different player: legacy fallback cannot see the
        // swap on this poll and the guard still holds…
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 1, away: 0 }))]),
            &sig_map(&[("401879268", Some(signatures(&["a999999@4800"], &[])))]),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        // …but the poll backfills the baseline, so a further swap (or a
        // later count change, below) invalidates from now on.
        assert_eq!(
            s.reconciled_red_cards["401879268"]
                .raw_home_signature
                .clone(),
            Some(vec!["a999999@4800".to_owned()])
        );
        s.matches[0].red_cards = Some(RedCards { home: 2, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 2, away: 0 }))]),
            &sig_map(&[("401879268", Some(signatures(&["a999999@4800"], &[])))]),
        );
        assert_eq!(s.reconciled_red_cards["401879268"].home, None);
    }

    #[test]
    fn unnamed_or_absent_identity_never_spuriously_invalidates() {
        let mut s = guarded_snapshot();
        // Batch with details present but the dismissal row unnamed: the
        // incoming home signature is absent, so identity cannot invalidate
        // and the stored baseline is preserved.
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", Some(RedCards { home: 1, away: 0 }))]),
            &sig_map(&[(
                "401879268",
                Some(RedCardSignatures {
                    home: None,
                    away: Some(vec![]),
                }),
            )]),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        assert_eq!(
            s.reconciled_red_cards["401879268"]
                .raw_home_signature
                .clone(),
            Some(vec!["a265919@4200".to_owned()])
        );
        // Batch with no details at all (counts absent, as in monthly
        // fixture/recent batches omiting `details`): guard untouched.
        s.matches[0].red_cards = Some(RedCards { home: 1, away: 0 });
        apply_guards(
            &mut s,
            &raw_map(&[("401879268", None)]),
            &sig_map(&[("401879268", None)]),
        );
        assert_eq!(s.matches[0].red_cards, Some(RedCards { home: 0, away: 0 }));
        assert_eq!(s.reconciled_red_cards["401879268"].home, Some(0));
        // Reconciling again from a restored match (runtime signature gone)
        // preserves the persisted signature while the raw count is unchanged.
        s.matches[0].red_card_signatures = None;
        reconcile(&mut s, &bench_summary());
        assert_eq!(
            s.reconciled_red_cards["401879268"]
                .raw_home_signature
                .clone(),
            Some(vec!["a265919@4200".to_owned()])
        );
        assert_eq!(s.reconciled_red_cards["401879268"].raw_home, Some(1));
    }

    #[test]
    fn signature_roundtrips_through_persistence_without_touching_match_json() {
        let s = guarded_snapshot();
        let restored: Snapshot = serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        let guard = &restored.reconciled_red_cards["401879268"];
        assert_eq!(
            guard.raw_home_signature.clone(),
            Some(vec!["a265919@4200".to_owned()])
        );
        assert_eq!(guard.raw_away_signature, Some(vec![]));
        // The transient Match signature is neither persisted (restored
        // matches have none) nor part of the widget payload.
        assert!(restored.matches[0].red_card_signatures.is_none());
        let widget = serde_json::to_value(crate::model::WidgetSnapshot::from(&s)).unwrap();
        assert!(widget["matches"][0].get("redCardSignatures").is_none());
        assert!(widget["matches"][0].get("redCards").is_some());
    }
}
