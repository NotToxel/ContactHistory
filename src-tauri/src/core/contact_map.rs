use crate::core::storage::{Account, Store};
use anyhow::{bail, Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{ImageFormat, ImageReader, Limits};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{Cursor, Read},
    sync::Mutex,
    time::{Duration, Instant},
};

static LOOKUP_GATE: Mutex<Option<Instant>> = Mutex::new(None);
const USER_AGENT: &str = "ContactHistory/0.4 (https://github.com/NotToxel/ContactHistory)";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Location {
    pub latitude: f64,
    pub longitude: f64,
    pub label: String,
    pub source: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LookupCandidate {
    #[serde(flatten)]
    pub location: Location,
    #[serde(default)]
    pub automatic: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub confidence: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub building_confidence: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub match_type: Option<String>,
}
#[derive(Serialize)]
pub struct AddressRow {
    pub resource_name: String,
    pub display_name: String,
    pub address: String,
    pub address_key: String,
    pub address_type: String,
    pub groups: Vec<String>,
    pub notes: String,
    pub location: Option<Location>,
    pub avatar: Option<String>,
}

pub fn snapshots(store: &Store, account: &Account) -> Result<Vec<crate::core::capture::Capture>> {
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    let mut stmt=db.prepare("SELECT sequence,started_at,committed_at,contact_count,group_count,media_complete FROM captures ORDER BY sequence")?;
    let rows = stmt
        .query_map([], |r| {
            Ok(crate::core::capture::Capture {
                sequence: r.get(0)?,
                started_at: r.get(1)?,
                committed_at: r.get(2)?,
                contact_count: r.get(3)?,
                group_count: r.get(4)?,
                media_complete: r.get(5)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows)
}

#[derive(Serialize)]
pub struct AddressObservation {
    pub sequence: i64,
    pub committed_at: String,
    pub addresses: Vec<AddressRow>,
}
pub fn history(
    store: &Store,
    account: &Account,
    resource: &str,
) -> Result<Vec<AddressObservation>> {
    let revisions = crate::core::capture::contact_history(store, account, resource)?;
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    prepare(&db)?;
    let mut result = Vec::new();
    for revision in revisions.into_iter().rev() {
        let mut addresses = Vec::new();
        let mut seen = std::collections::HashSet::new();
        if let Some(person) = revision.after {
            if let Some(items) = person.get("addresses").and_then(Value::as_array) {
                for item in items {
                    let address = address_text(item);
                    if address.is_empty() {
                        continue;
                    }
                    let key = address_key(&address);
                    let kind = item
                        .get("type")
                        .and_then(Value::as_str)
                        .filter(|s| !s.is_empty())
                        .unwrap_or("other")
                        .to_string();
                    if !seen.insert((key.clone(), kind.clone())) {
                        continue;
                    }
                    let location=db.query_row("SELECT latitude,longitude,label,source FROM address_locations WHERE address_key=?1",[&key],|r|Ok(Location{latitude:r.get(0)?,longitude:r.get(1)?,label:r.get(2)?,source:r.get(3)?})).optional()?;
                    addresses.push(AddressRow {
                        resource_name: resource.into(),
                        display_name: person
                            .pointer("/names/0/displayName")
                            .and_then(Value::as_str)
                            .unwrap_or("Unnamed contact")
                            .into(),
                        address,
                        address_key: key,
                        address_type: kind,
                        groups: vec![],
                        notes: String::new(),
                        location,
                        avatar: None,
                    });
                }
            }
        }
        // Only address transitions, not unrelated edits. Keep disappearance
        // observations so a route never bridges a deleted/missing interval.
        let keys = |rows: &Vec<AddressRow>| {
            let mut k = rows
                .iter()
                .map(|r| (&r.address_key, &r.address_type))
                .collect::<Vec<_>>();
            k.sort();
            k.into_iter()
                .map(|(a, b)| (a.clone(), b.clone()))
                .collect::<Vec<_>>()
        };
        if result
            .last()
            .is_some_and(|prior: &AddressObservation| keys(&prior.addresses) == keys(&addresses))
        {
            continue;
        }
        result.push(AddressObservation {
            sequence: revision.sequence,
            committed_at: revision.committed_at,
            addresses,
        });
    }
    Ok(result)
}

fn prepare(db: &Connection) -> Result<()> {
    // Supplemental local annotations: captured contact evidence is never changed.
    // The regular SQLite backup includes these tables automatically.
    db.execute_batch("CREATE TABLE IF NOT EXISTS address_locations(address_key TEXT PRIMARY KEY, latitude REAL NOT NULL, longitude REAL NOT NULL, label TEXT NOT NULL, source TEXT NOT NULL); CREATE TABLE IF NOT EXISTS address_lookup_cache(cache_key TEXT PRIMARY KEY, candidates TEXT NOT NULL);")?;
    Ok(())
}

pub fn address_key(address: &str) -> String {
    let normal = address
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    format!("{:x}", Sha256::digest(normal.as_bytes()))
}

fn address_text(value: &Value) -> String {
    if let Some(formatted) = value
        .get("formattedValue")
        .and_then(Value::as_str)
        .filter(|s| !s.trim().is_empty())
    {
        return formatted.trim().into();
    }
    [
        "poBox",
        "streetAddress",
        "extendedAddress",
        "city",
        "region",
        "postalCode",
        "country",
    ]
    .iter()
    .filter_map(|key| value.get(key).and_then(Value::as_str))
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .collect::<Vec<_>>()
    .join(", ")
}

fn valid_location(location: &Location) -> bool {
    location.latitude.is_finite()
        && location.longitude.is_finite()
        && (-90.0..=90.0).contains(&location.latitude)
        && (-180.0..=180.0).contains(&location.longitude)
        && location.label.len() <= 2048
        && location.source.len() <= 512
}

pub fn save_location(
    store: &Store,
    account: &Account,
    address: &str,
    location: Option<Location>,
) -> Result<()> {
    if address.trim().is_empty() || address.len() > 4096 {
        bail!("Enter an address of up to 4096 characters");
    }
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    prepare(&db)?;
    let key = address_key(address);
    if let Some(location) = location {
        if location.source.starts_with("Google Maps") {
            bail!("Google Maps results are session-only and cannot be saved in the permanent archive");
        }
        if !valid_location(&location) {
            bail!("Enter valid latitude and longitude");
        }
        db.execute("INSERT INTO address_locations(address_key,latitude,longitude,label,source) VALUES(?1,?2,?3,?4,?5) ON CONFLICT(address_key) DO UPDATE SET latitude=excluded.latitude,longitude=excluded.longitude,label=excluded.label,source=excluded.source", params![key,location.latitude,location.longitude,location.label,location.source])?;
    } else {
        db.execute("DELETE FROM address_locations WHERE address_key=?1", [key])?;
    }
    Ok(())
}

fn thumbnail(store: &Store, account: &Account, hash: &str, mime: &str) -> Option<String> {
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let extension = match mime {
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "image/webp" => "webp",
        "image/gif" => "gif",
        _ => return None,
    };
    let path = store
        .account_dir(&account.id)
        .ok()?
        .join("media")
        .join(format!("{hash}.{extension}"));
    if fs::metadata(&path).ok()?.len() > 20 * 1024 * 1024 {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    if format!("{:x}", Sha256::digest(&bytes)) != hash {
        return None;
    }
    let mut reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(160 * 1024 * 1024);
    reader.limits(limits);
    let image = reader.decode().ok()?.thumbnail(80, 80);
    let mut output = Cursor::new(Vec::new());
    image.write_to(&mut output, ImageFormat::Png).ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        STANDARD.encode(output.into_inner())
    ))
}

pub fn snapshot(store: &Store, account: &Account, sequence: i64) -> Result<Vec<AddressRow>> {
    if sequence < 1 {
        bail!("Choose a valid snapshot");
    }
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    prepare(&db)?;
    let exists: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM captures WHERE sequence=?1)",
        [sequence],
        |r| r.get(0),
    )?;
    if !exists {
        bail!("This snapshot is no longer available");
    }
    let mut stmt=db.prepare("SELECT i.resource_name,o.payload FROM capture_contacts c JOIN contact_identities i ON i.id=c.contact_id JOIN contact_revisions r ON r.id=c.revision_id JOIN captures p ON p.sequence=c.capture_sequence JOIN raw_observations o ON o.run_id=p.run_id AND o.resource_name=i.resource_name WHERE c.capture_sequence=?1 AND r.kind='present' ORDER BY i.resource_name")?;
    let people = stmt
        .query_map([sequence], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut media=db.prepare("SELECT o.resource_name,o.source_url,COALESCE(o.sha256,j.sha256),m.mime FROM captures c JOIN observation_media o ON o.run_id=c.run_id LEFT JOIN media_jobs j ON j.run_id=o.run_id AND j.resource_name=o.resource_name AND j.source_url=o.source_url AND j.status='available' JOIN media_objects m ON m.sha256=COALESCE(o.sha256,j.sha256) WHERE c.sequence=?1 AND (o.status='available' OR j.status='available') ORDER BY o.resource_name,o.source_url")?;
    let mut photo_objects: HashMap<String, Vec<(String, String, String)>> = HashMap::new();
    for row in media.query_map([sequence], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, String>(3)?,
        ))
    })? {
        let (resource, url, hash, mime) = row?;
        photo_objects
            .entry(resource)
            .or_default()
            .push((url, hash, mime));
    }
    let mut image_cache: HashMap<String, Option<String>> = HashMap::new();
    let mut result = Vec::new();
    for (resource, payload) in people {
        let person: Value = serde_json::from_str(&payload)?;
        let Some(addresses) = person.get("addresses").and_then(Value::as_array) else {
            continue;
        };
        let preferred = person
            .get("photos")
            .and_then(Value::as_array)
            .and_then(|photos| {
                photos
                    .iter()
                    .filter(|p| p.get("default").and_then(Value::as_bool) != Some(true))
                    .min_by_key(|p| {
                        if p.pointer("/metadata/source/type").and_then(Value::as_str)
                            == Some("CONTACT")
                        {
                            0
                        } else {
                            1
                        }
                    })
                    .and_then(|p| p.get("url"))
                    .and_then(Value::as_str)
            });
        let avatar = photo_objects
            .get(&resource)
            .and_then(|photos| photos.iter().find(|p| Some(p.0.as_str()) == preferred))
            .and_then(|(_, hash, mime)| {
                image_cache
                    .entry(hash.clone())
                    .or_insert_with(|| thumbnail(store, account, hash, mime))
                    .clone()
            });
        let display_name = person
            .pointer("/names/0/displayName")
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty())
            .unwrap_or("Unnamed contact")
            .to_string();
        let groups = person
            .get("memberships")
            .and_then(Value::as_array)
            .map(|values| {
                values
                    .iter()
                    .filter_map(|v| {
                        v.pointer("/contactGroupMembership/contactGroupResourceName")
                            .and_then(Value::as_str)
                            .map(str::to_owned)
                    })
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let notes = person
            .get("biographies")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(|v| v.get("value").and_then(Value::as_str))
                    .collect::<Vec<_>>()
                    .join("\n")
            })
            .unwrap_or_default();
        let mut seen = std::collections::HashSet::new();
        for address in addresses {
            let text = address_text(address);
            if text.is_empty() {
                continue;
            }
            let key = address_key(&text);
            let kind = address
                .get("type")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty())
                .unwrap_or("other")
                .to_string();
            if !seen.insert((key.clone(), kind.clone())) {
                continue;
            }
            let location=db.query_row("SELECT latitude,longitude,label,source FROM address_locations WHERE address_key=?1",[&key],|r|Ok(Location{latitude:r.get(0)?,longitude:r.get(1)?,label:r.get(2)?,source:r.get(3)?})).optional()?;
            result.push(AddressRow {
                resource_name: resource.clone(),
                display_name: display_name.clone(),
                address: text,
                address_key: key,
                address_type: kind,
                groups: groups.clone(),
                notes: notes.clone(),
                location,
                avatar: avatar.clone(),
            });
        }
    }
    result.sort_by(|a, b| {
        a.display_name
            .to_lowercase()
            .cmp(&b.display_name.to_lowercase())
            .then(a.address.cmp(&b.address))
    });
    Ok(result)
}

