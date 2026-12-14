use serde::{Deserialize, Deserializer, Serialize};
use std::collections::HashMap;

/// A damaged or hand-edited save must not turn into unbounded memory use: keep
/// only plausible, bounded IDs.
fn bounded_sent_notifications<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<String>, D::Error> {
    let values = Vec::<serde_json::Value>::deserialize(deserializer)?;
    Ok(values
        .into_iter()
        .filter_map(|value| value.as_str().map(str::to_owned))
        .filter(|id| !id.is_empty() && id.len() <= 200 && !id.chars().any(char::is_control))
        .take(1000)
        .collect())
}

/// Supported ESPN competitions. The slug is the stable provider key and the
/// storage key for per-competition status; it is not shown in the widget.
/// `league_expansion` holds the catalog these variants describe.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Competition {
    #[default]
    PremierLeague,
    ChampionsLeague,
    LaLiga,
    Bundesliga,
    SerieA,
    Ligue1,
}

impl Competition {
    pub const ALL: [Self; 6] = [
        Self::PremierLeague,
        Self::ChampionsLeague,
        Self::LaLiga,
        Self::Bundesliga,
        Self::SerieA,
        Self::Ligue1,
    ];

    pub fn slug(self) -> &'static str {
        crate::league_expansion::league(self).slug
    }

    pub fn name(self) -> &'static str {
        crate::league_expansion::league(self).name
    }

    /// Fixture lookahead. UCL fixtures are sparse, so its window is wider than a
    /// domestic league's.
    pub fn lookahead_days(self) -> i64 {
        crate::league_expansion::league(self).lookahead_days
    }

    /// Completed-match lookback for five-match standings form.
    pub fn standings_lookback_days(self) -> i64 {
        crate::league_expansion::league(self).standings_lookback_days
    }
}

/// The persisted competition selector.
/// - `All` dynamically includes every supported competition (including future additions).
/// - `Selected` holds one or more specific competitions in registry order.
/// - Legacy `"both"` deserializes to `[PremierLeague, ChampionsLeague]` so existing
///   user preferences are preserved without losing data.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CompetitionView {
    All,
    Selected(Vec<Competition>),
}

impl Default for CompetitionView {
    fn default() -> Self {
        Self::Selected(vec![Competition::PremierLeague])
    }
}

impl CompetitionView {
    pub fn single(league: Competition) -> Self {
        Self::Selected(vec![league])
    }

    pub fn from_list(leagues: impl IntoIterator<Item = Competition>) -> Self {
        let mut chosen = Vec::new();
        for league in leagues {
            if !chosen.contains(&league) {
                chosen.push(league);
            }
        }
        let ordered: Vec<Competition> = Competition::ALL
            .iter()
            .copied()
            .filter(|league| chosen.contains(league))
            .collect();
        if ordered.is_empty() {
            Self::default()
        } else if ordered.len() == Competition::ALL.len() {
            Self::All
        } else {
            Self::Selected(ordered)
        }
    }

    /// Whether the selected competition(s) include this league.
    pub fn includes(&self, league: Competition) -> bool {
        match self {
            Self::All => true,
            Self::Selected(list) => list.contains(&league),
        }
    }
}

impl Serialize for CompetitionView {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::All => serializer.serialize_str("all"),
            Self::Selected(list) if list.len() == 1 => list[0].serialize(serializer),
            Self::Selected(list) => list.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for CompetitionView {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        if let Some(s) = value.as_str() {
            return Ok(match s {
                "all" => Self::All,
                "both" => {
                    Self::from_list([Competition::PremierLeague, Competition::ChampionsLeague])
                }
                _ => serde_json::from_value::<Competition>(value)
                    .map(Self::single)
                    .unwrap_or_default(),
            });
        }
        if let Some(items) = value.as_array() {
            let leagues = items
                .iter()
                .filter_map(|item| serde_json::from_value::<Competition>(item.clone()).ok());
            return Ok(Self::from_list(leagues));
        }
        Ok(Self::default())
    }
}

