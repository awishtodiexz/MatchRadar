use crate::model::Competition;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, ops::RangeInclusive, time::Duration};

const REFRESH_SECONDS: i64 = 60;
const HALFTIME_REFRESH_SECONDS: i64 = 300;
const MAX_PAGES: u32 = 4;
const MAX_PAGE_BYTES: usize = 4_000_000;
const MAX_ROWS: usize = 800;
const FINAL_THIRD_X: f64 = 66.7;
const BOX_X: f64 = 83.0;
const BOX_Y: RangeInclusive<f64> = 21.0..=79.0;
const MOVES: [&str; 5] = ["pass", "cross", "ball-touch", "take-on", "throw-in"];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Territory {
    fetched_at: String,
    minutes: Vec<TerritoryMinute>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TerritoryMinute {
    team_id: String,
    period: u64,
    minute: u64,
    final_third: u32,
    in_box: u32,
}

impl Territory {
    pub(super) fn minutes(&self) -> &[TerritoryMinute] {
        &self.minutes
    }

    pub(super) fn is_valid(&self) -> bool {
        DateTime::parse_from_rfc3339(&self.fetched_at).is_ok()
            && self.minutes.len() <= MAX_ROWS
            && self.minutes.iter().all(|row| {
                row.team_id.len() <= 128
                    && row.team_id.bytes().all(|b| b.is_ascii_digit())
                    && (1..=4).contains(&row.period)
                    && row.minute <= 200
                    && row.in_box <= row.final_third
            })
    }

    pub(super) fn is_recent(&self, now: DateTime<Utc>, is_halftime: bool) -> bool {
        let ttl = if is_halftime {
            HALFTIME_REFRESH_SECONDS
        } else {
            REFRESH_SECONDS
        };
        DateTime::parse_from_rfc3339(&self.fetched_at)
            .is_ok_and(|at| (0..ttl).contains(&(now.timestamp() - at.timestamp())))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Page {
    #[serde(default)]
    page_count: u32,
    #[serde(default)]
    items: Vec<Play>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Play {
    r#type: Option<Kind>,
    period: Option<Period>,
    clock: Option<Clock>,
    added_clock: Option<Clock>,
    team: Option<Reference>,
    field_position_x: Option<f64>,
    field_position_y: Option<f64>,
    field_position2_x: Option<f64>,
    field_position2_y: Option<f64>,
}

#[derive(Deserialize)]
struct Kind {
    r#type: Option<String>,
}

#[derive(Deserialize)]
struct Period {
    number: Option<u64>,
}

#[derive(Deserialize)]
struct Clock {
    value: Option<f64>,
}

#[derive(Deserialize)]
struct Reference {
    #[serde(rename = "$ref")]
    url: Option<String>,
}

fn tally(plays: &[Play], teams: &[String]) -> Vec<TerritoryMinute> {
    let mut rows = BTreeMap::<(u64, u64, &str), (u32, u32)>::new();
    let seconds = |clock: &Option<Clock>| clock.as_ref().and_then(|c| c.value).unwrap_or(0.0);
    for play in plays {
        let kind = play.r#type.as_ref().and_then(|k| k.r#type.as_deref());
        if !kind.is_some_and(|kind| MOVES.contains(&kind)) {
            continue;
        }
        let Some(team) = play
            .team
            .as_ref()
            .and_then(|team| team.url.as_deref())
            .and_then(|url| url.split("/teams/").nth(1))
            .and_then(|tail| tail.split(['?', '/']).next())
            .and_then(|id| teams.iter().find(|team| *team == id))
        else {
            continue;
        };
        let Some(period) = play
            .period
            .as_ref()
            .and_then(|p| p.number)
            .filter(|period| (1..=4).contains(period))
        else {
            continue;
        };
        let start = (play.field_position_x, play.field_position_y);
        let end = (play.field_position2_x, play.field_position2_y);
        let (x, y) = if end.0 > start.0 { end } else { start };
        let Some(x) = x.filter(|x| x.is_finite() && *x >= FINAL_THIRD_X) else {
            continue;
        };
        let invalid_clock = [&play.clock, &play.added_clock].iter().any(|clock| {
            clock
                .as_ref()
                .and_then(|clock| clock.value)
                .is_some_and(|value| !value.is_finite() || value < 0.0)
        });
        if invalid_clock || play.clock.as_ref().and_then(|clock| clock.value).is_none() {
            continue;
        }
        let minute = ((seconds(&play.clock) + seconds(&play.added_clock)) / 60.0) as u64;
        if minute > 200 {
            continue;
        }
        let row = rows.entry((period, minute, team.as_str())).or_default();
        row.0 += 1;
        if x >= BOX_X && y.is_some_and(|y| BOX_Y.contains(&y)) {
            row.1 += 1;
        }
    }
    rows.into_iter()
        .take(MAX_ROWS)
        .map(
            |((period, minute, team), (final_third, in_box))| TerritoryMinute {
                team_id: team.to_owned(),
                period,
                minute,
                final_third,
                in_box,
            },
        )
        .collect()
}

async fn page(client: &reqwest::Client, url: &str, number: u32) -> Result<Page, String> {
    let guard = crate::net_telemetry::begin(crate::net_telemetry::Endpoint::Plays);
    let mut response = match client
        .get(url)
        .query(&[("limit", 1000), ("page", number)])
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        Ok(response) => response,
        Err(error) => {
            guard.finish(crate::net_telemetry::Outcome::TransportError);
            return Err(error.to_string());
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
        return Err(format!("HTTP {}", response.status()));
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
        if bytes.len() + chunk.len() > MAX_PAGE_BYTES {
            return Err("Play data exceeds size limit".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}

async fn plays(
    client: &reqwest::Client,
    league: Competition,
    id: &str,
) -> Result<Vec<Play>, String> {
    let url = format!(
        "https://sports.core.api.espn.com/v2/sports/soccer/leagues/{}/events/{id}/competitions/{id}/plays",
        league.slug()
    );
    let (first, second) = tokio::join!(page(client, &url, 1), page(client, &url, 2));
    let first = first?;
    let pages = first.page_count.min(MAX_PAGES);
    let mut plays = first.items;
    if pages >= 2 {
        plays.extend(second?.items);
    }
    for number in 3..=pages {
        plays.extend(page(client, &url, number).await?.items);
    }
    Ok(plays)
}

pub(super) async fn load(
    client: &reqwest::Client,
    league: Competition,
    id: &str,
    teams: &[String],
    saved: Option<Territory>,
    is_halftime: bool,
) -> Territory {
    let now = Utc::now();
    if let Some(recent) = saved
        .as_ref()
        .filter(|saved| saved.is_recent(now, is_halftime))
    {
        crate::net_telemetry::territory_cache_hit();
        return recent.clone();
    }
    let minutes = match plays(client, league, id).await {
        Ok(plays) => tally(&plays, teams),
        Err(error) => {
            crate::log_provider(&format!("territory: {id}: {error}"));
            Vec::new()
        }
    };
    if let Some(previous) = saved.filter(|_| minutes.is_empty()) {
        return previous;
    }
    Territory {
        fetched_at: now.to_rfc3339(),
        minutes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn counts_only_forward_ball_play_by_side_and_keeps_stoppage_time_in_place() {
        let play = |kind: &str, team: &str, clock: f64, added: f64, from: f64, to: f64, y: f64| {
            json!({
                "type": { "type": kind },
                "period": { "number": 1 },
                "clock": { "value": clock },
                "addedClock": { "value": added },
                "team": { "$ref": format!("http://sports.core.api.espn.com/v2/sports/soccer/leagues/esp.1/seasons/2026/teams/{team}?lang=en") },
                "fieldPositionX": from,
                "fieldPositionY": y,
                "fieldPosition2X": to,
                "fieldPosition2Y": y,
            })
        };
        let page: Page = serde_json::from_value(json!({
            "pageCount": 1,
            "items": [
                play("pass", "1068", 2700.0, 130.0, 50.0, 70.0, 10.0),
                play("cross", "1068", 2700.0, 150.0, 90.0, 0.0, 50.0),
                play("take-on", "244", 60.0, 0.0, 90.0, 0.0, 5.0),
                play("pass", "244", 60.0, 0.0, 40.0, 60.0, 50.0),
                play("clear", "244", 60.0, 0.0, 95.0, 95.0, 50.0),
                play("pass", "999", 60.0, 0.0, 90.0, 90.0, 50.0),
                { "type": { "type": "pass" }, "team": null, "addedClock": null },
            ],
        }))
        .unwrap();
        let rows = tally(&page.items, &["1068".into(), "244".into()]);
        let seen: Vec<_> = rows
            .iter()
            .map(|r| (r.team_id.as_str(), r.minute, r.final_third, r.in_box))
            .collect();
        assert_eq!(seen, [("244", 1, 1, 0), ("1068", 47, 2, 1)]);
    }

    #[test]
    fn tally_skips_negative_clocks_and_non_finite_positions() {
        let play = |clock: f64, x: f64| {
            Play {
            r#type: Some(Kind {
                r#type: Some("pass".to_string()),
            }),
            period: Some(Period { number: Some(1) }),
            clock: Some(Clock { value: Some(clock) }),
            added_clock: None,
            team: Some(Reference {
                url: Some(
                    "http://sports.core.api.espn.com/v2/sports/soccer/leagues/esp.1/seasons/2026/teams/1068?lang=en"
                        .to_string(),
                ),
            }),
            field_position_x: Some(x),
            field_position_y: Some(50.0),
            field_position2_x: None,
            field_position2_y: None,
        }
        };
        let mut untimed = play(600.0, 90.0);
        untimed.clock = None;
        let plays = vec![
            untimed,
            play(-600.0, 90.0),
            play(600.0, f64::INFINITY),
            play(600.0, 90.0),
        ];
        let rows = tally(&plays, &["1068".to_string()]);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].minute, 10);
    }
}
