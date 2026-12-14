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

fn clean_event_text(value: &str, max_len: usize) -> Option<String> {
    let cleaned: String = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.is_empty() || cleaned.len() > max_len || cleaned.chars().any(char::is_control) {
        None
    } else {
        Some(cleaned)
    }
}

fn event_minute(value: &str) -> Option<String> {
    let minute = clean_event_text(value, 40)?;
    if !minute.is_empty() && minute.bytes().all(|byte| byte.is_ascii_digit()) {
        Some(format!("{minute}'"))
    } else {
        Some(minute)
    }
}

fn latest_goal_description(m: &crate::model::Match, team_id: &str) -> Option<String> {
    let events = m.scoreboard_events.as_ref()?;
    let goals = events.iter().filter(|event| {
        !event.shootout
            && event.team_id == team_id
            && (event.kind == "goal"
                || event.kind == "own-goal"
                || event.kind == "penalty-scored"
                || event.own_goal
                || event.penalty)
    });
    let score = if team_id == m.home.id {
        m.home_score
    } else {
        m.away_score
    }?;
    if goals.clone().count() != score as usize {
        return None;
    }
    let event = goals.max_by(|a, b| a.seconds.cmp(&b.seconds).then_with(|| a.id.cmp(&b.id)))?;
    let player = clean_event_text(event.player.as_deref()?, 80)?;
    let minute = event_minute(&event.minute)?;
    let mut suffix = String::new();
    if event.penalty || event.kind == "penalty-scored" {
        suffix.push_str(" (pen)");
    }
    if event.own_goal || event.kind == "own-goal" {
        suffix.push_str(" (OG)");
    }
    Some(format!("{player} {minute}{suffix}"))
}

