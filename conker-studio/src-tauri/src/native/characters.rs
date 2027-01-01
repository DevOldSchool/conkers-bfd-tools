// The characters of a scene, from its spawn list in bank 0E. actor_spawn
// (15082A44) builds an actor from one of these records.
use super::studio::real;
use super::*;
use serde_json::{json, Value};

pub(super) const STRIDE: usize = 48;
/// Scenes that func_150169A0 gives sixteen players in place of four.
pub(super) const MULTIPLAYER: [usize; 8] = [26, 36, 43, 45, 48, 51, 52, 63];

/// Stored for an actor without a model.
const NO_MODEL: u8 = 255;
/// 150169A0 dresses the player for these scenes.
const SUIT_SCENES: [usize; 3] = [54, 58, 64];
const CONKER: u8 = 0;
const CONKER_IN_SUIT: u8 = 150;
/// Their bank 01 entries hold no triangles. 72 carries an attached part.
const BODILESS: [u8; 2] = [72, 98];
/// 15054F74 holds a Haybot at 90 degrees whatever its heading.
const HAYBOT: u8 = 75;

/// One stored record. Bytes without a known purpose are named by offset, so
/// that a record can be rebuilt exactly.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Spawn {
    spawn_flags: u16,
    /// 1 keeps the loader from adding the character.
    inactive: u8,
    state: u8,
    /// The bank 01 model number.
    character: u8,
    unknown05: u8,
    #[serde(skip)]
    position: [i16; 3],
    /// 256 units make one turn.
    heading: u8,
    behavior: u8,
    /// The low four bits are health. 0x80 means long falls take none.
    health_and_flags: u8,
    turn_step: u8,
    draw_flags: u8,
    zone_set: u8,
    unknown12: u8,
    unknown13: u8,
    unknown14: u16,
    unknown16: u16,
    actor_flags: u32,
    near_range: u8,
    sight_range: u8,
    #[serde(rename = "unknown1E")]
    unknown1e: u16,
    #[serde(skip)]
    scale_xz: f32,
    #[serde(skip)]
    scale_y: f32,
    /// What a script passes to spawn it.
    id: u8,
    attachment_set: u8,
    update_radius: u16,
    draw_distance: u16,
    keep_models: u8,
    max_lights: u8,
}

impl Spawn {
    fn read(bytes: &[u8]) -> Result<Self> {
        ensure!(bytes.len() == STRIDE, "Partial character record");
        let half = |offset| word(bytes, offset) as u16;
        let spawn = Self {
            spawn_flags: half(0),
            inactive: bytes[2],
            state: bytes[3],
            character: bytes[4],
            unknown05: bytes[5],
            position: std::array::from_fn(|axis| half(6 + axis * 2) as i16),
            heading: bytes[12],
            behavior: bytes[13],
            health_and_flags: bytes[14],
            turn_step: bytes[15],
            draw_flags: bytes[16],
            zone_set: bytes[17],
            unknown12: bytes[18],
            unknown13: bytes[19],
            unknown14: half(20),
            unknown16: half(22),
            actor_flags: u32be(bytes, 24) as u32,
            near_range: bytes[28],
            sight_range: bytes[29],
            unknown1e: half(30),
            scale_xz: real(bytes, 32),
            scale_y: real(bytes, 36),
            id: bytes[40],
            attachment_set: bytes[41],
            update_radius: half(42),
            draw_distance: half(44),
            keep_models: bytes[46],
            max_lights: bytes[47],
        };
        ensure!(spawn.bytes() == bytes, "Failed character round trip");
        Ok(spawn)
    }

    fn bytes(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(STRIDE);
        out.extend(self.spawn_flags.to_be_bytes());
        out.extend([self.inactive, self.state, self.character, self.unknown05]);
        for axis in self.position {
            out.extend(axis.to_be_bytes());
        }
        out.extend([
            self.heading,
            self.behavior,
            self.health_and_flags,
            self.turn_step,
            self.draw_flags,
            self.zone_set,
            self.unknown12,
            self.unknown13,
        ]);
        out.extend(self.unknown14.to_be_bytes());
        out.extend(self.unknown16.to_be_bytes());
        out.extend(self.actor_flags.to_be_bytes());
        out.extend([self.near_range, self.sight_range]);
        out.extend(self.unknown1e.to_be_bytes());
        out.extend(self.scale_xz.to_be_bytes());
        out.extend(self.scale_y.to_be_bytes());
        out.extend([self.id, self.attachment_set]);
        out.extend(self.update_radius.to_be_bytes());
        out.extend(self.draw_distance.to_be_bytes());
        out.extend([self.keep_models, self.max_lights]);
        out
    }

