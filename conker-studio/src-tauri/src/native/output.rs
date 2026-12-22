// One writer for persistent disk imports and fully materialized temporary sessions.
// Keep an upper bound on resident output for unusually large replacement packs.
use super::*;
use std::sync::Mutex;
const RESIDENT_LIMIT: usize = 768 * 1024 * 1024;
#[derive(Default)]
pub struct Memory(Mutex<(usize, HashMap<String, Vec<u8>>)>);
impl Memory {
    pub(super) fn has_room(&self, size: usize) -> bool {
        self.0.lock().unwrap().0 + size <= RESIDENT_LIMIT
    }
    pub fn finish(self) -> HashMap<String, Vec<u8>> {
        self.0.into_inner().unwrap().1
    }
    fn insert(&self, key: String, data: Vec<u8>) -> Option<Vec<u8>> {
        let mut store = self.0.lock().unwrap();
        if store.0 + data.capacity() > RESIDENT_LIMIT {
            return Some(data);
        }
        store.0 += data.capacity();
        store.1.insert(key, data);
        None
    }
}
pub(super) struct Output<'a> {
    pub dir: &'a Path,
    pub ram: Option<&'a Memory>,
    pub prefix: &'static str,
}
impl Output<'_> {
    pub fn write(&self, name: &str, mut data: Vec<u8>) -> Result<()> {
        if let Some(ram) = self.ram {
            let Some(bytes) = ram.insert(format!("{}{name}", self.prefix), data) else {
                return Ok(());
            };
            data = bytes;
        }
        fs::write(self.dir.join(name), data)?;
        Ok(())
    }
    pub fn json(&self, name: &str, value: impl Serialize) -> Result<()> {
        self.write(name, serde_json::to_vec(&value)?)
    }
    pub fn read(&self, name: &str) -> Result<Vec<u8>> {
        if let Some(ram) = self.ram {
            if let Some(data) = ram
                .0
                .lock()
                .unwrap()
                .1
                .get(&format!("{}{name}", self.prefix))
            {
                return Ok(data.clone());
            }
        }
        Ok(fs::read(self.dir.join(name))?)
    }
}

#[test]
fn images_are_compressed_once_memory_is_full() {
    let temp = tempfile::tempdir().unwrap();
    let ram = Memory::default();
    let target = Output {
        dir: temp.path(),
        ram: Some(&ram),
        prefix: "hd/",
    };
    let pixels = vec![127; 64 * 64 * 4];
    textures::png(&target, "resident.png", 64, 64, &pixels).unwrap();
    ram.0.lock().unwrap().0 = RESIDENT_LIMIT;
    textures::png(&target, "spilled.png", 64, 64, &pixels).unwrap();
    assert!(target.read("resident.png").unwrap().len() > pixels.len());
    let spilled = fs::read(temp.path().join("spilled.png")).unwrap();
    assert!(spilled.len() < pixels.len() / 4);
    let decoded = image::load_from_memory(&spilled).unwrap().into_rgba8();
    assert_eq!(decoded.into_raw(), pixels);
}

#[test]
fn spills_only_over_budget() {
    let temp = tempfile::tempdir().unwrap();
    let ram = Memory::default();
    ram.0.lock().unwrap().0 = RESIDENT_LIMIT - 4;
    let target = Output {
        dir: temp.path(),
        ram: Some(&ram),
        prefix: "hd/",
    };
    target.write("a", vec![1, 2, 3, 4]).unwrap();
    target.write("b", vec![5]).unwrap();
    assert_eq!(target.read("a").unwrap(), [1, 2, 3, 4]);
    assert_eq!(target.read("b").unwrap(), [5]);
    assert!(ram.finish().contains_key("hd/a"));
    assert!(!temp.path().join("a").exists());
    assert!(temp.path().join("b").exists());
}