fn latest_dismissal_description(
    m: &crate::model::Match,
    team_id: &str,
) -> Option<(String, String, String)> {
    let events = m.scoreboard_events.as_ref()?;
    let dismissals = events.iter().filter(|event| {
        !event.shootout
            && event.team_id == team_id
            && (event.kind == "red-card" || event.kind == "second-yellow-card")
    });
    let cards = m.red_cards?;
    let count = if team_id == m.home.id {
        cards.home
    } else {
        cards.away
    };
    if dismissals.clone().count() != count as usize {
        return None;
    }
    let event =
        dismissals.max_by(|a, b| a.seconds.cmp(&b.seconds).then_with(|| a.id.cmp(&b.id)))?;
    let player = clean_event_text(event.player.as_deref()?, 80)?;
    let minute = event_minute(&event.minute)?;
    let label = if event.kind == "second-yellow-card" {
        "Second yellow"
    } else {
        "Red card"
    };
    Some((label.to_owned(), player, minute))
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
                        && ((m.status == "scheduled" && date(&m.kickoff).is_some_and(|k| k > now))
                            || (m.home_score.is_some() && m.away_score.is_some()))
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

fn stored_red_signature(
    incoming: Option<&Vec<String>>,
    previous: Option<&str>,
    count: u32,
) -> Option<String> {
    if count == 0 {
        return None;
    }
    match incoming {
        Some(tokens) if !tokens.is_empty() => Some(tokens.join(",")),
        Some(_) => None,
        None => previous
            .filter(|value| !value.is_empty())
            .map(str::to_owned),
    }
}

pub fn prime_restart_baselines(snapshot: &mut Snapshot) {
    let active_ids: std::collections::HashSet<String> = snapshot
        .matches
        .iter()
        .filter(|m| matches!(m.status.as_str(), "live" | "halftime" | "suspended"))
        .map(|m| m.id.clone())
        .collect();
    for (id, baseline) in &mut snapshot.alert_baselines {
        if active_ids.contains(id) {
            baseline.priming = true;
        }
    }
}

pub fn whistle_body(m: &crate::model::Match, home: u32, away: u32) -> String {
    let score = format!("{} {home}–{away} {}", m.home.name, m.away.name);
    if m.status == "halftime" {
        return format!("Half-time · {score}");
    }
    let suffix = match m.shootout {
        Some(s) => format!(" (PEN {}–{})", s.home, s.away),
        None if m.detail.eq_ignore_ascii_case("AET") => " (AET)".into(),
        _ => String::new(),
    };
    format!("Full-time · {score}{suffix}")
}

pub(crate) fn reminder_body(
    m: &crate::model::Match,
    kickoff: DateTime<Utc>,
    now: DateTime<Utc>,
) -> String {
    let remaining_ms = (kickoff - now).num_milliseconds().max(1) as u64;
    format!(
        "Kick-off in {} min · {} vs {}",
        remaining_ms.div_ceil(60_000),
        m.home.name,
        m.away.name
    )
}

// Pure planning: each event has one ID regardless of team or match eligibility.
// Sent IDs are recorded by the delivery queue only after the native API returns success.
// A per-match On override replaces the club default and bypasses the reminder,
// start, goal and half-time switches; full-time and red cards still need their
// global switches. The delivery queue re-checks the same rule before submitting.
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
        let mut reset_home_ceiling = false;
        let mut reset_away_ceiling = false;
        let mut reset_home_red_ceiling = false;
        let mut reset_away_red_ceiling = false;
        if override_eligible {
            let within_reminder_window = m.status == "scheduled"
                && m.detail != "Delayed"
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
                    if let Some(kickoff) = kickoff {
                        alerts.push((reminder_id, reminder_body(m, kickoff, now)));
                    }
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
                        let home_dropped = home < prev_home;
                        let away_dropped = away < prev_away;
                        let prev_score_id = format!("{}:score:{prev_home}:{prev_away}", m.id);
                        let higher_was_sent = snapshot.sent_notifications.contains(&prev_score_id);
                        if home_dropped {
                            reset_home_ceiling = true;
                        }
                        if away_dropped {
                            reset_away_ceiling = true;
                        }
                        if (home_dropped || away_dropped) && higher_was_sent {
                            snapshot
                                .sent_notifications
                                .retain(|sent_id| sent_id != &prev_score_id);
                        }
                        let scoring_team = match (home > prev_home, away > prev_away) {
                            (true, false) => Some(&m.home),
                            (false, true) => Some(&m.away),
                            _ => None,
                        };
                        let description =
                            scoring_team.and_then(|team| latest_goal_description(m, &team.id));
                        let unexplained_flip = (home_dropped || away_dropped)
                            && !total_increased
                            && description.is_none();
                        if total_increased || (side_reached_new_high && !unexplained_flip) {
                            let prefix = scoring_team.map_or_else(
                                || "GOAL!".into(),
                                |team| format!("GOAL {}!", team.name),
                            );
                            let body = match description {
                                Some(description) => format!(
                                    "{prefix} {description} · {} {home}–{away} {}{clock}",
                                    m.home.name, m.away.name
                                ),
                                None => format!(
                                    "{prefix} {} {home}–{away} {}{clock}",
                                    m.home.name, m.away.name
                                ),
                            };
                            alerts.push((format!("{}:score:{home}:{away}", m.id), body));
                        } else if home_dropped || away_dropped {
                            // VAR-disallowed goal or score correction: if the higher
                            // scoreline was already delivered, notify the correction.
                            // Dropped-side ceilings reset above regardless, so a
                            // subsequent legitimate goal by that side alerts again.
                            if higher_was_sent {
                                let correction = format!("{}:correction:{home}:{away}", m.id);
                                snapshot.sent_notifications.retain(|id| id != &correction);
                                alerts.push((
                                    correction,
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
                        alerts.push((format!("{}:halftime", m.id), whistle_body(m, home, away)));
                    }
                }
                if snapshot.settings.red_cards
                    && fresh_score
                    && previous.has_red_card_baseline
                    && matches!(m.status.as_str(), "live" | "halftime" | "fulltime")
                    && matches!(previous.status.as_str(), "live" | "halftime" | "suspended")
                {
                    if let Some(cards) = m.red_cards {
                        let incoming_home_signature = m
                            .red_card_signatures
                            .as_ref()
                            .and_then(|signatures| signatures.home.as_ref())
                            .filter(|tokens| !tokens.is_empty())
                            .map(|tokens| tokens.join(","));
                        let incoming_away_signature = m
                            .red_card_signatures
                            .as_ref()
                            .and_then(|signatures| signatures.away.as_ref())
                            .filter(|tokens| !tokens.is_empty())
                            .map(|tokens| tokens.join(","));
                        let signature_swapped = |count: u32,
                                                 ceiling: u32,
                                                 stored: &Option<String>,
                                                 incoming: &Option<String>|
                         -> bool {
                            count >= 1
                                && count == ceiling
                                && stored.as_deref().is_some_and(|value| !value.is_empty())
                                && incoming
                                    .as_deref()
                                    .is_some_and(|value| Some(value) != stored.as_deref())
                        };
                        let home_swapped = signature_swapped(
                            cards.home,
                            previous.red_cards_home,
                            &previous.home_red_signature,
                            &incoming_home_signature,
                        );
                        let away_swapped = signature_swapped(
                            cards.away,
                            previous.red_cards_away,
                            &previous.away_red_signature,
                            &incoming_away_signature,
                        );
                        let home_red = cards.home > previous.red_cards_home || home_swapped;
                        let away_red = cards.away > previous.red_cards_away || away_swapped;
                        let home_red_dropped = cards.home < previous.red_cards_home;
                        let away_red_dropped = cards.away < previous.red_cards_away;
                        if home_red_dropped {
                            reset_home_red_ceiling = true;
                        }
                        if away_red_dropped {
                            reset_away_red_ceiling = true;
                        }
                        let prev_red_id = format!(
                            "{}:red:{}:{}",
                            m.id, previous.red_cards_home, previous.red_cards_away
                        );
                        let higher_red_was_sent =
                            snapshot.sent_notifications.contains(&prev_red_id);
                        if (home_red_dropped || away_red_dropped) && higher_red_was_sent {
                            snapshot
                                .sent_notifications
                                .retain(|sent_id| sent_id != &prev_red_id);
                        }
                        if home_swapped || away_swapped {
                            let current_red_id =
                                format!("{}:red:{}:{}", m.id, cards.home, cards.away);
                            snapshot
                                .sent_notifications
                                .retain(|sent_id| sent_id != &current_red_id);
                        }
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
                            let dismissal_team_id = match (home_red, away_red) {
                                (true, false) => Some(m.home.id.as_str()),
                                (false, true) => Some(m.away.id.as_str()),
                                _ => None,
                            };
                            let body = match dismissal_team_id
                                .and_then(|team_id| latest_dismissal_description(m, team_id))
                            {
                                Some((label, player, minute)) => format!(
                                    "{label} · {player} {minute} · {} vs {}{clock}{score_part}",
                                    m.home.name, m.away.name
                                ),
                                None => format!("Red card · {side}{clock}{score_part}"),
                            };
                            alerts.push((
                                format!("{}:red:{}:{}", m.id, cards.home, cards.away),
                                body,
                            ));
                        }
                        if (home_red_dropped || away_red_dropped) && higher_red_was_sent {
                            let detail = m.detail.trim();
                            let clock = if m.status == "live" && !detail.is_empty() {
                                format!(" ({detail})")
                            } else {
                                String::new()
                            };
                            let correction =
                                format!("{}:red-correction:{}:{}", m.id, cards.home, cards.away);
                            snapshot.sent_notifications.retain(|id| id != &correction);
                            alerts.push((
                                correction,
                                format!(
                                    "Red card overturned · {name} · Reds {}:{}{clock}",
                                    cards.home, cards.away
                                ),
                            ));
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
                    alerts.push((format!("{}:fulltime", m.id), whistle_body(m, home, away)));
                }
            }
        }
        let total = u64::from(m.home_score.unwrap_or(0)) + u64::from(m.away_score.unwrap_or(0));
        let high_water = if reset_home_ceiling || reset_away_ceiling {
            total
        } else {
            previous.map(|p| p.high_water.max(total)).unwrap_or(total)
        };
        let home_high_water = if reset_home_ceiling {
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
        let away_high_water = if reset_away_ceiling {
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
            Some(cards) => (
                if reset_home_red_ceiling {
                    cards.home
                } else {
                    previous
                        .map(|p| p.red_cards_home.max(cards.home))
                        .unwrap_or(cards.home)
                },
                if reset_away_red_ceiling {
                    cards.away
                } else {
                    previous
                        .map(|p| p.red_cards_away.max(cards.away))
                        .unwrap_or(cards.away)
                },
                true,
            ),
            None => (
                previous.map(|p| p.red_cards_home).unwrap_or(0),
                previous.map(|p| p.red_cards_away).unwrap_or(0),
                previous.is_some_and(|p| p.has_red_card_baseline),
            ),
        };
        let home_red_signature = stored_red_signature(
            m.red_card_signatures.as_ref().and_then(|s| s.home.as_ref()),
            previous.and_then(|p| p.home_red_signature.as_deref()),
            m.red_cards.map(|c| c.home).unwrap_or(red_cards_home),
        );
        let away_red_signature = stored_red_signature(
            m.red_card_signatures.as_ref().and_then(|s| s.away.as_ref()),
            previous.and_then(|p| p.away_red_signature.as_deref()),
            m.red_cards.map(|c| c.away).unwrap_or(red_cards_away),
        );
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
                home_red_signature,
                away_red_signature,
                seen_at: now.to_rfc3339(),
                reminder_kickoff: planned_reminder_kickoff,
            },
        );
    }
    alerts.retain(|(id, _)| !snapshot.sent_notifications.contains(id));
    let mut seen = std::collections::HashSet::new();
    alerts.retain(|(id, _)| seen.insert(id.clone()));
    // Simultaneous events in one refresh deliver deterministically: followed
    // clubs first, then subscribed-only override matches, then stable match
    // ID. The sort is stable, so events within one match keep planned order.
    let priority = |alert_id: &str| -> (u8, String) {
        let matched = snapshot.matches.iter().find(|m| {
            alert_id.len() > m.id.len()
                && alert_id.starts_with(&m.id)
                && alert_id.as_bytes()[m.id.len()] == b':'
        });
        match matched {
            Some(m) => {
                let followed = snapshot.settings.favorites.contains(&m.home.id)
                    || snapshot.settings.favorites.contains(&m.away.id);
                let subscribed = snapshot
                    .settings
                    .match_alerts
                    .get(&m.id)
                    .is_some_and(|p| p.enabled);
                let rank = if followed {
                    0
                } else if subscribed {
                    1
                } else {
                    2
                };
                (rank, m.id.clone())
            }
            None => (2, alert_id.to_owned()),
        }
    };
    alerts.sort_by_key(|a| priority(&a.0));
    alerts
}

