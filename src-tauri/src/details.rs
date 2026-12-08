//! On-demand match summary data for supported competitions; never an authority for scores.
use crate::model::Competition;
use chrono::{DateTime, NaiveDateTime, Utc};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex as StdMutex, OnceLock,
    },
};
use tokio::sync::Mutex as AsyncMutex;
#[path = "details_statistics.rs"]
mod statistics;
#[path = "details_territory.rs"]
mod territory;
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Event {
    id: String,
    minute: String,
    seconds: f64,
    period: u64,
    kind: String,
    text: String,
    team_id: Option<String>,
    #[serde(default)]
    participants: Vec<String>,
    #[serde(default)]
    short_text: Option<String>,
    #[serde(default)]
    reason: Option<String>,
}
#[derive(Clone)]
struct SequencedEvent {
    event: Event,
    sequence: Option<u64>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Statistic {
    team_id: String,
    name: String,
    label: String,
    value: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Player {
    team_id: String,
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    short_name: Option<String>,
    position: String,
    starter: bool,
    #[serde(default)]
    jersey: Option<String>,
    #[serde(default)]
    formation_place: Option<u32>,
    #[serde(default)]
    subbed_in: bool,
    #[serde(default)]
    subbed_out: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Coach {
    team_id: String,
    name: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Scorer {
    team_id: String,
    team_name: String,
    name: String,
    minute: String,
    #[serde(default)]
    own_goal: bool,
    #[serde(default)]
    penalty: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Substitution {
    team_id: String,
    player_in: String,
    player_out: String,
    minute: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormGame {
    opponent: String,
    opponent_id: String,
    result: String,
    score: String,
    at_home: bool,
    /// ESPN gameDate as received, e.g. "2026-10-24T11:30Z".
    #[serde(default)]
    date: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamLeader {
    team_id: String,
    category: String,
    name: String,
    #[serde(default)]
    jersey: Option<String>,
    position: String,
    value: String,
    #[serde(default)]
    athlete_id: Option<String>,
    #[serde(default)]
    apps: Option<u32>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Weather {
    #[serde(default)]
    pub temperature_f: Option<i32>,
    #[serde(default)]
    pub condition: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Predictor {
    pub home: f64,
    pub draw: f64,
    pub away: f64,
    /// "espn" for ESPN's own projection, "odds" when implied from moneylines.
    pub source: String,
    #[serde(default)]
    pub provider: Option<String>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Standing {
    pub team_id: String,
    pub rank: u32,
    pub points: u32,
    #[serde(default)]
    pub played: Option<u32>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Details {
    pub match_id: String,
    #[serde(default)]
    pub match_state: Option<String>,
    /// Missing in saved Premier League caches, which default to that competition.
    #[serde(default)]
    pub league: Competition,
    #[serde(default)]
    pub venue: Option<String>,
    #[serde(default)]
    pub venue_city: Option<String>,
    #[serde(default)]
    pub referee: Option<String>,
    #[serde(default)]
    pub capacity: Option<u32>,
    #[serde(default)]
    pub statistics_note: Option<String>,
    #[serde(default)]
    pub attendance: Option<u32>,
    #[serde(default)]
    pub form: HashMap<String, Vec<FormGame>>,
    #[serde(default)]
    pub leaders: Vec<TeamLeader>,
    /// ESPN header.season.name, e.g. "2026-27 English Premier League".
    #[serde(default)]
    pub season_name: Option<String>,
    /// Only when ESPN supplies a week number; soccer summaries usually do not.
    #[serde(default)]
    pub matchweek: Option<u32>,
    /// Deduplicated TV/streaming network names.
    #[serde(default)]
    pub broadcasts: Vec<String>,
    #[serde(default)]
    pub weather: Option<Weather>,
    #[serde(default)]
    pub predictor: Option<Predictor>,
    /// Table rows for the two clubs in this match only.
    #[serde(default)]
    pub standings: Vec<Standing>,
    pub events: Vec<Event>,
    pub statistics: Vec<Statistic>,
    pub players: Vec<Player>,
    #[serde(default)]
    pub scorers: Vec<Scorer>,
    #[serde(default)]
    pub substitutions: Vec<Substitution>,
    #[serde(default)]
    pub formations: HashMap<String, String>,
    #[serde(default)]
    pub coaches: Vec<Coach>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub territory: Option<territory::Territory>,
    pub updated_at: String,
    pub error: Option<String>,
    pub stale: bool,
}
impl Details {
    pub fn content_eq(&self, other: &Self) -> bool {
        self.match_id == other.match_id
            && self.match_state == other.match_state
            && self.league == other.league
            && self.venue == other.venue
            && self.venue_city == other.venue_city
            && self.referee == other.referee
            && self.capacity == other.capacity
            && self.statistics_note == other.statistics_note
            && self.attendance == other.attendance
            && self.form == other.form
            && self.leaders == other.leaders
            && self.season_name == other.season_name
            && self.matchweek == other.matchweek
            && self.broadcasts == other.broadcasts
            && self.weather == other.weather
            && self.predictor == other.predictor
            && self.standings == other.standings
            && self.events == other.events
            && self.statistics == other.statistics
            && self.players == other.players
            && self.scorers == other.scorers
            && self.substitutions == other.substitutions
            && self.formations == other.formations
            && self.coaches == other.coaches
            && self.territory.as_ref().map(territory::Territory::minutes)
                == other.territory.as_ref().map(territory::Territory::minutes)
    }
}
fn strip_controls(value: &str, limit: usize) -> String {
    value
        .chars()
        .filter_map(|c| {
            if c.is_control() {
                matches!(c, '\n' | '\r' | '\t').then_some(' ')
            } else {
                Some(c)
            }
        })
        .take(limit)
        .collect()
}
fn text(v: &Value, key: &str) -> String {
    strip_controls(v[key].as_str().unwrap_or(""), 500)
}
fn clean_text(v: &Value, limit: usize) -> Option<String> {
    v.as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.chars().any(char::is_control))
        .map(|s| s.chars().take(limit).collect())
}
fn referee(v: &Value) -> Option<String> {
    clean_text(&v["gameInfo"]["referee"]["displayName"], 120)
        .or_else(|| clean_text(&v["gameInfo"]["referee"]["fullName"], 120))
        .or_else(|| {
            [
                &v["gameInfo"]["officials"],
                &v["header"]["competitions"][0]["officials"],
            ]
            .into_iter()
            .find_map(|list| {
                array(list).iter().find_map(|official| {
                    let role = official["position"]["name"]
                        .as_str()
                        .or_else(|| official["type"]["name"].as_str())
                        .or_else(|| official["type"].as_str())
                        .unwrap_or("")
                        .to_ascii_lowercase();
                    if !matches!(role.as_str(), "referee" | "head referee" | "main referee")
                        && !(role.is_empty() && array(list).len() == 1)
                    {
                        return None;
                    }
                    clean_text(&official["fullName"], 120)
                        .or_else(|| clean_text(&official["displayName"], 120))
                })
            })
        })
}
fn finite_number(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
        .filter(|n| n.is_finite())
}
/// A whole number in `min..=max`, from a JSON number or a numeric string.
fn whole_in(v: &Value, min: f64, max: f64) -> Option<u32> {
    finite_number(v)
        .filter(|n| n.fract() == 0.0 && (min..=max).contains(n))
        .map(|n| n as u32)
}
fn id_text(v: &Value) -> Option<String> {
    v.as_str()
        .map(|s| s.trim().to_owned())
        .or_else(|| v.as_u64().map(|n| n.to_string()))
        .filter(|s| !s.is_empty() && s.len() <= 128 && !s.chars().any(char::is_control))
}
fn game_date_is_valid(value: &str) -> bool {
    DateTime::parse_from_rfc3339(value).is_ok()
        || NaiveDateTime::parse_from_str(value, "%Y-%m-%dT%H:%MZ").is_ok()
}
fn season_name(v: &Value) -> Option<String> {
    clean_text(&v["header"]["season"]["name"], 80)
}
fn matchweek(v: &Value) -> Option<u32> {
    [
        &v["header"]["week"]["number"],
        &v["header"]["competitions"][0]["week"]["number"],
    ]
    .into_iter()
    .find_map(|number| {
        number
            .as_u64()
            .filter(|n| (1..=60).contains(n))
            .map(|n| n as u32)
    })
}
fn broadcasts(v: &Value) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    let items = array(&v["header"]["competitions"][0]["broadcasts"])
        .iter()
        .chain(array(&v["broadcasts"]).iter());
    for item in items.take(40) {
        let Some(name) = clean_text(&item["media"]["name"], 60)
            .or_else(|| clean_text(&item["media"]["shortName"], 60))
            .or_else(|| clean_text(&item["names"][0], 60))
            .or_else(|| clean_text(&item["media"]["names"][0], 60))
        else {
            continue;
        };
        let lower = name.to_lowercase();
        if names.iter().any(|known| known.to_lowercase() == lower) {
            continue;
        }
        names.push(name);
        if names.len() == 6 {
            break;
        }
    }
    names
}
fn weather(v: &Value) -> Option<Weather> {
    let info = &v["gameInfo"]["weather"];
    let temperature_f = finite_number(&info["temperature"])
        .filter(|n| (-60.0..=140.0).contains(n))
        .map(|n| n.round() as i32);
    let condition = clean_text(&info["displayValue"], 60);
    (temperature_f.is_some() || condition.is_some()).then_some(Weather {
        temperature_f,
        condition,
    })
}
/// Rescales three non-negative weights to percentages that sum to 100, one decimal each.
fn normalized_predictor(
    home: f64,
    draw: f64,
    away: f64,
    source: &str,
    provider: Option<String>,
) -> Option<Predictor> {
    let raw = [home, draw, away];
    if raw.iter().any(|n| !n.is_finite() || *n < 0.0) {
        return None;
    }
    let total: f64 = raw.iter().sum();
    if total <= 0.0 {
        return None;
    }
    let mut tenths = raw.map(|n| (n * 1000.0 / total).round() as i64);
    let largest = raw.iter().enumerate().fold(
        0,
        |largest, (index, n)| {
            if *n > raw[largest] {
                index
            } else {
                largest
            }
        },
    );
    tenths[largest] += 1000 - tenths.iter().sum::<i64>();
    Some(Predictor {
        home: tenths[0] as f64 / 10.0,
        draw: tenths[1] as f64 / 10.0,
        away: tenths[2] as f64 / 10.0,
        source: source.to_owned(),
        provider,
    })
}
fn espn_predictor(v: &Value) -> Option<Predictor> {
    let home_side = &v["predictor"]["homeTeam"];
    let away_side = &v["predictor"]["awayTeam"];
    let home = finite_number(&home_side["gameProjection"]).filter(|n| (0.0..=100.0).contains(n))?;
    let away = finite_number(&away_side["gameProjection"]).filter(|n| (0.0..=100.0).contains(n))?;
    let draw = finite_number(&home_side["teamChanceTie"])
        .or_else(|| finite_number(&away_side["teamChanceTie"]))
        .unwrap_or(100.0 - home - away);
    if !(0.0..=100.0).contains(&draw) {
        return None;
    }
    normalized_predictor(home, draw, away, "espn", None)
}
fn odds_predictor(v: &Value) -> Option<Predictor> {
    let line = array(&v["odds"])
        .first()
        .or_else(|| array(&v["pickcenter"]).first())?;
    let money_line =
        |side: &Value| finite_number(&side["moneyLine"]).filter(|ml| ml.abs() >= 100.0);
    let home = money_line(&line["homeTeamOdds"])?;
    let away = money_line(&line["awayTeamOdds"])?;
    let draw = money_line(&line["drawOdds"])?;
    let implied = |ml: f64| {
        let probability = if ml < 0.0 {
            -ml / (100.0 - ml)
        } else {
            100.0 / (ml + 100.0)
        };
        probability * 100.0
    };
    normalized_predictor(
        implied(home),
        implied(draw),
        implied(away),
        "odds",
        clean_text(&line["provider"]["name"], 40),
    )
}
fn predictor(v: &Value) -> Option<Predictor> {
    espn_predictor(v).or_else(|| odds_predictor(v))
}
/// Keeps only the table rows of the match's own clubs, in home-then-away order.
fn standing_rows(v: &Value, team_ids: &[String]) -> Vec<Standing> {
    let mut rows = Vec::new();
    let mut seen = HashSet::new();
    for team_id in team_ids
        .iter()
        .take(2)
        .filter(|id| seen.insert(id.as_str()))
    {
        let row = array(&v["standings"]["groups"])
            .iter()
            .take(64)
            .find_map(|group| {
                array(&group["standings"]["entries"])
                    .iter()
                    .take(200)
                    .find_map(|entry| {
                        if id_text(&entry["id"]).as_deref() != Some(team_id.as_str()) {
                            return None;
                        }
                        let stat = |name: &str| {
                            array(&entry["stats"])
                                .iter()
                                .find(|item| item["name"].as_str() == Some(name))
                                .map(|item| &item["value"])
                        };
                        Some(Standing {
                            team_id: team_id.clone(),
                            rank: whole_in(stat("rank")?, 1.0, 100.0)?,
                            points: whole_in(stat("points")?, 0.0, 500.0)?,
                            played: stat("gamesPlayed")
                                .and_then(|value| whole_in(value, 0.0, 200.0)),
                        })
                    })
            });
        rows.extend(row);
    }
    rows
}
fn resolved_event_kind(kind: String, body: &str) -> String {
    let text = body.to_ascii_lowercase();
    if text.starts_with("second half ends") {
        "end-regular-time".into()
    } else if text.starts_with("own goal by") || text.starts_with("goal! own goal by") {
        "own-goal".into()
    } else if kind != "foul" && text.contains(") wins a free kick") {
        "free-kick".into()
    } else if text.starts_with("penalty conceded by") {
        "penalty-conceded".into()
    } else if kind.is_empty() {
        commentary_kind(&text).into()
    } else {
        kind
    }
}

fn commentary_kind(text: &str) -> &'static str {
    if text.starts_with("lineups") {
        "pre-match"
    } else if text.starts_with("match ends") {
        "full-time"
    } else if text.starts_with("first half ends") {
        "half-time"
    } else if text.contains("half begins") {
        "kickoff"
    } else if text.starts_with("goal!") {
        "goal"
    } else if text.contains("second yellow") {
        "second-yellow-card"
    } else if text.contains("red card") {
        "red-card"
    } else if text.contains("yellow card") {
        "yellow-card"
    } else if text.starts_with("substitution") {
        "substitution"
    } else if text.contains("var decision") {
        "var-decision"
    } else if text.starts_with("delay over") {
        "end-delay"
    } else if text.starts_with("delay") {
        "start-delay"
    } else if text.starts_with("corner") {
        "corner"
    } else if text.starts_with("offside") {
        "offside"
    } else if text.starts_with("attempt saved") {
        "shot-on-target"
    } else if text.starts_with("attempt blocked") {
        "shot-blocked"
    } else if text.starts_with("attempt missed") {
        "shot-off-target"
    } else if text.starts_with("foul") {
        "foul"
    } else {
        "commentary"
    }
}
fn scoring_kind(kind: &str) -> bool {
    matches!(
        kind,
        "goal" | "own-goal" | "penalty-scored" | "penalty---scored"
    ) || (kind.starts_with("goal---")
        && !["disallowed", "cancelled", "overturned"]
            .iter()
            .any(|word| kind.contains(word)))
}
/// Commentary can describe a goal that was later chalked off, and shootout
/// penalties are not goalscorers for the match. Neither may create a scorer row.
fn non_goal_event(kind: &str, body: &str) -> bool {
    let kind = kind.to_ascii_lowercase();
    if kind.contains("missed") || kind.contains("saved") {
        return true;
    }
    let lower = body.to_ascii_lowercase();
    // Keep this phrase-specific. A legitimate goal can mention a flag or an
    // on-field decision being overturned in its favour, so a bare "overturned"
    // or "cancelled" must not disqualify the score.
    [
        "disallowed",
        "no goal",
        "chalked off",
        "ruled out",
        "goal cancelled",
        "goal canceled",
        "goal overturned",
        "goal was cancelled",
        "goal was canceled",
        "goal was overturned",
        "goal has been cancelled",
        "goal has been canceled",
        "goal has been overturned",
        "goal is cancelled",
        "goal is canceled",
        "goal is overturned",
    ]
    .iter()
    .any(|word| lower.contains(word))
}
fn array(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or(&[])
}
fn event_participants(play: &Value, body: &str) -> Vec<String> {
    let mut names: Vec<_> = array(&play["participants"])
        .iter()
        .take(2)
        .map(|person| text(&person["athlete"], "displayName"))
        .filter(|name| !name.is_empty())
        .collect();
    if names.len() == 2 && body.to_ascii_lowercase().contains("is caught offside") {
        let lower = body.to_ascii_lowercase();
        let first_caught = lower.contains(&format!(
            "{} is caught offside",
            names[0].to_ascii_lowercase()
        ));
        let second_caught = lower.contains(&format!(
            "{} is caught offside",
            names[1].to_ascii_lowercase()
        ));
        if !first_caught && second_caught {
            names.swap(0, 1);
        }
    }
    if !names.is_empty() {
        return names;
    }
    if let Some((player_in, player_out)) = substitution_from_text(body) {
        return vec![player_in, player_out];
    }
    if body.to_ascii_lowercase().contains("yellow card")
        || body.to_ascii_lowercase().contains("red card")
    {
        let lower = body.to_ascii_lowercase();
        let start = lower.find("card to ").map_or(0, |index| index + 8);
        if let Some((name, _)) = body[start..].split_once(" (") {
            let name = name.trim();
            if !name.is_empty() {
                return vec![name.chars().take(120).collect()];
            }
        }
    }
    let lower = body.to_ascii_lowercase();
    if lower.starts_with("goal!") || lower.starts_with("own goal") {
        if let Some((name, _)) = scorer_from_text(body) {
            return vec![name];
        }
    }
    Vec::new()
}
fn incident_reason(kind: &str, body: &str) -> Option<String> {
    let lower = body.to_ascii_lowercase();
    let start = if kind.contains("card") || kind.starts_with("second-yellow") {
        lower.rfind(" for ").map(|index| index + 5)
    } else if kind == "substitution" {
        lower.rfind(" because of ").map(|index| index + 12)
    } else {
        None
    }?;
    let reason = body[start..].split('.').next()?.trim();
    let reason = reason
        .strip_prefix("a ")
        .or_else(|| reason.strip_prefix("an "))
        .unwrap_or(reason);
    if reason.is_empty() || reason.chars().any(char::is_control) {
        return None;
    }
    let mut letters = reason.chars();
    Some(
        letters
            .next()?
            .to_uppercase()
            .chain(letters)
            .take(120)
            .collect(),
    )
}
fn event_team(team: &Value, by_name: &HashMap<String, String>) -> Option<String> {
    team["id"]
        .as_str()
        .map(|id| strip_controls(id, 128))
        .filter(|id| !id.is_empty())
        .or_else(|| {
            team["displayName"]
                .as_str()
                .and_then(|name| by_name.get(name).cloned())
        })
}

fn incident_team(
    team: &Value,
    by_name: &HashMap<String, String>,
    kind: &str,
    body: &str,
) -> Option<String> {
    event_team(team, by_name).or_else(|| {
        let canonical = |name: &str| name.to_lowercase().replace(" & ", " and ");
        let described = if kind == "own-goal" || scoring_kind(kind) {
            scorer_from_text(body).map(|(_, team)| team)
        } else if kind == "substitution" {
            body.strip_prefix("Substitution, ")
                .and_then(|text| text.split_once(". "))
                .map(|(team, _)| team.to_owned())
        } else if kind == "free-kick" || (kind.starts_with("shot-") && body.starts_with("Attempt "))
        {
            body.split_once(" (")
                .and_then(|(_, text)| text.split_once(')'))
                .map(|(team, _)| team.to_owned())
        } else {
            None
        };
        let candidates: HashSet<_> = by_name
            .iter()
            .filter(|(name, _)| match &described {
                Some(team) => canonical(name) == canonical(team),
                None => body.contains(&format!("({name})")),
            })
            .map(|(_, id)| id.clone())
            .collect();
        if candidates.len() != 1 {
            return None;
        }
        let identified = candidates.into_iter().next()?;
        if kind == "own-goal" {
            let sides: HashSet<_> = by_name.values().collect();
            return (sides.len() == 2)
                .then(|| sides.into_iter().find(|id| **id != identified).cloned())
                .flatten();
        }
        Some(identified)
    })
}

fn commentary_period(body: &str, display: &str, seconds: f64) -> Option<u64> {
    let lower = body.to_ascii_lowercase();
    if lower.starts_with("first half") {
        return Some(1);
    }
    if lower.starts_with("second half") {
        return Some(2);
    }
    if lower.starts_with("match ends") || lower.starts_with("lineups are announced") {
        return None;
    }
    if lower.starts_with("extra time") {
        return Some(if lower.contains("second") { 4 } else { 3 });
    }
    if lower.starts_with("penalties") {
        return Some(5);
    }
    let minute = display
        .chars()
        .take_while(char::is_ascii_digit)
        .collect::<String>()
        .parse::<u64>()
        .ok()
        .or_else(|| (seconds.is_finite() && seconds >= 0.0).then_some((seconds / 60.0) as u64))?;
    Some(match minute {
        0..=45 => 1,
        46..=90 => 2,
        91..=105 => 3,
        106..=120 => 4,
        _ => 4,
    })
}

fn substitution_from_text(body: &str) -> Option<(String, String)> {
    let (before, after) = body.split_once(" replaces ")?;
    let player_in = before.rsplit(". ").next()?.trim();
    let player_out = after
        .split_once(" because")
        .map_or(after, |(name, _)| name)
        .trim()
        .trim_end_matches('.')
        .trim();
    (!player_in.is_empty() && !player_out.is_empty())
        .then(|| (player_in.to_string(), player_out.to_string()))
}

fn add_substitution(
    rows: &mut Vec<(f64, Substitution)>,
    seen: &mut HashSet<String>,
    participants: &Value,
    team_id: String,
    minute: String,
    body: &str,
    seconds: f64,
) {
    let names = array(participants);
    let player_in = names
        .first()
        .map(|entry| text(&entry["athlete"], "displayName"))
        .filter(|name| !name.is_empty());
    let player_out = names
        .get(1)
        .map(|entry| text(&entry["athlete"], "displayName"))
        .filter(|name| !name.is_empty());
    let (player_in, player_out) = match (player_in, player_out) {
        (Some(player_in), Some(player_out)) => (player_in, player_out),
        _ => match substitution_from_text(body) {
            Some(pair) => pair,
            None => return,
        },
    };
    if !seen.insert(format!("{team_id}:{minute}:{player_in}")) {
        return;
    }
    rows.push((
        seconds,
        Substitution {
            team_id: strip_controls(&team_id, 128),
            player_in: strip_controls(&player_in, 200),
            player_out: strip_controls(&player_out, 200),
            minute: strip_controls(&minute, 50),
        },
    ));
}

fn scorer_from_text(body: &str) -> Option<(String, String)> {
    let mut clause = body.trim();
    if let Some(rest) = clause.strip_prefix("Goal! ") {
        clause = rest.trim();
    }
    let lower = clause.to_ascii_lowercase();
    if lower.starts_with("own goal by ") {
        let rest = &clause["own goal by ".len()..];
        let head = rest.split_once(". ").map_or(rest, |(first, _)| first);
        let (name, team) = head.split_once(',')?;
        let name = name.trim();
        let team = team.trim().trim_end_matches('.');
        return (!name.is_empty() && !team.is_empty()).then(|| {
            (
                name.chars().take(120).collect(),
                team.chars().take(120).collect(),
            )
        });
    }
    if let Some((prefix, rest)) = clause.split_once(". ") {
        if !prefix.contains(" (") {
            clause = rest.trim();
        }
    }
    if let Some(index) = clause.to_ascii_lowercase().find(". assisted by") {
        clause = clause[..index].trim();
    }
    if clause.to_ascii_lowercase().starts_with("assisted by") {
        return None;
    }
    let (name, rest) = clause.split_once(" (")?;
    let (team, _) = rest.split_once(')')?;
    let name = name.trim();
    let team = team.trim();
    (!name.is_empty() && !team.is_empty()).then(|| {
        (
            name.chars().take(120).collect(),
            team.chars().take(120).collect(),
        )
    })
}

fn is_penalty_goal_text(lower: &str) -> bool {
    [
        "converts the penalty",
        "converted the penalty",
        "scores from the penalty spot",
        "scored from the penalty spot",
        "from the penalty spot",
        "penalty goal",
        "(pen)",
        "(pen.)",
    ]
    .iter()
    .any(|phrase| lower.contains(phrase))
}

#[allow(clippy::too_many_arguments)]
fn add_scorer(
    rows: &mut Vec<(f64, Scorer)>,
    seen: &mut HashSet<String>,
    seconds: f64,
    minute: String,
    name: String,
    team_id: String,
    team_name: String,
    kind: &str,
    body: &str,
) {
    if name.is_empty() {
        return;
    }
    if !seen.insert(format!("{team_id}:{name}:{minute}")) {
        return;
    }
    let lower = body.to_ascii_lowercase();
    let own_goal = kind == "own-goal" || lower.contains("own goal");
    let penalty = !own_goal
        && (matches!(kind, "penalty-scored" | "penalty---scored") || is_penalty_goal_text(&lower));
    rows.push((
        seconds,
        Scorer {
            team_id: strip_controls(&team_id, 128),
            team_name: strip_controls(&team_name, 200),
            name: strip_controls(&name, 120),
            minute: strip_controls(&minute, 50),
            own_goal,
            penalty,
        },
    ));
}

const MAX_FORM_SCORE: u64 = 999;

fn non_negative_integer(v: &Value) -> Option<u64> {
    if let Some(raw) = v.as_str() {
        let raw = raw.trim();
        return (!raw.is_empty() && raw.bytes().all(|b| b.is_ascii_digit()))
            .then(|| raw.parse().ok())
            .flatten()
            .filter(|&n| n <= MAX_FORM_SCORE);
    }
    if let Some(n) = v.as_u64() {
        return (n <= MAX_FORM_SCORE).then_some(n);
    }
    let n = v.as_f64()?;
    (n.is_finite() && n >= 0.0 && n.fract() == 0.0 && n <= MAX_FORM_SCORE as f64)
        .then_some(n as u64)
}

fn score_pair(raw: &str) -> Option<(u64, u64)> {
    let (first, second) = raw.trim().split_once('-')?;
    let parse = |part: &str| {
        let part = part.trim();
        (!part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()))
            .then(|| part.parse().ok())
            .flatten()
            .filter(|&n| n <= MAX_FORM_SCORE)
    };
    Some((parse(first)?, parse(second)?))
}

fn form_score(game: &Value, result: &str, at_home: bool) -> String {
    if let (Some(home), Some(away)) = (
        non_negative_integer(&game["homeTeamScore"]),
        non_negative_integer(&game["awayTeamScore"]),
    ) {
        return format!("{home}-{away}");
    }
    let raw = text(game, "score");
    let Some((first, second)) = score_pair(&raw) else {
        return raw.chars().take(20).collect();
    };
    let (team, opponent) = match result {
        "W" => (first.max(second), first.min(second)),
        "L" => (first.min(second), first.max(second)),
        _ => (first, second),
    };
    let (home, away) = if at_home {
        (team, opponent)
    } else {
        (opponent, team)
    };
    format!("{home}-{away}")
}

pub fn normalize(v: &Value, id: &str, league: Competition) -> Result<Details, String> {
    if v["header"]["id"].as_str() != Some(id) || array(&v["header"]["competitions"]).is_empty() {
        return Err("Summary identity/shape mismatch".into());
    }
    let mut team_by_name = HashMap::new();
    let mut team_names = HashMap::new();
    for side in array(&v["header"]["competitions"][0]["competitors"])
        .iter()
        .take(2)
    {
        if let (Some(team_id), Some(name)) = (
            side["team"]["id"].as_str(),
            side["team"]["displayName"].as_str(),
        ) {
            team_by_name.insert(name.to_string(), team_id.to_string());
            team_names.insert(team_id.to_string(), name.to_string());
        }
    }
    let mut events = BTreeMap::new();
    let mut seen_text = HashSet::new();
    let mut scorer_rows = Vec::new();
    let mut seen_scorers = HashSet::new();
    let mut substitution_rows = Vec::new();
    let mut seen_substitutions = HashSet::new();
    for e in array(&v["keyEvents"]).iter().take(1000) {
        let eid = text(e, "id");
        let body = strip_controls(e["text"].as_str().unwrap_or(""), 2000);
        let kind = resolved_event_kind(text(&e["type"], "type"), &body);
        let Some(seconds) = e["clock"]["value"]
            .as_f64()
            .filter(|n| n.is_finite() && *n >= 0.0)
        else {
            continue;
        };
        let Some(period) = e["period"]["number"]
            .as_u64()
            .filter(|n| *n > 0 && *n <= 10)
        else {
            continue;
        };
        if eid.is_empty() || body.is_empty() {
            continue;
        }
        let team_id = incident_team(&e["team"], &team_by_name, &kind, &body);
        let shootout = e["shootout"].as_bool() == Some(true) || period == 5;
        if !shootout
            && !non_goal_event(&kind, &body)
            && (scoring_kind(&kind)
                || (e["scoringPlay"].as_bool() == Some(true) && !kind.contains("disallowed")))
        {
            let participant = e["participants"][0]["athlete"]["displayName"]
                .as_str()
                .map(str::to_owned);
            let parsed = scorer_from_text(&body);
            let name = participant.or_else(|| parsed.as_ref().map(|(name, _)| name.clone()));
            if let Some(name) = name {
                let team_name = team_id
                    .as_ref()
                    .and_then(|id| team_names.get(id).cloned())
                    .or_else(|| parsed.map(|(_, team)| team))
                    .unwrap_or_default();
                add_scorer(
                    &mut scorer_rows,
                    &mut seen_scorers,
                    seconds,
                    text(&e["clock"], "displayValue"),
                    name,
                    team_id.clone().unwrap_or_default(),
                    team_name,
                    &kind,
                    &body,
                );
            }
        }
        if kind == "substitution" {
            add_substitution(
                &mut substitution_rows,
                &mut seen_substitutions,
                &e["participants"],
                team_id.clone().unwrap_or_default(),
                text(&e["clock"], "displayValue"),
                &body,
                seconds,
            );
        }
        let minute = text(&e["clock"], "displayValue");
        seen_text.insert((period, minute.trim().to_owned(), body.clone()));
        events.insert(
            eid.clone(),
            SequencedEvent {
                event: Event {
                    id: eid,
                    minute,
                    seconds,
                    period,
                    reason: incident_reason(&kind, &body),
                    kind,
                    participants: event_participants(e, &body),
                    short_text: e["shortText"].as_str().map(|s| strip_controls(s, 160)),
                    text: body,
                    team_id,
                },
                sequence: e["sequence"].as_u64(),
            },
        );
    }
    // ESPN's live keyEvents can be nearly empty while commentary carries the
    // running match detail. Add unique commentary entries for a useful timeline.
    for entry in array(&v["commentary"]).iter().take(1000) {
        let play = &entry["play"];
        let mut kind = if text(&play["type"], "type").is_empty() {
            text(&entry["type"], "type")
        } else {
            text(&play["type"], "type")
        };
        let body = strip_controls(
            play["text"]
                .as_str()
                .filter(|s| !s.is_empty())
                .or_else(|| entry["text"].as_str())
                .unwrap_or(""),
            2000,
        );
        if body.is_empty() {
            continue;
        }
        kind = resolved_event_kind(kind, &body);
        let raw_period = play["period"]["number"]
            .as_u64()
            .or_else(|| entry["time"]["period"].as_u64());
        let shootout = play["shootout"].as_bool() == Some(true)
            || entry["shootout"].as_bool() == Some(true)
            || raw_period == Some(5);
        let play_seconds = play["clock"]["value"]
            .as_f64()
            .filter(|n| n.is_finite() && *n >= 0.0);
        let entry_seconds = entry["time"]["value"]
            .as_f64()
            .filter(|n| n.is_finite() && *n >= 0.0);
        let mut seconds = match (play_seconds, entry_seconds) {
            (Some(a), Some(b)) => a.max(b),
            (Some(a), None) => a,
            (None, Some(b)) => b,
            (None, None) => 0.0,
        };
        let mut minute = if text(&play["clock"], "displayValue").is_empty() {
            text(&entry["time"], "displayValue")
        } else {
            text(&play["clock"], "displayValue")
        };
        if minute.is_empty() || minute == "—" {
            match kind.as_str() {
                "pre-match" => minute = "Before".into(),
                "kickoff" if body.to_ascii_lowercase().contains("first half") => {
                    minute = "0'".into()
                }
                "kickoff" if body.to_ascii_lowercase().contains("second half") => {
                    minute = "46'".into();
                    seconds = 2700.0;
                }
                "full-time" => {
                    minute = "FT".into();
                }
                _ => continue,
            }
        }
        let Some(period) = (if kind == "pre-match" {
            Some(0)
        } else if kind == "full-time" {
            Some(
                v["header"]["competitions"][0]["status"]["period"]
                    .as_u64()
                    .filter(|p| (1..=5).contains(p))
                    .unwrap_or(2),
            )
        } else {
            raw_period
                .filter(|n| *n > 0 && *n <= 10)
                .or_else(|| commentary_period(&body, &minute, seconds))
        }) else {
            continue;
        };
        let raw_id = text(play, "id");
        let sequence = entry["sequence"].as_u64();
        let fallback = sequence.map(|n| n.to_string()).unwrap_or_default();
        let eid = if events.contains_key(&raw_id) {
            raw_id
        } else {
            format!("c-{}", if raw_id.is_empty() { fallback } else { raw_id })
        };
        let text_key = (period, minute.trim().to_owned(), body.clone());
        if eid == "c-" || (!events.contains_key(&eid) && !seen_text.insert(text_key.clone())) {
            continue;
        }
        let team_id = incident_team(&play["team"], &team_by_name, &kind, &body);
        if !shootout
            && !non_goal_event(&kind, &body)
            && (scoring_kind(&kind) || (kind == "commentary" && body.starts_with("Goal!")))
        {
            let participant = play["participants"][0]["athlete"]["displayName"]
                .as_str()
                .map(str::to_owned);
            let parsed = scorer_from_text(&body);
            let name = participant.or_else(|| parsed.as_ref().map(|(name, _)| name.clone()));
            if let Some(name) = name {
                let team_name = play["team"]["displayName"]
                    .as_str()
                    .map(str::to_owned)
                    .or_else(|| team_id.as_ref().and_then(|id| team_names.get(id).cloned()))
                    .or_else(|| parsed.map(|(_, team)| team))
                    .unwrap_or_default();
                add_scorer(
                    &mut scorer_rows,
                    &mut seen_scorers,
                    seconds,
                    minute.clone(),
                    name,
                    team_id.clone().unwrap_or_default(),
                    team_name,
                    &kind,
                    &body,
                );
            }
        }
        if kind == "substitution" {
            add_substitution(
                &mut substitution_rows,
                &mut seen_substitutions,
                &play["participants"],
                team_id.clone().unwrap_or_default(),
                minute.clone(),
                &body,
                seconds,
            );
        }
        if let Some(existing) = events.get_mut(&eid) {
            if body.chars().count() > existing.event.text.chars().count() {
                existing.event.text = body.clone();
            }
            if seconds > existing.event.seconds {
                existing.event.seconds = seconds;
            }
            if existing.event.reason.is_none() {
                existing.event.reason = incident_reason(&kind, &body);
            }
            if existing.event.participants.is_empty() {
                existing.event.participants = event_participants(play, &body);
            }
            if existing.event.team_id.is_none() {
                existing.event.team_id = team_id;
            }
            if let Some(sequence) = sequence {
                existing.sequence = Some(
                    existing
                        .sequence
                        .map_or(sequence, |current| current.min(sequence)),
                );
            }
            seen_text.insert(text_key);
            continue;
        }
        events.insert(
            eid.clone(),
            SequencedEvent {
                event: Event {
                    id: eid,
                    minute,
                    seconds,
                    period,
                    reason: incident_reason(&kind, &body),
                    kind,
                    participants: event_participants(play, &body),
                    short_text: play["shortText"].as_str().map(|s| strip_controls(s, 160)),
                    text: body,
                    team_id,
                },
                sequence,
            },
        );
    }
    let mut events: Vec<_> = events.into_values().collect();
    let ended_periods: HashSet<u64> = events
        .iter()
        .filter(|entry| {
            matches!(
                entry.event.kind.as_str(),
                "end-regular-time" | "end-extra-time" | "end-match"
            )
        })
        .map(|entry| entry.event.period)
        .collect();
    let max_period = events
        .iter()
        .map(|entry| entry.event.period)
        .max()
        .unwrap_or(0);
    events.retain(|entry| {
        !(entry.event.kind == "full-time"
            && entry.event.minute == "FT"
            && ended_periods.contains(&entry.event.period))
    });
    let status = &v["header"]["competitions"][0]["status"];
    let final_period = status["period"]
        .as_u64()
        .unwrap_or(max_period)
        .max(max_period);
    for entry in &mut events {
        if status["type"]["state"] == "post"
            && entry.event.period == final_period
            && matches!(
                entry.event.kind.as_str(),
                "end-regular-time" | "end-extra-time" | "end-match"
            )
        {
            entry.event.kind = "full-time".into();
        }
    }
    let max_seconds = events
        .iter()
        .filter(|entry| !(entry.event.kind == "full-time" && entry.event.minute == "FT"))
        .map(|entry| entry.event.seconds)
        .fold(5400.0, f64::max);
    for entry in &mut events {
        if entry.event.kind == "full-time" && entry.event.minute == "FT" {
            entry.event.seconds = max_seconds + 1.0;
        }
    }
    events.sort_by(|a, b| {
        a.event
            .period
            .cmp(&b.event.period)
            .then(a.event.seconds.total_cmp(&b.event.seconds))
            .then_with(|| {
                a.sequence
                    .is_none()
                    .cmp(&b.sequence.is_none())
                    .then_with(|| a.sequence.cmp(&b.sequence))
            })
            .then(a.event.id.cmp(&b.event.id))
    });
    if events.len() > 1000 {
        // keyEvents and commentary each carry up to 1000 entries; the merged feed
        // must satisfy the cache/display cap itself or the whole panel is lost.
        events.drain(..events.len() - 1000);
    }
    let events: Vec<_> = events.into_iter().map(|entry| entry.event).collect();
    scorer_rows.sort_by(|a, b| {
        a.0.total_cmp(&b.0)
            .then(a.1.name.cmp(&b.1.name))
            .then(a.1.team_id.cmp(&b.1.team_id))
    });
    scorer_rows.truncate(50);
    let scorers = scorer_rows.into_iter().map(|(_, scorer)| scorer).collect();
    substitution_rows.sort_by(|a, b| {
        a.0.total_cmp(&b.0)
            .then(a.1.minute.cmp(&b.1.minute))
            .then(a.1.player_in.cmp(&b.1.player_in))
    });
    substitution_rows.truncate(40);
    let substitutions = substitution_rows
        .into_iter()
        .map(|(_, substitution)| substitution)
        .collect();
    let mut statistics = Vec::new();
    // Pregame summaries expose season totals under boxscore: never label those match stats.
    if v["header"]["competitions"][0]["status"]["type"]["state"]
        .as_str()
        .is_some_and(|s| matches!(s, "in" | "post"))
    {
        for t in array(&v["boxscore"]["teams"]).iter().take(2) {
            for s in array(&t["statistics"]).iter().take(40) {
                if let Some(value) = s["displayValue"].as_str() {
                    statistics.push(Statistic {
                        team_id: strip_controls(t["team"]["id"].as_str().unwrap_or(""), 128),
                        name: text(s, "name"),
                        label: text(s, "label"),
                        value: strip_controls(value, 50),
                    });
                }
            }
        }
    }
    let mut players = Vec::new();
    let mut coaches = Vec::new();
    for side in array(&v["rosters"])
        .iter()
        .chain(array(&v["header"]["competitions"][0]["competitors"]).iter())
    {
        let team_id = text(&side["team"], "id");
        for coach in array(&side["coaches"]).iter().take(4) {
            let name = text(coach, "displayName");
            let name = if name.is_empty() {
                text(coach, "name")
            } else {
                name
            };
            if !team_id.is_empty()
                && !name.is_empty()
                && !coaches
                    .iter()
                    .any(|c: &Coach| c.team_id == team_id && c.name == name)
            {
                coaches.push(Coach {
                    team_id: team_id.clone(),
                    name: name.chars().take(120).collect(),
                });
            }
        }
    }
    let mut formations = HashMap::new();
    for t in array(&v["rosters"]).iter().take(2) {
        let team_id = strip_controls(t["team"]["id"].as_str().unwrap_or(""), 128);
        if let Some(formation) = clean_text(&t["formation"], 20) {
            if !team_id.is_empty() {
                formations.insert(team_id.clone(), formation);
            }
        }
        for p in array(&t["roster"]).iter().take(40) {
            let name = text(&p["athlete"], "displayName");
            if name.is_empty() {
                continue;
            }
            let jersey = p["jersey"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| p["jersey"].as_u64().map(|n| n.to_string()))
                .filter(|value| {
                    !value.is_empty()
                        && value.len() <= 4
                        && value.bytes().all(|b| b.is_ascii_digit())
                });
            players.push(Player {
                team_id: team_id.clone(),
                name,
                short_name: clean_text(&p["athlete"]["shortName"], 100),
                position: text(&p["position"], "abbreviation"),
                starter: p["starter"].as_bool().unwrap_or(false),
                jersey,
                formation_place: p["formationPlace"]
                    .as_u64()
                    .or_else(|| {
                        p["formationPlace"]
                            .as_str()
                            .and_then(|value| value.parse::<u64>().ok())
                    })
                    .filter(|n| (1..=11).contains(n))
                    .map(|n| n as u32),
                subbed_in: p["subbedIn"].as_bool().unwrap_or(false),
                subbed_out: p["subbedOut"].as_bool().unwrap_or(false),
            });
        }
    }
    players.sort_by(|a, b| {
        a.team_id
            .cmp(&b.team_id)
            .then(b.starter.cmp(&a.starter))
            .then(
                a.formation_place
                    .unwrap_or(99)
                    .cmp(&b.formation_place.unwrap_or(99)),
            )
            .then(a.name.cmp(&b.name))
    });
    let attendance = v["gameInfo"]["attendance"]
        .as_u64()
        .or_else(|| {
            v["gameInfo"]["attendance"]
                .as_str()
                .and_then(|value| value.parse::<u64>().ok())
        })
        .filter(|n| (1..=1_000_000).contains(n))
        .map(|n| n as u32);
    let current_event_id = strip_controls(v["header"]["id"].as_str().unwrap_or(""), 128);
    let mut form = HashMap::new();
    for team in array(&v["lastFiveGames"]).iter().take(2) {
        let team_id = strip_controls(team["team"]["id"].as_str().unwrap_or(""), 128);
        if team_id.is_empty() {
            continue;
        }
        let games = array(&team["events"])
            .iter()
            .filter(|game| {
                if current_event_id.is_empty() {
                    return true;
                }
                let gid = strip_controls(game["id"].as_str().unwrap_or(""), 128);
                gid.is_empty() || gid != current_event_id
            })
            .take(5)
            .filter_map(|game| {
                let opponent = text(&game["opponent"], "displayName");
                let result = text(game, "gameResult").to_uppercase();
                if opponent.is_empty() || !matches!(result.as_str(), "W" | "D" | "L") {
                    return None;
                }
                let at_home = text(game, "atVs") == "vs";
                Some(FormGame {
                    opponent: opponent.chars().take(100).collect(),
                    opponent_id: strip_controls(game["opponent"]["id"].as_str().unwrap_or(""), 128),
                    score: strip_controls(&form_score(game, &result, at_home), 20),
                    result,
                    at_home,
                    date: game["gameDate"]
                        .as_str()
                        .filter(|raw| {
                            raw.chars().count() <= 40
                                && !raw.chars().any(char::is_control)
                                && game_date_is_valid(raw.trim())
                        })
                        .map(str::to_owned),
                })
            })
            .collect::<Vec<_>>();
        if !games.is_empty() {
            form.insert(team_id, games);
        }
    }
    let mut leaders = Vec::new();
    let mut seen_leaders = HashSet::new();
    for team in array(&v["leaders"]).iter().take(2) {
        let team_id = strip_controls(team["team"]["id"].as_str().unwrap_or(""), 128);
        if team_id.is_empty() {
            continue;
        }
        for category in array(&team["leaders"]).iter().take(8) {
            let Some(entry) = array(&category["leaders"]).first() else {
                continue;
            };
            let name = text(&entry["athlete"], "displayName");
            let value = text(entry, "displayValue");
            let display = text(category, "displayName");
            if name.is_empty() || value.is_empty() || display.is_empty() {
                continue;
            }
            let category = match display.as_str() {
                "Total Shots" => "Shots",
                "Accurate Passes" => "Passes",
                "Defensive Interventions" => "Duels",
                other => other,
            };
            if !seen_leaders.insert(format!("{team_id}:{category}:{name}")) {
                continue;
            }
            let jersey = entry["athlete"]["jersey"]
                .as_str()
                .map(str::to_owned)
                .or_else(|| entry["athlete"]["jersey"].as_u64().map(|n| n.to_string()))
                .filter(|value| {
                    !value.is_empty()
                        && value.len() <= 4
                        && value.bytes().all(|b| b.is_ascii_digit())
                });
            leaders.push(TeamLeader {
                team_id: team_id.clone(),
                category: category.chars().take(60).collect(),
                name: name.chars().take(120).collect(),
                jersey,
                position: text(&entry["athlete"]["position"], "abbreviation")
                    .chars()
                    .take(50)
                    .collect(),
                value: value.chars().take(40).collect(),
                athlete_id: entry["athlete"]["id"]
                    .as_str()
                    .map(str::trim)
                    .filter(|id| {
                        !id.is_empty() && id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit())
                    })
                    .map(str::to_owned),
                apps: array(&entry["statistics"])
                    .iter()
                    .find(|item| item["name"].as_str() == Some("appearances"))
                    .and_then(|item| whole_in(&item["value"], 0.0, 200.0)),
            });
            if leaders.len() >= 16 {
                break;
            }
        }
    }
    let team_ids: Vec<String> = array(&v["header"]["competitions"][0]["competitors"])
        .iter()
        .take(2)
        .filter_map(|side| id_text(&side["team"]["id"]).or_else(|| id_text(&side["id"])))
        .collect();
    let venue: Option<String> = v["gameInfo"]["venue"]["fullName"]
        .as_str()
        .map(str::trim)
        .filter(|name| !name.is_empty() && !name.chars().any(char::is_control))
        .map(|name| name.chars().take(200).collect());
    let venue_id = id_text(&v["gameInfo"]["venue"]["id"]);
    let venue_city = normalize_venue_city(
        venue_id.as_deref(),
        venue.as_deref(),
        clean_text(&v["gameInfo"]["venue"]["address"]["city"], 100),
    );
    Ok(Details {
        match_id: id.into(),
        match_state: v["header"]["competitions"][0]["status"]["type"]["state"]
            .as_str()
            .filter(|state| matches!(*state, "pre" | "in" | "post"))
            .map(str::to_owned),
        league,
        venue,
        venue_city,
        referee: referee(v),
        capacity: v["gameInfo"]["venue"]["capacity"]
            .as_u64()
            .filter(|n| *n > 0 && *n <= 1_000_000)
            .map(|n| n as u32),
        statistics_note: None,
        attendance,
        form,
        leaders,
        season_name: season_name(v),
        matchweek: matchweek(v),
        broadcasts: broadcasts(v),
        weather: weather(v),
        predictor: predictor(v),
        standings: standing_rows(v, &team_ids),
        events,
        statistics,
        players,
        scorers,
        substitutions,
        formations,
        coaches,
        territory: None,
        updated_at: Utc::now().to_rfc3339(),
        error: None,
        stale: false,
    })
}
fn normalize_venue_city(
    venue_id: Option<&str>,
    venue_name: Option<&str>,
    raw_city: Option<String>,
) -> Option<String> {
    let is_stade_de_laube = venue_id == Some("10681")
        || venue_name.is_some_and(|name| {
            let normalized = name
                .trim()
                .to_lowercase()
                .replace(['\u{2018}', '\u{2019}'], "'");
            normalized == "stade de l'aube"
        });
    if is_stade_de_laube {
        return Some("Troyes".into());
    }
    raw_city.and_then(|city| {
        let trimmed = city.trim();
        let lower = trimmed.to_ascii_lowercase();
        if trimmed.is_empty()
            || matches!(
                lower.as_str(),
                "tbd" | "tbc" | "unknown" | "n/a" | "none" | "-" | "\u{2014}"
            )
        {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Live,
    PreMatchSoon,
    Final,
    Other,
}
const MAX_METADATA_KEYS: usize = 256;
pub struct Cache {
    entries: StdMutex<HashMap<String, Details>>,
    blocked: StdMutex<HashMap<String, i64>>,
    key_locks: StdMutex<HashMap<String, Arc<AsyncMutex<()>>>>,
    client: OnceLock<Option<reqwest::Client>>,
    seeded: AtomicBool,
}
impl Default for Cache {
    fn default() -> Self {
        Self {
            entries: StdMutex::new(HashMap::new()),
            blocked: StdMutex::new(HashMap::new()),
            key_locks: StdMutex::new(HashMap::new()),
            client: OnceLock::new(),
            seeded: AtomicBool::new(false),
        }
    }
}
fn lock<T>(mutex: &StdMutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poison| poison.into_inner())
}
fn valid_cached(d: &Details) -> bool {
    let bounded = |s: &str, n: usize| s.chars().count() <= n && !s.chars().any(char::is_control);
    !d.match_id.is_empty()
        && d.match_id.len() <= 128
        && d.match_id.bytes().all(|b| b.is_ascii_digit())
        && d.match_state
            .as_deref()
            .is_none_or(|state| matches!(state, "pre" | "in" | "post"))
        && d.events.len() <= 1000
        && d.statistics.len() <= 256
        && d.players.len() <= 80
        && d.venue.as_ref().is_none_or(|venue| bounded(venue, 200))
        && d.venue_city.as_ref().is_none_or(|s| bounded(s, 100))
        && d.referee.as_ref().is_none_or(|s| bounded(s, 120))
        && d.capacity.is_none_or(|n| n > 0 && n <= 1_000_000)
        && d.statistics_note.as_ref().is_none_or(|s| bounded(s, 200))
        && d.attendance.is_none_or(|value| value <= 1_000_000)
        && d.form.len() <= 2
        && d.form.iter().all(|(team_id, games)| {
            bounded(team_id, 128)
                && games.len() <= 5
                && games.iter().all(|game| {
                    bounded(&game.opponent, 100)
                        && bounded(&game.opponent_id, 128)
                        && matches!(game.result.as_str(), "W" | "D" | "L")
                        && bounded(&game.score, 20)
                        && game.date.as_ref().is_none_or(|date| bounded(date, 40))
                })
        })
        && d.leaders.len() <= 16
        && d.leaders.iter().all(|leader| {
            bounded(&leader.team_id, 128)
                && bounded(&leader.category, 60)
                && bounded(&leader.name, 120)
                && bounded(&leader.position, 50)
                && bounded(&leader.value, 40)
                && leader.jersey.as_ref().is_none_or(|value| {
                    value.len() <= 4 && value.bytes().all(|b| b.is_ascii_digit())
                })
                && leader
                    .athlete_id
                    .as_ref()
                    .is_none_or(|id| id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit()))
                && leader.apps.is_none_or(|apps| apps <= 200)
        })
        && d.season_name.as_ref().is_none_or(|name| bounded(name, 80))
        && d.matchweek.is_none_or(|week| (1..=60).contains(&week))
        && d.broadcasts.len() <= 6
        && d.broadcasts.iter().all(|name| bounded(name, 60))
        && d.weather.as_ref().is_none_or(|weather| {
            weather
                .temperature_f
                .is_none_or(|temperature| (-60..=140).contains(&temperature))
                && weather
                    .condition
                    .as_ref()
                    .is_none_or(|text| bounded(text, 60))
        })
        && d.predictor.as_ref().is_none_or(|predictor| {
            [predictor.home, predictor.draw, predictor.away]
                .iter()
                .all(|n| n.is_finite() && (0.0..=100.0).contains(n))
                && matches!(predictor.source.as_str(), "espn" | "odds")
                && predictor
                    .provider
                    .as_ref()
                    .is_none_or(|provider| bounded(provider, 40))
        })
        && d.standings.len() <= 2
        && d.standings.iter().all(|row| {
            bounded(&row.team_id, 128)
                && (1..=100).contains(&row.rank)
                && row.points <= 500
                && row.played.is_none_or(|played| played <= 200)
        })
        && DateTime::parse_from_rfc3339(&d.updated_at).is_ok()
        && d.events.iter().all(|e| {
            !e.id.is_empty()
                && bounded(&e.id, 500)
                && bounded(&e.text, 2000)
                && e.reason.as_ref().is_none_or(|s| bounded(s, 120))
                && bounded(&e.kind, 500)
                && bounded(&e.minute, 500)
                && e.team_id.as_ref().is_none_or(|s| bounded(s, 128))
                && e.seconds.is_finite()
                && e.seconds >= 0.0
                && (0..=10).contains(&e.period)
        })
        && d.statistics.iter().all(|s| {
            bounded(&s.team_id, 128)
                && bounded(&s.name, 500)
                && bounded(&s.label, 500)
                && bounded(&s.value, 50)
        })
        && d.players.iter().all(|p| {
            bounded(&p.team_id, 128)
                && bounded(&p.name, 500)
                && bounded(&p.position, 500)
                && p.jersey.as_ref().is_none_or(|value| {
                    value.len() <= 4 && value.bytes().all(|b| b.is_ascii_digit())
                })
                && p.formation_place.is_none_or(|place| place <= 11)
        })
        && d.scorers.len() <= 50
        && d.scorers.iter().all(|scorer| {
            bounded(&scorer.team_id, 128)
                && bounded(&scorer.team_name, 200)
                && bounded(&scorer.name, 200)
                && bounded(&scorer.minute, 50)
        })
        && d.substitutions.len() <= 40
        && d.substitutions.iter().all(|substitution| {
            bounded(&substitution.team_id, 128)
                && bounded(&substitution.player_in, 200)
                && bounded(&substitution.player_out, 200)
                && bounded(&substitution.minute, 50)
        })
        && d.territory
            .as_ref()
            .is_none_or(territory::Territory::is_valid)
        && d.formations.len() <= 2
        && d.formations
            .iter()
            .all(|(team_id, formation)| bounded(team_id, 128) && bounded(formation, 20))
}
fn cache_key(league: Competition, id: &str) -> String {
    format!("{}:{id}", league.slug())
}

pub fn deserialize_cache<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<Details>, D::Error> {
    let value = Value::deserialize(d)?;
    let mut entries = HashMap::new();
    for item in array(&value).iter().take(48) {
        if let Ok(detail) = serde_json::from_value::<Details>(item.clone()) {
            if valid_cached(&detail) {
                entries.insert(cache_key(detail.league, &detail.match_id), detail);
            }
        }
    }
    let mut entries: Vec<_> = entries.into_values().collect();
    entries.sort_by(|a, b| {
        b.updated_at
            .cmp(&a.updated_at)
            .then(a.match_id.cmp(&b.match_id))
    });
    entries.truncate(24);
    Ok(entries)
}
impl Cache {
    fn key_lock(&self, key: &str, now: i64) -> Option<Arc<AsyncMutex<()>>> {
        let mut locks = lock(&self.key_locks);
        locks.retain(|_, value| Arc::strong_count(value) > 1);
        let mut blocked = lock(&self.blocked);
        blocked.retain(|_, until| *until > now);
        if let Some(existing) = locks.get(key) {
            return Some(existing.clone());
        }
        // Reserve a cooldown slot for every in-flight key. Never evict a live
        // lock or an active cooldown to admit another request.
        let reserved = blocked.len() + locks.keys().filter(|k| !blocked.contains_key(*k)).count();
        if !blocked.contains_key(key) && reserved >= MAX_METADATA_KEYS {
            return None;
        }
        let value = Arc::new(AsyncMutex::new(()));
        locks.insert(key.to_owned(), value.clone());
        Some(value)
    }

    pub fn seed(&self, saved: &[Details]) {
        if self.seeded.swap(true, Ordering::Relaxed) {
            return;
        }
        let mut entries = lock(&self.entries);
        for d in saved.iter().filter(|d| valid_cached(d)).take(24) {
            entries
                .entry(cache_key(d.league, &d.match_id))
                .or_insert_with(|| d.clone());
        }
    }

    pub async fn get(
        &self,
        league: Competition,
        id: &str,
        phase: Phase,
        force: bool,
    ) -> Result<Details, String> {
        let client = self
            .client
            .get_or_init(|| crate::provider::client().ok())
            .clone();
        let saved = lock(&self.entries)
            .get(&cache_key(league, id))
            .and_then(|details| details.territory.clone());
        self.get_with(league, id, phase, force, Utc::now(), || async move {
            let client =
                client.ok_or_else(|| Failure::temporary("Could not create summary client"))?;
            fetch(&client, league, id, saved).await
        })
        .await
    }

    // The clock and transport boundary allow failure/restart tests without ESPN or sleeps.
    async fn get_with<F, Fut>(
        &self,
        league: Competition,
        id: &str,
        phase: Phase,
        force: bool,
        now: DateTime<Utc>,
        fetch: F,
    ) -> Result<Details, String>
    where
        F: FnOnce() -> Fut,
        Fut: std::future::Future<Output = Result<Details, Failure>>,
    {
        let key = cache_key(league, id);
        let ttl = match phase {
            Phase::Live => 20,
            Phase::PreMatchSoon => 60,
            Phase::Final | Phase::Other => 900,
        };
        let force_floor = match phase {
            Phase::Live => 10,
            Phase::PreMatchSoon | Phase::Final | Phase::Other => 30,
        };
        let phase_matches = |d: &Details| match phase {
            Phase::Final => d.match_state.as_deref() == Some("post"),
            Phase::Live => d.match_state.as_deref() != Some("pre"),
            Phase::PreMatchSoon | Phase::Other => true,
        };
        let fresh = |d: &Details| {
            DateTime::parse_from_rfc3339(&d.updated_at)
                .map(|t| now.timestamp() - t.timestamp())
                .unwrap_or(i64::MAX)
        };
        // A forced refresh bypasses a fresh entry only once it passes the force floor
        // (15s live, 30s otherwise), so repeated forced requests cannot hammer ESPN.
        let reusable = |d: &Details| {
            let age = fresh(d);
            phase_matches(d) && (0..ttl).contains(&age) && !(force && age >= force_floor)
        };
        if let Some(d) = lock(&self.entries).get(&key) {
            if reusable(d) {
                return Ok(d.clone());
            }
        }
        // One in-flight request per match. Different matches no longer queue behind
        // the same cache mutex for the full network round-trip.
        let Some(key_lock) = self.key_lock(&key, now.timestamp()) else {
            return saved_or_error(
                lock(&self.entries).get(&key).cloned(),
                "Summary request capacity reached; try again later".into(),
            );
        };
        let _guard = key_lock.lock().await;
        let old = lock(&self.entries).get(&key).cloned();
        if let Some(d) = &old {
            if reusable(d) {
                return Ok(d.clone());
            }
        }
        let blocked = lock(&self.blocked).get(&key).copied();
        if blocked.is_some_and(|until| now.timestamp() < until) {
            return saved_or_error(
                old,
                "Summary requests paused after an error; cached data retained".into(),
            );
        }
        match fetch().await {
            Ok(mut d) if d.match_id == id && d.league == league && valid_cached(&d) => {
                if d.statistics_note.is_some() {
                    let mut retained = false;
                    if let Some(saved) = &old {
                        for stat in &saved.statistics {
                            if d.statistics.len() < 256
                                && !d.statistics.iter().any(|current| {
                                    current.team_id == stat.team_id && current.name == stat.name
                                })
                            {
                                d.statistics.push(stat.clone());
                                retained = true;
                            }
                        }
                    }
                    if retained {
                        d.statistics_note=Some("Extended statistics could not refresh; saved values are retained alongside current match totals.".into());
                    }
                }
                d.updated_at = now.to_rfc3339();
                d.stale = false;
                d.error = None;
                let mut entries = lock(&self.entries);
                if entries.len() >= 24 && !entries.contains_key(&key) {
                    if let Some(oldest) = entries
                        .iter()
                        .min_by_key(|(_, value)| &value.updated_at)
                        .map(|(key, _)| key.clone())
                    {
                        entries.remove(&oldest);
                    }
                }
                entries.insert(key.clone(), d.clone());
                drop(entries);
                lock(&self.blocked).remove(&key);
                Ok(d)
            }
            Ok(d) if d.match_id == id && d.league == league => self.failed(
                &key,
                Failure::temporary("Summary exceeds cache and display limits"),
                now,
                old,
            ),
            Ok(_) => self.failed(
                &key,
                Failure::temporary("Summary identity mismatch"),
                now,
                old,
            ),
            Err(error) => self.failed(&key, error, now, old),
        }
    }

    fn failed(
        &self,
        key: &str,
        error: Failure,
        now: DateTime<Utc>,
        old: Option<Details>,
    ) -> Result<Details, String> {
        // A bogus Retry-After must not disable summaries for days.
        let until = now
            .timestamp()
            .saturating_add(error.retry_after.unwrap_or(60).clamp(60, 3600) as i64);
        lock(&self.blocked).insert(key.to_string(), until);
        crate::log_provider(&format!("summaries: {}", error.message));
        saved_or_error(old, error.message)
    }
}
fn saved_or_error(old: Option<Details>, error: String) -> Result<Details, String> {
    old.map(|mut d| {
        d.stale = true;
        d.error = Some(error.clone());
        d
    })
    .ok_or(error)
}
#[derive(Debug)]
struct Failure {
    message: String,
    retry_after: Option<u64>,
}
impl Failure {
    fn temporary(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
            retry_after: None,
        }
    }
}
fn parse_response(
    id: &str,
    league: Competition,
    status: u16,
    retry: Option<u64>,
    bytes: &[u8],
) -> Result<(Details, Value), Failure> {
    if !(200..300).contains(&status) {
        return Err(Failure {
            message: format!("Summary {id}: HTTP {status}"),
            retry_after: retry,
        });
    }
    if bytes.len() > 4_000_000 {
        return Err(Failure::temporary("Summary exceeds size limit"));
    }
    let value: Value = serde_json::from_slice(bytes)
        .map_err(|e| Failure::temporary(format!("Summary {id} JSON: {e}")))?;
    let details = normalize(&value, id, league)
        .map_err(|e| Failure::temporary(format!("Summary {id}: {e}")))?;
    Ok((details, value))
}
fn summary_url(league: Competition) -> String {
    format!(
        "https://site.api.espn.com/apis/site/v2/sports/soccer/{}/summary",
        league.slug()
    )
}
async fn fetch(
    client: &reqwest::Client,
    league: Competition,
    id: &str,
    saved: Option<territory::Territory>,
) -> Result<Details, Failure> {
    let mut response = client
        .get(summary_url(league))
        .query(&[("event", id)])
        .send()
        .await
        .map_err(|e| Failure::temporary(format!("Summary {id}: {e}")))?;
    let status = response.status().as_u16();
    let retry = response
        .headers()
        .get("retry-after")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| crate::provider::retry_after(s, Utc::now()));
    if !(200..300).contains(&status) {
        return parse_response(id, league, status, retry, &[]).map(|(details, _)| details);
    }
    if response.content_length().is_some_and(|n| n > 4_000_000) {
        return Err(Failure::temporary("Summary exceeds size limit"));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| Failure::temporary(format!("Summary {id} read: {e}")))?
    {
        if bytes.len() + chunk.len() > 4_000_000 {
            return Err(Failure::temporary("Summary exceeds size limit"));
        }
        bytes.extend_from_slice(&chunk);
    }
    let (mut details, value) = parse_response(id, league, status, retry, &bytes)?;
    let competition = &value["header"]["competitions"][0];
    if competition["status"]["type"]["state"]
        .as_str()
        .is_some_and(|s| matches!(s, "in" | "post"))
    {
        let teams: Vec<String> = array(&competition["competitors"])
            .iter()
            .take(2)
            .filter_map(|side| side["team"]["id"].as_str().map(str::to_owned))
            .collect();
        let (loaded, ()) = tokio::join!(
            territory::load(client, league, id, &teams, saved),
            statistics::enrich(client, &mut details, &teams)
        );
        details.territory = Some(loaded);
    }
    Ok(details)
}

#[cfg(test)]
#[path = "details_tests.rs"]
mod tests;

#[cfg(test)]
mod metadata_tests {
    use super::*;

    #[tokio::test]
    async fn metadata_maps_are_bounded_across_many_failed_keys() {
        let cache = Cache::default();
        let now = Utc::now();
        let mut fetched = 0;
        for id in 0..MAX_METADATA_KEYS * 4 {
            assert!(cache
                .get_with(
                    Competition::PremierLeague,
                    &id.to_string(),
                    Phase::Live,
                    false,
                    now,
                    || async {
                        fetched += 1;
                        Err(Failure::temporary("offline"))
                    }
                )
                .await
                .is_err());
            assert!(lock(&cache.key_locks).len() <= MAX_METADATA_KEYS);
            assert!(lock(&cache.blocked).len() <= MAX_METADATA_KEYS);
        }
        assert_eq!(fetched, MAX_METADATA_KEYS);
        assert_eq!(lock(&cache.blocked).len(), MAX_METADATA_KEYS);
        cache
            .get_with(
                Competition::PremierLeague,
                "0",
                Phase::Live,
                false,
                now,
                || async { panic!("an active cooldown must survive capacity pressure") },
            )
            .await
            .unwrap_err();
    }

    #[test]
    fn idle_locks_and_expired_cooldowns_are_pruned() {
        let cache = Cache::default();
        assert!(cache.key_lock("empty", 100).is_some());
        lock(&cache.blocked).insert("expired".into(), 100);
        lock(&cache.blocked).insert("active".into(), 101);
        for id in 0..MAX_METADATA_KEYS * 4 {
            assert!(cache.key_lock(&id.to_string(), 100).is_some());
            assert_eq!(lock(&cache.key_locks).len(), 1);
        }
        assert_eq!(
            *lock(&cache.blocked),
            HashMap::from([("active".into(), 101)])
        );
        assert!(cache.key_lock("later", 101).is_some());
        assert!(lock(&cache.blocked).is_empty());
    }

    #[tokio::test]
    async fn active_locks_are_shared_even_at_capacity() {
        let cache = Cache::default();
        let held: Vec<_> = (0..MAX_METADATA_KEYS)
            .map(|id| cache.key_lock(&id.to_string(), 100).unwrap())
            .collect();
        assert!(cache.key_lock("overflow", 100).is_none());
        let shared = cache.key_lock("0", 100).unwrap();
        assert!(Arc::ptr_eq(&held[0], &shared));
        let guard = held[0].lock().await;
        assert!(shared.try_lock().is_err());
        drop(guard);
        assert!(shared.try_lock().is_ok());
        drop(held);
        assert!(cache.key_lock("overflow", 100).is_some());
        assert_eq!(lock(&cache.key_locks).len(), 2);
    }
}