pub fn regeneration_addresses(store: &Store, account: &Account) -> Result<Vec<AddressRow>> {
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    prepare(&db)?;
    // Stream committed observations without loading or decoding any contact photos.
    let mut stmt = db.prepare("SELECT i.resource_name,o.payload FROM capture_contacts c JOIN contact_identities i ON i.id=c.contact_id JOIN contact_revisions r ON r.id=c.revision_id JOIN captures p ON p.sequence=c.capture_sequence JOIN raw_observations o ON o.run_id=p.run_id AND o.resource_name=i.resource_name WHERE r.kind='present' ORDER BY c.capture_sequence DESC")?;
    let observations = stmt.query_map([], |row| Ok((row.get::<_,String>(0)?,row.get::<_,String>(1)?)))?;
    let mut addresses = HashMap::new();
    for observation in observations {
        let (resource_name,payload) = observation?;
        let person:Value=serde_json::from_str(&payload)?;
        if let Some(items)=person.get("addresses").and_then(Value::as_array) {
            for item in items {
                let address=address_text(item); if address.is_empty(){continue;}
                let key=address_key(&address); if addresses.contains_key(&key){continue;}
                let location=db.query_row("SELECT latitude,longitude,label,source FROM address_locations WHERE address_key=?1",[&key],|row|Ok(Location{latitude:row.get(0)?,longitude:row.get(1)?,label:row.get(2)?,source:row.get(3)?})).optional()?;
                addresses.insert(key.clone(),AddressRow{resource_name:resource_name.clone(),display_name:person.pointer("/names/0/displayName").and_then(Value::as_str).unwrap_or("Unnamed contact").into(),address,address_key:key,address_type:item.get("type").and_then(Value::as_str).filter(|kind|!kind.is_empty()).unwrap_or("other").into(),groups:vec![],notes:String::new(),location,avatar:None});
            }
        }
    }
    let mut result=addresses.into_values().collect::<Vec<_>>();
    result.sort_by(|a,b|a.address_key.cmp(&b.address_key));
    Ok(result)
}