/// Per-competition source freshness. Aggregate snapshot fields remain for
/// compatibility with older saved state and are derived after every refresh.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LeagueStatus {
    pub fixture_updated_at: Option<String>,
    pub updated_at: Option<String>,
    pub fixture_error: Option<String>,
    pub score_error: Option<String>,
    pub recent_updated_at: Option<String>,
    pub recent_error: Option<String>,
    pub recent_retry_at: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoreboardEvent {
    pub id: String,
    pub kind: String,
    pub team_id: String,
    pub player: Option<String>,
    pub minute: String,
    pub seconds: u32,
    pub own_goal: bool,
    pub penalty: bool,
    pub shootout: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchAlert {
    pub enabled: bool,
    pub expires_at: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct AlertBaseline {
    #[serde(default)]
    pub priming: bool,
    pub status: String,
    pub home: Option<u32>,
    pub away: Option<u32>,
    pub high_water: u64,
    #[serde(default)]
    pub home_high_water: Option<u32>,
    #[serde(default)]
    pub away_high_water: Option<u32>,
    #[serde(default)]
    pub red_cards_home: u32,
    #[serde(default)]
    pub red_cards_away: u32,
    #[serde(default)]
    pub has_red_card_baseline: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub home_red_signature: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub away_red_signature: Option<String>,
    pub seen_at: String,
    /// Kickoff for which the reminder was last planned; a reschedule can remind again.
    #[serde(default)]
    pub reminder_kickoff: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum NotificationKind {
    Reminder,
    Start,
    Goal { home: u32, away: u32 },
    ScoreCorrection { home: u32, away: u32 },
    HalfTime { home: u32, away: u32 },
    FullTime { home: u32, away: u32 },
    RedCard { home: u32, away: u32 },
    RedCardCorrection { home: u32, away: u32 },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingNotification {
    pub id: String,
    pub match_id: String,
    pub home_team: String,
    pub away_team: String,
    pub body: String,
    pub kind: NotificationKind,
    pub created_at: String,
    pub expires_at: String,
    pub next_attempt_at: String,
    pub attempts: u8,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Team {
    pub id: String,
    pub name: String,
    pub short: String,
    pub logo: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    #[serde(default)]
    pub score_stale: bool,
    /// Time this individual score was confirmed by a score/results response.
    #[serde(default)]
    pub score_updated_at: Option<String>,
    pub id: String,
    pub home: Team,
    pub away: Team,
    pub home_score: Option<u32>,
    pub away_score: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shootout: Option<Shootout>,
    /// Players sent off per side. None means the feed did not say; a confirmed
    /// zero must stay distinct so an overturned card clears the last count.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub red_cards: Option<RedCards>,
    /// Runtime-only identity signature of the scoreboard dismissal rows behind
    /// `red_cards` (sorted per-side tokens). Never persisted or sent to the
    /// widget: it only lets reconciliation tell "same dismissal polled again"
    /// from "dismissal replaced by another player at the same raw count".
    #[serde(skip)]
    pub red_card_signatures: Option<RedCardSignatures>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub clock_seconds: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub period: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scoreboard_events: Option<Vec<ScoreboardEvent>>,
    pub kickoff: String,
    pub status: String,
    pub detail: String,
    pub competition: String,
    /// Knockout tie context from ESPN ("1st Leg"/"2nd Leg"). Optional and
    /// additive: league-phase matches and old saved state omit it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub leg: Option<String>,
    /// Aggregate score from the home club's perspective after a two-legged
    /// tie, e.g. "6-4". Missing on the first leg and for league matches.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub aggregate: Option<String>,
    /// Missing in saved Premier League state, which defaults to that competition.
    #[serde(default)]
    pub league: Competition,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Shootout {
    pub home: u32,
    pub away: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RedCards {
    pub home: u32,
    pub away: u32,
}

/// Per-side identity tokens for the scoreboard `redCard` rows behind a
/// `RedCards` count. A side is `None` when its rows carry no usable athlete
/// identity (unnamed dismissal): comparisons then fall back to the raw count.
/// Runtime-only on `Match`; the persisted copy lives on `ReconciledRedCards`.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct RedCardSignatures {
    pub home: Option<Vec<String>>,
    pub away: Option<Vec<String>>,
}

/// Authoritative on-field dismissal counts reconciled from a Match Summary,
/// kept per side so a later coarse scoreboard refresh cannot clobber them.
/// `None` per side means that side was never proven by summary evidence and
/// stays provisional from the scoreboard. `raw_home`/`raw_away` capture the
/// scoreboard dismissal count (or the summary's own total) at reconciliation
/// time: a later scoreboard count that differs means the match progressed
/// (a new dismissal or an overturn) and that side's guard is invalidated.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ReconciledRedCards {
    pub home: Option<u32>,
    pub away: Option<u32>,
    pub home_players: Vec<String>,
    pub away_players: Vec<String>,
    pub raw_home: Option<u32>,
    pub raw_away: Option<u32>,
    /// Scoreboard dismissal identity observed at reconciliation time, per
    /// side. A later poll with the same raw count but a different signature
    /// means a dismissal was overturned and another player sent off, so the
    /// guard must not hide it. Persisted in `state.json` only (never in the
    /// widget IPC, which carries plain `Match` counts); legacy saves without
    /// these fields deserialize to `None` and fall back to the raw count.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_home_signature: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub raw_away_signature: Option<Vec<String>>,
    pub summary_max_seconds: f64,
    pub updated_at: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    Dark,
    Light,
    System,
}
impl<'de> Deserialize<'de> for Theme {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        Ok(match value.as_str() {
            Some("light") => Self::Light,
            Some("system") => Self::System,
            _ => Self::Dark,
        })
    }
}
const TEXT_SIZES: [u16; 3] = [100, 125, 150];
fn text_size<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u16, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value
        .as_u64()
        .and_then(|v| TEXT_SIZES.into_iter().find(|size| u64::from(*size) == v))
        .unwrap_or(100))
}
fn opacity<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u8, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_i64().map(|v| v.clamp(70, 100) as u8).unwrap_or(96))
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TemperatureUnit {
    #[default]
    Celsius,
    Fahrenheit,
}
impl<'de> Deserialize<'de> for TemperatureUnit {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        Ok(match value.as_str() {
            Some("fahrenheit") => Self::Fahrenheit,
            _ => Self::Celsius,
        })
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub enum TimeFormat {
    #[default]
    #[serde(rename = "system")]
    System,
    #[serde(rename = "12h")]
    H12,
    #[serde(rename = "24h")]
    H24,
}
impl<'de> Deserialize<'de> for TimeFormat {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        Ok(match value.as_str() {
            Some("12h") => Self::H12,
            Some("24h") => Self::H24,
            _ => Self::System,
        })
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FixtureGrouping {
    #[default]
    Kickoff,
    Competition,
}
impl<'de> Deserialize<'de> for FixtureGrouping {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(deserializer)?;
        Ok(match value.as_str() {
            Some("competition") => Self::Competition,
            _ => Self::Kickoff,
        })
    }
}

fn default_true() -> bool {
    true
}

pub const GLOBAL_SHORTCUT_PRESETS: [&str; 4] = ["Ctrl+Shift+M", "Ctrl+Alt+M", "Alt+Shift+M", "Off"];
pub const DEFAULT_GLOBAL_SHORTCUT: &str = "Ctrl+Shift+M";

fn default_global_shortcut() -> String {
    DEFAULT_GLOBAL_SHORTCUT.to_owned()
}

/// Any value outside the preset allowlist (including corrupt saved state)
/// safely falls back to the historical default shortcut.
pub fn normalize_global_shortcut(value: &str) -> String {
    if GLOBAL_SHORTCUT_PRESETS.contains(&value) {
        value.to_owned()
    } else {
        default_global_shortcut()
    }
}

fn global_shortcut<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value
        .as_str()
        .map(normalize_global_shortcut)
        .unwrap_or_else(default_global_shortcut))
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub match_alerts: HashMap<String, MatchAlert>,
    pub favorites: Vec<String>,
    #[serde(default)]
    pub favorite_clubs: HashMap<String, Team>,
    #[serde(default = "default_true")]
    pub onboarding_completed: bool,
    pub followed_only: bool,
    pub compact: bool,
    pub always_on_top: bool,
    pub start_hidden: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default)]
    pub hide_hint_shown: bool,
    pub reduced_motion: bool,
    pub single_key_shortcuts: bool,
    pub theme: Theme,
    #[serde(default)]
    pub temperature_unit: TemperatureUnit,
    #[serde(default)]
    pub time_format: TimeFormat,
    #[serde(default)]
    pub fixture_grouping: FixtureGrouping,
    #[serde(deserialize_with = "text_size")]
    pub text_size: u16,
    #[serde(deserialize_with = "opacity")]
    pub opacity: u8,
    pub competition_view: CompetitionView,
    pub reminders: bool,
    pub reminder_minutes: u32,
    pub starts: bool,
    pub goals: bool,
    #[serde(default = "default_true")]
    pub half_time: bool,
    #[serde(default = "default_true")]
    pub full_time: bool,
    #[serde(default)]
    pub red_cards: bool,
    #[serde(default = "default_true")]
    pub notification_sound: bool,
    #[serde(default = "default_true")]
    pub live_event_highlights: bool,
    #[serde(default)]
    pub followed_only_highlights: bool,
    #[serde(
        default = "default_global_shortcut",
        deserialize_with = "global_shortcut"
    )]
    pub global_shortcut: String,
    // Read only to migrate preferences saved by older versions.
    #[serde(skip_serializing)]
    pub mock: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            match_alerts: HashMap::new(),
            favorites: Vec::new(),
            favorite_clubs: HashMap::new(),
            onboarding_completed: false,
            followed_only: false,
            compact: false,
            always_on_top: true,
            start_hidden: false,
            close_to_tray: true,
            hide_hint_shown: false,
            reduced_motion: false,
            single_key_shortcuts: true,
            theme: Theme::Dark,
            temperature_unit: TemperatureUnit::Celsius,
            time_format: TimeFormat::System,
            fixture_grouping: FixtureGrouping::Kickoff,
            text_size: 100,
            opacity: 96,
            competition_view: CompetitionView::default(),
            reminders: false,
            reminder_minutes: 15,
            starts: false,
            goals: true,
            half_time: true,
            full_time: true,
            red_cards: false,
            notification_sound: true,
            live_event_highlights: true,
            followed_only_highlights: false,
            global_shortcut: default_global_shortcut(),
            mock: false,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExpandedSize {
    pub width: f64,
    pub height: f64,
}
impl Default for ExpandedSize {
    fn default() -> Self {
        Self {
            width: 390.0,
            height: 700.0,
        }
    }
}
impl ExpandedSize {
    pub fn bounded(self) -> Self {
        let fallback = Self::default();
        Self {
            width: if self.width.is_finite() {
                self.width.clamp(320.0, 600.0)
            } else {
                fallback.width
            },
            height: if self.height.is_finite() {
                self.height.clamp(460.0, 1100.0)
            } else {
                fallback.height
            },
        }
    }
    pub fn compact(self) -> Self {
        Self {
            width: self.bounded().width.min(390.0),
            height: 460.0,
        }
    }
    pub fn from_physical(width: u32, height: u32, scale: f64) -> Option<Self> {
        Self::from_physical_unbounded(width, height, scale).map(Self::bounded)
    }
    pub fn from_physical_unbounded(width: u32, height: u32, scale: f64) -> Option<Self> {
        if width == 0 || height == 0 || !scale.is_finite() || scale <= 0.0 {
            return None;
        }
        Some(Self {
            width: width as f64 / scale,
            height: height as f64 / scale,
        })
    }
}

