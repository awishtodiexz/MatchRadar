use crate::model::{AlertBaseline, Settings, Snapshot};
use chrono::{DateTime, Duration, Utc};

// A provider can keep a delayed kickoff marked "scheduled" and then report it
// live well after the nominal time. The observation still needs a fresh
// scheduled baseline, but the kickoff age alone must not swallow the alert.
const START_EARLY_MINUTES: i64 = 5;
const START_GRACE_MINUTES: i64 = 30;

fn date(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|d| d.with_timezone(&Utc))
}

// The backend derives expiry from the fixture, never from client-supplied dates.
pub fn prepare_preferences(snapshot: &mut Snapshot, settings: &mut Settings, now: DateTime<Utc>) {
    settings.match_alerts.retain(|id, preference| {
        if let Some(m) = snapshot.matches.iter().find(|m| &m.id == id) {
            let Some(kickoff) = date(&m.kickoff) else {
                return false;
            };
            preference.expires_at = (kickoff + Duration::days(30)).to_rfc3339();
        } else if let Some(previous) = snapshot.settings.match_alerts.get(id) {
            preference.expires_at = previous.expires_at.clone();
        } else {
            return false;
        }
        id.len() <= 128 && date(&preference.expires_at).is_some_and(|expiry| expiry > now)
    });
    for (id, baseline) in &mut snapshot.alert_baselines {
        if snapshot.settings.match_alerts.get(id).map(|p| p.enabled)
            != settings.match_alerts.get(id).map(|p| p.enabled)
        {
            // A settings change must not consume the next goal when a recent,
            // confirmed scoreboard already supplies the subscription's baseline.
            // Keep its original observation time and correction ceiling.
            let confirmed = date(&baseline.seen_at)
                .is_some_and(|seen| now >= seen && now - seen <= Duration::minutes(5))
                && snapshot.matches.iter().any(|m| {
                    m.id == *id
                        && !m.score_stale
                        && m.home_score.is_some()
                        && m.away_score.is_some()
                        && m.home_score == baseline.home
                        && m.away_score == baseline.away
                        && m.status == baseline.status
                });
            baseline.priming = !confirmed;
        }
    }
}

pub fn cleanup(snapshot: &mut Snapshot, now: DateTime<Utc>) {
    snapshot.settings.match_alerts.retain(|id, preference| {
        if let Some(m) = snapshot.matches.iter().find(|m| &m.id == id) {
            if let Some(kickoff) = date(&m.kickoff) {
                preference.expires_at = (kickoff + Duration::days(30)).to_rfc3339();
                if matches!(m.status.as_str(), "fulltime" | "cancelled")
                    && now > kickoff + Duration::days(1)
                {
                    return false;
                }
            }
        }
        date(&preference.expires_at).is_some_and(|expiry| expiry > now)
    });
    snapshot.alert_baselines.retain(|_, baseline| {
        date(&baseline.seen_at).is_some_and(|seen| now - seen < Duration::days(30))
    });
}

