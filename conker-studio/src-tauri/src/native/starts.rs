// The animation an actor starts with. actor_spawn plays the first one in the
// table, then the actor's behavior picks another before the first frame.
use super::*;

/// The handlers of these states in D_80086014 run a new actor's behavior.
const STATES: [u8; 13] = [2, 7, 9, 11, 12, 17, 21, 24, 26, 30, 31, 35, 36];
/// Commands that store the animation in their last argument, then wait.
const MOVES: [u8; 30] = [
    1, 7, 9, 13, 16, 17, 35, 36, 38, 78, 81, 87, 92, 94, 96, 102, 105, 107, 109, 111, 117, 126,
    145, 181, 196, 199, 201, 203, 204, 198,
];
/// These wait even when their first argument is zero.
const ALWAYS_WAIT: [u8; 2] = [16, 81];
const KEEP: u8 = 127;
/// Labels fill one byte. Every other command has four arguments.
const FIRST_LABEL: u8 = 0xf7;
/// Slots from here on mean no animation.
const NO_ANIMATION: usize = 0x7530;
/// A command can jump to itself. The game would hang there.
const MAX_COMMANDS: usize = 500;

pub(super) struct Start {
    pub(super) state: u8,
    pub(super) behavior: u8,
    pub(super) health: u8,
    pub(super) id: u8,
    pub(super) position: [i16; 3],
    pub(super) scene: usize,
}

fn program(data: &[u8], key: u8) -> Option<usize> {
    let mut row = u32be(data.get(..4)?, 0);
    if row == 0 {
        return None;
    }
    loop {
        let bytes = data.get(row..row + 8)?;
        let start = u32be(bytes, 0);
        if start == 0 {
            return None;
        }
        if bytes[4] == key {
            return Some(start + 16);
        }
        row += 8;
    }
}

/// Where a skip lands: a number of commands on, or at the next such label.
fn skip(data: &[u8], mut position: usize, target: u8) -> Option<usize> {
    if target < FIRST_LABEL {
        return Some(position + 5 * (usize::from(target) + 1));
    }
    loop {
        let command = *data.get(position)?;
        if command == target {
            return Some(position);
        }
        position += if command < FIRST_LABEL { 5 } else { 1 };
    }
}

/// actor_script_test_value for the values known at the start. Most are zero.
fn holds(start: &Start, [_, test, value, other]: [u8; 4]) -> bool {
    let value = match value {
        0..=3 | 5 | 7 | 8 | 18 => 0,
        4 => i32::from(start.position[1]),
        16 => i32::from(start.health),
        _ => return false,
    };
    let other = i32::from(other);
    match test {
        0 => value == other,
        1 => value != other,
        2 => value < other,
        3 => value > other,
        4 => value <= other,
        5 => value >= other,
        _ => false,
    }
}

/// Whether a conditional skip is taken. One that depends on the player or on
/// chance counts as not taken.
fn skips(start: &Start, command: u8, args: [u8; 4]) -> bool {
    let [_, first, mode, last] = args;
    let is = |value: u8| (mode == 0 && value == first) || (mode == 1 && value != first);
    match command {
        3 => usize::from(u16::from_be_bytes([first, mode])) == start.scene,
        22 => start.health == first,
        // Every player counts as attached in a multiplayer scene.
        26 => characters::MULTIPLAYER.contains(&start.scene),
        // Nothing has hit it.
        33 => true,
        55 if last & 1 != 0 => {
            let axis = if last & 2 != 0 { 0 } else { 1 };
            start.position[axis] < i16::from_be_bytes([first, mode])
        }
        // Its path point and its state number.
        147 | 171 => is(0),
        164 => is(start.id),
        167 => true,
        185 => holds(start, args),
        _ => false,
    }
}