pub const SNAPSHOT_FORMAT_VERSION: u64 = 2;
pub const TEAM_CATALOG_VERSION: u32 = 1;
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Snapshot {
    #[serde(default)]
    pub format_version: u64,
    pub revalidate_pending: bool,
    pub recent_results: Vec<Match>,
    pub recent_updated_at: Option<String>,
    pub recent_error: Option<String>,
    pub recent_retry_at: Option<String>,
    #[serde(deserialize_with = "crate::details::deserialize_cache")]
    pub detail_cache: Vec<crate::details::Details>,
    #[serde(deserialize_with = "crate::delivery::deserialize_pending")]
    pub pending_notifications: Vec<PendingNotification>,
    pub notification_retry_after: Option<String>,
    pub fixture_error: Option<String>,
    pub score_error: Option<String>,
    pub partial: bool,
    pub alert_baselines: HashMap<String, AlertBaseline>,
    /// Summary-reconciled dismissal guards keyed by match ID. Persisted so a
    /// restart cannot regress a verified count back to the coarse scoreboard.
    pub reconciled_red_cards: HashMap<String, ReconciledRedCards>,
    pub matches: Vec<Match>,
    #[serde(default)]
    pub league_status: HashMap<String, LeagueStatus>,
    pub updated_at: Option<String>,
    pub fixture_updated_at: Option<String>,
    pub error: Option<String>,
    pub refreshing: bool,
    /// Host-wide ESPN rate-limit deadline (RFC 3339). Runtime only, never persisted.
    #[serde(skip)]
    pub rate_limited_until: Option<String>,
    pub settings: Settings,
    #[serde(deserialize_with = "bounded_sent_notifications")]
    pub sent_notifications: Vec<String>,
    pub expanded_size: Option<ExpandedSize>,
    // Missing in old caches means legacy; new snapshots explicitly start current.
    #[serde(default)]
    pub team_catalog_version: u32,
}
impl Default for Snapshot {
    fn default() -> Self {
        Self {
            format_version: SNAPSHOT_FORMAT_VERSION,
            revalidate_pending: false,
            recent_results: Vec::new(),
            recent_updated_at: None,
            recent_error: None,
            recent_retry_at: None,
            detail_cache: Vec::new(),
            pending_notifications: Vec::new(),
            notification_retry_after: None,
            fixture_error: None,
            score_error: None,
            partial: false,
            alert_baselines: HashMap::new(),
            reconciled_red_cards: HashMap::new(),
            matches: Vec::new(),
            league_status: HashMap::new(),
            updated_at: None,
            fixture_updated_at: None,
            error: None,
            refreshing: false,
            rate_limited_until: None,
            settings: Settings::default(),
            sent_notifications: Vec::new(),
            expanded_size: None,
            team_catalog_version: TEAM_CATALOG_VERSION,
        }
    }
}
/// The subset of the snapshot the widget actually renders. Persistence keeps the
/// full `Snapshot`; sending details, results and notification state over IPC only
/// inflated every poll by >6x.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetSnapshot {
    pub matches: Vec<Match>,
    pub league_status: HashMap<String, LeagueStatus>,
    pub updated_at: Option<String>,
    pub fixture_updated_at: Option<String>,
    pub fixture_error: Option<String>,
    pub score_error: Option<String>,
    pub error: Option<String>,
    pub partial: bool,
    pub refreshing: bool,
    pub rate_limited_until: Option<String>,
    pub settings: Settings,
}
impl From<&Snapshot> for WidgetSnapshot {
    fn from(snapshot: &Snapshot) -> Self {
        Self {
            matches: snapshot.matches.clone(),
            league_status: snapshot.league_status.clone(),
            updated_at: snapshot.updated_at.clone(),
            fixture_updated_at: snapshot.fixture_updated_at.clone(),
            fixture_error: snapshot.fixture_error.clone(),
            score_error: snapshot.score_error.clone(),
            error: snapshot.error.clone(),
            partial: snapshot.partial,
            refreshing: snapshot.refreshing,
            rate_limited_until: snapshot.rate_limited_until.clone(),
            settings: snapshot.settings.clone(),
        }
    }
}

