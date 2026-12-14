//! Competition catalog: the five domestic top-flight leagues plus the
//! Champions League.
//!
//! Each supported competition is described once here - stable ESPN slug,
//! display name and the provider windows it needs - and `model::Competition`
//! derives its slug, name and windows from this table, so a league cannot drift
//! between the selector, the provider and the per-league status keys.
//!
//! Coverage: all six leagues use the same three public ESPN endpoints
//! (scoreboard for fixtures/scores, standings for tables, summary for match
//! details). No league-specific endpoint, extra subscription or paid fallback is
//! involved, so a league is listed here only because the existing provider paths
//! already serve it. Presentational metadata (country, compact label, whether a
//! league is domestic) lives with the picker in `src/leagues.ts`.
use crate::model::{Competition, Snapshot};

pub struct League {
    /// Stable ESPN provider key; also the storage key for per-league status.
    pub slug: &'static str,
    pub name: &'static str,
    /// How far ahead fixtures are fetched. A cup is sparser than a league.
    pub lookahead_days: i64,
    /// Completed-match lookback used to fill five-match standings form.
    pub standings_lookback_days: i64,
}

const PREMIER_LEAGUE: League = League {
    slug: "eng.1",
    name: "Premier League",
    lookahead_days: 14,
    standings_lookback_days: 100,
};
const LA_LIGA: League = League {
    slug: "esp.1",
    name: "La Liga",
    lookahead_days: 14,
    standings_lookback_days: 100,
};
const BUNDESLIGA: League = League {
    slug: "ger.1",
    name: "Bundesliga",
    lookahead_days: 14,
    standings_lookback_days: 100,
};
const SERIE_A: League = League {
    slug: "ita.1",
    name: "Serie A",
    lookahead_days: 14,
    standings_lookback_days: 100,
};
const LIGUE_1: League = League {
    slug: "fra.1",
    name: "Ligue 1",
    lookahead_days: 14,
    standings_lookback_days: 100,
};
const CHAMPIONS_LEAGUE: League = League {
    slug: "uefa.champions",
    name: "Champions League",
    lookahead_days: 30,
    standings_lookback_days: 150,
};

/// The catalog entry for a supported competition.
pub fn league(competition: Competition) -> &'static League {
    match competition {
        Competition::PremierLeague => &PREMIER_LEAGUE,
        Competition::LaLiga => &LA_LIGA,
        Competition::Bundesliga => &BUNDESLIGA,
        Competition::SerieA => &SERIE_A,
        Competition::Ligue1 => &LIGUE_1,
        Competition::ChampionsLeague => &CHAMPIONS_LEAGUE,
    }
}

/// Which competitions an idle poll should fetch.
///
/// The Premier League and Champions League keep their historical always-on
/// polling: switching between them stays instant and their alert baselines stay
/// warm. A league added alongside them is fetched only while it is the selected
/// competition, has a followed fixture, or needs a schedule check to locate
/// a followed club. A manual refresh still fetches every league.
pub fn should_poll(competition: Competition, snapshot: &Snapshot) -> bool {
    should_poll_at(competition, snapshot, chrono::Utc::now())
}

