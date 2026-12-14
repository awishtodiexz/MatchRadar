use crate::model::{
    Competition, Match, RedCardSignatures, RedCards, ScoreboardEvent, Shootout, Team,
};
use chrono::{DateTime, Datelike, Duration, Local, Months, NaiveDate, Utc};
use serde_json::Value;
use std::sync::{
    atomic::{AtomicU64, Ordering},
    OnceLock,
};
use std::time::Duration as StdDuration;

// Diagnostics only: scoreboard HTTP attempts since the last manual refresh.
static REQUESTS: AtomicU64 = AtomicU64::new(0);

pub fn take_request_count() -> u64 {
    REQUESTS.swap(0, Ordering::Relaxed)
}

#[derive(Clone, Debug)]
pub struct FetchError {
    pub message: String,
    pub retry_after: Option<u64>,
}

impl FetchError {
    pub fn rate_limited(&self) -> bool {
        self.retry_after.is_some() || self.message.contains("HTTP 429")
    }
}

/// None means no valid response; Some(empty) is a valid empty response.
/// Data plus an error represents partial success across month/day queries.
#[derive(Debug, Default)]
pub struct FetchOutcome {
    pub matches: Option<Vec<Match>>,
    pub error: Option<FetchError>,
}
impl FetchOutcome {
    pub fn failed(error: FetchError) -> Self {
        Self {
            matches: None,
            error: Some(error),
        }
    }
    pub fn record(&mut self, result: Result<Vec<Match>, FetchError>) {
        match result {
            Ok(matches) => {
                self.matches = Some(merge(self.matches.take().unwrap_or_default(), matches))
            }
            Err(error) => {
                self.error = Some(if let Some(previous) = self.error.take() {
                    FetchError {
                        message: format!("{}; {}", previous.message, error.message),
                        retry_after: previous.retry_after.max(error.retry_after),
                    }
                } else {
                    error
                });
            }
        }
    }
}

async fn queries(
    client: &reqwest::Client,
    competition: Competition,
    dates: &[String],
    endpoint: crate::net_telemetry::Endpoint,
) -> FetchOutcome {
    let mut outcome = FetchOutcome::default();
    for date in dates {
        let result = query(client, competition, date, endpoint).await;
        let limited = result.as_ref().err().is_some_and(FetchError::rate_limited);
        outcome.record(result);
        if limited {
            break;
        }
    }
    outcome
}
fn field<'a>(v: &'a Value, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}
/// Provider text that is safe to persist and send over IPC: trimmed, bounded,
/// and free of control characters. Returns None for values that cannot be
/// displayed as a single readable label.
fn bounded(value: &str, limit: usize) -> Option<String> {
    let value = value.trim();
    (!value.is_empty() && !value.chars().any(char::is_control))
        .then(|| value.chars().take(limit).collect())
}
/// Identity fields must not be truncated: two provider IDs sharing a prefix
/// would collide. Reject them instead.
fn identity(value: &str, limit: usize) -> Option<String> {
    let value = value.trim();
    (!value.is_empty() && value.len() <= limit && !value.chars().any(char::is_control))
        .then(|| value.to_owned())
}
fn safe_crest(value: &str) -> Option<String> {
    let url = reqwest::Url::parse(value).ok()?;
    if url.scheme() != "https"
        || url.host_str() != Some("a.espncdn.com")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let path = url.path();
    let extension = path.rsplit_once('.')?.1.to_ascii_lowercase();
    if !path.starts_with("/i/teamlogos/soccer/")
        || !path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b))
        || !matches!(
            extension.as_str(),
            "png" | "webp" | "jpg" | "jpeg" | "gif" | "svg"
        )
    {
        return None;
    }
    Some(url.to_string())
}
/// The crest filename must identify the same team. A malformed or shuffled
/// response must never make one club wear another club's badge.
fn crest_for(value: &str, id: &str) -> Option<String> {
    let url = safe_crest(value)?;
    let path = reqwest::Url::parse(&url).ok()?.path().to_owned();
    let file = path.rsplit('/').next()?;
    let stem = file.split('.').next()?;
    let same_team = stem == id
        || stem
            .strip_prefix(id)
            .is_some_and(|rest| rest.starts_with('-'));
    same_team.then_some(url)
}
fn crest(team: &Value, id: &str) -> Option<String> {
    team.get("logo")
        .and_then(Value::as_str)
        .and_then(|value| crest_for(value, id))
        .or_else(|| {
            team.get("logos")
                .and_then(Value::as_array)?
                .iter()
                .filter_map(|logo| {
                    logo.get("href")
                        .and_then(Value::as_str)
                        .and_then(|value| crest_for(value, id))
                })
                .next()
        })
        .or_else(|| {
            if id.bytes().all(|b| b.is_ascii_digit())
                && id.parse::<u64>().ok().is_some_and(|id| id > 0)
            {
                Some(format!(
                    "https://a.espncdn.com/i/teamlogos/soccer/500/{id}.png"
                ))
            } else {
                None
            }
        })
}
pub(crate) fn club_name(id: &str, name: String) -> String {
    match id {
        "436" => "Fenerbahçe".into(),
        "2980" => "Bodø/Glimt".into(),
        _ => name,
    }
}
fn team(side: &Value) -> Option<Team> {
    let t = side.get("team")?;
    let id = identity(field(t, "id"), 128)?;
    let name = club_name(&id, bounded(field(t, "displayName"), 120)?);
    let short = bounded(field(t, "abbreviation"), 16).unwrap_or_default();
    Some(Team {
        id: id.clone(),
        name,
        short,
        logo: crest(t, &id),
    })
}
/// UCL knockout fixtures carry their leg in a structured field plus a notes
/// headline. Both are provider text, so they need the same bounds as names.
fn leg_label(competition: &Value) -> Option<String> {
    competition["leg"]["displayValue"]
        .as_str()
        .and_then(|value| bounded(value, 40))
        .or_else(|| {
            competition["notes"].as_array()?.iter().find_map(|note| {
                let headline = note["headline"].as_str()?;
                let lower = headline.to_ascii_lowercase();
                if !(lower.starts_with("1st leg") || lower.starts_with("2nd leg")) {
                    return None;
                }
                let label = headline.split(" - ").next().unwrap_or(headline);
                bounded(label, 40)
            })
        })
}
/// A second leg's series scores are per club; convert them to a home-away
/// aggregate such as "6-4" without inventing a value when either side is absent.
fn aggregate_score(competition: &Value, home_id: &str, away_id: &str) -> Option<String> {
    let rows = competition["series"]["competitors"].as_array()?;
    let score = |id: &str| {
        rows.iter()
            .find(|row| field(row, "id") == id)
            .and_then(|row| row["aggregateScore"].as_f64())
            .filter(|value| {
                value.is_finite()
                    && *value >= 0.0
                    && value.fract() == 0.0
                    && *value <= u32::MAX as f64
            })
            .map(|value| value as u32)
    };
    Some(format!("{}-{}", score(home_id)?, score(away_id)?))
}
fn score(side: &Value, key: &str) -> Option<u32> {
    let value = side.get(key)?;
    value
        .as_str()
        .and_then(|s| s.parse().ok())
        .or_else(|| value.as_u64().and_then(|n| u32::try_from(n).ok()))
}
/// ESPN lists straight reds, second yellows and VAR upgrades as one red-card row
/// per dismissed player and drops the row when a card is overturned. Counting
/// distinct players keeps a repeated row from adding a dismissal, and skips the
/// rows without a player, which are bench staff and leave the side at full strength.
/// The scoreboard carries no substitution rows, so a player sent off after
/// being substituted off cannot be told apart here and still counts; the
/// match summary marks those as bench dismissals where its data can prove it.
/// Stable clock key for a dismissal row: the numeric clock when present,
/// else the display clock. Two polls of the same dismissal carry the same
/// key; a replacement dismissal is a different event with its own clock.
fn dismissal_clock(row: &Value) -> String {
    if let Some(value) = row["clock"]["value"].as_f64().filter(|v| v.is_finite()) {
        if value.fract() == 0.0 && value.abs() < 9.0e15 {
            return (value as i64).to_string();
        }
        return value.to_string();
    }
    bounded(field(&row["clock"], "displayValue"), 40)
        .map(|s| s.to_lowercase())
        .unwrap_or_default()
}
/// Folded athlete name for the identity fallback when a row has no athlete id.
fn dismissal_name(row: &Value) -> Option<String> {
    let athlete = row["athletesInvolved"].as_array()?.first()?;
    for key in ["displayName", "shortName"] {
        if let Some(name) = identity(field(athlete, key), 200) {
            return Some(
                name.split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ")
                    .to_lowercase(),
            );
        }
    }
    None
}
/// Identity token for one `redCard` row, or `None` when the row names nobody
/// (bench staff): the athlete id when present, else the folded name, each
/// stamped with the dismissal clock so a re-issued dismissal differs.
fn dismissal_token(row: &Value) -> Option<String> {
    let athlete = row["athletesInvolved"]
        .as_array()
        .and_then(|rows| rows.first());
    // Athlete ids arrive as strings, but a numeric spelling of the same
    // dismissal must still count (once, deduplicated).
    let id = athlete
        .and_then(|a| a["id"].as_str())
        .and_then(|s| identity(s, 128))
        .or_else(|| {
            athlete
                .and_then(|a| a["id"].as_u64())
                .map(|n| n.to_string())
        });
    let clock = dismissal_clock(row);
    if let Some(id) = id {
        return Some(format!("a{id}@{clock}"));
    }
    dismissal_name(row).map(|name| format!("n{name}@{clock}"))
}
/// Counts and identity signatures for one side's dismissal rows. The signature
/// is `None` when any row for the side is unnamed (or implausibly numerous):
/// identity is then unusable and reconciliation falls back to the raw count
/// instead of invalidating spuriously on every poll.
fn dismissed_side(details: &[Value], team_id: &str) -> (u32, Option<Vec<String>>) {
    let mut counted = std::collections::HashSet::new();
    let mut tokens = std::collections::HashSet::new();
    let mut unnamed = false;
    for row in details
        .iter()
        .filter(|row| row["redCard"].as_bool() == Some(true))
        .filter(|row| field(&row["team"], "id") == team_id)
    {
        let athlete = row["athletesInvolved"]
            .as_array()
            .and_then(|rows| rows.first());
        let id = athlete
            .and_then(|a| a["id"].as_str())
            .and_then(|s| identity(s, 128))
            .or_else(|| {
                athlete
                    .and_then(|a| a["id"].as_u64())
                    .map(|n| n.to_string())
            });
        let key = id
            .map(|id| format!("a{id}"))
            .or_else(|| dismissal_name(row).map(|name| format!("n{name}")));
        if let Some(key) = key {
            counted.insert(key);
        }
        match dismissal_token(row) {
            Some(token) => {
                tokens.insert(token);
            }
            None => unnamed = true,
        }
    }
    let signature = (!unnamed && tokens.len() <= 64).then(|| {
        let mut tokens: Vec<_> = tokens.into_iter().collect();
        tokens.sort();
        tokens
    });
    (counted.len() as u32, signature)
}
fn red_cards(
    competition: &Value,
    home_id: &str,
    away_id: &str,
) -> Option<(RedCards, RedCardSignatures)> {
    let details = competition.get("details")?.as_array()?;
    let (home, home_signature) = dismissed_side(details, home_id);
    let (away, away_signature) = dismissed_side(details, away_id);
    Some((
        RedCards { home, away },
        RedCardSignatures {
            home: home_signature,
            away: away_signature,
        },
    ))
}
/// Five hours, far past any match clock (even with extra time and a
/// shootout). Larger finite values are provider garbage: accepting them
/// would poison the persisted match clock, which later legit polls then
/// look like stale backwards updates against. Mirrors the details cap.
const MAX_CLOCK_SECONDS: f64 = 18_000.0;
fn finite_seconds(value: f64) -> Option<u32> {
    (0.0..=MAX_CLOCK_SECONDS)
        .contains(&value)
        .then(|| value.round() as u32)
}
fn clock_seconds(status: &Value) -> Option<u32> {
    status.get("clock")?.as_f64().and_then(finite_seconds)
}
fn status_period(status: &Value) -> Option<u8> {
    let value = status.get("period")?;
    let period = value
        .as_u64()
        .filter(|value| *value <= u8::MAX as u64)
        .map(|value| value as u8)
        .or_else(|| {
            value
                .as_f64()
                .filter(|value| value.fract() == 0.0 && *value >= 0.0 && *value <= u8::MAX as f64)
                .map(|value| value as u8)
        })?;
    (1..=5).contains(&period).then_some(period)
}
fn event_player(row: &Value) -> Option<String> {
    let athlete = row["athletesInvolved"].as_array()?.first()?;
    ["displayName", "shortName"]
        .into_iter()
        .find_map(|key| identity(field(athlete, key), 200))
}
fn athlete_identity(row: &Value) -> Option<String> {
    let athlete = row["athletesInvolved"]
        .as_array()
        .and_then(|rows| rows.first())?;
    athlete["id"]
        .as_str()
        .and_then(|value| identity(value, 128))
        .or_else(|| athlete["id"].as_u64().map(|value| value.to_string()))
        .or_else(|| dismissal_name(row))
}
fn event_seconds(row: &Value) -> u32 {
    if let Some(seconds) = row["clock"]["value"].as_f64().and_then(finite_seconds) {
        return seconds;
    }
    let display = field(&row["clock"], "displayValue");
    let minutes: String = display
        .chars()
        .take_while(|character| character.is_ascii_digit())
        .collect();
    minutes
        .parse::<u32>()
        .ok()
        .filter(|value| *value <= 300)
        .map_or(0, |value| value * 60)
}
fn scoreboard_events(
    competition: &Value,
    home_id: &str,
    away_id: &str,
) -> Option<Vec<ScoreboardEvent>> {
    let details = competition.get("details")?.as_array()?;
    let mut seen = std::collections::HashSet::new();
    let mut events = Vec::new();
    for row in details {
        let scoring = row["scoringPlay"].as_bool() == Some(true);
        let red = row["redCard"].as_bool() == Some(true);
        if !scoring && !red {
            continue;
        }
        let team_id = field(&row["team"], "id");
        if team_id != home_id && team_id != away_id {
            continue;
        }
        let own_goal = row["ownGoal"].as_bool() == Some(true);
        let penalty = row["penaltyKick"].as_bool() == Some(true);
        let shootout = row["shootout"].as_bool() == Some(true);
        let identity_key = athlete_identity(row).unwrap_or_else(|| "unknown".to_owned());
        let kind = if scoring {
            if own_goal {
                "own-goal"
            } else if penalty {
                "penalty-scored"
            } else {
                "goal"
            }
        } else {
            let text = field(&row["type"], "text").to_ascii_lowercase();
            if text.contains("second yellow") || field(&row["type"], "type") == "second-yellow-card"
            {
                "second-yellow-card"
            } else {
                "red-card"
            }
        };
        let provider_id =
            identity(field(row, "id"), 128).or_else(|| row["id"].as_u64().map(|id| id.to_string()));
        let id = match provider_id {
            Some(id) => format!("{kind}:{team_id}:event:{id}"),
            None => format!("{kind}:{team_id}:{identity_key}:{}", dismissal_clock(row)),
        };
        if !seen.insert(id.clone()) {
            continue;
        }
        let seconds = event_seconds(row);
        let minute = bounded(field(&row["clock"], "displayValue"), 40)
            .or_else(|| (seconds > 0).then(|| format!("{}'", seconds / 60)))
            .unwrap_or_default();
        events.push(ScoreboardEvent {
            id,
            kind: kind.to_owned(),
            team_id: team_id.to_owned(),
            player: event_player(row),
            minute,
            seconds,
            own_goal: scoring && own_goal,
            penalty: scoring && penalty,
            shootout: scoring && shootout,
        });
    }
    events.sort_by_key(|event| event.seconds);
    events.truncate(32);
    Some(events)
}
fn parse_kickoff(value: &str) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .or_else(|| {
            // ESPN commonly emits UTC timestamps without seconds, e.g. 2026-10-31T12:30Z.
            let base = value.strip_suffix('Z')?;
            if base.len() != 16 {
                return None;
            }
            DateTime::parse_from_rfc3339(&format!("{base}:00Z")).ok()
        })
        .map(|date| date.with_timezone(&Utc))
}
/// Detail of a full-time result awarded by forfeit rather than played out.
pub const FORFEIT_DETAIL: &str = "Forfeit";