    /// Degrees about Y, for a model that faces +Z at rest.
    fn yaw(&self) -> f32 {
        let heading = if self.character == HAYBOT {
            0
        } else {
            self.heading
        };
        f32::from(heading) * 360.0 / 256.0 + 90.0
    }

    fn start(&self, scene: usize) -> starts::Start {
        starts::Start {
            state: self.state,
            behavior: self.behavior,
            health: self.health_and_flags & 15,
            id: self.id,
            position: self.position,
            scene,
        }
    }

    fn model(&self) -> Option<String> {
        (self.character != NO_MODEL && !BODILESS.contains(&self.character))
            .then(|| format!("01-{:04}-00", self.character))
    }
}

/// A field of a model's defaults in bank 11, whose first word locates them.
/// A model without defaults has zeros.
fn default_field<const N: usize>(defaults: &[u8], field: usize) -> Result<[u8; N]> {
    if defaults.is_empty() {
        return Ok([0; N]);
    }
    ensure!(defaults.len() >= 4, "Invalid model defaults");
    let start = u32be(defaults, 0) + field;
    defaults
        .get(start..start + N)
        .and_then(|value| value.try_into().ok())
        .ok_or_else(|| anyhow::anyhow!("Invalid model defaults"))
}

/// How far a model is drawn above its actor's position, before scale.
fn height_offset(defaults: &[u8]) -> Result<i16> {
    Ok(i16::from_be_bytes(default_field(defaults, 6)?))
}

/// Whether actor_die (15053430) fades the model out. Bits 2 and 0x80 of its
/// flags come first, and leave a body behind.
fn fades_on_death(defaults: &[u8]) -> Result<bool> {
    let [flags] = default_field(defaults, 0x28)?;
    Ok(flags & 0x83 == 1)
}

fn defaults(rom: &[u8], character: u8) -> Result<Vec<u8>> {
    if character == NO_MODEL {
        return Ok(Vec::new());
    }
    asset(rom, 17, usize::from(character))
}

/// What a cutscene needs to draw the actor of a record in any spawn list. The
/// game picks the player's body, so the record does not hold it.
pub(super) fn body(rom: &[u8], scene: usize, bytes: &[u8], player: bool) -> Result<Value> {
    let mut spawn = Spawn::read(bytes)?;
    if player {
        spawn.character = if SUIT_SCENES.contains(&scene) {
            CONKER_IN_SUIT
        } else {
            CONKER
        };
    }
    let defaults = defaults(rom, spawn.character)?;
    Ok(json!({
        "character": (!player).then_some(spawn.character),
        "id": spawn.id,
        "body": spawn.model().map(|_| spawn.character),
        "scale": [spawn.scale_xz, spawn.scale_y],
        "modelOffsetY": height_offset(&defaults)?,
        "fadesOnDeath": fades_on_death(&defaults)?,
        "attachmentSet": spawn.attachment_set,
    }))
}