pub fn lookup(
    store: &Store,
    account: &Account,
    address: &str,
    endpoint: &str,
    refresh: bool,
) -> Result<Vec<LookupCandidate>> {
    if address.trim().is_empty() || address.len() > 4096 {
        bail!("Enter an address of up to 4096 characters");
    }
    let mut url = url::Url::parse(endpoint).map_err(|_| anyhow::anyhow!("Enter a valid lookup API URL"))?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        bail!("Use an HTTPS lookup API URL without credentials");
    }
    // Explicitly reject a public service with incompatible API/usage terms.
    if url.host_str() == Some("nominatim.openstreetmap.org") {
        bail!("Choose a Photon-compatible provider, not Nominatim");
    }
    let maptiler = url.host_str() == Some("api.maptiler.com");
    let geoapify = url.host_str() == Some("api.geoapify.com");
    let api_key = url.query_pairs().find(|(k, _)| k == if geoapify { "apiKey" } else { "key" }).map(|(_, v)| v.into_owned());
    let country = url.query_pairs().find(|(k, _)| k == "country").map(|(_, v)| v.to_lowercase()).unwrap_or_default();
    if !country.is_empty() && (country.len() != 2 || !country.bytes().all(|b| b.is_ascii_alphabetic())) {
        bail!("Use a two-letter country code, such as GB or US, or leave it empty");
    }
    if (maptiler || geoapify) && api_key.as_ref().is_none_or(|key| key.trim().is_empty()) {
        bail!("Enter your address search API key in Map settings");
    }
    url.set_query(None);
    url.set_fragment(None);
    let cache_key = format!("v4:{}:{}:{}", url, country, address_key(address));
    let db = store.open_db(&account.id)?;
    store.verify(account, &db)?;
    prepare(&db)?;
    let cached: Option<String> = db
        .query_row(
            "SELECT candidates FROM address_lookup_cache WHERE cache_key=?1",
            [&cache_key],
            |r| r.get(0),
        )
        .optional()?;
    if let Some(cached) = cached.filter(|_| !refresh) {
        return Ok(serde_json::from_str(&cached)?);
    }
    // Serialize lookups across windows and keep the public Photon service manual.
    let mut gate = LOOKUP_GATE
        .lock()
        .map_err(|_| anyhow::anyhow!("Address lookup unavailable"))?;
    // Another window/request may have filled the cache while we waited.
    // Check under the same gate that protects the request and cache write.
    if !refresh {
        let cached: Option<String> = db.query_row(
            "SELECT candidates FROM address_lookup_cache WHERE cache_key=?1",
            [&cache_key], |r| r.get(0),
        ).optional()?;
        if let Some(cached) = cached {
            return Ok(serde_json::from_str(&cached)?);
        }
    }
    if let Some(last) = *gate {
        let remaining = Duration::from_millis(1100).saturating_sub(last.elapsed());
        std::thread::sleep(remaining);
    }
    *gate = Some(Instant::now());
    let url = provider_request(url, address, api_key.as_deref().unwrap_or_default(), &country)?;
    let client = reqwest::blocking::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .build()?;
    // reqwest errors can include the full request URL (key and private address).
    let response = client.get(url).send().map_err(|_| anyhow::anyhow!("Could not reach the address provider. Check your connection and try again."))?;
    if !response.status().is_success() {
        bail!("Address provider returned HTTP {}. Check your API key and usage allowance.", response.status().as_u16());
    }
    let mut bytes = Vec::new();
    response.take(2 * 1024 * 1024 + 1).read_to_end(&mut bytes)?;
    if bytes.len() > 2 * 1024 * 1024 {
        bail!("Address lookup response was too large");
    }
    let body: Value = serde_json::from_slice(&bytes)?;
    let features = body
        .get("features")
        .and_then(Value::as_array)
        .context("This provider did not return geocoding results")?;
    let candidates = if geoapify { parse_geoapify_candidates(features) } else { parse_candidates(features, maptiler, endpoint) };
    db.execute("INSERT INTO address_lookup_cache(cache_key,candidates) VALUES(?1,?2) ON CONFLICT(cache_key) DO UPDATE SET candidates=excluded.candidates",params![cache_key,serde_json::to_string(&candidates)?])?;
    Ok(candidates)
}