/// The slot its behavior asks for before the first wait.
fn slot(data: &[u8], start: &Start) -> usize {
    let mut slot = 0;
    if !STATES.contains(&start.state) {
        return slot;
    }
    let mut key = start.behavior;
    let Some(mut position) = program(data, key) else {
        return slot;
    };
    for _ in 0..MAX_COMMANDS {
        let Some(&command) = data.get(position) else {
            break;
        };
        if command >= FIRST_LABEL {
            position += 1;
            continue;
        }
        let Some(&[wait, first, mode, last]) = data
            .get(position + 1..position + 5)
            .and_then(|args| <&[u8; 4]>::try_from(args).ok())
        else {
            break;
        };
        let args = [wait, first, mode, last];
        if skips(start, command, args) {
            let Some(next) = skip(data, position, wait) else {
                break;
            };
            position = next;
            continue;
        }
        let jump = match command {
            8 => {
                let target = if first == 0 { key } else { first };
                if last != 0 {
                    key = last;
                }
                Some(target)
            }
            200 if holds(start, args) => Some(wait),
            _ => None,
        };
        if let Some(target) = jump {
            let Some(next) = program(data, target) else {
                break;
            };
            position = next;
            continue;
        }
        if command == 192 && first < 2 && mode == 9 {
            slot = usize::from(u16::from_be_bytes([last, wait]));
        }
        if MOVES.contains(&command) {
            if last & KEEP != KEEP {
                slot = usize::from(last & KEEP);
            }
            if wait != 0 || ALWAYS_WAIT.contains(&command) {
                break;
            }
        }
        position += 5;
    }
    slot
}

/// The slot an actor starts with and the pair of its archive that it plays.
/// `data` is the character's table in bank 0F.
pub(super) fn animation(data: &[u8], start: &Start) -> Option<(usize, usize)> {
    let slot = slot(data, start);
    let mut rows = data.get(16..)?.chunks_exact(8).map(|row| word(row, 0));
    let segment = rows
        .by_ref()
        .take_while(|segment| *segment != 999)
        .nth(slot)?;
    (segment < NO_ANIMATION).then_some((slot, segment / 2))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Three animations, then the programs of behaviors 1, 2 and so on.
    fn table(programs: &[&[u8]]) -> Vec<u8> {
        let mut data = vec![0; 16];
        for segment in [4u16, 0x7530, 8, 999] {
            data.extend(segment.to_be_bytes());
            data.extend([0; 6]);
        }
        let mut rows = vec![];
        for (index, program) in programs.iter().enumerate() {
            rows.extend((data.len() as u32 - 16).to_be_bytes());
            rows.extend([index as u8 + 1, 0, 0, 0]);
            data.extend(*program);
        }
        let end = data.len() as u32;
        data[..4].copy_from_slice(&end.to_be_bytes());
        data.extend(rows);
        data.extend([0; 8]);
        data
    }

    fn start(behavior: u8) -> Start {
        Start {
            state: 2,
            behavior,
            health: 1,
            id: 40,
            position: [0, -500, 0],
            scene: 6,
        }
    }

    #[test]
    fn takes_the_animation_of_the_first_wait() {
        let data = table(&[&[1, 0, 0, 0, 0, 1, 9, 0, 0, 0x82, 1, 9, 0, 0, 0]]);
        assert_eq!(animation(&data, &start(1)), Some((2, 4)));
        // A state that ignores behaviors keeps the first animation.
        let other = Start {
            state: 10,
            ..start(1)
        };
        assert_eq!(animation(&data, &other), Some((0, 2)));
        assert_eq!(animation(&data, &start(9)), Some((0, 2)));
        assert_eq!(animation(&[], &start(1)), None);
    }

    #[test]
    fn follows_jumps_and_tests_with_known_results() {
        let data = table(&[
            &[8, 0, 2, 0, 0],
            // Its state number is 0, so it skips one command.
            &[171, 1, 0, 0, 0, 1, 9, 0, 0, 0, 1, 9, 0, 0, 2],
            // Chance decides this one, so it goes on to the next command.
            &[4, 0xf8, 0, 0, 0, 1, 9, 0, 0, 2, 0xf8, 1, 9, 0, 0, 0],
            &[167, 0xf8, 0, 0, 0, 1, 9, 0, 0, 0, 0xf8, 1, 9, 0, 0, 2],
            &[8, 0, 0, 0, 0],
            &[1, 9, 0, 0, 1],
            &[26, 1, 0, 0, 0, 1, 9, 0, 0, 0, 1, 9, 0, 0, 2],
        ]);
        for behavior in 1..=4 {
            assert_eq!(animation(&data, &start(behavior)), Some((2, 4)));
        }
        assert_eq!(animation(&data, &start(5)), Some((0, 2)), "Never waits");
        assert_eq!(animation(&data, &start(6)), None, "No animation");
        assert_eq!(animation(&data, &start(7)), Some((0, 2)));
        let multiplayer = Start {
            scene: 36,
            ..start(7)
        };
        assert_eq!(animation(&data, &multiplayer), Some((2, 4)));
    }
}