#[cfg(test)]
#[path = "contract_tests.rs"]
mod contract_tests;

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
    fn confirmed_delay_suppresses_reminders_without_consuming_kickoff() {
        let mut s = fixture();
        subscribe(&mut s, true);
        s.matches[0].detail = "Delayed".into();
        assert!(plan(&mut s, now()).is_empty());
        s.matches[0].status = "live".into();
        s.matches[0].detail = "1'".into();
        assert_eq!(
            plan(&mut s, now() + Duration::minutes(10))[0].0,
            "match-1:start"
        );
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
    fn subscribing_just_before_kickoff_keeps_the_start_and_opening_goal() {
        let mut s = fixture();
        s.matches[0].kickoff = (now() + Duration::minutes(1)).to_rfc3339();
        s.matches[0].home_score = None;
        s.matches[0].away_score = None;
        plan(&mut s, now());
        subscribe(&mut s, true);
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(1);
        s.matches[0].away_score = Some(0);
        let alerts = plan(&mut s, now() + Duration::minutes(2));
        assert!(
            alerts.iter().any(|(id, _)| id == "match-1:start"),
            "{alerts:?}"
        );
        assert!(alerts.iter().any(|(id, _)| id == "match-1:score:1:0"));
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
        // A confirmed drop resets that side's ceiling, so scoring back to 3
        // is a new goal after the correction rather than a replay.
        reloaded.matches[0].home_score = Some(3);
        assert_eq!(plan(&mut reloaded, now() + Duration::minutes(3)).len(), 1);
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

        // VAR overturns the red card back to 0: the already-sent dismissal
        // is corrected and the baseline re-arms.
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        let correction = plan(&mut s, now() + Duration::minutes(2));
        assert_eq!(correction.len(), 1);
        assert_eq!(correction[0].0, "match-1:red-correction:0:0");
        assert!(correction[0].1.starts_with("Red card overturned"));
        assert_eq!(s.alert_baselines["match-1"].red_cards_home, 0);
        s.sent_notifications.push(correction[0].0.clone());

        // Later legitimate red card fires again.
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        let second = plan(&mut s, now() + Duration::minutes(3));
        assert!(second.iter().any(|(id, _)| id == "match-1:red:1:0"));
    }

    #[allow(clippy::too_many_arguments)]
    fn scoreboard_event(
        kind: &str,
        team_id: &str,
        player: &str,
        minute: &str,
        seconds: u32,
        own_goal: bool,
        penalty: bool,
        shootout: bool,
    ) -> crate::model::ScoreboardEvent {
        crate::model::ScoreboardEvent {
            id: format!("{kind}:{team_id}:{player}:{minute}"),
            kind: kind.into(),
            team_id: team_id.into(),
            player: Some(player.into()),
            minute: minute.into(),
            seconds,
            own_goal,
            penalty,
            shootout,
        }
    }

    fn live_goal_snapshot() -> Snapshot {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.goals = true;
        s.matches[0].status = "live".into();
        s.matches[0].detail = "60'".into();
        s.matches[0].home_score = Some(0);
        s.matches[0].away_score = Some(0);
        assert!(plan(&mut s, now()).is_empty());
        s
    }

    #[test]
    fn a_second_var_overturn_to_the_same_score_still_corrects_the_new_goal() {
        let mut s = live_goal_snapshot();
        for home in [1, 0, 1, 0] {
            s.matches[0].home_score = Some(home);
            let alerts = plan(&mut s, now());
            assert_eq!(
                alerts.len(),
                1,
                "score {home}-0, sent {:?}",
                s.sent_notifications
            );
            s.sent_notifications.push(alerts[0].0.clone());
        }
        assert!(plan(&mut s, now()).is_empty());
    }

    #[test]
    fn a_second_red_card_overturn_still_corrects_the_new_dismissal() {
        let mut s = live_goal_snapshot();
        s.settings.red_cards = true;
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        plan(&mut s, now());
        for home in [1, 0, 1, 0] {
            s.matches[0].red_cards = Some(crate::model::RedCards { home, away: 0 });
            let alerts = plan(&mut s, now());
            assert_eq!(
                alerts.len(),
                1,
                "reds {home}-0, sent {:?}",
                s.sent_notifications
            );
            s.sent_notifications.push(alerts[0].0.clone());
        }
        assert!(plan(&mut s, now()).is_empty());
    }

    #[test]
    fn a_lagging_event_list_does_not_credit_the_previous_scorer() {
        let mut s = live_goal_snapshot();
        s.matches[0].home_score = Some(1);
        s.matches[0].scoreboard_events = Some(vec![scoreboard_event(
            "goal",
            &s.matches[0].home.id,
            "First scorer",
            "12'",
            720,
            false,
            false,
            false,
        )]);
        plan(&mut s, now());
        s.matches[0].home_score = Some(2);
        let goal = plan(&mut s, now() + Duration::seconds(30));
        assert_eq!(goal[0].0, "match-1:score:2:0");
        assert!(!goal[0].1.contains("First scorer"), "{goal:?}");
    }

    #[test]
    fn a_lagging_event_list_does_not_name_the_first_dismissed_player_twice() {
        let mut s = live_goal_snapshot();
        s.settings.red_cards = true;
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        s.matches[0].scoreboard_events = Some(vec![scoreboard_event(
            "red-card",
            &s.matches[0].home.id,
            "First player",
            "15'",
            900,
            false,
            false,
            false,
        )]);
        plan(&mut s, now());
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 2, away: 0 });
        let red = plan(&mut s, now() + Duration::seconds(30));
        assert_eq!(red[0].0, "match-1:red:2:0");
        assert!(!red[0].1.contains("First player"), "{red:?}");
    }

    #[test]
    fn enriched_goal_text_uses_scorer_minute_penalty_and_own_goal_with_clean_fallbacks() {
        let mut s = live_goal_snapshot();
        let home_id = s.matches[0].home.id.clone();
        let away_id = s.matches[0].away.id.clone();
        s.matches[0].home_score = Some(1);
        s.matches[0].detail = "67'".into();
        s.matches[0].scoreboard_events = Some(vec![
            scoreboard_event(
                "goal",
                &away_id,
                "Other Player",
                "10'",
                600,
                false,
                false,
                false,
            ),
            scoreboard_event(
                "penalty-scored",
                &home_id,
                "Bukayo Saka",
                "67'",
                4020,
                false,
                true,
                false,
            ),
        ]);
        let goal = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(goal.len(), 1);
        assert!(goal[0].1.starts_with(&format!(
            "GOAL {}! Bukayo Saka 67' (pen) · ",
            s.matches[0].home.name
        )));
        assert!(goal[0].1.contains("1–0"));
        assert!(goal[0].1.contains("(67')"));

        let mut own = live_goal_snapshot();
        let away_id = own.matches[0].away.id.clone();
        own.matches[0].away_score = Some(1);
        own.matches[0].detail = "80'".into();
        own.matches[0].scoreboard_events = Some(vec![scoreboard_event(
            "own-goal",
            &away_id,
            "Malo Gusto",
            "80'",
            4800,
            true,
            false,
            false,
        )]);
        let og = plan(&mut own, now() + Duration::minutes(1));
        assert_eq!(og.len(), 1);
        assert!(og[0].1.contains("Malo Gusto 80' (OG)"));
        assert!(og[0].1.contains("0–1"));

        let mut fallback = live_goal_snapshot();
        fallback.matches[0].home_score = Some(1);
        fallback.matches[0].detail = "67'".into();
        let plain = plan(&mut fallback, now() + Duration::minutes(1));
        assert_eq!(
            plain[0].1,
            format!(
                "GOAL {}! {} 1–0 {} (67')",
                fallback.matches[0].home.name,
                fallback.matches[0].home.name,
                fallback.matches[0].away.name
            )
        );

        let mut shootout_only = live_goal_snapshot();
        let home_id = shootout_only.matches[0].home.id.clone();
        shootout_only.matches[0].home_score = Some(1);
        shootout_only.matches[0].detail = "67'".into();
        shootout_only.matches[0].scoreboard_events = Some(vec![scoreboard_event(
            "penalty-scored",
            &home_id,
            "Shootout Scorer",
            "67'",
            4020,
            false,
            true,
            true,
        )]);
        let plain = plan(&mut shootout_only, now() + Duration::minutes(1));
        assert!(!plain[0].1.contains("Shootout Scorer"));
        assert!(plain[0]
            .1
            .starts_with(&format!("GOAL {}! ", shootout_only.matches[0].home.name)));

        let mut both = live_goal_snapshot();
        both.matches[0].home_score = Some(1);
        both.matches[0].away_score = Some(1);
        both.matches[0].detail = "70'".into();
        let generic = plan(&mut both, now() + Duration::minutes(1));
        assert_eq!(generic.len(), 1);
        assert!(generic[0].1.starts_with("GOAL! "));
        assert!(generic[0].1.contains("1–1"));
    }

    #[test]
    fn enriched_red_card_text_distinguishes_second_yellow_and_falls_back_cleanly() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.red_cards = true;
        s.matches[0].status = "live".into();
        s.matches[0].detail = "50'".into();
        s.matches[0].home_score = Some(0);
        s.matches[0].away_score = Some(0);
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        assert!(plan(&mut s, now()).is_empty());
        let home_id = s.matches[0].home.id.clone();
        s.matches[0].detail = "52'".into();
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        s.matches[0].scoreboard_events = Some(vec![scoreboard_event(
            "second-yellow-card",
            &home_id,
            "William Saliba",
            "52'",
            3120,
            false,
            false,
            false,
        )]);
        let second = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(second.len(), 1);
        assert!(second[0].1.starts_with(&format!(
            "Second yellow · William Saliba 52' · {} vs {}",
            s.matches[0].home.name, s.matches[0].away.name
        )));
        assert!(second[0].1.contains("(52')"));

        let mut straight = fixture();
        straight
            .settings
            .favorites
            .push(straight.matches[0].home.id.clone());
        straight.settings.red_cards = true;
        straight.matches[0].status = "live".into();
        straight.matches[0].detail = "70'".into();
        straight.matches[0].home_score = Some(0);
        straight.matches[0].away_score = Some(0);
        straight.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        assert!(plan(&mut straight, now()).is_empty());
        let away_id = straight.matches[0].away.id.clone();
        straight.matches[0].detail = "71'".into();
        straight.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 1 });
        straight.matches[0].scoreboard_events = Some(vec![scoreboard_event(
            "red-card",
            &away_id,
            "Reece James",
            "71'",
            4260,
            false,
            false,
            false,
        )]);
        let red = plan(&mut straight, now() + Duration::minutes(1));
        assert!(red[0].1.starts_with("Red card · Reece James 71' · "));

        let mut fallback = live_goal_snapshot();
        fallback.settings.red_cards = true;
        fallback.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        assert!(plan(&mut fallback, now() + Duration::minutes(1)).is_empty());
        fallback.matches[0].detail = "64'".into();
        fallback.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        let plain = plan(&mut fallback, now() + Duration::minutes(2));
        assert_eq!(plain.len(), 1);
        assert!(plain[0].1.starts_with("Red card · "));
        assert!(plain[0].1.contains("(64')"));
    }

    #[test]
    fn simultaneous_goals_are_ordered_followed_first_then_match_id_without_repeat_spam() {
        let mut s = fixture();
        s.settings.goals = true;
        let mut c = crate::demo::mock().remove(3);
        let mut b = crate::demo::mock().remove(1);
        let mut a = crate::demo::mock().remove(2);
        for (m, id) in [
            (&mut c, "match-c"),
            (&mut b, "match-b"),
            (&mut a, "match-a"),
        ] {
            m.id = id.into();
            m.status = "live".into();
            m.detail = "30'".into();
            m.kickoff = (now() - Duration::minutes(40)).to_rfc3339();
            m.home_score = Some(0);
            m.away_score = Some(0);
            m.scoreboard_events = None;
        }
        s.settings.favorites = vec![b.home.id.clone(), a.home.id.clone()];
        s.settings.match_alerts.insert(
            "match-c".into(),
            MatchAlert {
                enabled: true,
                expires_at: "2099-01-01T00:00:00Z".into(),
            },
        );
        s.matches = vec![c, b, a];
        assert!(plan(&mut s, now()).is_empty());
        for m in &mut s.matches {
            m.home_score = Some(1);
            m.detail = "35'".into();
        }
        let batch = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(batch.len(), 3);
        let ids: Vec<_> = batch.iter().map(|(id, _)| id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "match-a:score:1:0",
                "match-b:score:1:0",
                "match-c:score:1:0"
            ]
        );
        let distinct: std::collections::HashSet<_> = ids.iter().collect();
        assert_eq!(distinct.len(), 3);
        s.sent_notifications
            .extend(batch.iter().map(|(id, _)| id.clone()));
        assert!(plan(&mut s, now() + Duration::minutes(2)).is_empty());
    }

    #[test]
    fn undelivered_goal_is_cancelled_by_a_correction_and_rearms_without_spam() {
        let mut s = live_goal_snapshot();
        s.matches[0].home_score = Some(1);
        let goal = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(goal.len(), 1);
        s.pending_notifications
            .push(crate::model::PendingNotification {
                id: goal[0].0.clone(),
                match_id: "match-1".into(),
                home_team: s.matches[0].home.id.clone(),
                away_team: s.matches[0].away.id.clone(),
                body: goal[0].1.clone(),
                kind: crate::model::NotificationKind::Goal { home: 1, away: 0 },
                created_at: now().to_rfc3339(),
                expires_at: (now() + Duration::minutes(5)).to_rfc3339(),
                next_attempt_at: now().to_rfc3339(),
                attempts: 0,
            });
        s.matches[0].home_score = Some(0);
        assert!(plan(&mut s, now() + Duration::minutes(2)).is_empty());
        assert_eq!(s.alert_baselines["match-1"].home, Some(0));
        s.matches[0].home_score = Some(1);
        let again = plan(&mut s, now() + Duration::minutes(3));
        assert_eq!(again.len(), 1);
        assert_eq!(again[0].0, "match-1:score:1:0");
    }

    #[test]
    fn unexplained_side_flip_corrects_the_sent_score_and_rearms_the_equaliser() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.goals = true;
        s.matches[0].status = "live".into();
        s.matches[0].detail = "28'".into();
        assert!(plan(&mut s, now()).is_empty());

        s.matches[0].home_score = Some(1);
        s.matches[0].detail = "30'".into();
        let goal = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(goal.len(), 1);
        s.sent_notifications.push(goal[0].0.clone());

        s.matches[0].home_score = Some(0);
        s.matches[0].away_score = Some(1);
        s.matches[0].detail = "32'".into();
        let flipped = plan(&mut s, now() + Duration::minutes(2));
        assert_eq!(flipped.len(), 1);
        assert_eq!(flipped[0].0, "match-1:correction:0:1");
        assert!(flipped[0].1.starts_with("Score corrected"));
        assert!(!s
            .sent_notifications
            .contains(&"match-1:score:1:0".to_string()));
        assert_eq!(s.alert_baselines["match-1"].home_high_water, Some(0));
        assert_eq!(s.alert_baselines["match-1"].away_high_water, Some(1));
        s.sent_notifications.push(flipped[0].0.clone());

        s.matches[0].home_score = Some(1);
        s.matches[0].detail = "36'".into();
        let equaliser = plan(&mut s, now() + Duration::minutes(3));
        assert_eq!(equaliser.len(), 1);
        assert_eq!(equaliser[0].0, "match-1:score:1:1");
    }

    fn red_signatures(home: &[&str], away: &[&str]) -> crate::model::RedCardSignatures {
        crate::model::RedCardSignatures {
            home: Some(home.iter().map(|token| (*token).to_owned()).collect()),
            away: Some(away.iter().map(|token| (*token).to_owned()).collect()),
        }
    }

    #[test]
    fn same_count_red_identity_swap_realerts_once_and_repeats_stay_silent() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.red_cards = true;
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(0);
        s.matches[0].away_score = Some(0);
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        s.matches[0].red_card_signatures = Some(red_signatures(&[], &[]));
        assert!(plan(&mut s, now()).is_empty());

        s.matches[0].detail = "40'".into();
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        s.matches[0].red_card_signatures = Some(red_signatures(&["a111@2400"], &[]));
        let first = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].0, "match-1:red:1:0");
        assert_eq!(
            s.alert_baselines["match-1"].home_red_signature.as_deref(),
            Some("a111@2400")
        );
        s.sent_notifications.push(first[0].0.clone());
        assert!(plan(&mut s, now() + Duration::minutes(2)).is_empty());

        s.matches[0].detail = "55'".into();
        s.matches[0].red_card_signatures = Some(red_signatures(&["a222@3300"], &[]));
        let swapped = plan(&mut s, now() + Duration::minutes(3));
        assert_eq!(swapped.len(), 1);
        assert_eq!(swapped[0].0, "match-1:red:1:0");
        assert!(!s
            .sent_notifications
            .contains(&"match-1:red:1:0".to_string()));
        assert_eq!(
            s.alert_baselines["match-1"].home_red_signature.as_deref(),
            Some("a222@3300")
        );
        s.sent_notifications.push(swapped[0].0.clone());
        assert!(plan(&mut s, now() + Duration::minutes(4)).is_empty());
    }

    #[test]
    fn red_correction_emits_alongside_simultaneous_opposite_dismissal() {
        let mut s = fixture();
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.red_cards = true;
        s.matches[0].status = "live".into();
        s.matches[0].home_score = Some(0);
        s.matches[0].away_score = Some(0);
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 0 });
        assert!(plan(&mut s, now()).is_empty());

        s.matches[0].red_cards = Some(crate::model::RedCards { home: 1, away: 0 });
        let first = plan(&mut s, now() + Duration::minutes(1));
        assert_eq!(first.len(), 1);
        s.sent_notifications.push(first[0].0.clone());

        s.matches[0].detail = "70'".into();
        s.matches[0].red_cards = Some(crate::model::RedCards { home: 0, away: 1 });
        let both = plan(&mut s, now() + Duration::minutes(2));
        assert_eq!(both.len(), 2);
        assert!(both.iter().any(|(id, _)| id == "match-1:red:0:1"));
        assert!(both.iter().any(|(id, body)| {
            id == "match-1:red-correction:0:1" && body.starts_with("Red card overturned")
        }));
        assert_eq!(s.alert_baselines["match-1"].red_cards_home, 0);
        assert_eq!(s.alert_baselines["match-1"].red_cards_away, 1);
    }

    #[test]
    fn restart_priming_suppresses_goals_scored_while_closed_then_rearms() {
        let mut s = fixture();
        let mut scheduled = crate::demo::mock().remove(1);
        scheduled.id = "match-2".into();
        scheduled.status = "scheduled".into();
        scheduled.kickoff = (now() + Duration::minutes(60)).to_rfc3339();
        s.matches.push(scheduled);
        s.settings.favorites.push(s.matches[0].home.id.clone());
        s.settings.goals = true;
        s.matches[0].status = "live".into();
        s.matches[0].detail = "60'".into();
        assert!(plan(&mut s, now()).is_empty());
        s.sent_notifications.push("match-1:score:9:9".into());
        s.reconciled_red_cards.insert(
            "match-1".into(),
            crate::model::ReconciledRedCards {
                home: Some(0),
                ..Default::default()
            },
        );

        prime_restart_baselines(&mut s);
        assert!(s.alert_baselines["match-1"].priming);
        assert!(!s.alert_baselines["match-2"].priming);
        assert_eq!(s.sent_notifications, ["match-1:score:9:9"]);
        assert!(s.reconciled_red_cards.contains_key("match-1"));

        s.matches[0].home_score = Some(1);
        s.matches[0].detail = "63'".into();
        assert!(plan(&mut s, now() + Duration::minutes(1)).is_empty());
        assert!(!s.alert_baselines["match-1"].priming);
        assert_eq!(s.alert_baselines["match-1"].home, Some(1));

        s.matches[0].home_score = Some(2);
        let goal = plan(&mut s, now() + Duration::minutes(2));
        assert_eq!(goal.len(), 1);
        assert_eq!(goal[0].0, "match-1:score:2:0");
    }

    #[test]
    fn legacy_alert_baseline_without_red_signatures_deserializes_as_absent() {
        let legacy: AlertBaseline = serde_json::from_str(
            r#"{"priming":false,"status":"live","home":1,"away":0,"high_water":1,"seen_at":"2026-10-28T12:00:00Z"}"#,
        )
        .unwrap();
        assert_eq!(legacy.home_red_signature, None);
        assert_eq!(legacy.away_red_signature, None);
        let with_signatures: AlertBaseline = serde_json::from_str(
            r#"{"priming":false,"status":"live","home":1,"away":0,"high_water":1,"home_red_signature":"a111@2400","away_red_signature":"a222@3000","seen_at":"2026-10-28T12:00:00Z"}"#,
        )
        .unwrap();
        assert_eq!(
            with_signatures.home_red_signature.as_deref(),
            Some("a111@2400")
        );
        assert_eq!(
            with_signatures.away_red_signature.as_deref(),
            Some("a222@3000")
        );
        let round_tripped: AlertBaseline =
            serde_json::from_str(&serde_json::to_string(&with_signatures).unwrap()).unwrap();
        assert_eq!(
            round_tripped.home_red_signature,
            with_signatures.home_red_signature
        );
        assert_eq!(
            round_tripped.away_red_signature,
            with_signatures.away_red_signature
        );
    }
}