pub fn should_poll_at(
    competition: Competition,
    snapshot: &Snapshot,
    now: chrono::DateTime<chrono::Utc>,
) -> bool {
    match competition {
        Competition::PremierLeague | Competition::ChampionsLeague => true,
        _ => {
            snapshot.settings.competition_view.includes(competition)
                || (crate::scheduling::fixtures_due(snapshot, competition, now)
                    && snapshot.settings.favorites.iter().any(|id| {
                        !snapshot.matches.iter().any(|m| {
                            m.league != Competition::ChampionsLeague
                                && (&m.home.id == id || &m.away.id == id)
                        })
                    }))
                || snapshot.matches.iter().any(|m| {
                    m.league == competition
                        && (snapshot
                            .settings
                            .favorites
                            .iter()
                            .any(|id| id == &m.home.id)
                            || snapshot
                                .settings
                                .favorites
                                .iter()
                                .any(|id| id == &m.away.id)
                            || snapshot
                                .settings
                                .match_alerts
                                .get(&m.id)
                                .is_some_and(|alert| {
                                    alert.enabled
                                        && chrono::DateTime::parse_from_rfc3339(&alert.expires_at)
                                            .ok()
                                            .is_some_and(|expiry| {
                                                expiry.with_timezone(&chrono::Utc) > now
                                            })
                                }))
                })
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider::{self, FetchOutcome};

    /// One ESPN scoreboard body per domestic league, shaped like the public
    /// `site.api.espn.com/.../scoreboard` payload: a live match carrying scores
    /// plus an unplayed fixture whose competitor scores are the placeholder "0"
    /// ESPN sends before kickoff.
    fn scoreboard(home: (&str, &str, &str), away: (&str, &str, &str), scores: &str) -> String {
        let side = |home_away: &str, (id, name, short): (&str, &str, &str), score: &str| {
            serde_json::json!({
                "homeAway": home_away,
                "score": score,
                "team": {"id": id, "displayName": name, "abbreviation": short},
            })
        };
        let home_score = scores.split('-').next().unwrap();
        let away_score = scores.split('-').nth(1).unwrap();
        serde_json::json!({
            "events": [
                {
                    "id": format!("{}-{}", home.0, away.0),
                    "date": "2026-11-21T17:30Z",
                    "status": {
                        "displayClock": "63'",
                        "type": {"name": "STATUS_IN_PROGRESS", "state": "in"},
                    },
                    "competitions": [{"competitors": [
                        side("home", home, home_score),
                        side("away", away, away_score),
                    ]}],
                },
                {
                    // ESPN sends "0" for both sides of a match it has not played.
                    "id": format!("{}-{}-next", home.0, away.0),
                    "date": "2026-11-28T20:00Z",
                    "status": {"type": {"name": "STATUS_SCHEDULED", "state": "pre", "shortDetail": "Scheduled"}},
                    "competitions": [{"competitors": [
                        side("home", home, "0"),
                        side("away", away, "0"),
                    ]}],
                },
            ],
        })
        .to_string()
    }

    fn domestic_fixture(league: Competition) -> String {
        // Real ESPN club IDs and abbreviations for the two sides in each league.
        match league {
            Competition::LaLiga => scoreboard(
                ("86", "Real Madrid", "RMA"),
                ("83", "Barcelona", "BAR"),
                "2-1",
            ),
            Competition::Bundesliga => scoreboard(
                ("132", "Bayern Munich", "FCB"),
                ("124", "Borussia Dortmund", "BVB"),
                "3-0",
            ),
            Competition::SerieA => scoreboard(
                ("110", "Inter Milan", "INT"),
                ("111", "Juventus", "JUV"),
                "1-1",
            ),
            Competition::Ligue1 => scoreboard(
                ("160", "Paris Saint-Germain", "PSG"),
                ("176", "Marseille", "OM"),
                "4-2",
            ),
            other => panic!("{other:?} has no domestic fixture"),
        }
    }

    #[test]
    fn every_selectable_competition_has_one_catalog_entry() {
        let mut slugs = std::collections::HashSet::new();
        for competition in Competition::ALL {
            let entry = league(competition);
            assert!(slugs.insert(entry.slug), "duplicate slug {}", entry.slug);
            assert!(!entry.name.is_empty());
            assert!(entry.lookahead_days >= 14);
            assert!(entry.standings_lookback_days >= entry.lookahead_days);
        }
        assert_eq!(slugs.len(), Competition::ALL.len());
        // A sparse cup looks further ahead than a domestic league.
        assert!(league(Competition::ChampionsLeague).lookahead_days > 14);
        assert!(Competition::ALL.contains(&Competition::PremierLeague));
    }

    /// The saved selection and every command argument travel as the camelCase
    /// id: a league that serializes but does not deserialize would silently
    /// snap the widget back to the Premier League on the next launch.
    #[test]
    fn every_league_selection_survives_a_saved_settings_round_trip() {
        use crate::model::{CompetitionView, Settings};
        let views = [
            CompetitionView::single(Competition::PremierLeague),
            CompetitionView::single(Competition::ChampionsLeague),
            CompetitionView::single(Competition::LaLiga),
            CompetitionView::single(Competition::Bundesliga),
            CompetitionView::single(Competition::SerieA),
            CompetitionView::single(Competition::Ligue1),
            CompetitionView::from_list([Competition::PremierLeague, Competition::LaLiga]),
            CompetitionView::All,
        ];
        for view in views {
            let settings = Settings {
                competition_view: view.clone(),
                ..Settings::default()
            };
            let saved = serde_json::to_string(&settings).unwrap();
            let restored: Settings = serde_json::from_str(&saved).unwrap();
            assert_eq!(restored.competition_view, view, "{saved}");
        }
        for competition in Competition::ALL {
            let id = serde_json::to_value(competition).unwrap();
            assert_eq!(
                serde_json::from_value::<Competition>(id.clone()).unwrap(),
                competition
            );
            // A single-league selection round-trips as that league too.
            assert_eq!(
                serde_json::from_value::<CompetitionView>(id).unwrap(),
                CompetitionView::single(competition)
            );
        }
        // Legacy "both" migrates to Premier League + Champions League.
        assert_eq!(
            serde_json::from_value::<CompetitionView>(serde_json::json!("both")).unwrap(),
            CompetitionView::from_list([Competition::PremierLeague, Competition::ChampionsLeague])
        );
        // An unknown or missing value keeps the historical default.
        assert_eq!(
            serde_json::from_value::<CompetitionView>(serde_json::json!("womensSuperLeague"))
                .unwrap(),
            CompetitionView::single(Competition::PremierLeague)
        );
    }

    #[test]
    fn following_a_club_before_opening_its_league_discovers_fixtures() {
        let mut snapshot = Snapshot::default();
        snapshot.settings.competition_view =
            crate::model::CompetitionView::single(Competition::PremierLeague);
        snapshot.settings.favorites = vec!["83".into()];
        let now = chrono::Utc::now();
        assert!(should_poll_at(Competition::LaLiga, &snapshot, now));
        snapshot.league_status.insert(
            Competition::LaLiga.slug().into(),
            crate::model::LeagueStatus {
                fixture_updated_at: Some(now.to_rfc3339()),
                ..Default::default()
            },
        );
        assert!(!should_poll_at(Competition::LaLiga, &snapshot, now));
    }

    #[test]
    fn idle_polling_covers_the_selected_league_and_followed_clubs_only() {
        use crate::model::CompetitionView;
        let mut snapshot = Snapshot::default();
        // The shipped pair keeps its historical always-on polling.
        assert!(should_poll(Competition::PremierLeague, &snapshot));
        assert!(should_poll(Competition::ChampionsLeague, &snapshot));
        for league in [
            Competition::LaLiga,
            Competition::Bundesliga,
            Competition::SerieA,
            Competition::Ligue1,
        ] {
            assert!(!should_poll(league, &snapshot), "{league:?} is unselected");
        }

        // Selecting a league polls it, and still only it on top of the pair.
        snapshot.settings.competition_view = CompetitionView::single(Competition::SerieA);
        assert!(should_poll(Competition::SerieA, &snapshot));
        assert!(!should_poll(Competition::Bundesliga, &snapshot));
        assert!(should_poll(Competition::PremierLeague, &snapshot));

        // A followed club keeps its league polling while another competition is
        // selected, so its alerts survive a competition switch.
        let mut followed = crate::demo::mock().remove(4);
        followed.league = Competition::Bundesliga;
        followed.competition = Competition::Bundesliga.name().into();
        snapshot.settings.favorites = vec![followed.home.id.clone()];
        snapshot.matches.push(followed);
        assert!(should_poll(Competition::Bundesliga, &snapshot));
        // Without the follow, the same cached match does not keep polling.
        snapshot.settings.favorites.clear();
        assert!(!should_poll(Competition::Bundesliga, &snapshot));

        // An active per-match alert keeps its hidden league polling until disabled or expired.
        let now = chrono::DateTime::parse_from_rfc3339("2026-11-21T12:00:00Z")
            .unwrap()
            .with_timezone(&chrono::Utc);
        let match_id = snapshot.matches[0].id.clone();
        snapshot.settings.match_alerts.insert(
            match_id.clone(),
            crate::model::MatchAlert {
                enabled: true,
                expires_at: "2026-11-22T12:00:00Z".into(),
            },
        );
        assert!(should_poll_at(Competition::Bundesliga, &snapshot, now));
        snapshot
            .settings
            .match_alerts
            .get_mut(&match_id)
            .unwrap()
            .enabled = false;
        assert!(!should_poll_at(Competition::Bundesliga, &snapshot, now));
        snapshot
            .settings
            .match_alerts
            .get_mut(&match_id)
            .unwrap()
            .enabled = true;
        snapshot
            .settings
            .match_alerts
            .get_mut(&match_id)
            .unwrap()
            .expires_at = "2026-11-20T12:00:00Z".into();
        assert!(!should_poll_at(Competition::Bundesliga, &snapshot, now));
    }

    #[test]
    fn domestic_scoreboards_stay_attributed_to_their_own_league() {
        for competition in [
            Competition::LaLiga,
            Competition::Bundesliga,
            Competition::SerieA,
            Competition::Ligue1,
        ] {
            let body = domestic_fixture(competition);
            let matches = provider::parse_response(200, None, &body, "202611", competition)
                .expect("a well-formed scoreboard parses");
            assert_eq!(matches.len(), 2, "{competition:?}");
            let live = &matches[0];
            assert_eq!(live.league, competition);
            assert_eq!(live.competition, league(competition).name);
            assert_eq!(live.status, "live");
            assert_eq!(live.detail, "63'");
            assert!(live.home_score.is_some() && live.away_score.is_some());
            // ESPN's "0" placeholder for an unplayed match is not a 0-0 result.
            let scheduled = &matches[1];
            assert_eq!(scheduled.league, competition);
            assert_eq!(scheduled.status, "scheduled");
            assert_eq!(
                (scheduled.home_score, scheduled.away_score),
                (None, None),
                "unplayed {competition:?} fixture must not invent a scoreline"
            );
        }
    }

    #[test]
    fn unavailable_and_empty_responses_stay_distinguishable() {
        for competition in [
            Competition::LaLiga,
            Competition::Bundesliga,
            Competition::SerieA,
            Competition::Ligue1,
        ] {
            // A confirmed empty matchday is data, not an outage.
            let empty =
                provider::parse_response(200, None, r#"{"events":[]}"#, "202611", competition)
                    .expect("an empty scoreboard is a valid response");
            assert!(empty.is_empty());

            let mut quiet = FetchOutcome::default();
            quiet.record(Ok(empty));
            assert!(quiet.matches.as_ref().is_some_and(Vec::is_empty));
            assert!(quiet.error.is_none());

            // An unreachable provider keeps the league unavailable and invents
            // no fixtures to fill the gap.
            let outage = provider::parse_response(503, None, "", "202611", competition)
                .expect_err("a 5xx response is a failure");
            assert!(outage.message.contains("HTTP 503"));
            assert!(outage.message.contains(league(competition).name));
            let mut failed = FetchOutcome::default();
            failed.record(Err(outage));
            assert!(failed.matches.is_none());
            assert!(failed.error.is_some());

            // A malformed body is a failure too, never an empty success.
            assert!(provider::parse_response(
                200,
                None,
                r#"{"events":[{}]}"#,
                "202611",
                competition
            )
            .is_err());
        }
    }

    #[test]
    fn fixture_windows_follow_the_catalog_lookahead() {
        let today = chrono::NaiveDate::from_ymd_opt(2026, 11, 21).unwrap();
        for competition in Competition::ALL {
            let (start, end) = provider::fixture_window(competition, today);
            let days = league(competition).lookahead_days;
            assert_eq!(start, today - chrono::Duration::days(2));
            assert_eq!(end, today + chrono::Duration::days(days + 1));
        }
    }

    /// The picker and the status keys are written in TypeScript: a slug or name
    /// that disagrees with this catalog would silently render an empty league.
    #[test]
    fn frontend_catalog_matches_the_rust_catalog() {
        let frontend = include_str!("../../src/leagues.ts");
        let count = frontend.matches("id: '").count();
        assert_eq!(
            count,
            Competition::ALL.len(),
            "src/leagues.ts must list every supported competition exactly once"
        );
        for competition in Competition::ALL {
            let entry = league(competition);
            for expected in [
                format!(
                    "id: '{}'",
                    serde_json::to_value(competition).unwrap().as_str().unwrap()
                ),
                format!("slug: '{}'", entry.slug),
                format!("name: '{}'", entry.name),
            ] {
                assert!(
                    frontend.contains(&expected),
                    "src/leagues.ts is missing {expected}"
                );
            }
        }
    }
}