impl Match {
    pub fn has_score_pair(&self) -> bool {
        self.home_score.is_some() && self.away_score.is_some()
    }

    pub fn score_priority(&self) -> (bool, Option<chrono::DateTime<chrono::FixedOffset>>) {
        (
            self.status == "fulltime" && self.has_score_pair(),
            self.score_updated_at
                .as_deref()
                .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok()),
        )
    }
}

impl Snapshot {
    pub fn preferred_match(&self, id: &str) -> Option<&Match> {
        self.matches
            .iter()
            .chain(&self.recent_results)
            .filter(|m| m.id == id)
            .max_by_key(|m| m.score_priority())
    }

    pub(crate) fn migrate_format(&mut self) {
        // Version 0 is the unversioned format. Run its migrations in order.
        if self.format_version == 0 {
            self.migrate_catalog();
            self.migrate_demo_state();
            self.migrate_competition_state();
            self.format_version = 1;
        }
        if self.format_version == 1 {
            self.migrate_competition_state();
            self.format_version = 2;
        }
    }

    // Older demo builds stored synthetic subscriptions and fixtures in the real fields.
    pub fn migrate_demo_state(&mut self) {
        // A legacy demo session must return to the live feed on upgrade. Keep
        // pending real notifications paused until a fresh score confirms them.
        if self.settings.mock {
            self.settings.mock = false;
            self.revalidate_pending |= !self.pending_notifications.is_empty();
            crate::refresh::mark_cached(self);
        }
        self.pending_notifications
            .retain(|event| !event.match_id.starts_with("demo-"));
        self.alert_baselines
            .retain(|id, _| !id.starts_with("demo-"));
        self.sent_notifications
            .retain(|id| !id.starts_with("demo-"));
        self.settings
            .match_alerts
            .retain(|id, _| !id.starts_with("demo-"));
        if self.matches.iter().any(|m| m.id.starts_with("demo-")) {
            self.matches.retain(|m| !m.id.starts_with("demo-"));
            self.updated_at = None;
            self.fixture_updated_at = None;
        }
    }

    /// Older saves stored freshness globally; copy it to the Premier League entry
    /// once so per-competition status starts from known values. A snapshot that
    /// already has per-league status is post-migration: its globals are combined
    /// aggregates and must not be mistaken for Premier League state.
    pub fn migrate_competition_state(&mut self) {
        if !self.league_status.is_empty() {
            return;
        }
        let has_legacy = self.fixture_updated_at.is_some()
            || self.updated_at.is_some()
            || self.fixture_error.is_some()
            || self.score_error.is_some()
            || self.recent_updated_at.is_some()
            || self.recent_error.is_some()
            || self.recent_retry_at.is_some();
        if !has_legacy {
            return;
        }
        let status = self
            .league_status
            .entry(Competition::PremierLeague.slug().into())
            .or_default();
        let fill = |target: &mut Option<String>, value: &Option<String>| {
            if target.is_none() {
                *target = value.clone();
            }
        };
        fill(&mut status.fixture_updated_at, &self.fixture_updated_at);
        fill(&mut status.updated_at, &self.updated_at);
        fill(&mut status.fixture_error, &self.fixture_error);
        fill(&mut status.score_error, &self.score_error);
        fill(&mut status.recent_updated_at, &self.recent_updated_at);
        fill(&mut status.recent_error, &self.recent_error);
        fill(&mut status.recent_retry_at, &self.recent_retry_at);
    }

    pub fn migrate_catalog(&mut self) {
        if self.team_catalog_version >= TEAM_CATALOG_VERSION {
            return;
        }
        let mut seen = std::collections::HashSet::new();
        self.settings.favorites = self
            .settings
            .favorites
            .iter()
            .map(|id| {
                match id.as_str() {
                    "362" => "368",
                    "361" => "362",
                    "331" => "361",
                    "337" => "331",
                    "379" => "380",
                    "376" => "370",
                    "393" => "337",
                    "349" => "393",
                    "306" => "379",
                    "3492" => "349",
                    other => other,
                }
                .to_string()
            })
            .filter(|id| seen.insert(id.clone()))
            .collect();
        self.team_catalog_version = TEAM_CATALOG_VERSION;
    }
}