fn normalize(event: &Value, league: Competition) -> Option<Match> {
    let id = identity(field(event, "id"), 128)?;
    let kickoff = parse_kickoff(field(event, "date"))?;
    let competition = event.get("competitions")?.as_array()?.first()?;
    let competitors = competition.get("competitors")?.as_array()?;
    let home = competitors
        .iter()
        .find(|c| field(c, "homeAway") == "home")?;
    let away = competitors
        .iter()
        .find(|c| field(c, "homeAway") == "away")?;
    let status = event.get("status").or_else(|| competition.get("status"))?;
    let kind = status.get("type")?;
    let name = field(kind, "name").to_ascii_lowercase();
    let state = field(kind, "state");
    let abandoned = name.contains("abandon");
    let forfeit = name.contains("forfeit");
    let mapped = if name.contains("postpon") {
        "postponed"
    } else if name.contains("cancel") || abandoned {
        // ESPN reports an abandoned game with state "post"; it is not a result.
        "cancelled"
    } else if forfeit {
        // A forfeit is a decided result: keep the awarded score as full time,
        // whatever state ESPN reports alongside it.
        "fulltime"
    } else if name.contains("suspend") {
        "suspended"
    } else if name.contains("halftime") || name.contains("half_time") {
        "halftime"
    } else if name.contains("delay")
        && state != "post"
        && clock_seconds(status).unwrap_or(0) == 0
        && status_period(status).unwrap_or(1) <= 1
        && score(home, "score").unwrap_or(0) == 0
        && score(away, "score").unwrap_or(0) == 0
        && field(status, "displayClock")
            .trim_start()
            .chars()
            .take_while(char::is_ascii_digit)
            .all(|digit| digit == '0')
    {
        "scheduled"
    } else if name.contains("overtime")
        || name.contains("extra_time")
        || name.contains("extra-time")
        || name.contains("shootout")
        || name.contains("delay")
    {
        match state {
            "pre" => "scheduled",
            "post" => "fulltime",
            _ => "live",
        }
    } else {
        match state {
            "pre" => "scheduled",
            "in" => "live",
            "post" => "fulltime",
            _ => "unknown",
        }
    };
    let shootout = match (
        mapped,
        score(home, "shootoutScore"),
        score(away, "shootoutScore"),
    ) {
        ("fulltime", Some(home), Some(away)) if !forfeit && home != away => {
            Some(Shootout { home, away })
        }
        _ => None,
    };
    // Canonical labels: the widget and alerts recognise these outcomes by detail,
    // independent of ESPN's shortDetail wording.
    let detail = if abandoned {
        "Abandoned"
    } else if forfeit {
        FORFEIT_DETAIL
    } else if mapped == "halftime" && (name.ends_with("_et") || name.contains("extra_time")) {
        "ET HT"
    } else if matches!(mapped, "scheduled" | "live") && name.contains("delay") {
        "Delayed"
    } else if shootout.is_some()
        || (mapped == "live" && name.contains("shootout"))
        || (mapped == "fulltime"
            && [
                field(kind, "shortDetail"),
                field(kind, "detail"),
                field(kind, "name"),
            ]
            .iter()
            .any(|value| {
                value
                    .split(|character: char| !character.is_ascii_alphanumeric())
                    .any(|word| {
                        matches!(
                            word.to_ascii_lowercase().as_str(),
                            "pen" | "pens" | "penalty" | "penalties" | "shootout" | "shootouts"
                        )
                    })
            }))
    {
        "PEN"
    } else if mapped == "fulltime"
        && [
            field(kind, "shortDetail"),
            field(kind, "detail"),
            field(kind, "name"),
        ]
        .iter()
        .any(|value| {
            let value = value.to_ascii_lowercase();
            value.contains("aet")
                || value.contains("extra time")
                || value.contains("extra_time")
                || value.contains("overtime")
        })
    {
        "AET"
    } else if mapped == "live" {
        let clock = field(status, "displayClock");
        if clock.is_empty() {
            field(kind, "shortDetail")
        } else {
            clock
        }
    } else {
        field(kind, "shortDetail")
    };
    // ESPN puts "0" in both competitors for fixtures it has not played yet.
    // Those are placeholders, not a 0-0 result: keep missing scores missing.
    let played = matches!(mapped, "live" | "halftime" | "fulltime" | "suspended");
    let home_score = played.then(|| score(home, "score")).flatten();
    let away_score = played.then(|| score(away, "score")).flatten();
    let home = team(home)?;
    let away = team(away)?;
    let leg = leg_label(competition);
    let aggregate = aggregate_score(competition, &home.id, &away.id);
    let (red_cards, red_card_signatures) = played
        .then(|| red_cards(competition, &home.id, &away.id))
        .flatten()
        .map(|(cards, signatures)| (Some(cards), Some(signatures)))
        .unwrap_or((None, None));
    let scoreboard_events = played
        .then(|| scoreboard_events(competition, &home.id, &away.id))
        .flatten();
    let clock_seconds = played.then(|| clock_seconds(status)).flatten();
    let period = played.then(|| status_period(status)).flatten();
    Some(Match {
        score_stale: false,
        score_updated_at: None,
        id,
        home_score,
        away_score,
        shootout,
        red_cards,
        red_card_signatures,
        clock_seconds,
        period,
        scoreboard_events,
        home,
        away,
        kickoff: kickoff.to_rfc3339(),
        status: mapped.into(),
        detail: bounded(detail, 200).unwrap_or_else(|| mapped.into()),
        competition: league.name().into(),
        leg,
        aggregate,
        league,
    })
}
/// Shared by the live queries and by the catalog tests, which replay captured
/// scoreboards per league without touching the network.
pub(crate) fn parse_response(
    status: u16,
    retry_after: Option<u64>,
    body: &str,
    query: &str,
    league: Competition,
) -> Result<Vec<Match>, FetchError> {
    let label = format!("ESPN {} scoreboard", league.name());
    if !(200..300).contains(&status) {
        return Err(FetchError {
            message: format!("{label} dates={query}: HTTP {status}"),
            retry_after,
        });
    }
    let json: Value = serde_json::from_str(body).map_err(|e| FetchError {
        message: format!("{label} dates={query}: invalid JSON: {e}"),
        retry_after: None,
    })?;
    let events = json
        .get("events")
        .and_then(Value::as_array)
        .ok_or_else(|| FetchError {
            message: format!("{label} dates={query}: missing events array"),
            retry_after: None,
        })?;
    let matches: Vec<_> = events
        .iter()
        .filter_map(|event| normalize(event, league))
        .collect();
    if !events.is_empty() && matches.is_empty() {
        return Err(FetchError {
            message: format!(
                "{label} dates={query}: no valid fixtures in {} events",
                events.len()
            ),
            retry_after: None,
        });
    }
    Ok(matches)
}
static CLIENT: OnceLock<Result<reqwest::Client, FetchError>> = OnceLock::new();

