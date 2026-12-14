use crate::{
    model::{Competition, Match, Team},
    provider,
};
use chrono::Utc;
use serde::Serialize;
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

const CACHE_TTL: Duration = Duration::from_secs(900);
const LIVE_CACHE_TTL: Duration = Duration::from_secs(60);
const FORCE_FLOOR: Duration = Duration::from_secs(30);
const FAILURE_BACKOFF: Duration = Duration::from_secs(90);
const MAX_BYTES: usize = 4_000_000;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FormMatch {
    pub result: String,
    pub opponent: String,
    pub home: bool,
    pub goals_for: u32,
    pub goals_against: u32,
    pub date: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StandingsRow {
    pub team: Team,
    pub rank: u32,
    pub played: Option<u32>,
    pub wins: Option<u32>,
    pub draws: Option<u32>,
    pub losses: Option<u32>,
    pub goals_for: Option<u32>,
    pub goals_against: Option<u32>,
    pub goal_difference: Option<i32>,
    pub points: Option<i32>,
    pub note: Option<String>,
    pub zone: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub form: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub form_matches: Vec<FormMatch>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LeagueTable {
    pub league: Competition,
    pub name: String,
    pub season: Option<String>,
    pub updated_at: String,
    pub stale: bool,
    pub error: Option<String>,
    pub rows: Vec<StandingsRow>,
}

struct CachedTable {
    table: LeagueTable,
    fetched_at: Instant,
    retry_at: Option<Instant>,
    error: Option<String>,
}

impl CachedTable {
    fn served(&self, stale: bool) -> LeagueTable {
        let mut table = self.table.clone();
        if stale {
            table.stale = true;
            table.error = self.error.clone();
        }
        table
    }
    fn waiting(&self, now: Instant) -> bool {
        self.retry_at.is_some_and(|retry| now < retry)
    }
}

#[derive(Default)]
pub struct Cache {
    entries: Mutex<HashMap<&'static str, CachedTable>>,
    fetch_lock: tokio::sync::Mutex<()>,
}

fn bounded(value: Option<&str>, limit: usize) -> Option<String> {
    let text = value?.trim();
    (!text.is_empty() && !text.chars().any(char::is_control))
        .then(|| text.chars().take(limit).collect())
}

fn safe_logo(value: Option<&str>, team_id: &str) -> Option<String> {
    let raw = value?.trim();
    let url = reqwest::Url::parse(raw).ok()?;
    if url.scheme() != "https" || url.host_str() != Some("a.espncdn.com") {
        return None;
    }
    let path = url.path();
    if !path.starts_with("/i/teamlogos/soccer/") {
        return None;
    }
    let file = path.rsplit('/').next().unwrap_or("");
    let stem = file.split('.').next().unwrap_or("");
    if stem == team_id || stem.starts_with(&format!("{team_id}-")) {
        Some(url.to_string())
    } else {
        None
    }
}

fn clean_note(raw: Option<&str>) -> Option<String> {
    let note = bounded(raw, 120)?;
    if let Some((head, tail)) = note.rsplit_once('(') {
        if let Some(inner) = tail.trim_end().strip_suffix(')') {
            if inner.trim_end().ends_with(':') {
                let trimmed = head.trim_end();
                return (!trimmed.is_empty()).then(|| trimmed.to_owned());
            }
        }
    }
    Some(note)
}

fn classify_zone(note: Option<&str>) -> Option<String> {
    let lower = note?.to_ascii_lowercase();
    if lower.trim() == "eliminated" {
        Some("eliminated".into())
    } else if (lower.contains("relegation") || lower.contains("relegated"))
        && (lower.contains("playoff") || lower.contains("play-off"))
    {
        Some("relegationPlayoff".into())
    } else if lower.contains("relegation") || lower.contains("relegated") {
        Some("relegation".into())
    } else if lower.contains("champions league") || lower.contains("round of 16") {
        Some("ucl".into())
    } else if lower.contains("europa league") {
        Some("uel".into())
    } else if lower.contains("conference league") {
        Some("uecl".into())
    } else if lower.contains("playoff") || lower.contains("play-off") || lower.contains("knockout")
    {
        Some("playoff".into())
    } else {
        None
    }
}

fn stat_i32(stats: &[Value], name: &str) -> Option<i32> {
    stats
        .iter()
        .find(|item| item["name"].as_str() == Some(name))
        .and_then(|item| {
            item["value"]
                .as_f64()
                .or_else(|| item["value"].as_str()?.trim().parse::<f64>().ok())
                .or_else(|| item["displayValue"].as_str()?.trim().parse::<f64>().ok())
        })
        .filter(|v| v.fract() == 0.0 && (-500.0..=500.0).contains(v))
        .map(|v| v as i32)
}

fn stat_u32(stats: &[Value], name: &str) -> Option<u32> {
    stat_i32(stats, name)?.try_into().ok()
}

fn parse_form_stat(stats: &[Value]) -> Vec<String> {
    let raw = stats
        .iter()
        .find(|item| item["name"].as_str() == Some("form"))
        .and_then(|item| {
            item["displayValue"]
                .as_str()
                .or_else(|| item["value"].as_str())
        });
    let Some(text) = raw else {
        return Vec::new();
    };
    let mut parsed: Vec<String> = text
        .chars()
        .filter_map(|c| match c.to_ascii_uppercase() {
            'W' => Some("W".to_string()),
            'D' => Some("D".to_string()),
            'L' => Some("L".to_string()),
            _ => None,
        })
        .take(5)
        .collect();
    parsed.reverse();
    parsed
}

pub fn apply_form_from_matches(rows: &mut [StandingsRow], matches: &[Match]) {
    let mut completed: Vec<&Match> = matches
        .iter()
        .filter(|m| m.status == "fulltime" && m.home_score.is_some() && m.away_score.is_some())
        .collect();
    completed.sort_by(|a, b| b.kickoff.cmp(&a.kickoff).then_with(|| b.id.cmp(&a.id)));
    for row in rows.iter_mut() {
        let desired = row.played.unwrap_or_default().min(5) as usize;
        if desired == 0 {
            continue;
        }
        let mut computed_matches: Vec<FormMatch> = completed
            .iter()
            .filter(|m| m.home.id == row.team.id || m.away.id == row.team.id)
            .take(desired)
            .map(|m| {
                let home = m.home.id == row.team.id;
                let (scored, conceded, opponent) = if home {
                    (
                        m.home_score.unwrap_or(0),
                        m.away_score.unwrap_or(0),
                        m.away.name.clone(),
                    )
                } else {
                    (
                        m.away_score.unwrap_or(0),
                        m.home_score.unwrap_or(0),
                        m.home.name.clone(),
                    )
                };
                let result = if scored > conceded {
                    "W".to_string()
                } else if scored < conceded {
                    "L".to_string()
                } else {
                    "D".to_string()
                };
                FormMatch {
                    result,
                    opponent,
                    home,
                    goals_for: scored,
                    goals_against: conceded,
                    date: m.kickoff.clone(),
                }
            })
            .collect();
        computed_matches.reverse();
        if row.form.len() < desired && computed_matches.len() > row.form.len() {
            row.form = computed_matches.iter().map(|m| m.result.clone()).collect();
        }
        if !computed_matches.is_empty()
            && computed_matches.len() == row.form.len()
            && computed_matches
                .iter()
                .zip(row.form.iter())
                .all(|(m, r)| &m.result == r)
        {
            row.form_matches = computed_matches;
        }
    }
}

fn parse_entry(entry: &Value, fallback_rank: u32) -> Option<StandingsRow> {
    let team_obj = &entry["team"];
    let id = bounded(team_obj["id"].as_str(), 64)
        .or_else(|| team_obj["id"].as_u64().map(|n| n.to_string()))?;
    let name = provider::club_name(
        &id,
        bounded(
            team_obj["displayName"]
                .as_str()
                .or_else(|| team_obj["name"].as_str()),
            120,
        )?,
    );
    let short = bounded(team_obj["abbreviation"].as_str(), 12)
        .unwrap_or_else(|| name.chars().take(3).collect::<String>().to_uppercase());
    let logo = team_obj["logos"]
        .as_array()
        .and_then(|logos| logos.first())
        .and_then(|logo| safe_logo(logo["href"].as_str(), &id));
    let stats = entry["stats"].as_array().map(Vec::as_slice).unwrap_or(&[]);
    let rank = stat_u32(stats, "rank")
        .filter(|&r| r >= 1)
        .unwrap_or(fallback_rank);
    let played = stat_u32(stats, "gamesPlayed");
    let wins = stat_u32(stats, "wins");
    let draws = stat_u32(stats, "ties");
    let losses = stat_u32(stats, "losses");
    let goals_for = stat_u32(stats, "pointsFor");
    let goals_against = stat_u32(stats, "pointsAgainst");
    let goal_difference = stat_i32(stats, "pointDifferential")
        .or_else(|| Some(goals_for? as i32 - goals_against? as i32));
    let points = stat_i32(stats, "points");
    let note = clean_note(entry["note"]["description"].as_str());
    let zone = classify_zone(note.as_deref());
    let mut form = parse_form_stat(stats);
    if let Some(played) = played {
        form.drain(..form.len().saturating_sub(played as usize));
    }
    Some(StandingsRow {
        team: Team {
            id,
            name,
            short,
            logo,
        },
        rank,
        played,
        wins,
        draws,
        losses,
        goals_for,
        goals_against,
        goal_difference,
        points,
        note,
        zone,
        form,
        form_matches: Vec::new(),
    })
}

pub fn parse_standings(
    league: Competition,
    body: &str,
    updated_at: String,
) -> Result<LeagueTable, String> {
    let value: Value =
        serde_json::from_str(body).map_err(|e| format!("Invalid standings JSON: {e}"))?;
    let season = bounded(
        value["season"]["displayName"]
            .as_str()
            .or_else(|| value["seasonDisplayName"].as_str())
            .or_else(|| value["name"].as_str()),
        80,
    );
    let mut rows = Vec::new();
    let mut seen = std::collections::HashSet::new();
    if let Some(entries) = value["standings"]["entries"].as_array() {
        for (idx, entry) in entries.iter().take(100).enumerate() {
            if let Some(row) = parse_entry(entry, (idx + 1) as u32) {
                if seen.insert(row.team.id.clone()) {
                    rows.push(row);
                }
            }
        }
    }
    if rows.is_empty() {
        if let Some(children) = value["children"].as_array() {
            for child in children.iter().take(16) {
                if let Some(entries) = child["standings"]["entries"].as_array() {
                    for (idx, entry) in entries.iter().take(100).enumerate() {
                        if let Some(row) = parse_entry(entry, (idx + 1) as u32) {
                            if seen.insert(row.team.id.clone()) {
                                rows.push(row);
                            }
                        }
                    }
                }
            }
        }
    }
    if rows.is_empty() {
        return Err(format!("No standings rows returned for {}", league.name()));
    }
    rows.sort_by_key(|row| row.rank);
    Ok(LeagueTable {
        league,
        name: league.name().to_string(),
        season,
        updated_at,
        stale: false,
        error: None,
        rows,
    })
}

async fn fetch(league: Competition) -> Result<LeagueTable, String> {
    let client = provider::client().map_err(|e| e.message)?;
    let guard = crate::net_telemetry::begin(crate::net_telemetry::Endpoint::Standings);
    let mut response = match client
        .get(format!(
            "https://site.api.espn.com/apis/v2/sports/soccer/{}/standings",
            league.slug()
        ))
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            guard.finish(crate::net_telemetry::Outcome::TransportError);
            return Err(format!(
                "Could not fetch {} standings: {error}",
                league.name()
            ));
        }
    };
    let status = response.status();
    guard.finish(if status.is_success() {
        crate::net_telemetry::Outcome::Ok2xx
    } else if status.as_u16() == 429 {
        crate::net_telemetry::Outcome::RateLimited
    } else {
        crate::net_telemetry::Outcome::OtherError
    });
    if !status.is_success() {
        return Err(format!(
            "{} standings request failed (HTTP {})",
            league.name(),
            status.as_u16()
        ));
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_BYTES as u64)
    {
        return Err(format!(
            "{} standings response exceeds size limit",
            league.name()
        ));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|e| format!("Could not read {} standings: {e}", league.name()))?
    {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return Err(format!(
                "{} standings response exceeds size limit",
                league.name()
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    let body = String::from_utf8(bytes)
        .map_err(|e| format!("{} standings response was not UTF-8: {e}", league.name()))?;
    let mut table = parse_standings(league, &body, Utc::now().to_rfc3339())?;
    let needs_form = table.rows.iter().any(|row| {
        row.played
            .is_some_and(|n| row.form.len() < n.min(5) as usize)
    });
    if needs_form {
        let history = provider::standings_history(&client, league, Utc::now().date_naive()).await;
        if let Some(matches) = history.matches {
            apply_form_from_matches(&mut table.rows, &matches);
        }
    }
    Ok(table)
}

impl Cache {
    pub async fn get(
        &self,
        league: Competition,
        force: bool,
        live: bool,
    ) -> Result<LeagueTable, String> {
        let key = league.slug();
        let ttl = if live { LIVE_CACHE_TTL } else { CACHE_TTL };
        let now = Instant::now();
        {
            let entries = self
                .entries
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(cached) = entries.get(key) {
                let age = now.saturating_duration_since(cached.fetched_at);
                if cached.waiting(now) {
                    crate::net_telemetry::standings_stale_wait();
                    return Ok(cached.served(true));
                }
                if (!force && age < ttl) || (force && age < FORCE_FLOOR) {
                    crate::net_telemetry::standings_cache_hit();
                    return Ok(cached.served(false));
                }
            }
        }
        let _guard = self.fetch_lock.lock().await;
        {
            let entries = self
                .entries
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if let Some(cached) = entries.get(key) {
                let now = Instant::now();
                let age = now.saturating_duration_since(cached.fetched_at);
                if cached.waiting(now) {
                    crate::net_telemetry::standings_stale_wait();
                    return Ok(cached.served(true));
                }
                if (!force && age < ttl) || (force && age < FORCE_FLOOR) {
                    crate::net_telemetry::standings_cache_hit();
                    return Ok(cached.served(false));
                }
            }
        }
        match fetch(league).await {
            Ok(table) => {
                let mut entries = self
                    .entries
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                entries.insert(
                    key,
                    CachedTable {
                        table: table.clone(),
                        fetched_at: Instant::now(),
                        retry_at: None,
                        error: None,
                    },
                );
                Ok(table)
            }
            Err(error) => {
                let mut entries = self
                    .entries
                    .lock()
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                match entries.get_mut(key) {
                    Some(cached) => {
                        cached.retry_at = Some(Instant::now() + FAILURE_BACKOFF);
                        cached.error = Some(error);
                        Ok(cached.served(true))
                    }
                    None => Err(error),
                }
            }
        }
    }
}

#[tauri::command]
pub async fn get_standings(
    league: Competition,
    force: Option<bool>,
    cache: tauri::State<'_, Cache>,
    state: tauri::State<'_, crate::State>,
) -> Result<LeagueTable, String> {
    let live = {
        let snapshot = crate::snapshot_lock(&state);
        snapshot
            .matches
            .iter()
            .any(|m| m.league == league && matches!(m.status.as_str(), "live" | "halftime"))
    };
    cache.get(league, force.unwrap_or(false), live).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_standings_preserve_unknowns_deductions_and_provider_order() {
        let body = r#"{"standings":{"entries":[
            {"team":{"id":"1","name":"First"},"stats":[
                {"name":"rank","value":1},{"name":"points","value":-2},
                {"name":"wins","value":0},{"name":"ties","value":0.5},
                {"name":"pointsFor","value":3},{"name":"pointsAgainst","value":-1}]},
            {"team":{"id":"2","name":"Second"},"stats":[
                {"name":"rank","value":1},{"name":"pointsFor","value":2},
                {"name":"pointsAgainst","value":4}]}
        ]}}"#;
        for league in Competition::ALL {
            let table = parse_standings(league, body, Utc::now().to_rfc3339()).unwrap();
            let rows = serde_json::to_value(table.rows).unwrap();
            assert_eq!(rows[0]["team"]["id"], "1");
            assert_eq!(rows[0]["points"], -2);
            assert_eq!(rows[0]["wins"], 0);
            for key in [
                "played",
                "draws",
                "losses",
                "goalsAgainst",
                "goalDifference",
            ] {
                assert!(rows[0][key].is_null(), "{key}: {}", rows[0][key]);
            }
            assert!(rows[1]["points"].is_null());
            assert_eq!(rows[1]["goalDifference"], -2);
        }
    }

    #[test]
    fn parses_grouped_premier_league_standings_and_zones() {
        let body = r#"{
            "name": "English Premier League",
            "season": {"displayName": "2026-27 English Premier League"},
            "children": [{
                "standings": {
                    "entries": [
                        {
                            "team": {"id": "359", "displayName": "Arsenal", "abbreviation": "ARS"},
                            "note": {"description": "Qualification - Champions League (Group Stage: )"},
                            "stats": [
                                {"name": "rank", "value": 1},
                                {"name": "gamesPlayed", "value": 12},
                                {"name": "wins", "value": 9},
                                {"name": "ties", "value": 2},
                                {"name": "losses", "value": 1},
                                {"name": "pointsFor", "value": 28},
                                {"name": "pointsAgainst", "value": 9},
                                {"name": "pointDifferential", "value": 19},
                                {"name": "points", "value": 29}
                            ]
                        },
                        {
                            "team": {"id": "379", "displayName": "Burnley", "abbreviation": "BUR"},
                            "note": {"description": "Relegation - Championship"},
                            "stats": [
                                {"name": "rank", "value": 18},
                                {"name": "gamesPlayed", "value": 12},
                                {"name": "wins", "value": 2},
                                {"name": "ties", "value": 2},
                                {"name": "losses", "value": 8},
                                {"name": "pointsFor", "value": 9},
                                {"name": "pointsAgainst", "value": 24},
                                {"name": "pointDifferential", "value": -15},
                                {"name": "points", "value": 8}
                            ]
                        }
                    ]
                }
            }]
        }"#;
        let table = parse_standings(
            Competition::PremierLeague,
            body,
            "2026-11-30T12:00:00Z".into(),
        )
        .unwrap();
        assert_eq!(
            table.season.as_deref(),
            Some("2026-27 English Premier League")
        );
        assert_eq!(table.rows.len(), 2);
        assert_eq!(table.rows[0].team.name, "Arsenal");
        assert_eq!(table.rows[0].rank, 1);
        assert_eq!(table.rows[0].points, Some(29));
        assert_eq!(table.rows[0].goal_difference, Some(19));
        assert_eq!(table.rows[0].zone.as_deref(), Some("ucl"));
        assert_eq!(
            table.rows[0].note.as_deref(),
            Some("Qualification - Champions League")
        );
        assert_eq!(table.rows[1].zone.as_deref(), Some("relegation"));
    }

    #[test]
    fn rejects_empty_standings_payload() {
        let err = parse_standings(
            Competition::ChampionsLeague,
            r#"{"children":[]}"#,
            "2026-11-30T12:00:00Z".into(),
        )
        .unwrap_err();
        assert!(err.contains("Champions League"));
    }

    #[test]
    fn zone_notes_keep_the_competition_ahead_of_the_round() {
        for (note, zone) in [
            ("Qualification - Champions League (Group Stage: )", "ucl"),
            ("Qualification - Round of 16", "ucl"),
            ("Qualification - Europa League (League Phase)", "uel"),
            ("UEFA Conference League (Playoff Round)", "uecl"),
            ("Europa League (Knockout Round Playoffs)", "uel"),
            ("Knockout Round Playoffs", "playoff"),
            ("Relegation Playoffs", "relegationPlayoff"),
            ("Relegation - Championship", "relegation"),
            ("Relegated", "relegation"),
            ("Relegation playoff", "relegationPlayoff"),
            ("Champions League qualifying", "ucl"),
            ("Conference League qualifying", "uecl"),
            ("Knockout phase playoffs - seeded", "playoff"),
            ("Qualifies for round of 16", "ucl"),
            ("Eliminated", "eliminated"),
        ] {
            assert_eq!(classify_zone(Some(note)).as_deref(), Some(zone), "{note}");
        }
        assert_eq!(classify_zone(None), None);
        assert_eq!(classify_zone(Some("   ")), None);
    }

    #[test]
    fn a_failed_fetch_serves_the_saved_table_until_the_backoff_ends() {
        let entry = CachedTable {
            table: LeagueTable {
                league: Competition::PremierLeague,
                name: "Premier League".into(),
                season: None,
                updated_at: "2026-11-08T12:00:00Z".into(),
                stale: false,
                error: None,
                rows: Vec::new(),
            },
            fetched_at: Instant::now(),
            retry_at: Some(Instant::now() + FAILURE_BACKOFF),
            error: Some("offline".into()),
        };
        assert!(entry.waiting(Instant::now()));
        assert!(!entry.waiting(Instant::now() + FAILURE_BACKOFF * 2));
        assert!(!entry.served(false).stale);
        let served = entry.served(true);
        assert!(served.stale);
        assert_eq!(served.error.as_deref(), Some("offline"));
    }

    #[test]
    fn parse_form_stat_normalizes_espn_newest_first_to_oldest_first() {
        let stats = vec![serde_json::json!({
            "name": "form",
            "displayValue": "LWWDDW"
        })];
        assert_eq!(parse_form_stat(&stats), vec!["D", "D", "W", "W", "L"]);
    }

    #[test]
    fn provider_form_does_not_include_previous_season_matches() {
        for (played, expected) in [(0, vec![]), (2, vec!["W", "L"])] {
            let entry = serde_json::json!({
                "team": {"id":"10","name":"Team Ten"},
                "stats":[{"name":"gamesPlayed","value":played},{"name":"form","displayValue":"LWDDD"}]
            });
            assert_eq!(parse_entry(&entry, 1).unwrap().form, expected);
        }
    }

    #[test]
    fn computed_form_never_exceeds_games_played() {
        let template = crate::demo::mock().remove(0);
        let mut matches = Vec::new();
        for (day, home, away) in [(20, 2, 0), (21, 0, 1), (22, 1, 1), (23, 3, 0), (24, 0, 2)] {
            let mut m = template.clone();
            m.status = "fulltime".into();
            m.home.id = "10".into();
            m.home.name = "Team Ten".into();
            m.away.id = "20".into();
            m.away.name = "Opponents".into();
            m.home_score = Some(home);
            m.away_score = Some(away);
            m.kickoff = format!("2026-10-{day}T15:00:00+00:00");
            matches.push(m);
        }
        let mut rows = vec![StandingsRow {
            team: Team {
                id: "10".into(),
                name: "Team Ten".into(),
                short: "TEN".into(),
                logo: None,
            },
            rank: 1,
            played: Some(3),
            wins: None,
            draws: None,
            losses: None,
            goals_for: None,
            goals_against: None,
            goal_difference: None,
            points: None,
            note: None,
            zone: None,
            form: Vec::new(),
            form_matches: Vec::new(),
        }];
        apply_form_from_matches(&mut rows, &matches);
        // The three most recent results, oldest first: D (22nd), W (23rd), L (24th).
        assert_eq!(rows[0].form, vec!["D", "W", "L"]);
        assert_eq!(rows[0].form_matches.len(), 3);
        assert_eq!(rows[0].form_matches[0].goals_for, 1);
        assert_eq!(rows[0].form_matches[0].goals_against, 1);
        assert!(rows[0].form_matches[0].date.starts_with("2026-10-22"));
    }
}