// Keep request construction testable without sending contact data over the network.
fn provider_request(mut url: url::Url, address: &str, api_key: &str, country: &str) -> Result<url::Url> {
    match url.host_str() {
        Some("api.maptiler.com") => {
            url.set_path("/geocoding/");
            url.path_segments_mut().map_err(|_| anyhow::anyhow!("Invalid geocoding URL"))?
                .pop_if_empty().push(&format!("{address}.json"));
            url.query_pairs_mut().append_pair("key", api_key)
                .append_pair("autocomplete", "false").append_pair("limit", "5");
            if !country.is_empty() { url.query_pairs_mut().append_pair("country", country); }
        }
        Some("api.geoapify.com") => {
            url.set_path("/v1/geocode/search");
            url.query_pairs_mut().append_pair("apiKey", api_key)
                .append_pair("text", address).append_pair("format", "geojson").append_pair("limit", "5");
            if !country.is_empty() { url.query_pairs_mut().append_pair("filter", &format!("countrycode:{country}")); }
        }
        _ => { url.query_pairs_mut().append_pair("q", address).append_pair("limit", "5"); }
    }
    Ok(url)
}

fn parse_geoapify_candidates(features: &[Value]) -> Vec<LookupCandidate> {
    features.iter().take(5).enumerate().filter_map(|(index, feature)| {
        let longitude = feature.pointer("/geometry/coordinates/0")?.as_f64()?;
        let latitude = feature.pointer("/geometry/coordinates/1")?.as_f64()?;
        let label = feature.pointer("/properties/formatted")?.as_str()?.to_string();
        let confidence = feature.pointer("/properties/rank/confidence").and_then(Value::as_f64).unwrap_or(0.0);
        let building = feature.pointer("/properties/result_type").and_then(Value::as_str) == Some("building");
        let competing = features.iter().skip(1).any(|other| other.pointer("/properties/rank/confidence").and_then(Value::as_f64).unwrap_or(0.0) > confidence - 0.15);
        let location = Location { latitude, longitude, label, source: "Geoapify · https://www.geoapify.com/ · © OpenStreetMap contributors".into() };
        valid_location(&location).then_some(LookupCandidate { location, automatic: index == 0 && building && confidence >= 0.9 && !competing,
            result_type: feature.pointer("/properties/result_type").and_then(Value::as_str).map(str::to_owned),
            confidence: feature.pointer("/properties/rank/confidence").and_then(Value::as_f64),
            building_confidence: feature.pointer("/properties/rank/confidence_building_level").and_then(Value::as_f64),
            match_type: feature.pointer("/properties/rank/match_type").and_then(Value::as_str).map(str::to_owned),
        })
    }).collect()
}