/// One pooled, compressed client for the whole process: sharing it keeps TLS
/// connections alive across polls, details and results instead of rebuilding them.
pub fn client() -> Result<reqwest::Client, FetchError> {
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .user_agent(concat!("MatchRadar/", env!("CARGO_PKG_VERSION")))
                .redirect(reqwest::redirect::Policy::none())
                .timeout(StdDuration::from_secs(15))
                .build()
                .map_err(|e| FetchError {
                    message: format!("ESPN HTTP client: {e}"),
                    retry_after: None,
                })
        })
        .clone()
}
pub fn retry_after(value: &str, now: DateTime<Utc>) -> Option<u64> {
    value.trim().parse::<u64>().ok().or_else(|| {
        DateTime::parse_from_rfc2822(value)
            .ok()
            .map(|t| (t.with_timezone(&Utc) - now).num_seconds().max(0) as u64)
    })
}
async fn query(
    client: &reqwest::Client,
    league: Competition,
    dates: &str,
    endpoint: crate::net_telemetry::Endpoint,
) -> Result<Vec<Match>, FetchError> {
    REQUESTS.fetch_add(1, Ordering::Relaxed);
    let guard = crate::net_telemetry::begin(endpoint);
    let mut response = match client
        .get(format!(
            "https://site.api.espn.com/apis/site/v2/sports/soccer/{}/scoreboard",
            league.slug()
        ))
        .query(&[("dates", dates), ("limit", "200")])
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            guard.finish(crate::net_telemetry::Outcome::TransportError);
            return Err(FetchError {
                message: format!("ESPN {} scoreboard dates={dates}: {error}", league.name()),
                retry_after: None,
            });
        }
    };
    let status = response.status().as_u16();
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| retry_after(s, Utc::now()));
    guard.finish(if (200..300).contains(&status) {
        crate::net_telemetry::Outcome::Ok2xx
    } else if status == 429 || retry_after.is_some() {
        crate::net_telemetry::Outcome::RateLimited
    } else {
        crate::net_telemetry::Outcome::OtherError
    });
    if response
        .content_length()
        .is_some_and(|length| length > 4_000_000)
    {
        return Err(FetchError {
            message: format!(
                "ESPN {} scoreboard dates={dates}: response exceeds size limit",
                league.name()
            ),
            retry_after,
        });
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| FetchError {
        message: format!(
            "ESPN {} scoreboard dates={dates}: response read failed: {e}",
            league.name()
        ),
        retry_after: None,
    })? {
        if bytes.len() + chunk.len() > 4_000_000 {
            return Err(FetchError {
                message: format!(
                    "ESPN {} scoreboard dates={dates}: response exceeds size limit",
                    league.name()
                ),
                retry_after,
            });
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(bytes).map_err(|e| FetchError {
        message: format!(
            "ESPN {} scoreboard dates={dates}: response was not UTF-8: {e}",
            league.name()
        ),
        retry_after: None,
    })?;
    parse_response(status, retry_after, &body, dates, league)
}
pub fn merge(base: Vec<Match>, updates: Vec<Match>) -> Vec<Match> {
    let mut by_id: std::collections::HashMap<String, Match> =
        base.into_iter().map(|m| (m.id.clone(), m)).collect();
    for m in updates {
        by_id.insert(m.id.clone(), m);
    }
    let mut result: Vec<_> = by_id.into_values().collect();
    result.sort_by(|a, b| a.kickoff.cmp(&b.kickoff).then(a.id.cmp(&b.id)));
    result
}
fn query_months(start: NaiveDate, end: NaiveDate) -> Vec<String> {
    let mut months = Vec::new();
    let Some(mut cursor) = NaiveDate::from_ymd_opt(start.year(), start.month(), 1) else {
        return months;
    };
    let last = NaiveDate::from_ymd_opt(end.year(), end.month(), 1);
    loop {
        months.push(cursor.format("%Y%m").to_string());
        if last.is_none_or(|last| cursor >= last) {
            break;
        }
        let Some(next) = cursor.checked_add_months(Months::new(1)) else {
            break;
        };
        cursor = next;
    }
    months
}
/// UCL is sparse, so it looks further ahead than the Premier League. One extra
/// day on both ends keeps local-time fixtures inside the window when the UTC
/// date has already turned over.
pub fn fixture_window(league: Competition, today: NaiveDate) -> (NaiveDate, NaiveDate) {
    (
        today - Duration::days(2),
        today + Duration::days(league.lookahead_days() + 1),
    )
}
pub async fn fixtures(
    client: &reqwest::Client,
    league: Competition,
    today: NaiveDate,
) -> FetchOutcome {
    let (start, end) = fixture_window(league, today);
    let mut outcome = queries(
        client,
        league,
        &query_months(start, end),
        crate::net_telemetry::Endpoint::ScoreboardPoll,
    )
    .await;
    if let Some(matches) = &mut outcome.matches {
        matches.retain(|m| {
            parse_kickoff(&m.kickoff)
                .is_some_and(|d| d.date_naive() >= start && d.date_naive() <= end)
        });
    }
    outcome
}
pub fn recent_query_dates(today: NaiveDate) -> Vec<String> {
    query_months(today - Duration::days(14), today)
}
pub async fn recent_results(
    client: &reqwest::Client,
    league: Competition,
    today: NaiveDate,
) -> FetchOutcome {
    let dates = recent_query_dates(today);
    let mut outcome = queries(
        client,
        league,
        &dates,
        crate::net_telemetry::Endpoint::RecentResults,
    )
    .await;
    if let Some(matches) = &mut outcome.matches {
        matches.retain(|m| recent_result(m, today));
    }
    outcome
}
/// Wider completed-match lookback used to populate 5-match standings form.
/// Champions League matchdays are spaced 2-3 weeks apart, so it looks further back.
pub async fn standings_history(
    client: &reqwest::Client,
    league: Competition,
    today: NaiveDate,
) -> FetchOutcome {
    let dates = query_months(
        today - Duration::days(league.standings_lookback_days()),
        today,
    );
    let mut outcome = queries(
        client,
        league,
        &dates,
        crate::net_telemetry::Endpoint::StandingsHistory,
    )
    .await;
    if let Some(matches) = &mut outcome.matches {
        matches
            .retain(|m| m.status == "fulltime" && m.home_score.is_some() && m.away_score.is_some());
    }
    outcome
}
pub fn recent_result(m: &Match, today: NaiveDate) -> bool {
    m.status == "fulltime"
        && parse_kickoff(&m.kickoff).is_some_and(|d| {
            // Allow one day of slack so a late local kick-off is not hidden by
            // the UTC date rollover on the 14-day boundary.
            d.date_naive() >= today - Duration::days(15)
                && d.date_naive() <= today + Duration::days(1)
        })
}
/// A long match can still be in progress after the UTC date rolls over. Query
/// the previous day whenever any active game (including a suspended one that
/// resumes) kicked off then; otherwise its score would never be confirmed.
fn score_query_dates(
    today: NaiveDate,
    local: NaiveDate,
    cached: &[Match],
    league: Competition,
) -> Vec<String> {
    let mut dates = vec![today.format("%Y%m%d").to_string()];
    if local != today {
        dates.push(local.format("%Y%m%d").to_string());
    }
    if cached.iter().any(|m| {
        m.league == league
            && matches!(
                m.status.as_str(),
                "live" | "halftime" | "suspended" | "scheduled"
            )
            && parse_kickoff(&m.kickoff)
                .is_some_and(|d| d.date_naive() == today - Duration::days(1))
    }) {
        dates.push((today - Duration::days(1)).format("%Y%m%d").to_string());
    }
    dates.sort();
    dates.dedup();
    dates
}
pub async fn scores(
    client: &reqwest::Client,
    league: Competition,
    today: NaiveDate,
    cached: &[Match],
) -> FetchOutcome {
    let dates = score_query_dates(today, Local::now().date_naive(), cached, league);
    queries(
        client,
        league,
        &dates,
        crate::net_telemetry::Endpoint::ScoreboardPoll,
    )
    .await
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_bad_fixture() {
        assert!(normalize(&serde_json::json!({"id":"1"}), Competition::PremierLeague).is_none());
    }
    #[test]
    fn normalizes_home_away_by_role() {
        let v = serde_json::json!({"id":"1","date":"2026-08-22T14:00:00Z","status":{"type":{"state":"in","name":"STATUS_IN_PROGRESS"},"displayClock":"67'"},"competitions":[{"competitors":[{"homeAway":"away","score":"1","team":{"id":"2","displayName":"Away"}},{"homeAway":"home","score":"2","team":{"id":"1","displayName":"Home"}}]}]});
        let m = normalize(&v, Competition::PremierLeague).unwrap();
        assert_eq!(m.home.name, "Home");
        assert_eq!(m.status, "live");
        assert_eq!(m.home_score, Some(2));
    }
    #[test]
    fn normalizes_final_outcomes_from_espn_details() {
        for (short, detail, expected) in [
            ("FT", "Full Time", "FT"),
            ("FT", "After Extra Time", "AET"),
            ("AET", "Full Time", "AET"),
            ("FT", "Final - Penalties", "PEN"),
            ("FT-Pens", "After Extra Time", "PEN"),
        ] {
            let event = serde_json::json!({"id":"1","date":"2026-08-22T14:00:00Z","status":{"type":{"state":"post","name":"STATUS_FULL_TIME","shortDetail":short,"detail":detail}},"competitions":[{"competitors":[{"homeAway":"home","team":{"id":"1","displayName":"Home"}},{"homeAway":"away","team":{"id":"2","displayName":"Away"}}]}]});
            let result = normalize(&event, Competition::ChampionsLeague).unwrap();
            assert_eq!(result.detail, expected);
        }
    }

    #[test]
    fn final_shootout_keeps_penalties_separate_from_match_goals() {
        let fixture: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/summary-shootout.json"))
                .unwrap();
        let mut event = fixture["header"].clone();
        event["date"] = serde_json::json!("2026-05-30T16:00:00Z");
        let result = normalize(&event, Competition::ChampionsLeague).unwrap();
        let snapshot = serde_json::to_value(result).unwrap();
        assert_eq!(snapshot["homeScore"], 1);
        assert_eq!(snapshot["awayScore"], 1);
        assert_eq!(
            snapshot["shootout"],
            serde_json::json!({"home": 4, "away": 3})
        );
    }
}
#[cfg(test)]
mod response_tests {
    use super::*;
    const SCOREBOARD: &str = r#"{
        "events": [{
            "id": "401900001", "date": "2026-10-31T12:30Z",
            "status": {"displayClock": "67'", "type": {
                "name": "STATUS_IN_PROGRESS", "state": "in"
            }},
            "competitions": [{"competitors": [
                {"homeAway": "away", "score": "1", "team": {
                    "id": "370", "displayName": "Fulham", "abbreviation": "FUL"
                }},
                {"homeAway": "home", "score": "2", "team": {
                    "id": "382", "displayName": "Manchester City", "abbreviation": "MNC",
                    "logo": "https://a.espncdn.com/i/teamlogos/soccer/500/382.png"
                }}
            ]}]
        }]
    }"#;
    const EMPTY_SCOREBOARD: &str = r#"{"events":[]}"#;
    const MALFORMED_SCOREBOARD: &str = r#"{"events":["#;

    #[test]
    fn replay_scoreboard_contract_for_each_league() {
        for league in Competition::ALL {
            let matches = parse_response(200, None, SCOREBOARD, "20261031", league).unwrap();
            assert_eq!(matches.len(), 1);
            let m = &matches[0];
            assert_eq!(m.id, "401900001");
            assert_eq!(m.kickoff, "2026-10-31T12:30:00+00:00");
            assert_eq!(m.league, league);
            assert_eq!(m.competition, league.name());
            assert_eq!(
                (&*m.home.id, &*m.home.name, &*m.home.short),
                ("382", "Manchester City", "MNC")
            );
            assert_eq!(
                (&*m.away.id, &*m.away.name, &*m.away.short),
                ("370", "Fulham", "FUL")
            );
            assert_eq!(
                m.home.logo.as_deref(),
                Some("https://a.espncdn.com/i/teamlogos/soccer/500/382.png")
            );
            assert_eq!((m.home_score, m.away_score), (Some(2), Some(1)));
            assert_eq!((&*m.status, &*m.detail), ("live", "67'"));
            assert!(!m.score_stale);
            assert!(m.score_updated_at.is_none());
        }
    }

    const RED_CARDS: &str = include_str!("../../tests/fixtures/scoreboard-red-cards.json");
    fn dismissals(body: &str, id: &str) -> Option<(u32, u32)> {
        parse_response(200, None, body, "202612", Competition::LaLiga)
            .unwrap()
            .into_iter()
            .find(|m| m.id == id)
            .unwrap()
            .red_cards
            .map(|cards| (cards.home, cards.away))
    }

    #[test]
    fn replay_counts_each_dismissed_player_once() {
        // VAR upgrade: Athletic Club v Real Madrid, Tchouameni 33'.
        assert_eq!(dismissals(RED_CARDS, "401882785"), Some((0, 1)));
        // VAR upgrade plus a second yellow for the same side.
        assert_eq!(dismissals(RED_CARDS, "401879262"), Some((2, 0)));
        // A red on each side, one of them a second yellow.
        assert_eq!(dismissals(RED_CARDS, "401882827"), Some((1, 1)));
        // Bench staff reds carry no player and ESPN's own team total stays 0.
        assert_eq!(dismissals(RED_CARDS, "401874764"), Some((0, 0)));
    }

    #[test]
    fn repeated_and_overturned_red_cards_follow_the_feed() {
        let mut feed: Value = serde_json::from_str(RED_CARDS).unwrap();
        let event = feed["events"]
            .as_array()
            .unwrap()
            .iter()
            .position(|event| event["id"] == "401882785")
            .unwrap();
        let rows = |feed: &mut Value| {
            feed["events"][event]["competitions"][0]["details"]
                .as_array_mut()
                .unwrap()
                .clone()
        };
        let original = rows(&mut feed);
        let red = original
            .iter()
            .find(|row| row["redCard"] == true)
            .unwrap()
            .clone();
        let mut set = |details: Value| {
            feed["events"][event]["competitions"][0]["details"] = details;
            dismissals(&feed.to_string(), "401882785")
        };
        let mut repeated = original.clone();
        repeated.push(red);
        assert_eq!(set(Value::Array(repeated)), Some((0, 1)));
        let overturned = original
            .into_iter()
            .filter(|row| row["redCard"] != true)
            .collect();
        assert_eq!(set(Value::Array(overturned)), Some((0, 0)));
        assert_eq!(set(Value::Null), None);
    }

    fn signatures_of(body: &str, id: &str) -> Option<RedCardSignatures> {
        parse_response(200, None, body, "202612", Competition::LaLiga)
            .unwrap()
            .into_iter()
            .find(|m| m.id == id)
            .unwrap()
            .red_card_signatures
    }

    #[test]
    fn red_card_signatures_are_deterministic_per_side_identities() {
        // Tchouameni (265919) at 1927s, away side of 401882785.
        let expected_away = RedCardSignatures {
            home: Some(vec![]),
            away: Some(vec!["a265919@1927".to_owned()]),
        };
        assert_eq!(
            signatures_of(RED_CARDS, "401882785"),
            Some(expected_away.clone())
        );
        // Repolling the identical payload yields the identical signature.
        assert_eq!(signatures_of(RED_CARDS, "401882785"), Some(expected_away));
        // Two home dismissals sort by token regardless of feed order.
        assert_eq!(
            signatures_of(RED_CARDS, "401879262"),
            Some(RedCardSignatures {
                home: Some(vec!["a225564@5400".to_owned(), "a342029@2700".to_owned(),]),
                away: Some(vec![]),
            })
        );
        // One dismissal per side.
        assert_eq!(
            signatures_of(RED_CARDS, "401882827"),
            Some(RedCardSignatures {
                home: Some(vec!["a280806@5335".to_owned()]),
                away: Some(vec!["a255889@4715".to_owned()]),
            })
        );
        // Bench-staff reds with no athlete at all: counts stay (0,0) and
        // both sides honestly have no identity signature.
        assert_eq!(
            signatures_of(RED_CARDS, "401874764"),
            Some(RedCardSignatures {
                home: None,
                away: None
            })
        );
    }

    #[test]
    fn signature_changes_with_player_clock_and_name_fallback() {
        let feed: Value = serde_json::from_str(RED_CARDS).unwrap();
        let event = feed["events"]
            .as_array()
            .unwrap()
            .iter()
            .position(|event| event["id"] == "401882785")
            .unwrap();
        let red = |feed: &Value| {
            feed["events"][event]["competitions"][0]["details"]
                .as_array()
                .unwrap()
                .iter()
                .find(|row| row["redCard"] == true)
                .unwrap()
                .clone()
        };
        let original = red(&feed);
        let sig = |row: Value| {
            let mut feed = feed.clone();
            let details = feed["events"][event]["competitions"][0]["details"]
                .as_array_mut()
                .unwrap();
            *details
                .iter_mut()
                .find(|row| row["redCard"] == true)
                .unwrap() = row;
            signatures_of(&feed.to_string(), "401882785")
                .unwrap()
                .away
                .unwrap()
        };
        // Same count, different player: signature must change.
        let mut other_player = original.clone();
        other_player["athletesInvolved"][0]["id"] = serde_json::json!("999999");
        assert_eq!(sig(other_player), vec!["a999999@1927"]);
        // Same player, different dismissal clock: signature must change.
        let mut other_clock = original.clone();
        other_clock["clock"]["value"] = serde_json::json!(4800.0);
        assert_eq!(sig(other_clock), vec!["a265919@4800"]);
        // No athlete id: folded display name plus clock is the identity.
        let mut unnamed_id = original.clone();
        unnamed_id["athletesInvolved"][0]
            .as_object_mut()
            .unwrap()
            .remove("id");
        assert_eq!(sig(unnamed_id), vec!["naurélien tchouaméni@1927"]);
    }

    #[test]
    fn omitted_details_yield_no_counts_and_no_signatures() {
        for body in [
            include_str!("../../tests/fixtures/scoreboard-scheduled.json"),
            include_str!("../../tests/fixtures/recent-scoreboard.json"),
        ] {
            let matches =
                parse_response(200, None, body, "202611", Competition::PremierLeague).unwrap();
            for m in &matches {
                assert!(m.red_card_signatures.is_none(), "{}", m.id);
            }
        }
        let mut feed: Value = serde_json::from_str(RED_CARDS).unwrap();
        feed["events"][0]["competitions"][0]["details"] = Value::Null;
        let matches =
            parse_response(200, None, &feed.to_string(), "202612", Competition::LaLiga).unwrap();
        let match0 = matches.iter().find(|m| m.id == "401882785").unwrap();
        assert_eq!(match0.red_cards, None);
        assert_eq!(match0.red_card_signatures, None);
    }

    #[test]
    fn numeric_athlete_id_dismissal_counts_once() {
        let mut feed: Value = serde_json::from_str(RED_CARDS).unwrap();
        let event = feed["events"]
            .as_array()
            .unwrap()
            .iter()
            .position(|event| event["id"] == "401882785")
            .unwrap();
        let details = feed["events"][event]["competitions"][0]["details"]
            .as_array_mut()
            .unwrap();
        let red = details
            .iter_mut()
            .find(|row| row["redCard"] == true)
            .unwrap();
        red["athletesInvolved"][0]["id"] = serde_json::json!(265919);
        let mut repeated = red.clone();
        repeated["athletesInvolved"][0]["id"] = serde_json::json!("265919");
        details.push(repeated);
        assert_eq!(dismissals(&feed.to_string(), "401882785"), Some((0, 1)));
    }

    #[test]
    fn name_only_dismissals_count_once_per_folded_name() {
        let mut feed: Value = serde_json::from_str(RED_CARDS).unwrap();
        let event = feed["events"]
            .as_array()
            .unwrap()
            .iter()
            .position(|event| event["id"] == "401882785")
            .unwrap();
        let red_index;
        {
            let details = feed["events"][event]["competitions"][0]["details"]
                .as_array_mut()
                .unwrap();
            red_index = details
                .iter()
                .position(|row| row["redCard"] == true)
                .unwrap();
            details[red_index]["athletesInvolved"][0]
                .as_object_mut()
                .unwrap()
                .remove("id");
        }
        assert_eq!(dismissals(&feed.to_string(), "401882785"), Some((0, 1)));

        {
            let details = feed["events"][event]["competitions"][0]["details"]
                .as_array_mut()
                .unwrap();
            let mut repeated = details[red_index].clone();
            repeated["athletesInvolved"][0]["displayName"] =
                serde_json::json!("  Aurélien   Tchouaméni ");
            details.push(repeated);
        }
        assert_eq!(dismissals(&feed.to_string(), "401882785"), Some((0, 1)));

        {
            let details = feed["events"][event]["competitions"][0]["details"]
                .as_array_mut()
                .unwrap();
            let mut second_player = details[red_index].clone();
            second_player["athletesInvolved"][0]["displayName"] = serde_json::json!("Other Player");
            second_player["athletesInvolved"][0]["shortName"] = serde_json::json!("Other Player");
            details.push(second_player);
        }
        assert_eq!(dismissals(&feed.to_string(), "401882785"), Some((0, 2)));
    }

    #[test]
    fn unnamed_staff_dismissal_neither_counts_nor_signs_a_named_side() {
        let mut feed: Value = serde_json::from_str(RED_CARDS).unwrap();
        let event = feed["events"]
            .as_array()
            .unwrap()
            .iter()
            .position(|event| event["id"] == "401882785")
            .unwrap();
        let details = feed["events"][event]["competitions"][0]["details"]
            .as_array_mut()
            .unwrap();
        let mut staff = details
            .iter()
            .find(|row| row["redCard"] == true)
            .unwrap()
            .clone();
        staff.as_object_mut().unwrap().remove("athletesInvolved");
        details.push(staff);
        assert_eq!(dismissals(&feed.to_string(), "401882785"), Some((0, 1)));
        assert_eq!(
            signatures_of(&feed.to_string(), "401882785").unwrap().away,
            None
        );
    }

    #[test]
    fn replay_empty_and_malformed_scoreboards_have_distinct_outcomes() {
        for league in Competition::ALL {
            let mut empty = FetchOutcome::default();
            empty.record(parse_response(
                200,
                None,
                EMPTY_SCOREBOARD,
                "20261031",
                league,
            ));
            assert!(empty.matches.unwrap().is_empty());
            assert!(empty.error.is_none());

            let mut malformed = FetchOutcome::default();
            malformed.record(parse_response(
                200,
                None,
                MALFORMED_SCOREBOARD,
                "20261031",
                league,
            ));
            assert!(malformed.matches.is_none());
            let error = malformed.error.unwrap();
            assert!(error.message.contains("invalid JSON"));
            assert!(error.message.contains(league.name()));
            assert!(error.message.contains("20261031"));
            assert!(!error.rate_limited());
            assert_eq!(error.retry_after, None);
        }
    }

    #[test]
    fn replay_rate_limit_precedes_body_parsing_with_or_without_retry_after() {
        for league in Competition::ALL {
            for body in [SCOREBOARD, EMPTY_SCOREBOARD, MALFORMED_SCOREBOARD] {
                for retry in [None, Some(120)] {
                    let mut outcome = FetchOutcome::default();
                    outcome.record(parse_response(429, retry, body, "20261031", league));
                    assert!(outcome.matches.is_none());
                    let error = outcome.error.unwrap();
                    assert!(error.rate_limited());
                    assert_eq!(error.retry_after, retry);
                    assert_eq!(
                        error.message,
                        format!("ESPN {} scoreboard dates=20261031: HTTP 429", league.name())
                    );
                }
            }
        }
    }

    #[test]
    fn replay_partial_league_refresh_preserves_the_successful_competition() {
        let now = parse_kickoff("2026-10-31T13:30:00Z").unwrap();
        for good_league in Competition::ALL {
            for other_body in [EMPTY_SCOREBOARD, MALFORMED_SCOREBOARD] {
                let mut snapshot = crate::model::Snapshot::default();
                for league in Competition::ALL {
                    let body = if league == good_league {
                        SCOREBOARD
                    } else {
                        other_body
                    };
                    let mut fixtures = FetchOutcome::default();
                    fixtures.record(parse_response(200, None, body, "20261031", league));
                    crate::refresh::apply_league(
                        &mut snapshot,
                        league,
                        fixtures,
                        FetchOutcome::default(),
                        now,
                    );
                }
                assert_eq!(snapshot.matches.len(), 1);
                assert_eq!(snapshot.matches[0].id, "401900001");
                assert_eq!(snapshot.matches[0].league, good_league);
                assert!(snapshot.league_status[good_league.slug()]
                    .fixture_error
                    .is_none());
                let other = Competition::ALL
                    .into_iter()
                    .find(|league| *league != good_league)
                    .unwrap();
                assert_eq!(
                    snapshot.league_status[other.slug()].fixture_error.is_some(),
                    other_body == MALFORMED_SCOREBOARD
                );
            }
        }
    }

    fn event() -> Value {
        serde_json::json!({"id":"1","date":"2026-10-31T12:30Z","status":{"type":{"state":"pre","name":"STATUS_SCHEDULED"}},"competitions":[{"competitors":[{"homeAway":"home","team":{"id":"1","displayName":"Home"}},{"homeAway":"away","team":{"id":"2","displayName":"Away"}}]}]})
    }
    #[test]
    fn successful_response_accepts_espn_minute_timestamp() {
        let body = serde_json::json!({"events":[event()]}).to_string();
        let matches =
            parse_response(200, None, &body, "20261031", Competition::PremierLeague).unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].kickoff, "2026-10-31T12:30:00+00:00");
    }
    #[test]
    fn bad_request_reports_status_and_query() {
        let err = parse_response(400, None, "{}", "20261031", Competition::PremierLeague)
            .err()
            .unwrap();
        assert!(err.message.contains("HTTP 400"));
        assert!(err.message.contains("20261031"));
    }
    #[test]
    fn rejects_unexpected_json() {
        assert!(parse_response(200, None, "{}", "202610", Competition::PremierLeague).is_err());
        assert!(
            parse_response(200, None, "no json", "202610", Competition::PremierLeague).is_err()
        );
        assert!(parse_response(
            200,
            None,
            "{\"events\":[{}]}",
            "202610",
            Competition::PremierLeague
        )
        .is_err());
    }
    #[test]
    fn empty_events_are_success() {
        assert!(parse_response(
            200,
            None,
            "{\"events\":[]}",
            "202610",
            Competition::PremierLeague
        )
        .unwrap()
        .is_empty());
    }
    #[test]
    fn deduplicates_and_prefers_latest() {
        let m = normalize(&event(), Competition::PremierLeague).unwrap();
        let mut update = m.clone();
        update.status = "live".into();
        let merged = merge(vec![m], vec![update]);
        assert_eq!(merged.len(), 1);
        assert_eq!(merged[0].status, "live");
    }

    #[test]
    fn scheduled_provider_zeroes_are_missing_scores_not_a_result() {
        // Captured from eng.1 scoreboard?dates=202611 (2026-11-21 Manchester
        // City vs Fulham): ESPN sends score "0" for both sides before kick-off.
        let matches = parse_response(
            200,
            None,
            include_str!("../../tests/fixtures/scoreboard-scheduled.json"),
            "202611",
            Competition::PremierLeague,
        )
        .unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].status, "scheduled");
        assert_eq!(matches[0].home.name, "Manchester City");
        assert_eq!(matches[0].home_score, None);
        assert_eq!(matches[0].away_score, None);
    }

    #[test]
    fn played_states_keep_genuine_zero_zero_scores() {
        for (name, state, expected) in [
            ("STATUS_IN_PROGRESS", "in", Some(0)),
            ("STATUS_HALFTIME", "in", Some(0)),
            ("STATUS_FULL_TIME", "post", Some(0)),
            ("STATUS_SUSPENDED", "in", Some(0)),
            ("STATUS_POSTPONED", "pre", None),
            ("STATUS_CANCELED", "post", None),
            ("STATUS_SCHEDULED", "pre", None),
        ] {
            let mut v = event();
            v["status"]["type"]["name"] = serde_json::json!(name);
            v["status"]["type"]["state"] = serde_json::json!(state);
            v["competitions"][0]["competitors"][0]["score"] = serde_json::json!("0");
            v["competitions"][0]["competitors"][1]["score"] = serde_json::json!("0");
            let m = normalize(&v, Competition::PremierLeague).unwrap();
            assert_eq!(m.home_score, expected, "{name}");
            assert_eq!(m.away_score, expected, "{name}");
        }
    }

    #[test]
    fn extracts_scoreboard_goals_cards_clock_and_period() {
        let mut v = event();
        v["status"] = serde_json::json!({"clock": 4500.6, "period": 2, "displayClock": "67'", "type": {"state": "in", "name": "STATUS_IN_PROGRESS", "shortDetail": "67'"}});
        v["competitions"][0]["competitors"][0]["score"] = serde_json::json!("2");
        v["competitions"][0]["competitors"][1]["score"] = serde_json::json!("1");
        let goal = serde_json::json!({"scoringPlay": true, "type": {"text": "Goal"}, "clock": {"value": 4020.0, "displayValue": "67'"}, "team": {"id": "1"}, "athletesInvolved": [{"id": "10", "displayName": "Scorer"}]});
        v["competitions"][0]["details"] = serde_json::json!([
            {"scoringPlay": true, "ownGoal": true, "type": {"text": "Own Goal"}, "clock": {"value": 600.0, "displayValue": "10'"}, "team": {"id": "2"}, "athletesInvolved": [{"id": "20", "displayName": "Own Goal Player"}]},
            goal.clone(),
            goal,
            {"scoringPlay": true, "penaltyKick": true, "type": {"text": "Penalty - Scored"}, "clock": {"value": 4800.0, "displayValue": "80'"}, "team": {"id": "1"}, "athletesInvolved": [{"id": "11", "shortName": "Penalty TakER"}]},
            {"scoringPlay": true, "shootout": true, "type": {"text": "Penalty - Scored"}, "clock": {"value": 7200.0, "displayValue": "PEN"}, "team": {"id": "2"}, "athletesInvolved": [{"id": "21", "displayName": "Shootout Scorer"}]},
            {"yellowCard": true, "type": {"text": "Yellow Card"}, "clock": {"value": 3000.0, "displayValue": "50'"}, "team": {"id": "1"}, "athletesInvolved": [{"id": "12", "displayName": "Booked Twice"}]},
            {"redCard": true, "type": {"text": "Red Card"}, "clock": {"value": 4500.0, "displayValue": "75'"}, "team": {"id": "1"}, "athletesInvolved": [{"id": "12", "displayName": "Booked Twice"}]},
            {"yellowCard": true, "type": {"text": "Yellow Card"}, "clock": {"value": 1000.0, "displayValue": "17'"}, "team": {"id": "2"}, "athletesInvolved": [{"id": "22", "displayName": "Text Second Yellow"}]},
            {"redCard": true, "type": {"text": "Second Yellow Card"}, "clock": {"value": 2000.0, "displayValue": "34'"}, "team": {"id": "2"}, "athletesInvolved": [{"id": "22", "displayName": "Text Second Yellow"}]},
            {"redCard": true, "type": {"text": "Red Card"}, "clock": {"value": 5000.0, "displayValue": "84'"}, "team": {"id": "2"}, "athletesInvolved": [{"id": "23", "displayName": "Straight Red"}]}
        ]);
        let m = normalize(&v, Competition::PremierLeague).unwrap();
        assert_eq!(m.clock_seconds, Some(4501));
        assert_eq!(m.period, Some(2));
        assert_eq!(m.red_cards, Some(RedCards { home: 1, away: 2 }));
        let events = m.scoreboard_events.unwrap();
        let kinds: Vec<_> = events.iter().map(|event| event.kind.as_str()).collect();
        assert_eq!(
            kinds,
            [
                "own-goal",
                "second-yellow-card",
                "goal",
                "red-card",
                "penalty-scored",
                "red-card",
                "goal"
            ]
        );
        assert_eq!(events[0].player.as_deref(), Some("Own Goal Player"));
        assert!(events[0].own_goal && !events[0].penalty && !events[0].shootout);
        assert_eq!(events[2].player.as_deref(), Some("Scorer"));
        assert_eq!(events[2].id, "goal:1:10:4020");
        assert!(events[4].penalty);
        assert_eq!(events[4].player.as_deref(), Some("Penalty TakER"));
        assert!(events[6].shootout);
        assert!(events
            .windows(2)
            .all(|pair| pair[0].seconds <= pair[1].seconds));
    }

    #[test]
    fn scoreboard_events_are_bounded_and_invalid_clock_period_are_omitted() {
        let mut v = event();
        v["status"]["clock"] = serde_json::json!(-5.0);
        v["status"]["period"] = serde_json::json!(9);
        v["status"]["type"]["state"] = serde_json::json!("in");
        v["status"]["type"]["name"] = serde_json::json!("STATUS_IN_PROGRESS");
        let rows: Vec<_> = (0..40)
            .map(|index| {
                serde_json::json!({"scoringPlay": true, "type": {"text": "Goal"}, "clock": {"value": (index as f64) * 60.0, "displayValue": format!("{index}'")}, "team": {"id": "1"}, "athletesInvolved": [{"id": index.to_string(), "displayName": format!("Player {index}")}]})
            })
            .collect();
        v["competitions"][0]["details"] = serde_json::json!(rows);
        let m = normalize(&v, Competition::PremierLeague).unwrap();
        assert_eq!(m.clock_seconds, None);
        assert_eq!(m.period, None);
        assert_eq!(m.scoreboard_events.unwrap().len(), 32);
    }

    #[test]
    fn absurd_clock_values_do_not_poison_the_match_clock_or_event_times() {
        let mut v = event();
        v["status"]["clock"] = serde_json::json!(4_000_000_000.0);
        v["status"]["type"]["state"] = serde_json::json!("in");
        v["status"]["type"]["name"] = serde_json::json!("STATUS_IN_PROGRESS");
        v["competitions"][0]["details"] = serde_json::json!([
            {"scoringPlay": true, "type": {"text": "Goal"}, "clock": {"value": 4_000_000_000.0, "displayValue": "67'"}, "team": {"id": "1"}, "athletesInvolved": [{"id": "10", "displayName": "Scorer"}]},
            {"scoringPlay": true, "type": {"text": "Goal"}, "clock": {"value": 4_000_000_000.0, "displayValue": "garbage"}, "team": {"id": "1"}, "athletesInvolved": [{"id": "11", "displayName": "Other"}]}
        ]);
        let m = normalize(&v, Competition::PremierLeague).unwrap();
        assert_eq!(m.clock_seconds, None);
        let events = m.scoreboard_events.unwrap();
        assert_eq!(
            events.iter().map(|event| event.seconds).collect::<Vec<_>>(),
            vec![0, 4020]
        );
    }

    #[test]
    fn explicit_phase_takes_precedence_over_a_frozen_display_clock() {
        for (name, state, detail) in [
            ("STATUS_HALFTIME_ET", "in", "ET HT"),
            ("STATUS_SHOOTOUT", "in", "PEN"),
            ("STATUS_DELAYED", "in", "Delayed"),
            ("STATUS_DELAYED", "pre", "Delayed"),
            ("STATUS_OVERTIME", "post", "AET"),
        ] {
            let mut v = event();
            v["status"] = serde_json::json!({
                "type": { "name": name, "state": state }, "displayClock": "90'"
            });
            assert_eq!(
                normalize(&v, Competition::ChampionsLeague).unwrap().detail,
                detail,
                "{name}"
            );
        }
    }

    #[test]
    fn goals_do_not_acquire_a_fictitious_minute_or_lose_provider_identity() {
        let mut v = event();
        v["status"]["type"]["state"] = serde_json::json!("in");
        let first = serde_json::json!({"id": "a", "team": {"id":"1"}, "scoringPlay":true});
        let mut second = first.clone();
        second["id"] = serde_json::json!("b");
        v["competitions"][0]["details"] = serde_json::json!([first, second, first]);
        let rows = normalize(&v, Competition::PremierLeague)
            .unwrap()
            .scoreboard_events
            .unwrap();
        assert_eq!(rows.len(), 2);
        assert!(rows.iter().all(|row| row.minute.is_empty()));
    }

    #[test]
    fn previous_booking_alone_does_not_prove_a_second_yellow() {
        let mut v = event();
        v["status"]["type"]["state"] = serde_json::json!("in");
        v["competitions"][0]["details"] = serde_json::json!([
            {"yellowCard":true, "team":{"id":"1"}, "athletesInvolved":[{"id":"9"}]},
            {"redCard":true, "type":{"text":"Straight red card"}, "team":{"id":"1"}, "athletesInvolved":[{"id":"9"}]}
        ]);
        let rows = normalize(&v, Competition::PremierLeague)
            .unwrap()
            .scoreboard_events
            .unwrap();
        assert_eq!(rows[0].kind, "red-card");
    }

    #[test]
    fn extra_time_shootout_delayed_and_et_halftime_statuses_map_cleanly() {
        for (name, state, expected) in [
            ("STATUS_HALFTIME_ET", "in", "halftime"),
            ("STATUS_OVERTIME", "in", "live"),
            ("STATUS_OVERTIME", "post", "fulltime"),
            ("STATUS_EXTRA_TIME", "in", "live"),
            ("STATUS_SHOOTOUT", "in", "live"),
            ("STATUS_SHOOTOUT", "post", "fulltime"),
            ("STATUS_DELAYED", "in", "scheduled"),
            ("STATUS_SUSPENDED", "in", "suspended"),
            ("STATUS_ABANDONED", "post", "cancelled"),
        ] {
            let mut v = event();
            v["status"]["type"]["name"] = serde_json::json!(name);
            v["status"]["type"]["state"] = serde_json::json!(state);
            let m = normalize(&v, Competition::PremierLeague).unwrap();
            assert_eq!(m.status, expected, "{name} {state}");
        }
    }

    #[test]
    fn abandoned_post_state_is_not_reported_as_full_time() {
        let mut v = event();
        v["status"]["type"]["name"] = serde_json::json!("STATUS_ABANDONED");
        v["status"]["type"]["state"] = serde_json::json!("post");
        v["status"]["type"]["shortDetail"] = serde_json::json!("Abandoned");
        v["competitions"][0]["competitors"][0]["score"] = serde_json::json!("1");
        v["competitions"][0]["competitors"][1]["score"] = serde_json::json!("0");
        let m = normalize(&v, Competition::PremierLeague).unwrap();
        assert_eq!(m.status, "cancelled");
        assert_eq!(m.detail, "Abandoned");
        assert_eq!((m.home_score, m.away_score), (None, None));
        assert!(!recent_result(&m, chrono::Utc::now().date_naive()));
    }

    #[test]
    fn forfeit_keeps_its_awarded_result_whatever_state_espn_reports() {
        for state in ["post", "pre"] {
            let mut v = event();
            v["status"]["type"]["name"] = serde_json::json!("STATUS_FORFEIT");
            v["status"]["type"]["state"] = serde_json::json!(state);
            v["status"]["type"]["shortDetail"] = serde_json::json!("FF");
            v["competitions"][0]["competitors"][0]["score"] = serde_json::json!("3");
            v["competitions"][0]["competitors"][1]["score"] = serde_json::json!("0");
            let m = normalize(&v, Competition::PremierLeague).unwrap();
            assert_eq!(m.status, "fulltime", "{state}");
            assert_eq!(m.detail, FORFEIT_DETAIL);
            assert_eq!((m.home_score, m.away_score), (Some(3), Some(0)));
            let kickoff = parse_kickoff(&m.kickoff).unwrap().date_naive();
            assert!(recent_result(&m, kickoff));
        }
    }

    #[test]
    fn provider_identity_text_is_bounded_and_control_free() {
        let mut v = event();
        v["id"] = serde_json::json!("9".repeat(129));
        assert!(normalize(&v, Competition::PremierLeague).is_none());

        let mut v = event();
        v["competitions"][0]["competitors"][0]["team"]["displayName"] =
            serde_json::json!("Home\nName");
        assert!(normalize(&v, Competition::PremierLeague).is_none());

        let mut v = event();
        let long = "Very long club name ".repeat(20);
        v["competitions"][0]["competitors"][0]["team"]["displayName"] = serde_json::json!(long);
        let m = normalize(&v, Competition::PremierLeague).unwrap();
        assert_eq!(m.home.name.chars().count(), 120);
        assert!(m.home.short.is_empty());
    }

    #[test]
    fn independent_query_results_keep_valid_data_after_malformed_or_rate_limited_response() {
        let body = serde_json::json!({"events":[event()]}).to_string();
        for invalid in ["no JSON", "{}", "{\"events\":[{}]}"] {
            let mut outcome = FetchOutcome::default();
            outcome.record(parse_response(
                200,
                None,
                &body,
                "202610",
                Competition::PremierLeague,
            ));
            outcome.record(parse_response(
                200,
                None,
                invalid,
                "202611",
                Competition::PremierLeague,
            ));
            assert_eq!(outcome.matches.as_ref().unwrap().len(), 1);
            assert!(outcome.error.is_some());
        }
        let mut outcome = FetchOutcome::default();
        outcome.record(parse_response(
            200,
            None,
            "{\"events\":[]}",
            "202610",
            Competition::PremierLeague,
        ));
        outcome.record(parse_response(
            429,
            Some(300),
            "{}",
            "202611",
            Competition::PremierLeague,
        ));
        assert!(outcome.matches.as_ref().unwrap().is_empty());
        assert!(outcome.error.as_ref().unwrap().rate_limited());
        assert_eq!(outcome.error.unwrap().retry_after, Some(300));
    }
}

