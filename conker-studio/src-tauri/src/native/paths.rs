// The paths characters can walk, from bank 10, and the graph of points they
// can find a way through, from bank 19. Each reader rebuilds what it read, so
// that no stored byte goes unnoticed.
use super::*;
use serde_json::{json, Value};

const PATHS: usize = 16;
const GRAPHS: usize = 25;
const POINT: usize = 8;
const NODE: usize = 16;

/// The points one character can walk between.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub(super) struct Path {
    offset: usize,
    /// X, Y and Z, then a number whose use depends on what reads it.
    points: Vec<[i32; 4]>,
}

/// One entry for each record of the scene's spawn list, as 15017114 reads them.
pub(super) fn paths(rom: &[u8], scene: usize, characters: usize) -> Result<Vec<Option<Path>>> {
    read_paths(&asset(rom, PATHS, scene)?, characters)
}

fn read_paths(data: &[u8], characters: usize) -> Result<Vec<Option<Path>>> {
    let directory = characters * 8;
    ensure!(data.len() >= directory, "Short path table");
    let paths = data[..directory]
        .chunks(8)
        .map(|entry| {
            let (offset, count) = (u32be(entry, 0), u32be(entry, 4));
            if offset == 0 {
                ensure!(count == 0, "Path without points");
                return Ok(None);
            }
            let bytes = count
                .checked_mul(POINT)
                .and_then(|size| data.get(offset..offset.checked_add(size)?))
                .ok_or_else(|| anyhow::anyhow!("Invalid path"))?;
            let points = bytes
                .chunks(POINT)
                .map(|point| {
                    [
                        i32::from(word(point, 0) as i16),
                        i32::from(word(point, 2) as i16),
                        i32::from(word(point, 4) as i16),
                        word(point, 6) as i32,
                    ]
                })
                .collect();
            Ok(Some(Path { offset, points }))
        })
        .collect::<Result<Vec<_>>>()?;
    ensure!(path_bytes(&paths) == data, "Failed path round trip");
    Ok(paths)
}

fn path_bytes(paths: &[Option<Path>]) -> Vec<u8> {
    let mut out = vec![];
    for path in paths {
        let (offset, count) = path
            .as_ref()
            .map_or((0, 0), |path| (path.offset, path.points.len()));
        out.extend((offset as u32).to_be_bytes());
        out.extend((count as u32).to_be_bytes());
    }
    // Two characters can share a path, which is stored once.
    let stored: BTreeMap<_, _> = paths
        .iter()
        .flatten()
        .map(|path| (path.offset, &path.points))
        .collect();
    for point in stored.into_values().flatten() {
        for value in point {
            out.extend((*value as u16).to_be_bytes());
        }
    }
    out.resize(out.len().next_multiple_of(16), 0);
    out
}

/// A point of a scene's navigation graph.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Node {
    #[serde(skip)]
    position: [i16; 3],
    band: u8,
    id: u8,
    radius: u8,
    /// Positions in the graph, or 255 for none. Scene 38 names one it lacks.
    neighbors: [u8; 5],
    group: u8,
    trigger: u8,
}

pub(super) fn nodes(rom: &[u8], scene: usize) -> Result<Vec<Value>> {
    Ok(read_nodes(&asset(rom, GRAPHS, scene)?)?
        .into_iter()
        .enumerate()
        .map(|(index, node)| {
            json!({
                "kind": "node",
                "scene": scene,
                "index": index,
                "bank": GRAPHS,
                "offset": 4 + index * NODE,
                "stride": NODE,
                "position": node.position,
                "node": node,
            })
        })
        .collect())
}

fn read_nodes(data: &[u8]) -> Result<Vec<Node>> {
    if data.is_empty() {
        return Ok(vec![]);
    }
    ensure!(data.len() >= 4, "Short navigation graph");
    let count = word(data, 0);
    let nodes: Vec<_> = data
        .get(4..4 + count * NODE)
        .ok_or_else(|| anyhow::anyhow!("Short navigation graph"))?
        .chunks(NODE)
        .map(|bytes| Node {
            position: std::array::from_fn(|axis| word(bytes, axis * 2) as i16),
            band: bytes[6],
            id: bytes[7],
            radius: bytes[8],
            neighbors: std::array::from_fn(|slot| bytes[9 + slot]),
            group: bytes[14],
            trigger: bytes[15],
        })
        .collect();
    // 15085B70 copies the second number to 80087294, which nothing reads.
    let unused = &data[2..4];
    ensure!(
        node_bytes(&nodes, unused) == data,
        "Failed navigation round trip"
    );
    Ok(nodes)
}

fn node_bytes(nodes: &[Node], unused: &[u8]) -> Vec<u8> {
    let mut out = vec![];
    out.extend((nodes.len() as u16).to_be_bytes());
    out.extend(unused);
    for node in nodes {
        for axis in node.position {
            out.extend(axis.to_be_bytes());
        }
        out.extend([node.band, node.id, node.radius]);
        out.extend(node.neighbors);
        out.extend([node.group, node.trigger]);
    }
    out.extend([0; 4]);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn half(values: &[i16]) -> Vec<u8> {
        values.iter().flat_map(|v| v.to_be_bytes()).collect()
    }

    #[test]
    fn reads_paths_that_are_shared_or_absent() -> Result<()> {
        // Three characters: the first two share a path, the last has none.
        let mut data = half(&[0, 24, 0, 2, 0, 24, 0, 2, 0, 0, 0, 0]);
        data.extend(half(&[-5, 6, 7, 80, 8, 9, 10, -1]));
        data.resize(48, 0);
        let paths = read_paths(&data, 3)?;
        assert_eq!(paths[0], paths[1]);
        assert_eq!(paths[2], None);
        let path = paths[0].as_ref().unwrap();
        assert_eq!(path.points, [[-5, 6, 7, 80], [8, 9, 10, 65535]]);
        // Bytes that no path covers are an error, and so is a short table.
        data[47] = 1;
        assert!(read_paths(&data, 3).is_err());
        assert!(read_paths(&data, 9).is_err());
        data[7] = 200;
        assert!(read_paths(&data, 3).is_err());
        Ok(())
    }

    #[test]
    fn reads_a_graph_with_unusual_values() -> Result<()> {
        let mut data = half(&[1, 61, -5, 6, 7]);
        data.extend([1, 2, 3, 253, 0, 255, 255, 255, 4, 5]);
        data.extend([0; 4]);
        let nodes = read_nodes(&data)?;
        assert_eq!(nodes.len(), 1);
        assert_eq!(nodes[0].position, [-5, 6, 7]);
        assert_eq!((nodes[0].band, nodes[0].id, nodes[0].radius), (1, 2, 3));
        assert_eq!(nodes[0].neighbors, [253, 0, 255, 255, 255]);
        assert_eq!((nodes[0].group, nodes[0].trigger), (4, 5));
        assert!(read_nodes(&data[..18]).is_err());
        assert!(read_nodes(&[])?.is_empty());
        Ok(())
    }
}
