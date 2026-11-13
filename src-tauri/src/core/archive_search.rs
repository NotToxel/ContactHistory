use super::storage::Store;
use anyhow::{bail, Context, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, LazyLock, Mutex,
    },
};

type Fields = BTreeMap<String, Vec<String>>;
type Labels = BTreeMap<String, String>;
static ACTIVE: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
pub fn begin(id: &str) -> Result<Arc<AtomicBool>> {
    uuid::Uuid::parse_str(id).context("Invalid search request")?;
    let mut active = ACTIVE
        .lock()
        .map_err(|_| anyhow::anyhow!("Search is unavailable"))?;
    if active.len() >= 16 || active.contains_key(id) {
        bail!("Too many searches are running")
    }
    let flag = Arc::new(AtomicBool::new(false));
    active.insert(id.into(), flag.clone());
    Ok(flag)
}
pub fn cancel(id: &str) {
    if let Ok(active) = ACTIVE.lock() {
        if let Some(flag) = active.get(id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}
pub fn finish(id: &str) {
    if let Ok(mut active) = ACTIVE.lock() {
        active.remove(id);
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Rule {
    pub field: String,
    pub operator: String,
    #[serde(default)]
    pub value: String,
    #[serde(default = "after")]
    pub side: String,
    #[serde(default)]
    pub custom_key: String,
}
fn after() -> String {
    "after".into()
}
#[derive(Clone, Deserialize, Serialize)]
pub struct Query {
    pub account_id: Option<String>,
    pub mode: String,
    pub scope: String,
    pub sequence: Option<i64>,
    #[serde(default)]
    pub text: String,
    pub match_mode: String,
    pub rules: Vec<Rule>,
    #[serde(default)]
    pub date_from: String,
    #[serde(default)]
    pub date_to: String,
    #[serde(default)]
    pub change_kind: String,
    #[serde(default = "any")]
    pub changed_field: String,
}
fn any() -> String {
    "any".into()
}
#[derive(Serialize)]
pub struct Hit {
    pub account_id: String,
    pub account_email: String,
    pub resource_name: String,
    pub display_name: String,
    pub sequence: i64,
    pub committed_at: String,
    pub version: i64,
    pub kind: String,
    pub current: bool,
    pub deleted: bool,
    pub reasons: Vec<String>,
    pub fields: Fields,
    pub before: Option<Value>,
    pub after: Option<Value>,
    pub labels: Labels,
    pub before_sequence: Option<i64>,
    pub avatar_data_url: Option<String>,
}

fn thumbnail(
    store: &Store,
    account: &super::storage::Account,
    db: &Connection,
    sequence: i64,
    resource: &str,
    _payload: &Value,
) -> Option<String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use sha2::{Digest, Sha256};
    // Semantic revisions omit transport photo URLs; resolve against this capture's raw observation.
    let raw: String = db.query_row("SELECT ro.payload FROM captures c JOIN raw_observations ro ON ro.run_id=c.run_id WHERE c.sequence=?1 AND ro.resource_name=?2",params![sequence,resource],|r|r.get(0)).ok()?;
    let payload: Value = serde_json::from_str(&raw).ok()?;
    let photos = payload.get("photos")?.as_array()?;
    let preferred = photos
        .iter()
        .filter(|p| p["default"] != true)
        .find(|p| p["url"].as_str().is_some_and(|u| u.contains("/contacts/")))
        .or_else(|| {
            photos
                .iter()
                .find(|p| p["default"] != true && p["url"].as_str().is_some())
        })?["url"]
        .as_str()?;
    let found:Option<(String,String)>=db.query_row("SELECT COALESCE(o.sha256,j.sha256),m.mime FROM captures c JOIN observation_media o ON o.run_id=c.run_id LEFT JOIN media_jobs j ON j.run_id=o.run_id AND j.resource_name=o.resource_name AND j.source_url=o.source_url AND j.status='available' JOIN media_objects m ON m.sha256=COALESCE(o.sha256,j.sha256) WHERE c.sequence=?1 AND o.resource_name=?2 AND (o.status='available' OR j.status='available') ORDER BY (o.source_url=?3) DESC LIMIT 1",params![sequence,resource,preferred],|r|Ok((r.get(0)?,r.get(1)?))).ok();
    let (hash, mime) = found?;
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let ext = match mime.as_str() {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => return None,
    };
    let bytes = std::fs::read(
        store
            .account_dir(&account.id)
            .ok()?
            .join("media")
            .join(format!("{hash}.{ext}")),
    )
    .ok()?;
    if bytes.len() > 20 * 1024 * 1024 || format!("{:x}", Sha256::digest(&bytes)) != hash {
        return None;
    }
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().ok()?.thumbnail(96, 96);
    let mut output = std::io::Cursor::new(Vec::new());
    image.write_to(&mut output, image::ImageFormat::Png).ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(output.into_inner())
    ))
}
#[derive(Serialize)]
pub struct Page {
    pub hits: Vec<Hit>,
    pub has_more: bool,
    pub offset: usize,
}
pub const FIELD_NAMES: &[&str] = &[
    "any",
    "name",
    "nickname",
    "email",
    "email_type",
    "phone",
    "phone_type",
    "organization",
    "title",
    "address",
    "notes",
    "label",
    "birthday",
    "website",
    "custom",
    "photo",
    "favourite",
];
fn validate(q: &Query) -> Result<()> {
    if !matches!(q.mode.as_str(), "contacts" | "changes")
        || !matches!(q.scope.as_str(), "latest" | "snapshot" | "history")
        || !matches!(q.match_mode.as_str(), "all" | "any")
    {
        bail!("Invalid search mode")
    }
    if q.scope == "snapshot" && (q.account_id.is_none() || q.sequence.unwrap_or(0) < 1) {
        bail!("Choose one account and a snapshot")
    }
    if q.rules.len() > 12 || q.text.len() > 1000 {
        bail!("Use up to 12 rules and 1,000 characters of keywords")
    }
    if !FIELD_NAMES.contains(&q.changed_field.as_str())
        || !matches!(q.change_kind.as_str(), "" | "added" | "changed" | "removed")
    {
        bail!("Invalid change filter")
    }
    for date in [&q.date_from, &q.date_to] {
        if !date.is_empty() {
            chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").context("Invalid capture date")?;
        }
    }
    if !q.date_from.is_empty() && !q.date_to.is_empty() && q.date_from > q.date_to {
        bail!("The start date must be before the end date")
    }
    for r in &q.rules {
        if !FIELD_NAMES.contains(&r.field.as_str())
            || !matches!(
                r.operator.as_str(),
                "contains"
                    | "equals"
                    | "not_contains"
                    | "not_equals"
                    | "starts_with"
                    | "ends_with"
                    | "present"
                    | "missing"
            )
            || !matches!(r.side.as_str(), "before" | "after" | "either")
        {
            bail!("Invalid field rule")
        }
        if r.value.len() > 500
            || r.custom_key.len() > 200
            || (!matches!(r.operator.as_str(), "present" | "missing") && r.value.trim().is_empty())
        {
            bail!("Enter a value for every text rule")
        }
    }
    Ok(())
}
fn flatten(v: &Value, out: &mut Vec<String>) {
    match v {
        Value::String(s) if !s.trim().is_empty() => out.push(s.trim().into()),
        Value::Number(n) => out.push(n.to_string()),
        Value::Array(a) => {
            for v in a {
                flatten(v, out)
            }
        }
        Value::Object(o) => {
            for (k, v) in o {
                if !["metadata", "etag", "resourceName"].contains(&k.as_str()) {
                    flatten(v, out)
                }
            }
        }
        _ => {}
    }
}
fn column(p: &Value, key: &str, parts: &[&str]) -> Vec<String> {
    p.get(key)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(|row| {
            let mut out = Vec::new();
            for part in parts {
                if let Some(v) = row.get(part) {
                    flatten(v, &mut out);
                }
            }
            out
        })
        .collect()
}
pub fn fields(p: &Value, labels: &Labels) -> Fields {
    let mut f = Fields::new();
    for (field, key, parts) in [
        (
            "name",
            "names",
            vec![
                "displayName",
                "givenName",
                "middleName",
                "familyName",
                "phoneticFullName",
                "phoneticGivenName",
                "phoneticFamilyName",
            ],
        ),
        ("nickname", "nicknames", vec!["value"]),
        ("email", "emailAddresses", vec!["value"]),
        (
            "email_type",
            "emailAddresses",
            vec!["type", "formattedType"],
        ),
        ("phone", "phoneNumbers", vec!["value", "canonicalForm"]),
        ("phone_type", "phoneNumbers", vec!["type", "formattedType"]),
        ("organization", "organizations", vec!["name", "department"]),
        ("title", "organizations", vec!["title"]),
        (
            "address",
            "addresses",
            vec![
                "formattedValue",
                "streetAddress",
                "extendedAddress",
                "city",
                "region",
                "postalCode",
                "country",
                "countryCode",
            ],
        ),
        ("notes", "biographies", vec!["value"]),
        ("website", "urls", vec!["value"]),
    ] {
        f.insert(field.into(), column(p, key, &parts));
    }
    let memberships = column(p, "memberships", &["contactGroupMembership"]);
    f.insert(
        "favourite".into(),
        if memberships.iter().any(|id| id == "contactGroups/starred") {
            vec!["Yes".into()]
        } else {
            vec![]
        },
    );
    f.insert(
        "label".into(),
        memberships
            .iter()
            .filter(|id| {
                !matches!(
                    id.as_str(),
                    "contactGroups/all" | "contactGroups/myContacts" | "contactGroups/starred"
                )
            })
            .map(|id| {
                labels
                    .get(id)
                    .cloned()
                    .unwrap_or_else(|| format!("Archived label ({id})"))
            })
            .collect(),
    );
    f.insert(
        "photo".into(),
        if p.get("photos")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .any(|p| {
                p.get("default").and_then(Value::as_bool) != Some(true)
                    && p.get("url")
                        .and_then(Value::as_str)
                        .is_some_and(|s| !s.is_empty())
            })
        {
            vec!["Yes".into()]
        } else {
            vec![]
        },
    );
    let mut birthdays = Vec::new();
    for b in p
        .get("birthdays")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        if let Some(t) = b.get("text").and_then(Value::as_str) {
            if !t.is_empty() {
                birthdays.push(t.into())
            }
        }
        let d = &b["date"];
        if let (Some(m), Some(day)) = (d["month"].as_u64(), d["day"].as_u64()) {
            birthdays.push(match d["year"].as_u64() {
                Some(y) if y > 0 => format!("{y:04}-{m:02}-{day:02}"),
                _ => format!("--{m:02}-{day:02}"),
            });
        }
    }
    f.insert("birthday".into(), birthdays);
    f.insert(
        "custom".into(),
        p.get("userDefined")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|v| Some(format!("{}: {}", v["key"].as_str()?, v["value"].as_str()?)))
            .collect(),
    );
    for values in f.values_mut() {
        values.sort();
        values.dedup();
    }
    f
}
fn values(f: &Fields, r: &Rule) -> Vec<String> {
    let all = if r.field == "any" {
        f.values().flatten().cloned().collect()
    } else {
        f.get(&r.field).cloned().unwrap_or_default()
    };
    if r.field == "custom" && !r.custom_key.trim().is_empty() {
        all.into_iter()
            .filter_map(|s| {
                s.match_indices(": ").find_map(|(index, _)| {
                    (s[..index].to_lowercase() == r.custom_key.trim().to_lowercase())
                        .then(|| s[index + 2..].to_owned())
                })
            })
            .collect()
    } else {
        all
    }
}
fn matches_rule(f: &Fields, r: &Rule) -> bool {
    let vals = values(f, r);
    let query = r.value.trim().to_lowercase();
    let matches = |s: &String| {
        let s = s.to_lowercase();
        let (s, q) =
            if r.field == "phone" && query.chars().filter(|c| c.is_ascii_digit()).count() > 0 {
                (
                    s.chars().filter(char::is_ascii_digit).collect::<String>(),
                    query
                        .chars()
                        .filter(char::is_ascii_digit)
                        .collect::<String>(),
                )
            } else {
                (s, query.clone())
            };
        match r.operator.as_str() {
            "equals" | "not_equals" => s == q,
            "starts_with" => s.starts_with(&q),
            "ends_with" => s.ends_with(&q),
            _ => s.contains(&q),
        }
    };
    match r.operator.as_str() {
        "present" => !vals.is_empty(),
        "missing" => vals.is_empty(),
        "not_contains" | "not_equals" => !vals.iter().any(matches),
        _ => vals.iter().any(matches),
    }
}
fn labels_at(db: &Connection, seq: i64, cache: &mut HashMap<i64, Labels>) -> Result<Labels> {
    if let Some(l) = cache.get(&seq) {
        return Ok(l.clone());
    }
    let mut stmt=db.prepare("SELECT g.resource_name,r.payload FROM capture_groups g JOIN group_revisions r ON r.id=g.revision_id WHERE g.capture_sequence=?1")?;
    let mut labels = Labels::new();
    let mut rows = stmt.query([seq])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let p: Value = serde_json::from_str(&row.get::<_, String>(1)?)?;
        if let Some(name) = p["name"].as_str() {
            labels.insert(id, name.into());
        }
    }
    if cache.len() >= 8 {
        cache.clear();
    }
    cache.insert(seq, labels.clone());
    Ok(labels)
}