#[cfg(test)]
mod crest_tests {
    use super::*;
    use crate::demo::mock;
    #[test]
    fn accepts_direct_and_alternate_crests() {
        let standard = "https://a.espncdn.com/i/teamlogos/soccer/500/359.png";
        let dark = "https://a.espncdn.com/i/teamlogos/soccer/500-dark/359.png";
        assert_eq!(
            crest(&serde_json::json!({"logo":standard}), "359").as_deref(),
            Some(standard)
        );
        let alternate = serde_json::json!({"logo":"http://evil.test/image.png","logos":[{}, {"href":false}, {"href":dark}, {"href":standard}]});
        assert_eq!(crest(&alternate, "359").as_deref(), Some(dark));
    }
    #[test]
    fn rejects_unsafe_urls_and_non_image_paths() {
        for url in [
            "http://a.espncdn.com/i/teamlogos/soccer/500/359.png",
            "https://a.espncdn.com.evil.test/i/teamlogos/soccer/500/359.png",
            "https://user@a.espncdn.com/i/teamlogos/soccer/500/359.png",
            "https://user:pass@a.espncdn.com/i/teamlogos/soccer/500/359.png",
            "https://a.espncdn.com:8443/i/teamlogos/soccer/500/359.png",
            "https://a.espncdn.com/i/teamlogos/soccer/500/359.html",
            "https://a.espncdn.com/redirect/359.png",
            "https://a.espncdn.com/i/teamlogos/soccer/500/359.png?redirect=evil",
            "https://a.espncdn.com/i/teamlogos/soccer/500/359.png#fragment",
            "https://a.espncdn.com/i/teamlogos/soccer/500/%2f359.png",
            "data:image/png;base64,abc",
            "not a url",
        ] {
            assert!(safe_crest(url).is_none(), "accepted {url}");
        }
    }
    #[test]
    fn rejects_a_crest_that_belongs_to_another_team() {
        let wrong = "https://a.espncdn.com/i/teamlogos/soccer/500/360.png";
        let expected = "https://a.espncdn.com/i/teamlogos/soccer/500/359.png";
        assert_eq!(
            crest(&serde_json::json!({"logo": wrong}), "359").as_deref(),
            Some(expected)
        );
        assert_eq!(crest(&serde_json::json!({"logo": wrong}), "custom"), None);
        // Alternate dark/alternate files for the same id remain accepted.
        for same in [
            "https://a.espncdn.com/i/teamlogos/soccer/500-dark/359.png",
            "https://a.espncdn.com/i/teamlogos/soccer/500/359-2.png",
        ] {
            assert_eq!(
                crest(&serde_json::json!({"logo": same}), "359").as_deref(),
                Some(same)
            );
        }
        let alternate = serde_json::json!({"logos":[{"href":wrong},{"href":"https://a.espncdn.com/i/teamlogos/soccer/500/359.png"}]});
        assert_eq!(crest(&alternate, "359").as_deref(), Some(expected));
    }