// Pure planning: each event has one ID regardless of team or match eligibility.
// Sent IDs are recorded by the delivery queue only after the native API returns success.
pub fn plan(snapshot: &mut Snapshot, now: DateTime<Utc>) -> Vec<(String, String)> {
    cleanup(snapshot, now);
    let mut alerts = Vec::new();
    for m in &snapshot.matches {
        if m.score_stale {
            continue;
        }
        let preference = snapshot.settings.match_alerts.get(&m.id);
        let subscribed = preference.is_some_and(|p| p.enabled);
        let followed = snapshot.settings.favorites.contains(&m.home.id)
            || snapshot.settings.favorites.contains(&m.away.id);
        let override_eligible = preference.map(|p| p.enabled).unwrap_or(followed);
        let previous = snapshot.alert_baselines.get(&m.id);
        let fresh = previous
            .filter(|p| !p.priming)
            .and_then(|p| date(&p.seen_at))
            .is_some_and(|seen| now >= seen && now - seen <= Duration::minutes(10));
        let fresh_score = previous
            .and_then(|p| date(&p.seen_at))
            .is_some_and(|seen| now >= seen && now - seen <= Duration::minutes(5));
        let kickoff = date(&m.kickoff);
        let reminder_kickoff = kickoff.map(|k| k.to_rfc3339());
        let previous_reminder = previous.and_then(|p| p.reminder_kickoff.clone());
        let mut planned_reminder_kickoff = previous_reminder.clone();
        let name = format!("{} vs {}", m.home.name, m.away.name);
        let mut reset_score_ceiling = false;
        let mut reset_red_card_ceiling = false;
        if override_eligible {
            let within_reminder_window = m.status == "scheduled"
                && kickoff.is_some_and(|k| {
                    k > now
                        && k - now
                            <= Duration::minutes(snapshot.settings.reminder_minutes.min(120) as i64)
                });
            if within_reminder_window && (subscribed || snapshot.settings.reminders) {
                let reminder_id = format!("{}:reminder", m.id);
                let sent = snapshot
                    .sent_notifications
                    .iter()
                    .any(|id| id == &reminder_id);
                let is_new = match previous_reminder.as_ref() {
                    Some(previous) => Some(previous) != reminder_kickoff.as_ref(),
                    // A migrated state has no recorded kickoff. If the ID was
                    // already sent, do not replay it merely because the field is new.
                    None => !sent,
                };
                if is_new {
                    if sent {
                        snapshot.sent_notifications.retain(|id| id != &reminder_id);
                    }
                    let mins = kickoff
                        .map(|k| ((k - now).num_seconds() + 59) / 60)
                        .unwrap_or(snapshot.settings.reminder_minutes as i64)
                        .max(1);
                    alerts.push((reminder_id, format!("Kick-off in {mins} min · {name}")));
                }
                // Record the kickoff only once a reminder is allowed. Recording it
                // while reminders are disabled would silently consume the current
                // reminder when the user turns them on later in the same window.
                planned_reminder_kickoff = reminder_kickoff.clone();
            }
            // First/unconfirmed observations establish a baseline. A subscription
            // armed from a recent confirmed score keeps watching the next change.
            if let Some(previous) = previous.filter(|_| fresh) {
                let in_start_window = kickoff.is_some_and(|k| {
                    now >= k - Duration::minutes(START_EARLY_MINUTES)
                        && now - k <= Duration::minutes(START_GRACE_MINUTES)
                });
                if (subscribed || snapshot.settings.starts)
                    && m.status == "live"
                    && previous.status == "scheduled"
                    && in_start_window
                {
                    alerts.push((
                        format!("{}:start", m.id),
                        format!("Kick-off · {name} is underway"),
                    ));
                }
                let goal_baseline = if previous.status == "scheduled" {
                    matches!(m.status.as_str(), "live" | "halftime" | "suspended")
                        && in_start_window
                } else {
                    matches!(previous.status.as_str(), "live" | "halftime" | "suspended")
                        && previous.home.is_some()
                        && previous.away.is_some()
                };
                if (subscribed || snapshot.settings.goals)
                    && fresh_score
                    // A late goal can first appear in the same confirmed response
                    // that marks full-time. Already-finished baselines stay excluded.
                    && matches!(
                        m.status.as_str(),
                        "live" | "halftime" | "fulltime" | "suspended"
                    )
                    && goal_baseline
                    // An awarded forfeit score is not a goal.
                    && m.detail != crate::provider::FORFEIT_DETAIL
                {
                    if let (Some(home), Some(away)) = (m.home_score, m.away_score) {
                        let prev_home = previous.home.unwrap_or(0);
                        let prev_away = previous.away.unwrap_or(0);
                        let home_ceil = previous.home_high_water.unwrap_or(prev_home);
                        let away_ceil = previous.away_high_water.unwrap_or(prev_away);
                        let total_increased =
                            u64::from(home) + u64::from(away) > previous.high_water;
                        let side_reached_new_high = (home > prev_home && home > home_ceil)
                            || (away > prev_away && away > away_ceil);
                        let detail = m.detail.trim();
                        let clock = if m.status == "live" && !detail.is_empty() {
                            format!(" ({detail})")
                        } else {
                            String::new()
                        };
                        if total_increased || side_reached_new_high {
                            let prefix = if home > prev_home && away == prev_away {
                                format!("GOAL {}!", m.home.name)
                            } else if away > prev_away && home == prev_home {
                                format!("GOAL {}!", m.away.name)
                            } else {
                                "GOAL!".into()
                            };
                            alerts.push((
                                format!("{}:score:{home}:{away}", m.id),
                                format!(
                                    "{prefix} {} {home}–{away} {}{clock}",
                                    m.home.name, m.away.name
                                ),
                            ));
                        } else if home < prev_home || away < prev_away {
                            // VAR-disallowed goal or score correction: if the higher
                            // scoreline was already delivered, notify the correction and
                            // re-arm so a subsequent legitimate goal by the same team alerts.
                            let prev_score_id = format!("{}:score:{prev_home}:{prev_away}", m.id);
                            let higher_was_sent =
                                snapshot.sent_notifications.contains(&prev_score_id);
                            let higher_was_pending = snapshot
                                .pending_notifications
                                .iter()
                                .any(|event| event.id == prev_score_id);
                            if higher_was_sent || higher_was_pending {
                                reset_score_ceiling = true;
                            }
                            if higher_was_sent {
                                snapshot
                                    .sent_notifications
                                    .retain(|sent_id| sent_id != &prev_score_id);
                                alerts.push((
                                    format!("{}:correction:{home}:{away}", m.id),
                                    format!(
                                        "Score corrected · {} {home}–{away} {}{clock}",
                                        m.home.name, m.away.name
                                    ),
                                ));
                            }
                        }
                    }
                }
                if (subscribed || snapshot.settings.half_time)
                    && fresh_score
                    && m.status == "halftime"
                    && matches!(previous.status.as_str(), "scheduled" | "live" | "suspended")
                    && m.detail != crate::provider::FORFEIT_DETAIL
                {
                    if let (Some(home), Some(away)) = (m.home_score, m.away_score) {
                        alerts.push((
                            format!("{}:halftime", m.id),
                            format!("Half-time · {} {home}–{away} {}", m.home.name, m.away.name),
                        ));
                    }
                }
                if snapshot.settings.red_cards
                    && fresh_score
                    && previous.has_red_card_baseline
                    && matches!(m.status.as_str(), "live" | "halftime" | "fulltime")
                    && matches!(previous.status.as_str(), "live" | "halftime" | "suspended")
                {
                    if let Some(cards) = m.red_cards {
                        let home_red = cards.home > previous.red_cards_home;
                        let away_red = cards.away > previous.red_cards_away;
                        if home_red || away_red {
                            let detail = m.detail.trim();
                            let clock = if m.status == "live" && !detail.is_empty() {
                                format!(" ({detail})")
                            } else {
                                String::new()
                            };
                            let side = match (home_red, away_red) {
                                (true, false) => m.home.name.as_str(),
                                (false, true) => m.away.name.as_str(),
                                _ => &name,
                            };
                            let score_part = match (m.home_score, m.away_score) {
                                (Some(h), Some(a)) => {
                                    format!(" · {} {h}–{a} {}", m.home.name, m.away.name)
                                }
                                _ => String::new(),
                            };
                            alerts.push((
                                format!("{}:red:{}:{}", m.id, cards.home, cards.away),
                                format!("Red card · {side}{clock}{score_part}"),
                            ));
                        } else if cards.home < previous.red_cards_home
                            || cards.away < previous.red_cards_away
                        {
                            let prev_red_id = format!(
                                "{}:red:{}:{}",
                                m.id, previous.red_cards_home, previous.red_cards_away
                            );
                            let higher_was_sent =
                                snapshot.sent_notifications.contains(&prev_red_id);
                            let higher_was_pending = snapshot
                                .pending_notifications
                                .iter()
                                .any(|event| event.id == prev_red_id);
                            if higher_was_sent || higher_was_pending {
                                reset_red_card_ceiling = true;
                            }
                            if higher_was_sent {
                                snapshot
                                    .sent_notifications
                                    .retain(|sent_id| sent_id != &prev_red_id);
                            }
                        }
                    }
                }
            }
        }
        if let Some(previous) = previous.filter(|_| fresh) {
            if override_eligible
                && snapshot.settings.full_time
                && fresh_score
                && m.status == "fulltime"
                && matches!(
                    previous.status.as_str(),
                    "scheduled" | "live" | "halftime" | "suspended"
                )
                && m.detail != crate::provider::FORFEIT_DETAIL
            {
                if let (Some(home), Some(away)) = (m.home_score, m.away_score) {
                    let suffix = match m.shootout {
                        Some(s) => format!(" (PEN {}–{})", s.home, s.away),
                        None if m.detail.eq_ignore_ascii_case("AET") => " (AET)".into(),
                        _ => String::new(),
                    };
                    alerts.push((
                        format!("{}:fulltime", m.id),
                        format!(
                            "Full-time · {} {home}–{away} {}{suffix}",
                            m.home.name, m.away.name
                        ),
                    ));
                }
            }
        }
        let total = u64::from(m.home_score.unwrap_or(0)) + u64::from(m.away_score.unwrap_or(0));
        let high_water = if reset_score_ceiling {
            total
        } else {
            previous.map(|p| p.high_water.max(total)).unwrap_or(total)
        };
        let home_high_water = if reset_score_ceiling {
            m.home_score
        } else {
            match (
                previous.and_then(|p| p.home_high_water.or(p.home)),
                m.home_score,
            ) {
                (Some(prev), Some(curr)) => Some(prev.max(curr)),
                (Some(prev), None) => Some(prev),
                (None, curr) => curr,
            }
        };
        let away_high_water = if reset_score_ceiling {
            m.away_score
        } else {
            match (
                previous.and_then(|p| p.away_high_water.or(p.away)),
                m.away_score,
            ) {
                (Some(prev), Some(curr)) => Some(prev.max(curr)),
                (Some(prev), None) => Some(prev),
                (None, curr) => curr,
            }
        };
        let (red_cards_home, red_cards_away, has_red_card_baseline) = match m.red_cards {
            Some(cards) if reset_red_card_ceiling => (cards.home, cards.away, true),
            Some(cards) => (
                previous
                    .map(|p| p.red_cards_home.max(cards.home))
                    .unwrap_or(cards.home),
                previous
                    .map(|p| p.red_cards_away.max(cards.away))
                    .unwrap_or(cards.away),
                true,
            ),
            None => (
                previous.map(|p| p.red_cards_home).unwrap_or(0),
                previous.map(|p| p.red_cards_away).unwrap_or(0),
                previous.is_some_and(|p| p.has_red_card_baseline),
            ),
        };
        snapshot.alert_baselines.insert(
            m.id.clone(),
            AlertBaseline {
                priming: false,
                status: m.status.clone(),
                home: m.home_score,
                away: m.away_score,
                high_water,
                home_high_water,
                away_high_water,
                red_cards_home,
                red_cards_away,
                has_red_card_baseline,
                seen_at: now.to_rfc3339(),
                reminder_kickoff: planned_reminder_kickoff,
            },
        );
    }
    alerts.retain(|(id, _)| !snapshot.sent_notifications.contains(id));
    alerts
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::MatchAlert;

    fn now() -> DateTime<Utc> {
        date("2026-10-28T12:00:00Z").unwrap()
    }
    fn fixture() -> Snapshot {
        let mut snapshot = Snapshot::default();
        let mut m = crate::demo::mock().remove(0);
        m.id = "match-1".into();
        m.kickoff = (now() + Duration::minutes(10)).to_rfc3339();
        m.status = "scheduled".into();
        m.home_score = Some(0);
        m.away_score = Some(0);
        snapshot.matches = vec![m];
        snapshot.settings.favorites.clear();
        snapshot.settings.reminders = false;
        snapshot.settings.starts = false;
        snapshot.settings.goals = false;
        snapshot.settings.half_time = false;
        snapshot.settings.full_time = false;
        snapshot.settings.red_cards = false;
        snapshot
    }
    fn subscribe(snapshot: &mut Snapshot, enabled: bool) {
        let mut settings = snapshot.settings.clone();
        settings.match_alerts.insert(
            "match-1".into(),
            MatchAlert {
                enabled,
                expires_at: "client value ignored".into(),
            },
        );
        prepare_preferences(snapshot, &mut settings, now());
        snapshot.settings = settings;
    }
    #[test]
    fn independent_subscription_covers_reminder_start_and_goal_and_deduplicates() {
        let mut s = fixture();
        subscribe(&mut s, true);
        let reminder = plan(&mut s, now());
        assert_eq!(reminder.len(), 1);
        s.sent_notifications.push(reminder[0].0.clone());
        assert!(plan(&mut s, now()).is_empty());
        s.matches[0].status = "live".into();
        let start = plan(&mut s, now() + Duration::minutes(20));
        // A stale baseline cannot generate historical starts.
        assert!(start.is_empty());
        s.matches[0].home_score = Some(1);
        let goal = plan(&mut s, now() + Duration::minutes(21));
        assert_eq!(goal.len(), 1);
        assert!(goal[0].0.contains(":score:"));
        s.sent_notifications.push(goal[0].0.clone());
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.goals = true;
        assert!(plan(&mut s, now() + Duration::minutes(22)).is_empty());
    }
    #[test]
    fn an_awarded_forfeit_score_is_not_announced_as_a_goal() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.matches[0].status = "live".into();
        plan(&mut s, now() + Duration::minutes(20));
        let at = now() + Duration::minutes(21);
        let mut played = s.clone();
        played.matches[0].status = "fulltime".into();
        played.matches[0].home_score = Some(3);
        assert_eq!(
            plan(&mut played, at).len(),
            1,
            "a played late goal still alerts"
        );
        s.matches[0].status = "fulltime".into();
        s.matches[0].detail = crate::provider::FORFEIT_DETAIL.into();
        s.matches[0].home_score = Some(3);
        assert!(plan(&mut s, at).is_empty());
    }
    #[test]
    fn rich_goal_reminder_and_fulltime_notifications() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.settings.full_time = true;
        let reminder = plan(&mut s, now());
        assert_eq!(reminder.len(), 1);
        assert!(reminder[0].1.contains("Kick-off in 10 min"));
        s.matches[0].status = "live".into();
        s.matches[0].detail = "62'".into();
        plan(&mut s, now() + Duration::minutes(20));
        s.matches[0].home_score = Some(1);
        let goal = plan(&mut s, now() + Duration::minutes(21));
        assert_eq!(goal.len(), 1);
        assert!(goal[0]
            .1
            .starts_with(&format!("GOAL {}!", s.matches[0].home.name)));
        assert!(goal[0].1.contains("(62')"));
        s.matches[0].status = "halftime".into();
        s.matches[0].detail = "HT".into();
        s.settings.half_time = true;
        let ht = plan(
            &mut s,
            now() + Duration::minutes(21) + Duration::seconds(30),
        );
        assert_eq!(ht.len(), 1);
        assert_eq!(ht[0].0, "match-1:halftime");
        assert!(ht[0].1.starts_with("Half-time · "));
        assert!(ht[0].1.contains("1–0"));
        s.matches[0].status = "fulltime".into();
        s.matches[0].detail = "FT".into();
        let ft = plan(&mut s, now() + Duration::minutes(22));
        assert_eq!(ft.len(), 1);
        assert_eq!(ft[0].0, "match-1:fulltime");
        assert!(ft[0].1.starts_with("Full-time · "));
    }

    #[test]
    fn var_disallowed_goal_notifies_correction_when_already_sent_and_allows_other_side_to_score() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.goals = true;
        s.matches[0].status = "live".into();
        s.matches[0].detail = "28'".into();
        plan(&mut s, now());

        // Home scores 1-0 and notification is delivered.
        s.matches[0].home_score = Some(1);
        s.matches[0].detail = "30'".into();
        let goal = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(goal.len(), 1);
        s.sent_notifications.push(goal[0].0.clone());

        // VAR disallows the goal -> score drops back to 0-0.
        s.matches[0].home_score = Some(0);
        s.matches[0].detail = "32'".into();
        let correction = plan(&mut s, now() + Duration::minutes(2));
        assert_eq!(correction.len(), 1);
        assert_eq!(correction[0].0, "match-1:correction:0:0");
        assert!(correction[0].1.contains("Score corrected"));
        assert!(correction[0].1.contains("0–0"));
        s.sent_notifications.push(correction[0].0.clone());

        // Same team scores again (1-0) after VAR disallow -> must alert again!
        s.matches[0].home_score = Some(1);
        s.matches[0].detail = "36'".into();
        let same_team_goal = plan(&mut s, now() + Duration::minutes(3));
        assert_eq!(same_team_goal.len(), 1);
        assert_eq!(same_team_goal[0].0, "match-1:score:1:0");
        assert!(same_team_goal[0]
            .1
            .starts_with(&format!("GOAL {}!", s.matches[0].home.name)));
        s.sent_notifications.push(same_team_goal[0].0.clone());

        // Away team also scores (1-1).
        s.matches[0].away_score = Some(1);
        s.matches[0].detail = "40'".into();
        let away_goal = plan(&mut s, now() + Duration::minutes(4));
        assert_eq!(away_goal.len(), 1);
        assert_eq!(away_goal[0].0, "match-1:score:1:1");
        assert!(away_goal[0].1.contains("1–1"));
    }

    #[test]
    fn multi_goal_both_teams_simultaneous_favorites_and_extra_time_penalties() {
        let mut s = fixture();
        let mut second = crate::demo::mock().remove(1);
        second.id = "match-2".into();
        second.status = "live".into();
        second.detail = "15'".into();
        second.home_score = Some(0);
        second.away_score = Some(0);
        s.matches[0].status = "live".into();
        s.matches[0].detail = "15'".into();
        s.matches.push(second);
        let fav1 = s.matches[0].home.id.clone();
        let fav2 = s.matches[1].away.id.clone();
        s.settings.favorites = vec![fav1, fav2];
        s.settings.goals = true;
        s.settings.full_time = true;

        // Cold start during live matches: establishes baselines with zero spam.
        assert!(plan(&mut s, now()).is_empty());

        // Multiple goals by home in match-1 (0-0 -> 2-0) AND both teams score in match-2 (0-0 -> 1-1).
        s.matches[0].home_score = Some(2);
        s.matches[0].detail = "35'".into();
        s.matches[1].home_score = Some(1);
        s.matches[1].away_score = Some(1);
        s.matches[1].detail = "35'".into();
        let batch = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(batch.len(), 2);
        assert!(batch[0]
            .1
            .starts_with(&format!("GOAL {}!", s.matches[0].home.name)));
        assert!(batch[0].1.contains("2–0"));
        assert!(batch[1].1.starts_with("GOAL! "));
        assert!(batch[1].1.contains("1–1"));

        // Extra time goal (105') and penalty shootout full-time.
        s.matches[0].home_score = Some(2);
        s.matches[0].away_score = Some(2);
        s.matches[0].detail = "105'".into();
        let et_goal = plan(&mut s, now() + Duration::minutes(2));
        assert_eq!(et_goal.len(), 1);
        assert!(et_goal[0].1.contains("(105')"));
        s.matches[0].status = "fulltime".into();
        s.matches[0].detail = "FT-Pens".into();
        s.matches[0].shootout = Some(crate::model::Shootout { home: 5, away: 4 });
        let pen_ft = plan(&mut s, now() + Duration::minutes(3));
        assert_eq!(pen_ft.len(), 1);
        assert!(pen_ft[0].1.contains("(PEN 5–4)"));
    }

    #[test]
    fn optional_red_card_alerts_require_a_live_baseline_and_do_not_spam_history() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.red_cards = true;
        s.matches[0].status = "live".into();
        s.matches[0].detail = "55'".into();
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        // First observation establishes baseline without alerting historical red cards.
        assert!(plan(&mut s, now()).is_empty());

        // Second red card (away side) triggers a notification.
        s.matches[0].detail = "64'".into();
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 1 });
        let red = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(red.len(), 1);
        assert_eq!(red[0].0, "match-1:red:1:1");
        assert!(red[0].1.starts_with("Red card · "));
        assert!(red[0].1.contains("(64')"));
    }

    #[test]
    fn default_notification_preferences_cover_goals_halftime_and_fulltime() {
        let defaults = Settings::default();
        assert!(defaults.goals);
        assert!(defaults.half_time);
        assert!(defaults.full_time);
        assert!(defaults.close_to_tray);
        assert!(!defaults.starts);
        assert!(!defaults.reminders);
        assert!(!defaults.red_cards);
    }

    #[test]
    fn a_muted_match_suppresses_a_followed_club_fulltime_result() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.full_time = true;
        subscribe(&mut s, false);
        plan(&mut s, now());
        s.matches[0].status = "live".into();
        plan(&mut s, now() + Duration::minutes(20));
        s.matches[0].status = "fulltime".into();
        s.matches[0].detail = "FT".into();
        assert!(plan(&mut s, now() + Duration::minutes(21)).is_empty());
    }

    #[test]
    fn a_rescheduled_match_can_remind_again_but_duplicate_kickoffs_do_not() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.settings.reminder_minutes = 120;
        let first = plan(&mut s, now());
        assert_eq!(first.len(), 1);
        s.sent_notifications.push(first[0].0.clone());
        assert!(plan(&mut s, now()).is_empty());
        s.matches[0].kickoff = (now() + Duration::minutes(30)).to_rfc3339();
        let second = plan(&mut s, now() + Duration::minutes(20));
        assert_eq!(second.len(), 1);
        assert_eq!(second[0].0, "match-1:reminder");
        assert!(!s.sent_notifications.contains(&"match-1:reminder".into()));
    }

    #[test]
    fn enabling_kickoff_reminders_inside_the_window_still_alerts_once() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        // Followed club, but kickoff reminders are off: observing the window must
        // not consume the reminder that the user then asks for.
        assert!(plan(&mut s, now()).is_empty());
        assert!(s.alert_baselines["match-1"].reminder_kickoff.is_none());
        s.settings.reminders = true;
        let alerts = plan(&mut s, now());
        assert_eq!(alerts.len(), 1);
        assert_eq!(alerts[0].0, "match-1:reminder");
        assert!(plan(&mut s, now()).is_empty());
    }

    #[test]
    fn a_delayed_kickoff_still_reports_the_start_within_the_grace_period() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() + Duration::minutes(5)).to_rfc3339();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.starts = true;
        plan(&mut s, now());
        // The provider keeps reporting "scheduled" for 15 minutes after kickoff.
        plan(&mut s, now() + Duration::minutes(19));
        s.matches[0].status = "live".into();
        let alerts = plan(&mut s, now() + Duration::minutes(20));
        assert_eq!(alerts.len(), 1);
        assert!(alerts[0].0.ends_with(":start"));
    }

    #[test]
    fn first_goal_survives_a_scheduled_to_live_provider_jump() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() + Duration::minutes(2)).to_rfc3339();
        s.matches[0].home_score = None;
        s.matches[0].away_score = None;
        subscribe(&mut s, true);
        plan(&mut s, now());
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(1);
        s.matches[0].away_score = Some(0);
        let alerts = plan(&mut s, now() + Duration::minutes(3));
        assert!(
            alerts.iter().any(|(id, _)| id == "match-1:score:1:0"),
            "{alerts:?}"
        );
    }

    #[test]
    fn stale_or_forfeit_scheduled_jumps_do_not_invent_a_goal() {
        for case in ["stale", "forfeit"] {
            let mut s = fixture();
            s.matches[0].kickoff = (now() + Duration::minutes(2)).to_rfc3339();
            s.matches[0].home_score = None;
            s.matches[0].away_score = None;
            subscribe(&mut s, true);
            plan(&mut s, now());
            s.matches[0].status = "live".into();
            s.matches[0].home_score = Some(1);
            s.matches[0].away_score = Some(0);
            if case == "forfeit" {
                s.matches[0].detail = crate::provider::FORFEIT_DETAIL.into();
            }
            let at = if case == "stale" {
                now() + Duration::minutes(6)
            } else {
                now() + Duration::minutes(3)
            };
            assert!(
                !plan(&mut s, at)
                    .iter()
                    .any(|(id, _)| id.contains(":score:")),
                "{case}"
            );
        }
    }

    #[test]
    fn a_scheduled_to_fulltime_jump_does_not_create_a_goal() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() + Duration::minutes(2)).to_rfc3339();
        s.matches[0].home_score = None;
        s.matches[0].away_score = None;
        subscribe(&mut s, true);
        plan(&mut s, now());
        s.matches[0].status = "fulltime".into();
        s.matches[0].home_score = Some(1);
        s.matches[0].away_score = Some(0);
        assert!(!plan(&mut s, now() + Duration::minutes(3))
            .iter()
            .any(|(id, _)| id.contains(":score:")));
    }

    #[test]
    fn a_fresh_scheduled_to_fulltime_jump_still_plans_the_final_score() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() - Duration::minutes(100)).to_rfc3339();
        s.matches[0].home_score = None;
        s.matches[0].away_score = None;
        s.settings.full_time = true;
        subscribe(&mut s, true);
        plan(&mut s, now());
        s.matches[0].status = "fulltime".into();
        s.matches[0].detail = "FT".into();
        s.matches[0].home_score = Some(1);
        s.matches[0].away_score = Some(0);
        let alerts = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(alerts.len(), 1);
        assert_eq!(alerts[0].0, "match-1:fulltime");
        assert!(alerts[0].1.contains("1–0"));
    }

    #[test]
    fn a_cold_scheduled_baseline_does_not_replay_a_fulltime_result() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() - Duration::minutes(100)).to_rfc3339();
        s.matches[0].home_score = None;
        s.matches[0].away_score = None;
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.full_time = true;
        plan(&mut s, now() - Duration::hours(3));
        s.matches[0].status = "fulltime".into();
        s.matches[0].detail = "FT".into();
        s.matches[0].home_score = Some(1);
        s.matches[0].away_score = Some(0);
        assert!(plan(&mut s, now()).is_empty());
    }

    #[test]
    fn a_provider_lag_beyond_the_grace_period_does_not_replay_the_start() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() - Duration::minutes(10)).to_rfc3339();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.starts = true;
        plan(&mut s, now() + Duration::minutes(30));
        s.matches[0].status = "live".into();
        assert!(
            plan(&mut s, now() + Duration::minutes(31)).is_empty(),
            "a start observed long after the nominal kickoff is not useful"
        );
    }

    #[test]
    fn fresh_start_emits_one_event_when_both_paths_apply_and_mute_overrides_teams() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.starts = true;
        plan(&mut s, now() + Duration::minutes(9));
        s.matches[0].status = "live".into();
        let alerts = plan(&mut s, now() + Duration::minutes(10));
        assert_eq!(alerts.len(), 1);
        assert!(alerts[0].0.ends_with(":start"));
        subscribe(&mut s, false);
        s.settings.goals = true;
        plan(&mut s, now() + Duration::minutes(11));
        s.matches[0].home_score = Some(1);
        assert!(plan(&mut s, now() + Duration::minutes(12)).is_empty());
    }
    #[test]
    fn new_subscription_arms_from_confirmed_score_without_replaying_history_or_corrections() {
        let mut s = fixture();
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(2);
        plan(&mut s, now());
        subscribe(&mut s, true);
        assert!(
            plan(&mut s, now()).is_empty(),
            "enabling must not replay the current score"
        );
        s.matches[0].home_score = Some(3);
        assert_eq!(
            plan(&mut s, now() + Duration::minutes(1)).len(),
            1,
            "the first new goal after enabling must alert"
        );
        let mut reloaded: Snapshot =
            serde_json::from_str(&serde_json::to_string(&s).unwrap()).unwrap();
        assert!(reloaded.settings.match_alerts["match-1"].enabled);
        reloaded.matches[0].home_score = Some(2);
        assert!(plan(&mut reloaded, now() + Duration::minutes(2)).is_empty());
        reloaded.matches[0].home_score = Some(3);
        assert!(plan(&mut reloaded, now() + Duration::minutes(3)).is_empty());
        reloaded.matches[0].home_score = Some(4);
        assert_eq!(plan(&mut reloaded, now() + Duration::minutes(4)).len(), 1);
        reloaded.matches[0].home_score = Some(5);
        assert!(plan(&mut reloaded, now() + Duration::hours(3)).is_empty());
    }
    #[test]
    fn compatibility_and_expiry_preserve_saved_compact_preference() {
        let old: Settings = serde_json::from_str("{}").unwrap();
        assert!(!old.compact);
        assert!(old.match_alerts.is_empty());
        assert!(
            serde_json::from_str::<Settings>(r#"{"compact":true}"#)
                .unwrap()
                .compact
        );
        let mut s = fixture();
        subscribe(&mut s, true);
        let expiry = s.settings.match_alerts["match-1"].expires_at.clone();
        s.matches.clear();
        cleanup(&mut s, now() + Duration::days(1));
        assert_eq!(s.settings.match_alerts["match-1"].expires_at, expiry);
        cleanup(&mut s, now() + Duration::days(31));
        assert!(s.settings.match_alerts.is_empty());
        s = fixture();
        subscribe(&mut s, false);
        s.matches[0].status = "fulltime".into();
        cleanup(&mut s, now() + Duration::days(2));
        assert!(s.settings.match_alerts.is_empty());
    }

    #[test]
    fn champions_league_favorites_plan_distinct_events_and_goals() {
        let mut s = fixture();
        let team = s.matches[0].home.id.clone();
        s.matches[0].kickoff = (now() + Duration::minutes(10)).to_rfc3339();
        s.settings.favorites = vec![team.clone()];
        s.settings.reminders = true;
        s.settings.reminder_minutes = 30;
        let mut ucl = s.matches[0].clone();
        ucl.id = "ucl-match-1".into();
        ucl.league = crate::model::Competition::ChampionsLeague;
        ucl.competition = "Champions League".into();
        ucl.kickoff = (now() + Duration::minutes(20)).to_rfc3339();
        s.matches.push(ucl);
        let reminders = plan(&mut s, now());
        assert_eq!(reminders.len(), 2, "one reminder per match, never per team");
        let ids: std::collections::HashSet<_> = reminders.iter().map(|(id, _)| id).collect();
        assert_eq!(ids.len(), 2);
        assert!(ids.contains(&"match-1:reminder".to_string()));
        assert!(ids.contains(&"ucl-match-1:reminder".to_string()));

        // A confirmed UCL score transition produces a goal event through the same
        // planner as the Premier League.
        let mut live = fixture();
        live.matches[0].league = crate::model::Competition::ChampionsLeague;
        live.matches[0].status = "live".into();
        live.matches[0].home_score = Some(0);
        live.matches[0].away_score = Some(0);
        live.matches[0].kickoff = (now() - Duration::minutes(5)).to_rfc3339();
        live.settings.favorites = vec![live.matches[0].home.id.clone()];
        live.settings.goals = true;
        assert!(plan(&mut live, now()).is_empty());
        live.matches[0].home_score = Some(1);
        let goals = plan(&mut live, now() + Duration::minutes(1));
        assert_eq!(goals.len(), 1);
        assert_eq!(goals[0].0, "match-1:score:1:0");
        assert!(goals[0].1.contains("1–0"));
        live.sent_notifications.push(goals[0].0.clone());
        assert!(plan(&mut live, now() + Duration::minutes(2)).is_empty());
    }

    #[test]
    fn cosmetic_saves_preserve_subscription_baselines_and_feed_timestamps() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.matches[0].status = "live".into();
        s.updated_at = Some(now().to_rfc3339());
        plan(&mut s, now());
        let mut settings = s.settings.clone();
        settings.opacity = 80;
        prepare_preferences(&mut s, &mut settings, now());
        assert!(s.alert_baselines.contains_key("match-1"));
        assert_eq!(s.updated_at.as_deref(), Some(now().to_rfc3339().as_str()));
        s.matches[0].home_score = Some(1);
        assert_eq!(plan(&mut s, now() + Duration::minutes(1)).len(), 1);
    }

    #[test]
    fn subscriptions_with_stale_or_unconfirmed_scores_still_prime_without_historical_alerts() {
        for condition in ["stale", "mismatch", "old", "missing"] {
            let mut s = fixture();
            s.matches[0].status = "live".into();
            s.matches[0].home_score = Some(2);
            plan(&mut s, now());
            match condition {
                "stale" => s.matches[0].score_stale = true,
                "mismatch" => s.matches[0].home_score = Some(3),
                "old" => {
                    s.alert_baselines.get_mut("match-1").unwrap().seen_at =
                        (now() - Duration::minutes(6)).to_rfc3339()
                }
                "missing" => s.matches[0].away_score = None,
                _ => unreachable!(),
            }
            subscribe(&mut s, true);
            assert!(s.alert_baselines["match-1"].priming, "{condition}");
            s.matches[0].score_stale = false;
            s.matches[0].home_score = Some(4);
            s.matches[0].away_score = Some(0);
            assert!(
                plan(&mut s, now() + Duration::minutes(1)).is_empty(),
                "{condition}"
            );
            s.matches[0].home_score = Some(5);
            assert_eq!(
                plan(&mut s, now() + Duration::minutes(2)).len(),
                1,
                "{condition}"
            );
        }
    }

    #[test]
    fn slightly_early_kickoff_still_alerts_start_and_first_goal() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() + Duration::minutes(1)).to_rfc3339();
        s.matches[0].home_score = None;
        s.matches[0].away_score = None;
        subscribe(&mut s, true);
        plan(&mut s, now());
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(1);
        s.matches[0].away_score = Some(0);
        let alerts = plan(&mut s, now() + Duration::seconds(30));
        assert!(alerts.iter().any(|(id, _)| id == "match-1:start"));
        assert!(alerts.iter().any(|(id, _)| id == "match-1:score:1:0"));
    }

    #[test]
    fn overturned_red_card_rearms_baseline_for_subsequent_dismissal() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.settings.red_cards = true;
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(0);
        s.matches[0].away_score = Some(0);
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        assert!(plan(&mut s, now()).is_empty());

        // First red card alerts and is marked sent.
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        let first = plan(&mut s, now() + Duration::minutes(1));
        assert!(first.iter().any(|(id, _)| id == "match-1:red:1:0"));
        s.sent_notifications.push("match-1:red:1:0".into());

        // VAR overturns the red card back to 0: baseline re-arms.
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        assert!(plan(&mut s, now() + Duration::minutes(2)).is_empty());
        assert_eq!(s.alert_baselines["match-1"].red_cards_home, 0);

        // Later legitimate red card fires again.
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        let second = plan(&mut s, now() + Duration::minutes(3));
        assert!(second.iter().any(|(id, _)| id == "match-1:red:1:0"));
    }
}