pub fn search(store: &Store, q: &Query, offset: usize, cancelled: Arc<AtomicBool>) -> Result<Page> {
    validate(q)?;
    let mut accounts = match &q.account_id {
        Some(id) => vec![store.account(id)?],
        None => store.accounts()?,
    };
    accounts.sort_by(|a, b| a.email.cmp(&b.email));
    let mut hits = Vec::new();
    let mut skipped = 0usize;
    let mut seen = HashSet::new();
    for account in accounts {
        if cancelled.load(Ordering::Relaxed) {
            bail!("Search cancelled")
        }
        let db = store.open_db(&account.id)?;
        let flag = cancelled.clone();
        db.progress_handler(2000, Some(move || flag.load(Ordering::Relaxed)));
        let latest: Option<i64> =
            db.query_row("SELECT MAX(sequence) FROM captures", [], |r| r.get(0))?;
        let Some(latest) = latest else { continue };
        let snapshot = match q.scope.as_str() {
            "latest" => Some(latest),
            "snapshot" => q.sequence,
            _ => None,
        };
        let needs_labels = !q.text.trim().is_empty()
            || q.rules
                .iter()
                .any(|r| r.field == "label" || r.field == "any");
        let candidates = if needs_labels {
            "SELECT cc.contact_id,cc.revision_id,cc.capture_sequence AS sequence FROM capture_contacts cc JOIN captures d ON d.sequence=cc.capture_sequence WHERE (?1 IS NULL OR cc.capture_sequence=?1) AND (?2='' OR substr(d.committed_at,1,10)>=?2) AND (?3='' OR substr(d.committed_at,1,10)<=?3)"
        } else {
            "SELECT cc.contact_id,cc.revision_id,MAX(cc.capture_sequence) AS sequence FROM capture_contacts cc JOIN captures d ON d.sequence=cc.capture_sequence WHERE (?1 IS NULL OR cc.capture_sequence=?1) AND (?2='' OR substr(d.committed_at,1,10)>=?2) AND (?3='' OR substr(d.committed_at,1,10)<=?3) GROUP BY cc.contact_id,cc.revision_id"
        };
        let common="i.resource_name,r.contact_id,r.version,r.kind,r.semantic_json,c.sequence,c.committed_at,(SELECT p.semantic_json FROM contact_revisions p WHERE p.contact_id=r.contact_id AND p.version=r.version-1),EXISTS(SELECT 1 FROM capture_contacts cur JOIN contact_revisions cr ON cr.id=cur.revision_id WHERE cur.contact_id=r.contact_id AND cur.capture_sequence=?4 AND cr.kind='present')";
        let sql = if q.mode == "contacts" {
            format!("WITH candidate AS ({candidates}) SELECT {common} FROM candidate cc JOIN contact_revisions r ON r.id=cc.revision_id JOIN contact_identities i ON i.id=r.contact_id JOIN captures c ON c.sequence=cc.sequence WHERE r.kind='present' ORDER BY c.sequence DESC,r.contact_id")
        } else {
            format!("SELECT {common} FROM contact_revisions r JOIN contact_identities i ON i.id=r.contact_id JOIN captures c ON c.sequence=r.first_capture WHERE (?1 IS NULL OR c.sequence=?1) AND (?2='' OR substr(c.committed_at,1,10)>=?2) AND (?3='' OR substr(c.committed_at,1,10)<=?3) ORDER BY c.sequence DESC,r.id DESC")
        };
        let mut stmt = db.prepare(&sql)?;
        let mut rows = stmt.query(params![snapshot, q.date_from, q.date_to, latest])?;
        let mut cache = HashMap::new();
        while let Some(row) = rows.next()? {
            if cancelled.load(Ordering::Relaxed) {
                bail!("Search cancelled")
            }
            let resource: String = row.get(0)?;
            let version: i64 = row.get(2)?;
            let kind: String = row.get(3)?;
            let seq: i64 = row.get(5)?;
            let date: String = row.get(6)?;
            let present: bool = row.get(8)?;
            let identity = (account.id.clone(), resource.clone());
            if q.mode == "contacts" && seen.contains(&identity) {
                continue;
            }
            let event_kind = if kind == "deleted" {
                "removed"
            } else if version == 1 {
                "added"
            } else {
                "changed"
            };
            if q.mode == "changes" && !q.change_kind.is_empty() && q.change_kind != event_kind {
                continue;
            }
            let before: Option<Value> = row
                .get::<_, Option<String>>(7)?
                .map(|s| serde_json::from_str(&s))
                .transpose()?;
            let after = if kind == "deleted" {
                None
            } else {
                Some(serde_json::from_str::<Value>(&row.get::<_, String>(4)?)?)
            };
            let labels = labels_at(&db, seq, &mut cache)?;
            let previous: i64 = if q.mode == "changes" {
                db.query_row(
                    "SELECT COALESCE(MAX(sequence),0) FROM captures WHERE sequence<?1",
                    [seq],
                    |r| r.get(0),
                )?
            } else {
                seq
            };
            let old_labels = labels_at(&db, previous, &mut cache)?;
            let bf = fields(before.as_ref().unwrap_or(&Value::Null), &old_labels);
            let af = fields(after.as_ref().unwrap_or(&Value::Null), &labels);
            if q.mode == "changes"
                && q.changed_field != "any"
                && bf.get(&q.changed_field) == af.get(&q.changed_field)
            {
                continue;
            }
            let searchable: Vec<&String> = if q.mode == "changes" {
                bf.values().chain(af.values()).flatten().collect()
            } else {
                af.values().flatten().collect()
            };
            if !q.text.split_whitespace().all(|word| {
                searchable
                    .iter()
                    .any(|s| s.to_lowercase().contains(&word.to_lowercase()))
            }) {
                continue;
            }
            let mut reasons = Vec::new();
            let checks: Vec<bool> = q
                .rules
                .iter()
                .map(|r| {
                    let after_match = matches_rule(&af, r);
                    let before_match = matches_rule(&bf, r);
                    let matched = if q.mode == "contacts" {
                        after_match
                    } else {
                        match r.side.as_str() {
                            "before" => before_match,
                            "either" => before_match || after_match,
                            _ => after_match,
                        }
                    };
                    if matched {
                        let side = if q.mode == "changes"
                            && (r.side == "before"
                                || (r.side == "either" && before_match && !after_match))
                        {
                            "Before"
                        } else {
                            "Matched"
                        };
                        let selected = if side == "Before" { &bf } else { &af };
                        let mut vs = values(selected, r);
                        if !matches!(
                            r.operator.as_str(),
                            "present" | "missing" | "not_contains" | "not_equals"
                        ) && r.field != "custom"
                        {
                            vs.retain(|value| {
                                let mut single = Fields::new();
                                single.insert(
                                    if r.field == "any" {
                                        "name".into()
                                    } else {
                                        r.field.clone()
                                    },
                                    vec![value.clone()],
                                );
                                matches_rule(&single, r)
                            });
                        }
                        vs.truncate(3);
                        reasons.push(format!(
                            "{side} {} · {}{}",
                            r.field,
                            if vs.is_empty() {
                                "Not set".into()
                            } else {
                                vs.join("; ")
                            },
                            if matches!(r.operator.as_str(), "not_contains" | "not_equals") {
                                format!(" (excludes {})", r.value)
                            } else {
                                String::new()
                            }
                        ));
                    }
                    matched
                })
                .collect();
            if !checks.is_empty()
                && !(if q.match_mode == "all" {
                    checks.iter().all(|b| *b)
                } else {
                    checks.iter().any(|b| *b)
                })
            {
                continue;
            }
            if q.mode == "contacts" {
                seen.insert(identity);
            }
            if skipped < offset {
                skipped += 1;
                continue;
            }
            if hits.len() == 50 {
                return Ok(Page {
                    hits,
                    has_more: true,
                    offset,
                });
            }
            let display = after.as_ref().or(before.as_ref()).unwrap_or(&Value::Null);
            let display_name = column(display, "names", &["displayName"])
                .first()
                .cloned()
                .or_else(|| af.get("name").and_then(|v| v.first()).cloned())
                .or_else(|| {
                    column(display, "emailAddresses", &["value"])
                        .first()
                        .cloned()
                })
                .unwrap_or_else(|| resource.clone());
            if reasons.is_empty() {
                reasons.push(if !q.text.trim().is_empty() {
                    format!("Keywords: {}", q.text)
                } else if q.mode == "changes" {
                    format!("{event_kind} · {}", q.changed_field)
                } else {
                    "Matches the selected archive scope".into()
                });
            }
            let fields = if after.is_some() { af } else { bf };
            let avatar_data_url = thumbnail(
                store,
                &account,
                &db,
                if after.is_some() { seq } else { previous },
                &resource,
                display,
            );
            let before_sequence = before.as_ref().map(|_| previous);
            let mut combined = old_labels;
            combined.extend(labels);
            hits.push(Hit {
                account_id: account.id.clone(),
                account_email: account.email.clone(),
                resource_name: resource,
                display_name,
                sequence: seq,
                committed_at: date,
                version,
                kind: event_kind.into(),
                current: seq == latest && present,
                deleted: !present,
                reasons,
                fields,
                before,
                after,
                labels: combined,
                avatar_data_url,
                before_sequence,
            });
        }
    }
    Ok(Page {
        hits,
        has_more: false,
        offset,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::capture::{self, Scan};
    use serde_json::json;
    fn query(id: &str) -> Query {
        Query {
            account_id: Some(id.into()),
            mode: "contacts".into(),
            scope: "history".into(),
            sequence: None,
            text: String::new(),
            match_mode: "all".into(),
            rules: vec![],
            date_from: String::new(),
            date_to: String::new(),
            change_kind: String::new(),
            changed_field: "any".into(),
        }
    }
    fn rule(field: &str, operator: &str, value: &str) -> Rule {
        Rule {
            field: field.into(),
            operator: operator.into(),
            value: value.into(),
            side: "after".into(),
            custom_key: String::new(),
        }
    }
    fn run(store: &Store, q: &Query) -> Page {
        search(store, q, 0, Arc::new(AtomicBool::new(false))).unwrap()
    }
    fn scan(contacts: Vec<Value>, group_name: &str) -> Scan {
        Scan {
            contacts,
            groups: vec![
                json!({"resourceName":"contactGroups/team","name":group_name,"groupType":"USER_CONTACT_GROUP"}),
            ],
            media: vec![],
            next_sync_token: None,
            full_sync_at: None,
        }
    }
    fn alex(email: &str, label: bool) -> Value {
        json!({"resourceName":"people/alex","names":[{"displayName":"Alex"}],"emailAddresses":[{"value":email}],
        "memberships":if label{json!([{"contactGroupMembership":{"contactGroupResourceName":"contactGroups/team"}}])}else{json!([])}})
    }
    fn fixture() -> (tempfile::TempDir, Store, String) {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let a = store.add_account("search", "search@example.test").unwrap();
        capture::publish(&store,&a,scan(vec![alex("old@example.test",true),json!({"resourceName":"people/deleted","names":[{"displayName":"Deleted Person"}]})],"Friends"),"fixture").unwrap();
        capture::publish(
            &store,
            &a,
            scan(vec![alex("new@example.test", false)], "Team"),
            "fixture",
        )
        .unwrap();
        (temp, store, a.id)
    }
    #[test]
    fn uses_the_matching_snapshots_photo_and_rejects_corrupt_bytes() {
        use base64::{engine::general_purpose::STANDARD, Engine};
        use sha2::{Digest, Sha256};
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store.add_account("photos", "photos@example.test").unwrap();
        let media_dir = store.account_dir(&account.id).unwrap().join("media");
        std::fs::create_dir_all(&media_dir).unwrap();
        let mut hashes = Vec::new();
        for (email, color) in [
            ("old@example.test", [255, 0, 0]),
            ("new@example.test", [0, 0, 255]),
        ] {
            let bitmap = image::RgbImage::from_pixel(120, 120, image::Rgb(color));
            let mut bytes = std::io::Cursor::new(Vec::new());
            bitmap
                .write_to(&mut bytes, image::ImageFormat::Png)
                .unwrap();
            let bytes = bytes.into_inner();
            let hash = format!("{:x}", Sha256::digest(&bytes));
            std::fs::write(media_dir.join(format!("{hash}.png")), &bytes).unwrap();
            let mut contact = alex(email, false);
            contact["photos"] =
                json!([{"url":"https://example.test/contacts/photo","default":false}]);
            let mut snapshot = scan(vec![contact], "Friends");
            snapshot.media.push(crate::core::media::MediaObservation {
                resource_name: "people/alex".into(),
                source_url: "https://example.test/contacts/photo".into(),
                status: "available".into(),
                sha256: Some(hash.clone()),
                mime: Some("image/png".into()),
                byte_length: Some(bytes.len() as i64),
                retrieved_at: Some(chrono::Utc::now().to_rfc3339()),
            });
            capture::publish(&store, &account, snapshot, "fixture").unwrap();
            hashes.push(hash);
        }
        let mut q = query(&account.id);
        q.rules = vec![rule("email", "equals", "old@example.test")];
        let page = run(&store, &q);
        assert_eq!(page.hits[0].sequence, 1);
        let encoded = page.hits[0]
            .avatar_data_url
            .as_ref()
            .unwrap()
            .split(',')
            .nth(1)
            .unwrap();
        let decoded = image::load_from_memory(&STANDARD.decode(encoded).unwrap())
            .unwrap()
            .to_rgb8();
        assert_eq!(decoded.dimensions(), (96, 96));
        assert_eq!(decoded.get_pixel(0, 0).0, [255, 0, 0]);
        std::fs::write(media_dir.join(format!("{}.png", hashes[0])), b"corrupt").unwrap();
        assert!(run(&store, &q).hits[0].avatar_data_url.is_none());
    }
    #[test]
    fn finds_historical_values_and_deleted_contacts_without_duplicates() {
        let (_t, s, id) = fixture();
        let mut q = query(&id);
        q.rules = vec![rule("email", "contains", "old@example")];
        let page = run(&s, &q);
        assert_eq!(page.hits.len(), 1);
        assert_eq!(page.hits[0].sequence, 1);
        assert!(!page.hits[0].current);
        assert!(page.hits[0].reasons[0].contains("old@example.test"));
        q.rules.clear();
        let page = run(&s, &q);
        assert_eq!(page.hits.len(), 2);
        assert!(page
            .hits
            .iter()
            .any(|h| h.deleted && h.display_name == "Deleted Person"));
        q.scope = "latest".into();
        assert_eq!(run(&s, &q).hits.len(), 1);
    }
    #[test]
    fn conditions_match_the_same_snapshot_and_use_historical_label_names() {
        let (_t, s, id) = fixture();
        let mut q = query(&id);
        q.rules = vec![
            rule("label", "equals", "Friends"),
            rule("email", "contains", "new@example"),
        ];
        assert!(run(&s, &q).hits.is_empty());
        q.rules[1].value = "old@example".into();
        let page = run(&s, &q);
        assert_eq!(page.hits[0].sequence, 1);
        assert_eq!(page.hits[0].fields["label"], vec!["Friends"]);
        q.match_mode = "any".into();
        q.rules[1].value = "new@example".into();
        assert_eq!(run(&s, &q).hits[0].sequence, 2);
    }
    #[test]
    fn finds_changes_using_before_after_and_removed_events() {
        let (_t, s, id) = fixture();
        let mut q = query(&id);
        q.mode = "changes".into();
        q.changed_field = "email".into();
        q.change_kind = "changed".into();
        q.rules = vec![rule("email", "equals", "old@example.test")];
        q.rules[0].side = "before".into();
        let page = run(&s, &q);
        assert_eq!(page.hits.len(), 1);
        assert_eq!(page.hits[0].sequence, 2);
        assert!(page.hits[0].reasons[0].starts_with("Before"));
        q.rules[0].side = "after".into();
        assert!(run(&s, &q).hits.is_empty());
        q.rules.clear();
        q.changed_field = "any".into();
        q.change_kind = "removed".into();
        let page = run(&s, &q);
        assert_eq!(page.hits.len(), 1);
        assert!(page.hits[0].after.is_none());
    }
    #[test]
    fn label_renames_between_unchanged_contact_revisions_remain_searchable() {
        let temp = tempfile::tempdir().unwrap();
        let s = Store::new(temp.path().into()).unwrap();
        let a = s.add_account("labels", "labels@example.test").unwrap();
        capture::publish(
            &s,
            &a,
            scan(vec![alex("same@example.test", true)], "Old name"),
            "fixture",
        )
        .unwrap();
        capture::publish(
            &s,
            &a,
            scan(vec![alex("same@example.test", true)], "New name"),
            "fixture",
        )
        .unwrap();
        let mut q = query(&a.id);
        q.rules = vec![rule("label", "equals", "Old name")];
        assert_eq!(run(&s, &q).hits[0].sequence, 1);
        q.rules[0].value = "New name".into();
        assert_eq!(run(&s, &q).hits[0].sequence, 2);
    }
    #[test]
    fn paginates_and_limits_each_contact_to_one_newest_matching_capture() {
        let temp = tempfile::tempdir().unwrap();
        let s = Store::new(temp.path().into()).unwrap();
        let a = s.add_account("pages", "pages@example.test").unwrap();
        let contacts:Vec<Value>=(0..57).map(|i|json!({"resourceName":format!("people/{i}"),"names":[{"displayName":format!("Contact {i}")}]})).collect();
        capture::publish(&s, &a, scan(contacts.clone(), "First"), "fixture").unwrap();
        capture::publish(&s, &a, scan(contacts, "Second"), "fixture").unwrap();
        let q = query(&a.id);
        let first = run(&s, &q);
        assert_eq!(first.hits.len(), 50);
        assert!(first.has_more);
        assert!(first.hits.iter().all(|h| h.sequence == 2));
        let next = search(&s, &q, 50, Arc::new(AtomicBool::new(false))).unwrap();
        assert_eq!(next.hits.len(), 7);
        assert!(!next.has_more);
        assert!(next.hits.iter().all(|h| !first
            .hits
            .iter()
            .any(|f| f.resource_name == h.resource_name)));
    }
    #[test]
    fn matches_repeated_values_phone_formats_presence_and_named_custom_fields() {
        let f = fields(
            &json!({"emailAddresses":[{"value":"first@test"},{"value":"target@test"}],"phoneNumbers":[{"value":"+44 20 7946 1234"}],
            "userDefined":[{"key":"İD","value":"123"}],"photos":[{"url":"default","default":true}]}),
            &Labels::new(),
        );
        assert!(matches_rule(&f, &rule("email", "equals", "target@test")));
        assert!(matches_rule(&f, &rule("phone", "contains", "7946-1234")));
        assert!(matches_rule(&f, &rule("photo", "missing", "")));
        assert!(matches_rule(&f, &rule("birthday", "missing", "")));
        let mut r = rule("custom", "equals", "123");
        r.custom_key = "İD".into();
        assert!(matches_rule(&f, &r));
        assert!(matches_rule(&f, &rule("email", "not_contains", "gmail")));
        assert!(!matches_rule(
            &f,
            &rule("email", "not_equals", "target@test")
        ));
    }
    #[test]
    fn validates_requests_and_keeps_cancellation_isolated() {
        let (_t, s, id) = fixture();
        let mut q = query(&id);
        q.rules = vec![rule("email", "contains", "")];
        assert!(search(&s, &q, 0, Arc::new(AtomicBool::new(false))).is_err());
        q.rules.clear();
        q.date_from = "2026-11-10".into();
        q.date_to = "2026-11-01".into();
        assert!(search(&s, &q, 0, Arc::new(AtomicBool::new(false))).is_err());
        q.date_from.clear();
        q.date_to.clear();
        let request = uuid::Uuid::new_v4().to_string();
        let other = uuid::Uuid::new_v4().to_string();
        let flag = begin(&request).unwrap();
        let unrelated = begin(&other).unwrap();
        cancel(&request);
        assert!(flag.load(Ordering::Relaxed));
        assert!(!unrelated.load(Ordering::Relaxed));
        assert!(search(&s, &q, 0, flag).is_err());
        finish(&request);
        finish(&other);
    }
    #[test]
    fn history_date_filters_include_existing_revisions_and_accounts_remain_separate() {
        let (_t, s, id) = fixture();
        let db = s.open_db(&id).unwrap();
        db.execute(
            "UPDATE captures SET committed_at='2026-10-01T12:00:00Z' WHERE sequence=1",
            [],
        )
        .unwrap();
        db.execute(
            "UPDATE captures SET committed_at='2026-11-10T12:00:00Z' WHERE sequence=2",
            [],
        )
        .unwrap();
        let mut q = query(&id);
        q.date_from = "2026-11-01".into();
        assert!(run(&s, &q).hits.iter().all(|h| h.sequence == 2));
        let b = s.add_account("other", "other@example.test").unwrap();
        capture::publish(
            &s,
            &b,
            scan(vec![alex("private@test", false)], ""),
            "fixture",
        )
        .unwrap();
        q = query(&id);
        assert!(run(&s, &q).hits.iter().all(|h| h.account_id == id));
        q.account_id = None;
        assert_eq!(run(&s, &q).hits.len(), 3);
    }
}