    #[test]
    fn falls_back_only_for_numeric_stable_ids_and_handles_malformed_values() {
        let expected = "https://a.espncdn.com/i/teamlogos/soccer/500/368.png";
        for malformed in [
            serde_json::json!({}),
            serde_json::json!({"logo":{},"logos":"bad"}),
            serde_json::json!({"logos":[null,3,{"href":[]} ]}),
        ] {
            assert_eq!(crest(&malformed, "368").as_deref(), Some(expected));
        }
        for invalid in [
            "",
            "../368",
            "368?x=1",
            "-1",
            "0",
            "club-368",
            "999999999999999999999999999999999999",
        ] {
            assert!(crest(&Value::Null, invalid).is_none());
        }
        assert!(team(&serde_json::json!({"team":{"id":368,"displayName":"Everton"}})).is_none());
        assert!(team(&serde_json::json!({"team":{"id":"368"}})).is_none());
    }
    #[test]
    fn demo_uses_real_catalog_ids() {
        let matches = mock();
        let teams: std::collections::HashMap<_, _> = matches
            .iter()
            .flat_map(|m| [&m.home, &m.away])
            .map(|t| (t.name.as_str(), t.id.as_str()))
            .collect();
        for (name, id) in [
            ("Newcastle United", "361"),
            ("Aston Villa", "362"),
            ("Brighton", "331"),
            ("Everton", "368"),
            ("Wolves", "380"),
        ] {
            assert_eq!(teams.get(name).copied(), Some(id));
        }
    }
}