/// A scene's own records. `first` is the length of the shared list before them,
/// which makes `index` the number a script uses for the actor.
pub(super) fn characters(rom: &[u8], scene: usize, out: &mut Studio) -> Result<Vec<Value>> {
    let first = if MULTIPLAYER.contains(&scene) { 16 } else { 5 };
    let data = asset(rom, 14, scene)?;
    let paths = paths::paths(rom, scene, data.len() / STRIDE)?;
    data.chunks(STRIDE)
        .zip(paths)
        .enumerate()
        .map(|(index, (bytes, path))| {
            let spawn = Spawn::read(bytes)?;
            let offset = height_offset(&defaults(rom, spawn.character)?)?;
            let mut row = json!({
                "kind": "character",
                "scene": scene,
                "index": first + index,
                "bank": 14,
                "offset": index * STRIDE,
                "stride": STRIDE,
                "position": spawn.position,
                "rotation": [0.0, spawn.yaw(), 0.0],
                "scale": [spawn.scale_xz, spawn.scale_y, spawn.scale_xz],
                "modelOffsetY": offset,
                "spawn": spawn,
            });
            if let Some(path) = path {
                row["path"] = json!(path);
            }
            if let Some(model) = spawn.model() {
                row["model"] = json!(model);
                let character = usize::from(spawn.character);
                let table = routes::table(character);
                if let Some((slot, pair)) =
                    starts::animation(&asset(rom, 15, table)?, &spawn.start(scene))
                {
                    row["startAnimation"] = json!(slot);
                    row["startPair"] = json!(pair);
                    let file = format!("pose-{character}-{pair}.json");
                    if !out.files.contains_key(&file) {
                        let animations = asset(rom, 2, routes::archive(character))?;
                        let joints = rig(&asset(rom, 1, character)?, 16);
                        let pose = animations::pose(&animations, pair, &joints)?;
                        out.files.insert(file.clone(), pose);
                    }
                    row["startPose"] = json!(file);
                }
            }
            Ok(row)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every byte differs, so a field read from the wrong place shows.
    fn record() -> Vec<u8> {
        let mut bytes: Vec<u8> = (1..=48).collect();
        bytes[6..12].copy_from_slice(&[0xff, 0xfe, 0, 7, 0x80, 0]);
        bytes[32..36].copy_from_slice(&0.75f32.to_be_bytes());
        bytes[36..40].copy_from_slice(&0.5f32.to_be_bytes());
        bytes
    }

    #[test]
    fn reads_and_rebuilds_a_record() -> Result<()> {
        let bytes = record();
        let spawn = Spawn::read(&bytes)?;
        assert_eq!(spawn.bytes(), bytes);
        assert_eq!(spawn.position, [-2, 7, -32768]);
        assert_eq!((spawn.scale_xz, spawn.scale_y), (0.75, 0.5));
        assert_eq!((spawn.inactive, spawn.character, spawn.id), (3, 5, 41));
        assert_eq!((spawn.heading, spawn.behavior), (13, 14));
        assert_eq!((spawn.near_range, spawn.sight_range), (29, 30));
        assert_eq!(spawn.attachment_set, 42);
        assert!(Spawn::read(&bytes[..47]).is_err());
        Ok(())
    }

    #[test]
    fn turns_a_heading_into_a_yaw() -> Result<()> {
        let mut bytes = record();
        bytes[12] = 64;
        assert_eq!(Spawn::read(&bytes)?.yaw(), 180.0);
        bytes[4] = HAYBOT;
        assert_eq!(Spawn::read(&bytes)?.yaw(), 90.0);
        Ok(())
    }

    #[test]
    fn leaves_out_models_without_a_body() -> Result<()> {
        let mut bytes = record();
        assert_eq!(Spawn::read(&bytes)?.model().unwrap(), "01-0005-00");
        for character in [72, 98, 255] {
            bytes[4] = character;
            assert_eq!(Spawn::read(&bytes)?.model(), None);
        }
        Ok(())
    }

    #[test]
    fn follows_the_pointer_to_a_height_offset() -> Result<()> {
        let mut defaults = vec![0; 32];
        defaults[3] = 16;
        defaults[6] = 64;
        defaults[22..24].copy_from_slice(&(-7i16).to_be_bytes());
        assert_eq!(height_offset(&defaults)?, -7);
        assert_eq!(height_offset(&[])?, 0);
        assert!(height_offset(&defaults[..20]).is_err());
        Ok(())
    }

    #[test]
    fn fades_only_models_that_leave_no_body() -> Result<()> {
        let mut defaults = vec![0; 64];
        defaults[3] = 16;
        for (flags, fades) in [(0, false), (1, true), (5, true), (3, false), (0x81, false)] {
            defaults[16 + 0x28] = flags;
            assert_eq!(fades_on_death(&defaults)?, fades);
        }
        assert!(!fades_on_death(&[])?);
        assert!(fades_on_death(&defaults[..40]).is_err());
        Ok(())
    }
}