fn parse_candidates(features: &[Value], maptiler: bool, endpoint: &str) -> Vec<LookupCandidate> {
    let candidates = features
        .iter()
        .take(5)
        .filter_map(|feature| {
            let coordinates = feature.pointer("/geometry/coordinates")?.as_array()?;
            let longitude = coordinates.first()?.as_f64()?;
            let latitude = coordinates.get(1)?.as_f64()?;
            let label = if maptiler {
                feature.get("place_name")?.as_str()?.to_string()
            } else { let properties = feature.get("properties")?;
              [
                "name",
                "housenumber",
                "street",
                "postcode",
                "city",
                "state",
                "country",
            ]
            .iter()
            .filter_map(|key| properties.get(key).and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join(", ") };
            let location = Location {
                latitude,
                longitude,
                label,
                source: if maptiler { "MapTiler · https://www.maptiler.com/copyright/ · © OpenStreetMap contributors".into() } else { endpoint.to_string() },
            };
            // A city/street centroid must never masquerade as a home address.
            let address_match = feature.get("place_type").and_then(Value::as_array)
                .is_some_and(|types| types.iter().any(|kind| kind.as_str() == Some("address")));
            let relevance = feature.get("relevance").and_then(Value::as_f64).unwrap_or(0.0);
            let competing = features.iter().skip(1).any(|other|
                other.get("relevance").and_then(Value::as_f64).unwrap_or(0.0) > relevance - 0.15);
            valid_location(&location).then_some(LookupCandidate { location,
                automatic: maptiler && std::ptr::eq(feature, &features[0]) && address_match && relevance >= 0.95 && !competing,
                result_type: if maptiler { feature.pointer("/place_type/0") } else { feature.pointer("/properties/type") }.and_then(Value::as_str).map(str::to_owned),
                confidence: None, building_confidence: None, match_type: None,
            })
        })
        .collect::<Vec<_>>();
    candidates
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::{
        capture::{publish, Scan},
        media::MediaObservation,
    };
    use serde_json::json;

    #[test]
    fn google_coordinates_cannot_enter_the_permanent_archive() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store.add_account("google-session-test", "session@example.test").unwrap();
        let location = Location { latitude:51.5,longitude:-0.1,label:"Temporary result".into(),source:"Google Maps · session only".into() };
        assert!(save_location(&store,&account,"10 Example Road",Some(location)).is_err());
        let db=store.open_db(&account.id).unwrap();
        let count:i64=db.query_row("SELECT COUNT(*) FROM address_locations",[],|row|row.get(0)).unwrap();
        assert_eq!(count,0);
    }

    #[test]
    fn regeneration_streams_distinct_historical_addresses_without_photos() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store.add_account("regeneration-test", "regen@example.test").unwrap();
        fixture(&store,&account,vec![person(json!([{"formattedValue":"10 Old Road","type":"home"},{"formattedValue":"20 Office Road","type":"work"}]))],vec![]);
        fixture(&store,&account,vec![person(json!([{"formattedValue":"11 New Road","type":"home"},{"formattedValue":"20 Office Road","type":"work"}]))],vec![]);
        save_location(&store,&account,"10 Old Road",Some(Location{latitude:51.5,longitude:-0.1,label:"Manual correction".into(),source:"manual".into()})).unwrap();
        let rows = regeneration_addresses(&store,&account).unwrap();
        assert_eq!(rows.len(),3);
        assert!(rows.iter().all(|row|row.avatar.is_none()));
        assert_eq!(rows.iter().find(|row|row.address=="10 Old Road").unwrap().location.as_ref().unwrap().source,"manual");
        let other = store.add_account("regeneration-other", "other@example.test").unwrap();
        assert!(regeneration_addresses(&store,&other).unwrap().is_empty());
    }

    #[test]
    fn provider_request_preserves_the_exact_address_and_country_filter() {
        let address = "Flat 2/3, 10 King's Road & Mews\nMontréal, H2X 1Y4 #5";
        let url = provider_request(url::Url::parse("https://api.geoapify.com/").unwrap(), address, "synthetic&key", "ca").unwrap();
        let params: HashMap<_, _> = url.query_pairs().into_owned().collect();
        assert_eq!(url.path(), "/v1/geocode/search");
        assert_eq!(params["text"], address);
        assert_eq!(params["filter"], "countrycode:ca");
        assert_eq!(params["apiKey"], "synthetic&key");
        assert_eq!(params["limit"], "5");
        assert_eq!(params.len(), 5);
        let unrestricted = provider_request(url::Url::parse("https://api.geoapify.com/").unwrap(), address, "key", "").unwrap();
        assert!(!unrestricted.query_pairs().any(|(key, _)| key == "filter"));
    }

    #[test]
    fn formatted_address_takes_precedence_over_structured_fields() {
        assert_eq!(address_text(&serde_json::json!({"formattedValue":"  10 Road\nLondon  ","country":"United Kingdom","postalCode":"SW1A 1AA"})), "10 Road\nLondon");
    }

    #[test]
    fn geoapify_results_preserve_address_and_require_building_confidence_for_strict_matching() {
        let feature = json!({"geometry":{"coordinates":[-0.12,51.5]},"properties":{"formatted":"10 Example Road, London","result_type":"building","rank":{"confidence":1.0}}});
        let candidates = parse_geoapify_candidates(&[feature.clone()]);
        assert_eq!(candidates[0].location.label, "10 Example Road, London");
        assert!(candidates[0].automatic);
        assert!(candidates[0].location.source.starts_with("Geoapify"));
        assert_eq!(candidates[0].confidence, Some(1.0));
        assert_eq!(candidates[0].result_type.as_deref(), Some("building"));
        assert_eq!(candidates[0].building_confidence, None);
        let mut detailed = feature.clone();
        detailed["properties"]["rank"]["confidence_building_level"] = json!(0.6);
        detailed["properties"]["rank"]["match_type"] = json!("full_match");
        let detailed = parse_geoapify_candidates(&[detailed]);
        assert_eq!(detailed[0].building_confidence, Some(0.6));
        assert_eq!(detailed[0].match_type.as_deref(), Some("full_match"));
        assert!(parse_geoapify_candidates(&[feature.clone(),feature.clone()]).iter().all(|candidate| !candidate.automatic));
        let mut street = feature;
        street["properties"]["result_type"] = json!("street");
        assert!(!parse_geoapify_candidates(&[street])[0].automatic);
    }

    #[test]
    fn maptiler_only_automatically_places_unambiguous_address_results() {
        let address = json!({"geometry":{"coordinates":[-0.1,51.5]},"place_name":"10 High Street, London","place_type":["address"],"relevance":1.0});
        let parsed = parse_candidates(&[address.clone()], true, "https://api.maptiler.com/geocoding/?key=secret");
        assert!(parsed[0].automatic);
        assert_eq!(parsed[0].location.latitude, 51.5);
        assert!(!serde_json::to_string(&parsed).unwrap().contains("secret"));
        let mut city = address.clone();
        city["place_type"] = json!(["municipality"]);
        assert!(!parse_candidates(&[city], true, "")[0].automatic);
        assert!(parse_candidates(&[address.clone(), address.clone()], true, "").iter().all(|r| !r.automatic));
        let mut uncertain = address.clone();
        uncertain["relevance"] = json!(0.7);
        assert!(!parse_candidates(&[uncertain], true, "")[0].automatic);
        let mut invalid = address;
        invalid["geometry"]["coordinates"] = json!([181, 0]);
        assert!(parse_candidates(&[invalid], true, "").is_empty());
        let photon = json!({"geometry":{"coordinates":[0,51]},"properties":{"street":"High St","city":"London"}});
        let parsed = parse_candidates(&[photon], false, "https://photon.komoot.io/api/");
        assert_eq!(parsed[0].location.label, "High St, London");
        assert!(!parsed[0].automatic);
    }

    fn fixture(
        store: &Store,
        account: &Account,
        contacts: Vec<Value>,
        media: Vec<MediaObservation>,
    ) -> i64 {
        publish(
            store,
            account,
            Scan {
                contacts,
                groups: vec![],
                next_sync_token: None,
                full_sync_at: None,
                media,
            },
            "fixture",
        )
        .unwrap()
        .sequence
    }

    fn person(addresses: Value) -> Value {
        json!({"resourceName":"people/map-fixture","names":[{"displayName":"Map fixture"}],"addresses":addresses})
    }

    #[test]
    fn map_snapshot_preserves_historical_addresses_types_and_account_boundaries() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store
            .add_account("map-history-a", "a@example.test")
            .unwrap();
        let other = store
            .add_account("map-history-b", "b@example.test")
            .unwrap();
        let mut old = person(json!([
            {"formattedValue":"10 Old Street\nYork","type":"home"},
            {"streetAddress":"20 Office Road","city":"Leeds","type":"work"},
            {"formattedValue":"30 Studio Lane","type":"studio"}
        ]));
        old["names"] = json!([{"displayName":"Earlier name"}]);
        old["biographies"] = json!([{"value":"Earlier notes"}]);
        old["memberships"] = json!([{"contactGroupMembership":{"contactGroupResourceName":"contactGroups/old-label"}}]);
        let first = fixture(&store, &account, vec![old], vec![]);
        fixture(
            &store,
            &account,
            vec![person(
                json!([{"formattedValue":"99 New Street","type":"home"}]),
            )],
            vec![],
        );
        let other_seq = fixture(
            &store,
            &other,
            vec![person(
                json!([{"formattedValue":"10 Old Street\nYork","type":"home"}]),
            )],
            vec![],
        );
        save_location(
            &store,
            &account,
            "10 Old Street\nYork",
            Some(Location {
                latitude: 0.0,
                longitude: 0.0,
                label: "User-chosen pin".into(),
                source: "manual".into(),
            }),
        )
        .unwrap();
        let old_rows = snapshot(&store, &account, first).unwrap();
        assert_eq!(old_rows.len(), 3);
        assert!(old_rows
            .iter()
            .all(|r| r.display_name == "Earlier name" && r.notes == "Earlier notes"));
        assert!(old_rows
            .iter()
            .all(|r| r.groups == vec!["contactGroups/old-label"]));
        let home = old_rows.iter().find(|r| r.address_type == "home").unwrap();
        assert_eq!(home.address, "10 Old Street\nYork");
        assert_eq!(home.location.as_ref().unwrap().latitude, 0.0);
        assert_eq!(home.location.as_ref().unwrap().longitude, 0.0);
        assert_eq!(
            old_rows
                .iter()
                .find(|r| r.address_type == "work")
                .unwrap()
                .address,
            "20 Office Road, Leeds"
        );
        assert!(old_rows.iter().any(|r| r.address_type == "studio"));
        let other_rows = snapshot(&store, &other, other_seq).unwrap();
        assert!(
            other_rows[0].location.is_none(),
            "local pins never leak across accounts sharing an address"
        );
        assert!(snapshot(&store, &other, 9999).is_err());
        assert!(snapshot(&store, &account, 0).is_err());
    }

    #[test]
    fn map_history_keeps_missing_and_deleted_intervals_without_unrelated_transitions() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store.add_account("map-gaps", "gaps@example.test").unwrap();
        let a = person(json!([{"formattedValue":"A Street","type":"home"}]));
        let b = person(json!([{"formattedValue":"B Street","type":"home"}]));
        let first = fixture(&store, &account, vec![a.clone()], vec![]);
        let mut unrelated = a.clone();
        unrelated["nicknames"] = json!([{"value":"Nickname only"}]);
        fixture(&store, &account, vec![unrelated], vec![]);
        let moved = fixture(&store, &account, vec![b], vec![]);
        let missing = fixture(&store, &account, vec![person(json!([]))], vec![]);
        let returned = fixture(&store, &account, vec![a.clone()], vec![]);
        let deleted = fixture(&store, &account, vec![], vec![]);
        let recreated = fixture(&store, &account, vec![a], vec![]);
        let events = history(&store, &account, "people/map-fixture").unwrap();
        assert_eq!(
            events.iter().map(|r| r.sequence).collect::<Vec<_>>(),
            vec![first, moved, missing, returned, deleted, recreated]
        );
        assert_eq!(events[0].addresses[0].address, "A Street");
        assert_eq!(events[1].addresses[0].address, "B Street");
        assert!(events[2].addresses.is_empty());
        assert!(events[4].addresses.is_empty());
        assert_eq!(events[5].addresses[0].address, "A Street");
        let other = store
            .add_account("map-gaps-other", "other@example.test")
            .unwrap();
        assert!(history(&store, &other, "people/map-fixture")
            .unwrap()
            .is_empty());
    }

    #[test]
    fn map_snapshot_avatar_uses_only_the_selected_snapshot_preserved_bytes() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store
            .add_account("map-avatars", "avatars@example.test")
            .unwrap();
        let mut contact = person(json!([{"formattedValue":"A Street","type":"home"}]));
        contact["photos"] = json!([{"url":"https://example.test/old","default":false,"metadata":{"source":{"type":"CONTACT"}}}]);
        let old = fixture(
            &store,
            &account,
            vec![contact.clone()],
            vec![MediaObservation {
                resource_name: "people/map-fixture".into(),
                source_url: "https://example.test/old".into(),
                status: "failed".into(),
                sha256: None,
                mime: None,
                byte_length: None,
                retrieved_at: None,
            }],
        );
        let image = image::RgbImage::from_pixel(4, 4, image::Rgb([50, 100, 150]));
        let mut output = Cursor::new(Vec::new());
        image.write_to(&mut output, ImageFormat::Png).unwrap();
        let bytes = output.into_inner();
        let hash = format!("{:x}", Sha256::digest(&bytes));
        let path = store
            .account_dir(&account.id)
            .unwrap()
            .join("media")
            .join(format!("{hash}.png"));
        fs::write(&path, &bytes).unwrap();
        contact["photos"][0]["url"] = json!("https://example.test/new");
        let new = fixture(
            &store,
            &account,
            vec![contact],
            vec![MediaObservation {
                resource_name: "people/map-fixture".into(),
                source_url: "https://example.test/new".into(),
                status: "available".into(),
                sha256: Some(hash),
                mime: Some("image/png".into()),
                byte_length: Some(bytes.len() as i64),
                retrieved_at: Some("2026-11-11T00:00:00Z".into()),
            }],
        );
        assert!(
            snapshot(&store, &account, old).unwrap()[0].avatar.is_none(),
            "a missing old image must never use a later image"
        );
        assert!(snapshot(&store, &account, new).unwrap()[0]
            .avatar
            .as_ref()
            .unwrap()
            .starts_with("data:image/png;base64,"));
        fs::write(path, b"corrupted image").unwrap();
        assert!(
            snapshot(&store, &account, new).unwrap()[0].avatar.is_none(),
            "corrupted bytes must not be rendered"
        );
    }

    #[test]
    fn map_snapshots_lists_the_full_archive_beyond_the_regular_picker_limit() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store
            .add_account("map-many-snapshots", "many@example.test")
            .unwrap();
        for _ in 0..205 {
            fixture(
                &store,
                &account,
                vec![person(json!([{"formattedValue":"A Street"}]))],
                vec![],
            );
        }
        let all = snapshots(&store, &account).unwrap();
        assert_eq!(all.len(), 205);
        assert_eq!(all.first().unwrap().sequence, 1);
        assert_eq!(all.last().unwrap().sequence, 205);
        assert_eq!(
            history(&store, &account, "people/map-fixture")
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn map_history_deduplicates_addresses_and_normalizes_missing_or_blank_types() {
        let temp = tempfile::tempdir().unwrap();
        let store = Store::new(temp.path().into()).unwrap();
        let account = store
            .add_account("map-duplicates", "duplicates@example.test")
            .unwrap();
        fixture(
            &store,
            &account,
            vec![person(
                json!([{"formattedValue":"A Street"},{"formattedValue":"A Street"}]),
            )],
            vec![],
        );
        fixture(
            &store,
            &account,
            vec![person(json!([{"formattedValue":"A Street","type":""}]))],
            vec![],
        );
        let rows = history(&store, &account, "people/map-fixture").unwrap();
        assert_eq!(
            rows.len(),
            1,
            "removing redundant copies or blank type metadata is not a move"
        );
        assert_eq!(rows[0].addresses.len(), 1);
        assert_eq!(rows[0].addresses[0].address_type, "other");
    }
    #[test]
    fn stable_address_keys_preserve_meaning() {
        assert_eq!(
            address_key(" 10 High St\n London "),
            address_key("10 HIGH St London")
        );
        assert_ne!(address_key("10 High St"), address_key("11 High St"));
    }
    #[test]
    fn structured_addresses_and_zero_coordinates() {
        assert_eq!(
            address_text(
                &serde_json::json!({"streetAddress":"10 High St","city":"London","postalCode":"SW1"})
            ),
            "10 High St, London, SW1"
        );
        assert!(valid_location(&Location {
            latitude: 0.0,
            longitude: 0.0,
            label: "Equator".into(),
            source: "manual".into()
        }));
        assert!(!valid_location(&Location {
            latitude: f64::NAN,
            longitude: 0.0,
            label: "".into(),
            source: "".into()
        }));
    }
    #[test]
    fn local_pins_are_account_scoped_and_survive_backup() {
        let root = std::env::temp_dir().join(format!("map-test-{}", uuid::Uuid::new_v4()));
        let store = Store::new(root.clone()).unwrap();
        let a = store.add_account("a", "a@example.test").unwrap();
        let b = store.add_account("b", "b@example.test").unwrap();
        save_location(
            &store,
            &a,
            "10 High St",
            Some(Location {
                latitude: 51.5,
                longitude: -0.1,
                label: "Chosen place".into(),
                source: "manual".into(),
            }),
        )
        .unwrap();
        let db = store.open_db(&a.id).unwrap();
        let count: i64 = db
            .query_row("SELECT COUNT(*) FROM address_locations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
        let other = store.open_db(&b.id).unwrap();
        prepare(&other).unwrap();
        let count: i64 = other
            .query_row("SELECT COUNT(*) FROM address_locations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
        let destination = root.join("saved.contacthistory");
        crate::core::backup::create(&store, &a, &destination).unwrap();
        let copy = Connection::open(destination.join("archive.db")).unwrap();
        let count: i64 = copy
            .query_row("SELECT COUNT(*) FROM address_locations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
        drop(copy);
        drop(other);
        drop(db);
        save_location(&store, &a, "10 High St", None).unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
}