#[cfg(test)]
mod retry_header_tests {
    use super::*;
    #[test]
    fn numeric_and_http_date() {
        let now = DateTime::parse_from_rfc3339("2026-10-29T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(retry_after("120", now), Some(120));
        assert_eq!(retry_after("Thu, 29 Oct 2026 12:02:00 GMT", now), Some(120));
        assert_eq!(retry_after("Thu, 29 Oct 2026 11:00:00 GMT", now), Some(0));
        assert_eq!(retry_after("bad", now), None);
    }
}

#[cfg(test)]
mod history_query_tests {
    use super::*;
    #[test]
    fn bounded_supported_months() {
        assert_eq!(
            recent_query_dates(NaiveDate::from_ymd_opt(2026, 10, 29).unwrap()),
            vec!["202610"]
        );
        assert_eq!(
            recent_query_dates(NaiveDate::from_ymd_opt(2026, 1, 5).unwrap()),
            vec!["202512", "202601"]
        );
    }
}

#[cfg(test)]
mod score_date_tests {
    use super::*;

    fn active(day: &str, status: &str, league: Competition) -> Match {
        let mut m = crate::demo::mock().remove(0);
        m.league = league;
        m.status = status.into();
        m.kickoff = format!("{day}T23:30:00Z");
        m
    }