#[derive(Debug, PartialEq, Eq)]
pub struct SettingsEffects {
    pub pin_changed: bool,
    pub compact_changed: bool,
    pub shortcut_changed: bool,
}
impl SettingsEffects {
    pub fn between(old: &Settings, next: &Settings) -> Self {
        Self {
            pin_changed: old.always_on_top != next.always_on_top,
            compact_changed: old.compact != next.compact,
            shortcut_changed: normalize_global_shortcut(&old.global_shortcut)
                != normalize_global_shortcut(&next.global_shortcut),
        }
    }
}
pub fn apply_settings(snapshot: &mut Snapshot, settings: Settings) -> SettingsEffects {
    apply_settings_at(snapshot, settings, chrono::Utc::now())
}
pub(crate) fn apply_settings_at(
    snapshot: &mut Snapshot,
    mut settings: Settings,
    now: chrono::DateTime<chrono::Utc>,
) -> SettingsEffects {
    settings.mock = false;
    settings.hide_hint_shown |= snapshot.settings.hide_hint_shown;
    settings
        .match_alerts
        .retain(|id, _| !id.starts_with("demo-"));
    if !settings.favorites.is_empty() {
        settings.onboarding_completed = true;
    }
    let favorite_set: std::collections::HashSet<&str> =
        settings.favorites.iter().map(String::as_str).collect();
    settings.favorite_clubs.retain(|id, team| {
        favorite_set.contains(id.as_str())
            && !id.is_empty()
            && id.len() <= 64
            && !team.name.trim().is_empty()
            && team.name.len() <= 120
            && !team.name.chars().any(char::is_control)
    });
    for m in snapshot
        .matches
        .iter()
        .chain(snapshot.recent_results.iter())
    {
        for team in [&m.home, &m.away] {
            if favorite_set.contains(team.id.as_str()) {
                settings
                    .favorite_clubs
                    .entry(team.id.clone())
                    .or_insert_with(|| team.clone());
            }
        }
    }
    if settings.favorite_clubs.len() > 100 {
        let keep: std::collections::HashSet<String> =
            settings.favorites.iter().take(100).cloned().collect();
        settings.favorite_clubs.retain(|id, _| keep.contains(id));
    }
    crate::alerts::prepare_preferences(snapshot, &mut settings, now);
    settings.global_shortcut = normalize_global_shortcut(&settings.global_shortcut);
    settings.opacity = settings.opacity.clamp(70, 100);
    let effects = SettingsEffects::between(&snapshot.settings, &settings);
    snapshot.settings = settings;
    crate::delivery::cleanup(snapshot, now);
    crate::delivery::queue_cached_reminders(snapshot, now);
    effects
}
// Feed completion only updates feed fields, preserving preferences saved during I/O.
#[cfg(test)]
pub fn apply_feed(
    snapshot: &mut Snapshot,
    matches: Vec<Match>,
    updated_at: String,
    fixtures_updated: bool,
    error: Option<String>,
) {
    snapshot.matches = matches;
    snapshot.updated_at = Some(updated_at);
    if fixtures_updated {
        snapshot.fixture_updated_at = snapshot.updated_at.clone();
    }
    snapshot.error = error;
    snapshot.fixture_error = None;
    snapshot.score_error = None;
    snapshot.partial = false;
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn widget_snapshot_keeps_render_fields_and_drops_internal_state() {
        let snapshot = Snapshot {
            matches: crate::demo::mock(),
            recent_results: crate::demo::mock(),
            settings: Settings {
                favorites: vec!["359".into()],
                ..Settings::default()
            },
            ..Snapshot::default()
        };
        let value = serde_json::to_value(WidgetSnapshot::from(&snapshot)).unwrap();
        assert!(value.get("matches").is_some());
        assert!(value.get("settings").is_some());
        for internal in [
            "detailCache",
            "recentResults",
            "pendingNotifications",
            "alertBaselines",
            "sentNotifications",
        ] {
            assert!(value.get(internal).is_none(), "{internal} must stay local");
        }
    }

    #[test]
    fn legacy_demo_state_migrates_without_removing_real_preferences() {
        let mut snapshot: Snapshot = serde_json::from_str("{}").unwrap();
        let alert = MatchAlert {
            enabled: true,
            expires_at: "2099-01-01T00:00:00Z".into(),
        };
        snapshot
            .settings
            .match_alerts
            .insert("demo-1".into(), alert.clone());
        snapshot
            .settings
            .match_alerts
            .insert("123".into(), alert.clone());
        snapshot.matches = crate::demo::mock();
        snapshot.sent_notifications = vec!["demo-1:start".into(), "123:start".into()];
        snapshot.migrate_demo_state();
        assert_eq!(snapshot.settings.match_alerts.get("123"), Some(&alert));
        assert!(!snapshot.settings.match_alerts.contains_key("demo-1"));
        assert!(snapshot.matches.is_empty());
        assert_eq!(snapshot.sent_notifications, ["123:start"]);
        let restarted: Snapshot =
            serde_json::from_slice(&serde_json::to_vec(&snapshot).unwrap()).unwrap();
        assert_eq!(restarted.settings.match_alerts.get("123"), Some(&alert));
    }
    #[test]
    fn saved_demo_preference_returns_to_live_feed() {
        let mut snapshot: Snapshot = serde_json::from_str(r#"{"settings":{"mock":true}}"#).unwrap();
        let mut real = crate::demo::mock().remove(0);
        real.id = "123".into();
        snapshot.matches.push(real);
        snapshot.migrate_demo_state();
        assert!(!snapshot.settings.mock);
        assert_eq!(snapshot.matches[0].id, "123");
        assert!(snapshot.matches[0].score_stale);
    }
    #[test]
    fn theme_migration_and_round_trip() {
        let old: Settings = serde_json::from_str("{}").unwrap();
        assert_eq!(old.theme, Theme::Dark);
        assert_eq!(old.opacity, 96);
        let dark: Settings = serde_json::from_str(&serde_json::to_string(&old).unwrap()).unwrap();
        assert_eq!(dark, old);
        assert_eq!(serde_json::to_value(&dark).unwrap()["theme"], "dark");
        for invalid in ["null", "42", "\"unknown\"", "{}"] {
            let settings: Settings =
                serde_json::from_str(&format!("{{\"theme\":{invalid}}}")).unwrap();
            assert_eq!(settings.theme, Theme::Dark);
        }
        let light: Settings =
            serde_json::from_str("{\"theme\":\"light\",\"opacity\":300}").unwrap();
        assert_eq!(light.theme, Theme::Light);
        assert_eq!(light.opacity, 100);
        let round_trip: Settings =
            serde_json::from_str(&serde_json::to_string(&light).unwrap()).unwrap();
        assert_eq!(round_trip, light);
        let system: Settings = serde_json::from_str(r#"{"theme":"system"}"#).unwrap();
        assert_eq!(system.theme, Theme::System);
        assert_eq!(serde_json::to_value(&system).unwrap()["theme"], "system");
        assert_eq!(
            serde_json::from_str::<Settings>("{\"opacity\":-1}")
                .unwrap()
                .opacity,
            70
        );
    }
    #[test]
    fn fixture_grouping_defaults_to_kickoff_and_round_trips() {
        let grouping = |json: &str| {
            serde_json::from_str::<Settings>(json)
                .unwrap()
                .fixture_grouping
        };
        assert_eq!(grouping("{}"), FixtureGrouping::Kickoff);
        for invalid in ["null", "1", "\"league\""] {
            assert_eq!(
                grouping(&format!("{{\"fixtureGrouping\":{invalid}}}")),
                FixtureGrouping::Kickoff
            );
        }
        let saved = r#"{"fixtureGrouping":"competition"}"#;
        assert_eq!(grouping(saved), FixtureGrouping::Competition);
        let settings: Settings = serde_json::from_str(saved).unwrap();
        assert_eq!(
            serde_json::to_value(&settings).unwrap()["fixtureGrouping"],
            "competition"
        );
    }
    #[test]
    fn text_size_keeps_only_offered_steps() {
        let size = |json: &str| serde_json::from_str::<Settings>(json).unwrap().text_size;
        assert_eq!(size("{}"), 100);
        assert_eq!(size(r#"{"textSize":125}"#), 125);
        assert_eq!(size(r#"{"textSize":150}"#), 150);
        for invalid in ["140", "200", "-1", "null", "\"125\"", "1.25"] {
            assert_eq!(
                size(&format!("{{\"textSize\":{invalid}}}")),
                100,
                "{invalid}"
            );
        }
        let large = Settings {
            text_size: 150,
            ..Settings::default()
        };
        assert_eq!(serde_json::to_value(&large).unwrap()["textSize"], 150);
    }
    #[test]
    fn cosmetic_and_notification_settings_preserve_feed_state() {
        let mut snapshot = Snapshot {
            updated_at: Some("score time".into()),
            fixture_updated_at: Some("fixture time".into()),
            error: Some("cached error".into()),
            ..Snapshot::default()
        };
        let mut next = snapshot.settings.clone();
        next.theme = Theme::Light;
        next.opacity = 80;
        next.compact = true;
        next.always_on_top = false;
        next.favorites = vec!["368".into()];
        next.onboarding_completed = true;
        next.followed_only = true;
        next.goals = true;
        next.starts = false;
        next.reminders = false;
        next.reminder_minutes = 30;
        next.reduced_motion = true;
        let effects = apply_settings(&mut snapshot, next.clone());
        assert!(effects.pin_changed && effects.compact_changed);
        assert_eq!(snapshot.updated_at.as_deref(), Some("score time"));
        assert_eq!(snapshot.fixture_updated_at.as_deref(), Some("fixture time"));
        assert_eq!(snapshot.error.as_deref(), Some("cached error"));
        assert!(!snapshot.refreshing);
        apply_feed(
            &mut snapshot,
            Vec::new(),
            "new score time".into(),
            false,
            None,
        );
        assert_eq!(snapshot.settings, next);
        assert_eq!(snapshot.fixture_updated_at.as_deref(), Some("fixture time"));
        next.mock = true;
        apply_settings(&mut snapshot, next);
        assert!(!snapshot.settings.mock);
        assert_eq!(snapshot.updated_at.as_deref(), Some("new score time"));
        assert_eq!(snapshot.fixture_updated_at.as_deref(), Some("fixture time"));
    }
    #[test]
    fn onboarding_starts_only_for_new_installs_and_stays_completed() {
        assert!(!Settings::default().onboarding_completed);
        assert!(Settings::default().favorites.is_empty());
        let legacy: Settings = serde_json::from_str(r#"{"favorites":["362"]}"#).unwrap();
        assert!(legacy.onboarding_completed);
        let explicit: Settings =
            serde_json::from_str(r#"{"onboardingCompleted":false,"favorites":[]}"#).unwrap();
        assert!(!explicit.onboarding_completed);
        let mut snapshot = Snapshot::default();
        assert!(!snapshot.settings.onboarding_completed);
        let mut followed = snapshot.settings.clone();
        followed.favorites = vec!["362".into()];
        apply_settings(&mut snapshot, followed);
        assert!(snapshot.settings.onboarding_completed);
        let mut unfollowed = snapshot.settings.clone();
        unfollowed.favorites.clear();
        apply_settings(&mut snapshot, unfollowed);
        assert!(snapshot.settings.onboarding_completed);
    }
    #[test]
    fn a_settings_save_cannot_reopen_the_first_hide_hint() {
        let mut snapshot = Snapshot::default();
        snapshot.settings.hide_hint_shown = true;
        let mut client = snapshot.settings.clone();
        client.hide_hint_shown = false;
        apply_settings(&mut snapshot, client);
        assert!(snapshot.settings.hide_hint_shown);
        assert_eq!(
            serde_json::to_value(&snapshot.settings).unwrap()["hideHintShown"].as_bool(),
            Some(true)
        );
        let mut fresh = Snapshot::default();
        let mut client = fresh.settings.clone();
        client.hide_hint_shown = true;
        apply_settings(&mut fresh, client);
        assert!(fresh.settings.hide_hint_shown);
    }
    #[test]
    fn settings_effects_identify_native_window_changes() {
        let original = Settings::default();
        let changes: [fn(&mut Settings); 13] = [
            |s| s.theme = Theme::Light,
            |s| s.opacity = 70,
            |s| {
                s.competition_view = CompetitionView::from_list([
                    Competition::PremierLeague,
                    Competition::ChampionsLeague,
                ])
            },
            |s| s.compact = true,
            |s| s.always_on_top = false,
            |s| s.favorites = vec!["368".into()],
            |s| s.followed_only = true,
            |s| s.reminders = false,
            |s| s.reminder_minutes = 30,
            |s| s.starts = false,
            |s| s.goals = true,
            |s| s.reduced_motion = true,
            |s| s.global_shortcut = "Ctrl+Alt+M".into(),
        ];
        for change in changes {
            let mut next = original.clone();
            change(&mut next);
            let effects = SettingsEffects::between(&original, &next);
            assert_eq!(
                effects.pin_changed,
                original.always_on_top != next.always_on_top
            );
            assert_eq!(effects.compact_changed, original.compact != next.compact);
            assert_eq!(
                effects.shortcut_changed,
                original.global_shortcut != next.global_shortcut
            );
        }
        assert_eq!(
            SettingsEffects::between(&original, &original),
            SettingsEffects {
                pin_changed: false,
                compact_changed: false,
                shortcut_changed: false
            }
        );
    }
    #[test]
    fn compact_preserves_logical_expanded_dimensions_across_restart() {
        for scale in [1.0, 1.25, 1.5] {
            let expanded =
                ExpandedSize::from_physical((520.0 * scale) as u32, (880.0 * scale) as u32, scale)
                    .unwrap();
            assert_eq!(
                expanded,
                ExpandedSize {
                    width: 520.0,
                    height: 880.0
                }
            );
            assert_eq!(
                expanded.compact(),
                ExpandedSize {
                    width: 390.0,
                    height: 460.0
                }
            );
            let original = Snapshot {
                expanded_size: Some(expanded),
                settings: Settings {
                    compact: true,
                    ..Settings::default()
                },
                ..Snapshot::default()
            };
            let restored: Snapshot =
                serde_json::from_str(&serde_json::to_string(&original).unwrap()).unwrap();
            assert_eq!(restored.expanded_size, Some(expanded));
            // Keep the saved expanded value when disabling compact after restart.
            let mut restarted = restored;
            let compact_window = expanded.compact();
            let mut next = restarted.settings.clone();
            next.compact = false;
            apply_settings(&mut restarted, next);
            assert_eq!(restarted.expanded_size.unwrap().bounded(), expanded);
            assert_ne!(restarted.expanded_size.unwrap(), compact_window);
        }
        assert_eq!(
            ExpandedSize {
                width: 340.0,
                height: 750.0
            }
            .compact()
            .width,
            340.0
        );
        assert!(ExpandedSize::from_physical(0, 0, 1.0).is_none());
        assert!(ExpandedSize::from_physical(390, 700, 0.0).is_none());
    }
    #[test]
    fn legacy_catalog_mapping_is_simultaneous_and_runs_once() {
        let mut old: Snapshot = serde_json::from_str(r#"{"settings":{"favorites":["362","361","331","337","379","376","393","349","306","3492","359","362"]}}"#).unwrap();
        assert_eq!(old.team_catalog_version, 0);
        old.migrate_catalog();
        assert_eq!(
            old.settings.favorites,
            ["368", "362", "361", "331", "380", "370", "337", "393", "379", "349", "359"]
        );
        let migrated = old.settings.favorites.clone();
        old.migrate_catalog();
        assert_eq!(old.settings.favorites, migrated);
        old.settings.favorites = vec!["362".into()];
        let mut reloaded: Snapshot =
            serde_json::from_str(&serde_json::to_string(&old).unwrap()).unwrap();
        reloaded.migrate_catalog();
        assert_eq!(reloaded.settings.favorites, ["362"]);
        let mut fresh = Snapshot::default();
        let defaults = fresh.settings.favorites.clone();
        fresh.migrate_catalog();
        assert_eq!(fresh.settings.favorites, defaults);
        fresh.settings.favorites = vec!["362".into()];
        fresh.migrate_catalog();
        assert_eq!(fresh.settings.favorites, ["362"]);
    }
    #[test]
    fn legacy_state_defaults_to_premier_league_and_preserves_new_selection() {
        let legacy: Snapshot = serde_json::from_str(
            r#"{"settings":{},"matches":[{"id":"1","home":{"id":"359","name":"Arsenal","short":"ARS","logo":null},"away":{"id":"363","name":"Chelsea","short":"CHE","logo":null},"homeScore":null,"awayScore":null,"kickoff":"2026-11-07T15:00:00Z","status":"scheduled","detail":"Scheduled","competition":"Premier League"}]}"#,
        )
        .unwrap();
        assert_eq!(
            legacy.settings.competition_view,
            CompetitionView::single(Competition::PremierLeague)
        );
        assert_eq!(legacy.matches[0].league, Competition::PremierLeague);
        assert_eq!(legacy.matches[0].leg, None);
        assert_eq!(legacy.matches[0].aggregate, None);
        assert!(legacy.league_status.is_empty());
        assert_eq!(
            serde_json::from_str::<Settings>(r#"{"competitionView":"bogus"}"#)
                .unwrap()
                .competition_view,
            CompetitionView::single(Competition::PremierLeague)
        );
        // Legacy "both" migrates to Premier League + Champions League.
        let migrated: Settings = serde_json::from_str(r#"{"competitionView":"both"}"#).unwrap();
        assert_eq!(
            migrated.competition_view,
            CompetitionView::from_list([Competition::PremierLeague, Competition::ChampionsLeague])
        );
        assert_eq!(
            serde_json::to_value(&migrated).unwrap()["competitionView"],
            serde_json::json!(["premierLeague", "championsLeague"])
        );
        assert!(migrated
            .competition_view
            .includes(Competition::ChampionsLeague));
        assert!(!CompetitionView::single(Competition::PremierLeague)
            .includes(Competition::ChampionsLeague));
        assert!(CompetitionView::All.includes(Competition::Ligue1));
        assert_eq!(
            serde_json::to_value(&Settings {
                competition_view: CompetitionView::All,
                ..Settings::default()
            })
            .unwrap()["competitionView"],
            "all"
        );
        assert_eq!(
            serde_json::to_value(Competition::ChampionsLeague).unwrap(),
            "championsLeague"
        );
        assert_eq!(Competition::ChampionsLeague.lookahead_days(), 30);
        assert_eq!(Competition::PremierLeague.lookahead_days(), 14);
    }

    #[test]
    fn legacy_freshness_migrates_once_to_the_premier_league_entry() {
        let mut old: Snapshot = serde_json::from_str(
            r#"{"updatedAt":"2026-11-06T10:00:00Z","fixtureUpdatedAt":"2026-11-06T06:00:00Z","scoreError":"HTTP 500","recentUpdatedAt":"2026-11-06T09:00:00Z","recentError":"results down"}"#,
        )
        .unwrap();
        assert!(old.league_status.is_empty());
        old.migrate_competition_state();
        let status = &old.league_status[Competition::PremierLeague.slug()];
        assert_eq!(status.updated_at.as_deref(), Some("2026-11-06T10:00:00Z"));
        assert_eq!(status.score_error.as_deref(), Some("HTTP 500"));
        assert_eq!(
            status.recent_updated_at.as_deref(),
            Some("2026-11-06T09:00:00Z")
        );
        assert_eq!(status.recent_error.as_deref(), Some("results down"));
        // Later status wins: migration is fill-only and idempotent.
        old.league_status
            .get_mut(Competition::PremierLeague.slug())
            .unwrap()
            .updated_at = Some("later".into());
        old.migrate_competition_state();
        assert_eq!(
            old.league_status[Competition::PremierLeague.slug()]
                .updated_at
                .as_deref(),
            Some("later")
        );
    }

    #[test]
    fn live_personalization_settings_default_safely_for_legacy_state() {
        let legacy: Settings = serde_json::from_str("{}").unwrap();
        assert!(legacy.live_event_highlights);
        assert!(!legacy.followed_only_highlights);
        assert_eq!(legacy.global_shortcut, "Ctrl+Shift+M");
        for invalid in [
            "null",
            "42",
            "\"\"",
            "\"bogus\"",
            "\"ctrl+shift+m\"",
            "{}",
            "[]",
        ] {
            let settings: Settings =
                serde_json::from_str(&format!("{{\"globalShortcut\":{invalid}}}")).unwrap();
            assert_eq!(settings.global_shortcut, "Ctrl+Shift+M", "{invalid}");
        }
        for preset in GLOBAL_SHORTCUT_PRESETS {
            let settings: Settings =
                serde_json::from_str(&format!("{{\"globalShortcut\":\"{preset}\"}}")).unwrap();
            assert_eq!(settings.global_shortcut, preset);
            let round_trip: Settings =
                serde_json::from_str(&serde_json::to_string(&settings).unwrap()).unwrap();
            assert_eq!(round_trip, settings);
        }
        let explicit: Settings = serde_json::from_str(
            r#"{"liveEventHighlights":false,"followedOnlyHighlights":true,"globalShortcut":"Off"}"#,
        )
        .unwrap();
        assert!(!explicit.live_event_highlights);
        assert!(explicit.followed_only_highlights);
        assert_eq!(explicit.global_shortcut, "Off");
        let value = serde_json::to_value(&explicit).unwrap();
        assert_eq!(value["liveEventHighlights"], false);
        assert_eq!(value["followedOnlyHighlights"], true);
        assert_eq!(value["globalShortcut"], "Off");
        assert_eq!(Settings::default().global_shortcut, "Ctrl+Shift+M");
        assert!(Settings::default().live_event_highlights);
        assert!(!Settings::default().followed_only_highlights);
    }

    #[test]
    fn apply_settings_reports_shortcut_changes_and_sanitizes_invalid_presets() {
        let mut snapshot = Snapshot::default();
        let unchanged = snapshot.settings.clone();
        let effects = apply_settings(&mut snapshot, unchanged);
        assert!(!effects.shortcut_changed);

        let mut next = snapshot.settings.clone();
        next.global_shortcut = "Alt+Shift+M".into();
        let effects = apply_settings(&mut snapshot, next.clone());
        assert!(effects.shortcut_changed);
        assert_eq!(snapshot.settings.global_shortcut, "Alt+Shift+M");

        next.global_shortcut = "not-a-preset".into();
        let effects = apply_settings(&mut snapshot, next);
        assert!(effects.shortcut_changed);
        assert_eq!(snapshot.settings.global_shortcut, "Ctrl+Shift+M");

        let mut off = snapshot.settings.clone();
        off.global_shortcut = "Off".into();
        assert!(apply_settings(&mut snapshot, off).shortcut_changed);
        assert_eq!(snapshot.settings.global_shortcut, "Off");
        let unchanged_off = snapshot.settings.clone();
        assert!(!apply_settings(&mut snapshot, unchanged_off).shortcut_changed);
    }

    #[test]
    fn catalog_migration_does_not_rewrite_provider_matches_or_defaults() {
        let mut old: Snapshot = serde_json::from_str("{}").unwrap();
        old.matches = crate::demo::mock();
        let matches = serde_json::to_value(&old.matches).unwrap();
        let defaults = old.settings.favorites.clone();
        old.migrate_catalog();
        assert_eq!(serde_json::to_value(&old.matches).unwrap(), matches);
        assert_eq!(old.settings.favorites, defaults);
    }
}