    #[test]
    fn active_and_unconfirmed_games_from_yesterday_query_that_day() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 10).unwrap();
        for status in ["live", "halftime", "suspended", "scheduled"] {
            let m = active("2026-11-09", status, Competition::PremierLeague);
            assert_eq!(
                score_query_dates(today, today, &[m], Competition::PremierLeague),
                ["20261109", "20261110"],
                "{status}"
            );
        }
        for status in ["fulltime", "postponed", "cancelled", "unknown"] {
            let m = active("2026-11-09", status, Competition::PremierLeague);
            assert_eq!(
                score_query_dates(today, today, &[m], Competition::PremierLeague),
                ["20261110"],
                "{status}"
            );
        }
        // A game from two days ago is outside the daily score window.
        for status in ["live", "scheduled"] {
            let m = active("2026-11-08", status, Competition::PremierLeague);
            assert_eq!(
                score_query_dates(today, today, &[m], Competition::PremierLeague),
                ["20261110"],
                "{status}"
            );
        }
        // Another competition must not add this competition's date.
        let m = active("2026-11-09", "live", Competition::ChampionsLeague);
        assert_eq!(
            score_query_dates(today, today, &[m], Competition::PremierLeague),
            ["20261110"]
        );
    }

    #[test]
    fn local_today_is_added_once_and_dates_stay_sorted() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 31).unwrap();
        let local = NaiveDate::from_ymd_opt(2027, 1, 1).unwrap();
        let m = active("2026-12-30", "suspended", Competition::PremierLeague);
        assert_eq!(
            score_query_dates(today, local, &[m], Competition::PremierLeague),
            ["20261230", "20261231", "20270101"]
        );
        assert_eq!(
            score_query_dates(today, today, &[], Competition::PremierLeague),
            ["20261231"]
        );
    }
}

#[cfg(test)]
mod captured_history_tests {
    use super::*;
    #[test]
    fn monthly_results_exist_despite_empty_today_and_yesterday() {
        let matches = parse_response(
            200,
            None,
            include_str!("../../tests/fixtures/recent-scoreboard.json"),
            "202610",
            Competition::PremierLeague,
        )
        .unwrap();
        let today = NaiveDate::from_ymd_opt(2026, 10, 29).unwrap();
        assert_eq!(
            matches.iter().filter(|m| recent_result(m, today)).count(),
            3
        );
        assert!(matches
            .iter()
            .all(|m| parse_kickoff(&m.kickoff).unwrap().date_naive() < today - Duration::days(1)));
    }
}

#[cfg(test)]
mod competition_tests {
    use super::*;

    fn event() -> Value {
        serde_json::json!({"id":"401915418","date":"2026-10-13T16:45Z","status":{"type":{"state":"post","name":"STATUS_FULL_TIME"}},"competitions":[{"competitors":[{"homeAway":"home","score":"2","team":{"id":"169","displayName":"Lens","abbreviation":"RCL"}},{"homeAway":"away","score":"1","team":{"id":"225","displayName":"Sporting CP","abbreviation":"SCP"}}]}]})
    }

    #[test]
    fn champions_league_normalization_is_attributed_and_era_agnostic() {
        let m = normalize(&event(), Competition::ChampionsLeague).unwrap();
        assert_eq!(m.league, Competition::ChampionsLeague);
        assert_eq!(m.competition, "Champions League");
        assert_eq!(m.status, "fulltime");
        assert_eq!(m.home.name, "Lens");
        assert_eq!(m.home_score, Some(2));
        let body = serde_json::json!({"events":[event()]}).to_string();
        let parsed =
            parse_response(200, None, &body, "202610", Competition::ChampionsLeague).unwrap();
        assert_eq!(parsed[0].league, Competition::ChampionsLeague);
        let pl = normalize(&event(), Competition::PremierLeague).unwrap();
        assert_eq!(pl.league, Competition::PremierLeague);
        assert_eq!(pl.competition, "Premier League");
    }

    #[test]
    fn upcoming_windows_and_month_queries_cover_the_whole_lookahead() {
        let today = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        assert_eq!(
            fixture_window(Competition::PremierLeague, today),
            (today - Duration::days(2), today + Duration::days(15))
        );
        assert_eq!(
            fixture_window(Competition::ChampionsLeague, today),
            (today - Duration::days(2), today + Duration::days(31))
        );
        // UCL's 30-day window can touch three calendar months.
        assert_eq!(
            query_months(today - Duration::days(1), today + Duration::days(30)),
            ["202601", "202602", "202603"]
        );
        assert_eq!(
            query_months(
                NaiveDate::from_ymd_opt(2026, 10, 28).unwrap(),
                NaiveDate::from_ymd_opt(2026, 11, 20).unwrap()
            ),
            ["202610", "202611"]
        );
    }

    #[test]
    fn champions_league_knockout_leg_and_aggregate_are_preserved() {
        // Captured from uefa.champions scoreboard?dates=202604: Bayern Munich at
        // Real Madrid (1st leg) and Real Madrid at Bayern Munich (2nd leg).
        let first = serde_json::json!({
            "id":"401862886","date":"2026-04-07T19:00Z",
            "status":{"type":{"state":"post","name":"STATUS_FULL_TIME","shortDetail":"FT"}},
            "competitions":[{
                "competitors":[
                    {"homeAway":"home","score":"1","team":{"id":"86","displayName":"Real Madrid","abbreviation":"RMA"}},
                    {"homeAway":"away","score":"2","team":{"id":"132","displayName":"Bayern Munich","abbreviation":"FCB"}}
                ],
                "leg":{"value":1,"displayValue":"1st Leg"},
                "series":{"competitors":[{"id":"86","winner":false},{"id":"132","winner":false}],"completed":false,"title":"Quarterfinals","totalCompetitions":2},
                "notes":[{"headline":"1st Leg","text":"1st Leg","type":"event"}]
            }]
        });
        let m = normalize(&first, Competition::ChampionsLeague).unwrap();
        assert_eq!(m.leg.as_deref(), Some("1st Leg"));
        assert_eq!(m.aggregate, None);

        let second = serde_json::json!({
            "id":"401862891","date":"2026-04-15T19:00Z",
            "status":{"type":{"state":"post","name":"STATUS_FULL_TIME","shortDetail":"FT"}},
            "competitions":[{
                "competitors":[
                    {"homeAway":"home","score":"4","team":{"id":"132","displayName":"Bayern Munich","abbreviation":"FCB"}},
                    {"homeAway":"away","score":"3","team":{"id":"86","displayName":"Real Madrid","abbreviation":"RMA"}}
                ],
                "leg":{"value":2,"displayValue":"2nd Leg"},
                "series":{"competitors":[{"id":"132","winner":true,"aggregateScore":6.0},{"id":"86","winner":false,"aggregateScore":4.0}],"completed":true,"title":"Quarterfinals","totalCompetitions":2},
                "notes":[{"headline":"2nd Leg - Bayern Munich advance 6-4 on aggregate","text":"2nd Leg - Bayern Munich advance 6-4 on aggregate","type":"event"}]
            }]
        });
        let m = normalize(&second, Competition::ChampionsLeague).unwrap();
        assert_eq!(m.status, "fulltime");
        assert_eq!(m.home.name, "Bayern Munich");
        assert_eq!(m.home_score, Some(4));
        assert_eq!(m.away_score, Some(3));
        assert_eq!(m.leg.as_deref(), Some("2nd Leg"));
        assert_eq!(m.aggregate.as_deref(), Some("6-4"));
        // The structured value wins over notes, and neither invents a value.
        let mut malformed = second.clone();
        malformed["competitions"][0]["series"]["competitors"][0]["aggregateScore"] =
            serde_json::json!("6");
        let m = normalize(&malformed, Competition::ChampionsLeague).unwrap();
        assert_eq!(m.leg.as_deref(), Some("2nd Leg"));
        assert_eq!(m.aggregate, None);
    }

    #[test]
    fn ucl_empty_and_malformed_responses_never_invent_fixtures() {
        assert!(parse_response(
            200,
            None,
            "{\"events\":[]}",
            "202611",
            Competition::ChampionsLeague
        )
        .unwrap()
        .is_empty());
        assert!(parse_response(
            200,
            None,
            "{\"events\":[{}]}",
            "202611",
            Competition::ChampionsLeague
        )
        .is_err());
        let limited = parse_response(429, Some(120), "{}", "202611", Competition::ChampionsLeague)
            .err()
            .unwrap();
        assert!(limited.rate_limited());
        assert_eq!(limited.retry_after, Some(120));
    }
}

/// Keep the newest confirmed score when history and fixture caches overlap.
/// Legacy ties favor history rather than an unconfirmed monthly fixture.
pub fn merge_results(history: Vec<Match>, fixtures: Vec<Match>) -> Vec<Match> {
    let mut combined = history;
    for m in fixtures {
        match combined.iter().position(|old| old.id == m.id) {
            Some(index) if m.score_priority() > combined[index].score_priority() => {
                combined[index] = m
            }
            Some(_) => (),
            None => combined.push(m),
        }
    }
    merge(combined, Vec::new())
}
/// Both schedule and daily-score failures pause subsequent requests to this host.
pub fn host_cooldown(outcomes: &[&FetchOutcome]) -> Option<u64> {
    outcomes
        .iter()
        .filter_map(|o| o.error.as_ref())
        .filter(|e| e.rate_limited())
        .map(|e| e.retry_after.unwrap_or(60).clamp(60, 3600))
        .max()
}

#[cfg(test)]
mod freshness_tests {
    use super::*;
    #[test]
    fn incomplete_result_in_an_older_installation_cannot_hide_a_final_score() {
        let mut fixture = crate::demo::mock().remove(4);
        fixture.home_score = Some(2);
        fixture.away_score = Some(0);
        let mut partial = fixture.clone();
        partial.away_score = None;
        partial.score_updated_at = Some("2026-10-29T12:00:00Z".into());
        assert_eq!(
            merge_results(vec![partial], vec![fixture])[0].away_score,
            Some(0)
        );
    }

    #[test]
    fn result_merge_prefers_individually_newer_confirmation_and_history_on_legacy_ties() {
        let mut fixture = crate::demo::mock().remove(4);
        let mut history = fixture.clone();
        fixture.home_score = Some(1);
        history.home_score = Some(2);
        assert_eq!(
            merge_results(vec![history.clone()], vec![fixture.clone()])[0].home_score,
            Some(2)
        );
        fixture.score_updated_at = Some("2026-11-08T12:00:00Z".into());
        history.score_updated_at = Some("2026-11-08T13:00:00Z".into());
        assert_eq!(
            merge_results(vec![history.clone()], vec![fixture.clone()])[0].home_score,
            Some(2)
        );
        fixture.score_updated_at = Some("2026-11-08T14:00:00Z".into());
        assert_eq!(
            merge_results(vec![history], vec![fixture])[0].home_score,
            Some(1)
        );
    }
    #[test]
    fn daily_and_fixture_rate_limits_share_a_bounded_host_cooldown() {
        let ok = FetchOutcome::default();
        let error = |message: &str, retry_after| {
            FetchOutcome::failed(FetchError {
                message: message.into(),
                retry_after,
            })
        };
        let scores = error("HTTP 429", None);
        assert_eq!(host_cooldown(&[&ok, &scores]), Some(60));
        assert_eq!(host_cooldown(&[&scores, &ok]), Some(60));
        assert_eq!(
            host_cooldown(&[&ok, &error("HTTP 503", Some(120))]),
            Some(120)
        );
        assert_eq!(
            host_cooldown(&[&ok, &error("HTTP 429", Some(u64::MAX))]),
            Some(3600)
        );
        assert_eq!(host_cooldown(&[&ok, &error("HTTP 500", None)]), None);
    }
}
