"""Build the viewer's US animation labels from the game's selectors and routes.

Maintainer tool only. The shipped catalog contains names, source references and
selection IDs. A role describes the use of a clip, not necessarily its pose.
"""

import argparse
import csv
import io
import json
import re
import struct
import subprocess
import sys
import tempfile
import zipfile
from collections import defaultdict
from itertools import pairwise
from pathlib import Path

REVISION = "7d5503e1c5938a8ac81412df579ce3479a0cec7b"
VIEWER = Path(__file__).resolve().parents[1]
CATALOG = VIEWER / "src" / "models" / "animationCatalog.json"

# Reviewed motion identities from the original viewer. A recorded observation
# applies only to the exact logical ID on Conker, even when the pair is reused.
REVIEWED = {
    7: ("Idle", "Standing idle", 15),
    61: ("Idle", "Drunk stagger", 171),
    2: ("Movement", "Walk cycle"),
    1: ("Movement", "Run cycle"),
    209: ("Actions", "Pee", 44),
    65: ("Actions", "Stop peeing", 45),
    67: ("Actions", "Start peeing", 46),
    5: ("Movement", "Jump landing", 54),
    33: ("Impacts", "Flailing fall", 207),
    34: ("Impacts", "Face-first splat", 39),
    30: ("Impacts", "Squashed flat", 241),
    31: ("Impacts", "Peel off ground", 242),
    89: ("Impacts", "Squash death", 246),
    354: ("Impacts", "Fatal fall", 368),
    467: ("Weapons", "Uzi side jump A", 526),
    474: ("Weapons", "Uzi side jump B", 527),
    471: ("Weapons", "Shotgun blast", 546, 551),
    495: ("Weapons", "Shotgun blast B", 566, 567),
    216: ("Movement", "Launcher stride"),
    644: ("Movement", "Launcher stride B"),
    105: ("Movement", "Uzi stride"),
    500: ("Movement", "Uzi run"),
    423: ("Movement", "Tommy gun walk"),
    424: ("Movement", "Tommy gun run"),
    437: ("Movement", "Auto rifle walk"),
    438: ("Movement", "Auto rifle run"),
    472: ("Movement", "Shotgun walk"),
    473: ("Movement", "Shotgun run"),
    309: ("Movement", "Sniper walk"),
    310: ("Movement", "Sniper run"),
    235: ("Movement", "Chainsaw walk"),
    314: ("Movement", "Chainsaw run"),
    317: ("Movement", "Revolver stride"),
    218: ("Movement", "Flamethrower stride"),
    259: ("Movement", "Melee walk"),
    260: ("Movement", "Melee run"),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def reference(decomp, dest):
    archive = subprocess.check_output(
        [
            "git",
            "-C",
            str(decomp),
            "archive",
            "--format=zip",
            REVISION,
            "scripts",
            "config/rzip_layouts.json",
            "config/model-inspection.json",
            "config/model-semantic-names.json",
            "src/done/game/game_AC030.c",
            "src/done/game/game_A9D90.c",
            "src/game/game_90840.c",
            "src/game/game_77BE0.c",
            "src/game/game_79F10.c",
        ]
    )
    with zipfile.ZipFile(io.BytesIO(archive)) as bundle:
        for path in bundle.namelist():
            if path.endswith((".py", ".json", ".c")):
                bundle.extract(path, dest)
    sys.path.insert(0, str(dest))


class Game:
    def __init__(self, rom_path, ref):
        from scripts import model_assets
        from scripts import model_attachment_events as props
        from scripts import rzip_archive as rzip

        path, layout = model_assets.resolve_rom("us", rom_path.resolve())
        rom, _ = rzip.read_rom(path)
        require(rzip.rom_sha1(rom) in layout["normalized_sha1"], "Expected US ROM")
        game = rzip.game_archive(rom, layout["game_start"], layout["game_end"])
        self.game, self.layout, self.ref = game, layout, ref
        banks = {bank.index: bank for bank in model_assets.parse_asset_banks(rom, layout["asset_table"])}
        self.payloads = {}
        for entry in model_assets.parse_asset_entries(rom, banks[15]):
            raw = rom[entry.start : entry.end]
            self.payloads[entry.index] = model_assets.decode_rzip_chunk(raw).data if entry.compressed else raw
        self.routes = {
            table: model_assets.parse_character_animation_route_table(payload)
            for table, payload in self.payloads.items()
        }
        _, self.tables = model_assets.character_animation_group_routes(game.data, layout["game_data_vram"])
        self.attachments = props.report(model_assets, rom, layout, game)["events"]
        self.archives = {}
        # func_15084D00 and func_1503D5F0 group models independently.
        for group in range(7):
            ptr = self.read(0x80087240 + 4 * group)
            for member in range(1, self.read(0x8009D954 + group, "B")):
                self.archives[self.read(ptr + member, "B")] = self.read(ptr, "B")
        for opcode, address in {
            1: 0x1506BCA0,
            7: 0x1506BEDC,
            9: 0x1506BF5C,
            11: 0x1506CE6C,
            90: 0x15071D38,
            97: 0x15071DC8,
            105: 0x15072DD8,
            106: 0x15072E38,
            160: 0x15074840,
        }.items():
            require(self.read(0x800863FC + 4 * opcode) == address, f"Unexpected event {opcode}")

    def read(self, ptr, fmt="I"):
        return struct.unpack_from(">" + fmt, self.game.data, ptr - self.layout["game_data_vram"])[0]

    def source(self, name):
        return next((self.ref / "src").rglob(f"game_{name}.c")).read_text()

    def events(self, table, logical):
        offset = self.routes[table][logical]["auxiliary_offset"]
        if offset:
            data = self.payloads[table]
            for pos in range(offset + 16, len(data), 12):
                time, op, arg = struct.unpack_from(">fII", data, pos)
                if time == 999:
                    return
                yield op, arg
            raise ValueError(f"Unterminated event list {table}/{logical}")

    def selections(self):
        """Intersect control records with playable keys. Don't renumber holes."""
        layouts, _ = json.loads((VIEWER / "src-tauri/src/native/us.json").read_text())
        direct = {model: clips for bank, model, seg, *_, clips in layouts if bank == 1 and seg == 0 and clips}
        for model, clips in direct.items():
            table = self.tables.get(model, model)
            for pair, *_, key in clips:
                if "_anim_" in key:
                    logical = int(key.rsplit("_", 1)[1])
                    require(self.routes[table][logical]["pair_index"] == pair, key)
                    yield model, model, table, logical, pair
        for model, archive in self.archives.items():
            pairs = {clip[0] for clip in direct[archive]}
            table = self.tables.get(model, model)
            if model == 122:
                require(table not in self.routes or not self.routes[table], "Unexpected preview routes")
                continue
            for row in self.routes[table]:
                pair = row["pair_index"]
                if pair in pairs:
                    yield model, archive, table, row["logical_animation_index"], pair
                else:
                    require(archive == 0 and pair in (508, 761), f"Missing pair {archive}/{pair}")


class Names:
    def __init__(self):
        self.labels = {}

    def add(self, table, logical, group, name, evidence, *, role=False, observed=False, priority=0):
        """Only a more specific source may supersede a broader description."""
        key = table, logical
        strength = (observed, not role, priority)
        level = "Observed" if observed else "Role" if role else "Specific"
        candidate = group, name, level, evidence
        if key in self.labels:
            previous, label = self.labels[key]
            if previous == strength:
                require(label[:2] == candidate[:2], f"Ambiguous {key}: {label} / {candidate}")
            if previous >= strength:
                return
        self.labels[key] = strength, candidate


# Native AI commands that set a nonzero timer, requested speed and animation.
# func_1507BC14 uses a different dispatch table from the timed motion events.
# Group by the target chosen in func_15056B08, after its mode normalization.
BEHAVIORS = {
    1: (0x15075548, "path"),
    16: (0x1507602C, "path"),
    87: (0x1507B7BC, "path"),
    102: (0x15075650, "path"),
    145: (0x15075884, "path"),
    7: (0x15075CA0, "target"),
    13: (0x15075F40, "target"),
    35: (0x15075CCC, "target"),
    107: (0x15075D64, "target"),
    111: (0x15075B60, "target"),
    201: (0x15075D38, "target"),
    203: (0x15075D0C, "target"),
    9: (0x15075E6C, "away"),
}


def behavior_names(game, names, table):
    from scripts import animation_control_codec, animation_program_codec

    if table in (21, 40, 119):
        # Outside the pinned codecs' round-trip coverage.
        return
    data = game.payloads[table]
    try:
        record = animation_program_codec.decode(data)
    except ValueError:
        record = animation_control_codec.decode(data, allow_collisions=True)
    uses = defaultdict(set)
    for binding in record["behaviors"] or ():
        for command in record["programs"][binding["program"]]:
            opcode = command.get("opcode")
            if opcode not in BEHAVIORS:
                continue
            duration, arg, speed, flags = command["parameters"]
            logical = flags & 127
            # 127 keeps the current clip. Zero time does not yield to playback.
            # Speed 255 inherits speed, and 1 means 0.5 (often turn in place).
            if not duration or logical == 127 or logical >= len(game.routes[table]):
                continue
            if not (1 < speed < 255) and not (opcode == 145 and arg):
                continue
            uses[logical].add(opcode)

    for logical, ops in uses.items():
        roles = {BEHAVIORS[opcode][1] for opcode in ops}
        if roles == {"away"}:
            label = "Move away from target"
        elif roles == {"target"}:
            label = "Approach target"
        elif roles == {"path"}:
            label = "Follow path"
        elif "away" in roles and "target" in roles:
            label = "Approach and retreat"
        else:
            label = "Path and target movement" if "target" in roles else "Path and retreat"
        evidence = "AI movement commands " + ", ".join(map(str, sorted(ops))) + " in func_15056B08"
        names.add(table, logical, "Movement", label, evidence, role=True, priority=-1)


def responses(game, names, table):
    """func_1505B9C4 selects an action. func_1505E874 plays until zero."""
    data = game.payloads[table]
    _, collision, start, size = struct.unpack_from(">4I", data)
    require(size % 24 == 0 and start + size <= len(data), f"Action table {table}")
    phases = defaultdict(set)
    selectors = defaultdict(set)
    for pos in range(start, start + size, 24):
        for phase in range(3):
            logical = struct.unpack_from(">H", data, pos + 10 + phase * 4)[0]
            if not logical:
                break
            if logical < len(game.routes[table]):
                phases[logical].add(phase)
                selectors[logical].add(data[pos])
    for logical, slots in phases.items():
        label = {(0,): "Hit reaction", (1,): "Hit follow-through", (2,): "Hit reaction end"}
        parts = ", ".join(str(slot + 1) for slot in sorted(slots))
        kinds = ", ".join(map(str, sorted(selectors[logical])))
        names.add(
            table,
            logical,
            "Impacts",
            label.get(tuple(sorted(slots)), "Hit reaction"),
            f"Damage response in func_1505E874, phase {parts}, selector {kinds}",
            role=True,
        )

    for logical in range(len(game.routes[table])):
        events = list(game.events(table, logical))
        for callback, handler in [(55, "15070144"), (61, "15070300")]:
            if (90, callback) in events and (9, 699) in events:
                require(game.read(0x80086150 + 4 * callback) == int(handler, 16), "Rocket callback")
                names.add(
                    table,
                    logical,
                    "Weapons",
                    "Fire rocket launcher",
                    f"Rocket callback {callback} and launch sound 699 in func_{handler}",
                    priority=2,
                )
        # Collision activations index records from 1. Zero only clears the slot.
        attacks = {arg & 255 for opcode, arg in events if opcode == 7 and arg & 255}
        for slot in attacks:
            pos = collision + (slot - 1) * 40
            require(collision and pos + 40 <= len(data), f"Bad collision record {table}/{slot}")
            if data[pos + 15] & 7:
                names.add(
                    table,
                    logical,
                    "Actions",
                    "Contact attack",
                    "Timed collision with damage flags in func_1505C7D8",
                    role=True,
                    priority=2,
                )
        feet = {arg for opcode, arg in events if opcode == 97}
        steps = [arg for opcode, arg in events if opcode == 9 and arg in (8192, 8193)]
        if {1, 2} <= feet and len(steps) >= 2:
            names.add(
                table,
                logical,
                "Movement",
                "Footstep cycle",
                "Paired surface effects and step sounds in events 97 and 9",
                role=True,
                priority=1,
            )
        if any(opcode == 11 for opcode, arg in events):
            names.add(
                table,
                logical,
                "Actions",
                "Launch projectile",
                "Timed projectile call in func_1506CE6C",
                role=True,
                priority=3,
            )
        if any(opcode == 1 and 0 < arg < 0x80000000 for opcode, arg in events):
            names.add(
                table,
                logical,
                "Movement",
                "Upward movement",
                "Positive vertical velocity in func_1506BCA0",
                role=True,
                priority=1,
            )


# Curate vocabulary once per *attachment*, not per clip. The 09 IDs and action
# numbers are different namespaces. A clip can create and remove the same prop.
# (bank 09 entry, proof in inspection label, create, remove, within one clip)
WEAPONS = {
    22: (65, "Revolver", "revolver"),
    75: (48, "Flamethrower", "flamethrower"),
    86: (55, "Chainsaw", "chainsaw"),
    88: (58, "Katana", "katana"),
    99: (77, "Sniper", "sniper rifle"),
    123: (95, "Tommy", "Tommy gun"),
    130: (101, "Rifle", "auto rifle"),
    132: (158, "TNT", "TNT detonator"),
    137: (103, "Shotgun", "shotgun"),
}
PROPS = {
    13: (21, "Orange perforated", None, None, "Use perforated prop"),
    14: (22, "Red brick", None, None, "Brick attack"),
    16: (24, "Frying pan", None, None, "Frying pan attack"),
    23: (66, "Gas mask", "Put on gas mask", "Remove gas mask", None),
    33: (122, "Long bone", "Draw bone", "Put away bone", None),
    41: (34, "Metal claws", "Equip claws", "Put away claws", None),
    58: (142, "Gold chain", "Take out gold chain", "Put away gold chain", None),
    61: (41, "Eyeball", "Take out eyeball", "Put away eyeball", "Throw eyeball"),
    66: (145, "Wood-handled tool", None, None, "Switch tool"),
    87: (56, "Brush", "Draw brush", "Put away brush", "Brush attack"),
    91: (152, "Open book", "Take out book", "Put away book", None),
    100: (75, "Flashlight", "Take out flashlight", "Put away flashlight", None),
    106: (82, "Silver blade", None, None, "Switch blade"),
    108: (84, "Syringe", None, None, "Switch syringe"),
    139: (106, "Purple canister", None, None, "Use marked canister"),
}
# Only an ordered create ... remove span within the *same* idle sequence
# supplies context for the clips in between. Never bridge adjacent IDs.
IDLES = {
    19: (135, "Yellow spiral", "Take out spiral prop", "Spiral prop idle", "Put away spiral prop"),
    21: (25, "Game Boy", "Take out Game Boy", "Play Game Boy", "Put away Game Boy"),
    28: (136, "Sports magazine", "Open magazine", "Read magazine", "Put away magazine"),
    31: (137, "Drinks can", "Take out drinks can", "Drink from can", "Discard drinks can"),
    32: (28, "Snorkel", "Put on snorkel", "Snorkel idle", "Remove snorkel"),
    39: (31, "Blowtorch", "Use blowtorch", None, "Put away blowtorch"),
    43: (131, "Juggling balls", "Start juggling", "Juggle balls", "Stop juggling"),
    59: (141, "Gold pocket watch", "Check pocket watch", None, None),
}


def prop_names(game, names):
    inspection = json.loads((game.ref / "config/model-inspection.json").read_text())
    labels = defaultdict(list)
    for model in inspection["models"]:
        match = re.fullmatch(r"object-bank09-(\d{4})(?:-00)?-rom", model["name"])
        if match:
            labels[int(match[1])].append(model["label"].lower())

    events = defaultdict(lambda: defaultdict(set))
    for event in game.attachments:
        key = event["route_entry"], event["logical_animation_index"]
        for record in event["action_record"]["records"]:
            if record.get("bank") == 9:
                events[key][event["action"], event["operation"]].add(record["entry"])

    for (table, logical), actions in events.items():
        timed = set(game.events(table, logical))
        for action in sorted({act for act, _ in actions}):
            created, removed = actions.get((action, "create"), set()), actions.get((action, "remove"), set())
            entries = created | removed
            group = "Actions"
            if action == 36 and (9, 1546 if created else 1547) in timed:
                entry, proof, start, end, both = (
                    32,
                    "Green warning canister",
                    "Draw rocket launcher",
                    "Put away rocket launcher",
                    None,
                )
                group = "Weapons"
            elif action in WEAPONS:
                entry, proof, weapon = WEAPONS[action]
                start, end, both = f"Draw {weapon}", f"Put away {weapon}", None
                group = "Weapons"
            elif action in PROPS:
                entry, proof, start, end, both = PROPS[action]
            elif action == 29:
                change = "create" if created else "remove"
                require(27 in actions.get((30, change), ()), "Dual weapon lost second hand")
                entry, proof, start, end, both = 26, "Submachine", "Draw Uzis", "Put away Uzis", None
                group = "Weapons"
            elif action == 8 and (9, 1598 if created else 1599) in timed:
                # The hand alone is not enough. Also require the slingshot cues.
                entry, proof, start, end, both = (
                    17,
                    "Gloved hand",
                    "Draw slingshot",
                    "Put away slingshot",
                    None,
                )
                group = "Weapons"
            elif action == 47 and len(actions) == 1:
                end = "Throw knife" if (160, 1) in timed else "Put away knife"
                entry, proof, start, both = 123, "Knife", "Draw knife", None
                group = "Weapons"
            elif action == 39 and created and removed:
                entry, proof, start, end, both = 31, "Blowtorch", None, None, "Use blowtorch"
            else:
                continue
            require(
                entry in entries and any(proof.lower() in text for text in labels[entry]),
                f"Unverified attachment {action}/{entry}",
            )
            label = both if created and removed else start if created else end
            if label:
                if action == 61 and created and removed:
                    require((11, 15) in timed, "Missing projectile")
                detail = f"Timed attachment action {action}, bank 09 object {entry}"
                if action == 36:
                    detail += " and rocket launcher item switch"
                if action == 8:
                    detail += " and slingshot sound"
                if action == 29:
                    detail += " and action 30 on the other hand"
                names.add(table, logical, group, label, detail, priority=4)
    return events, labels


def idle_names(game, names, table, attachments, labels):
    def frame(index):
        return game.read(0x8009B8B0 + index * 8, "H")

    for sequence in range(33):
        ptr = game.read(0x80086BA0 + 4 * sequence)
        chain = []
        for i in range(40):
            index = game.read(ptr + i, "B")
            if not index:
                break
            require(index < 70, f"Bad idle frame {index}")
            chain.append(frame(index))
        else:
            raise ValueError(f"Unterminated idle sequence {sequence}")
        for logical in chain:
            names.add(
                table,
                logical,
                "Idle",
                "Idle sequence",
                f"Idle sequence {sequence} in func_1507F640",
                role=True,
                priority=4,
            )
        for action, (entry, proof, start, middle, end) in IDLES.items():
            first = None
            for last, logical in enumerate(chain):
                events = attachments.get((table, logical), {})
                if entry in events.get((action, "create"), ()):
                    first = last
                if first is None or entry not in events.get((action, "remove"), ()):
                    continue
                require(any(proof.lower() in text for text in labels[entry]), f"Idle prop {entry}")
                for i in range(first, last + 1):
                    name = start if i == first else end if i == last else middle
                    require(name, f"Unknown phase in sequence {sequence}")
                    names.add(
                        table,
                        chain[i],
                        "Idle",
                        name,
                        f"Idle sequence {sequence}, attachment action {action}, bank 09 object {entry}",
                        priority=5,
                    )
                first = None

    # These three item-specific fallback choices are frame indices, not IDs.
    source = game.source("AC030").split("id = -1;\n    switch (playback->kind) {")[-1]
    main, fallback = source.split("if (playback->unk_1B2", 1)
    weapons = {
        2: "Slingshot ready",
        0x38: "Tommy gun idle",
        0x39: "Auto rifle idle",
        0x37: "Shotgun idle",
        0x3B: "Shotgun idle",
        0x15: "Flamethrower idle",
        0xC: "Rocket launcher idle",
        0x14: "Throwing knife idle",
        0x22: "Chainsaw idle",
        0x21: "Katana idle",
        0x19: "Melee weapon idle",
        0x24: "Sniper rifle idle",
        9: "Uzi idle",
        35: "Revolver idle",
        22: "Rocket launcher idle",
    }
    cases = r"((?:case [\dxA-F]+:\s*)+){} = (0x[\dA-F]+); break;"
    for code, name in [(main, "id"), (fallback, "choice")]:
        for conditions, value in re.findall(cases.format(name), code):
            logical = int(value, 16)
            if name == "choice":
                logical = frame(logical)
            items = [int(literal, 0) for literal in re.findall(r"case ([\dxA-F]+)", conditions)]
            label = next((weapons[item] for item in items if item in weapons), None)
            item_text = " / ".join(f"0x{item:02X}" for item in items)
            names.add(
                table,
                logical,
                "Idle",
                label or "Equipped idle",
                f"Item {item_text} idle selector in func_1507F640",
                role=not label,
                priority=6,
            )
    health = re.search(r"CURRENT_ACTOR->state == 1\) \{\s*choice = (0x\w+);", fallback)
    names.add(
        table,
        frame(int(health[1], 16)),
        "Idle",
        "Low health idle",
        "One health point fallback in func_1507F640",
        priority=6,
    )
    # func_1507EFD0 passes a candidate *list*, not a sequence index.
    for item, weapon in [(9, "Uzi"), (0x23, "Revolver"), (0x16, "Rocket launcher")]:
        choice = re.search(
            rf"nested->unk_78 == (?:{item}|0x{item:X})\) \{{\s*choice = (\w+);", game.source("AC030")
        )
        index = int(choice[1], 0)
        ptr = game.read(0x80086C24 + index * 4)
        for j in range(game.read(0x8009BBF0 + index, "B")):
            sequence = game.read(ptr + j, "B")
            rows = game.read(0x80086BA0 + 4 * sequence)
            if game.read(rows + 1, "B") == 0:
                logical = frame(game.read(rows, "B"))
                names.add(
                    table,
                    logical,
                    "Idle",
                    f"{weapon} idle variation",
                    f"Item 0x{item:02X} selects idle sequence {sequence} in func_1507EFD0",
                    priority=3,
                )


def item_actions(game):
    """Restrict constant animation choices to native switch arms we recognize.

    The unmatched func_15065A5C has a 66-way item switch. At 1506A56C the
    chosen s3 becomes the animation argument. Only use an immediate choice
    with independent event evidence, never a nearby arbitrary constant.
    """

    def word(address):
        return struct.unpack_from(">I", game.game.code, address - game.layout["game_vram"])[0]

    require(
        word(0x15065B78) == 0x8C399880 and word(0x1506A56C) == 0x3265FFFF and word(0x1506A580) == 0x0D417994,
        "Unexpected item dispatch",
    )
    starts = defaultdict(set)
    for item in range(1, 67):
        starts[game.read(0x80099880 + 4 * (item - 1))].add(item)
    actions = defaultdict(set)
    melee = {}
    arms = sorted(starts)
    require(arms[-1] == 0x1506A4D8, "Unexpected switch end")
    for start, end in pairwise(arms):
        for address in range(start, end, 4):
            if word(address) >> 16 == 0x2413:  # addiu s3, zero, logical
                actions[word(address) & 0xFFFF].update(starts[start])
            if word(address) == 0x0D419076:  # jal func_150641D8
                # Two possible initial swings and the follow-up in the delay slot.
                args = [word(address + offset) for offset in (-8, -4, 4)]
                require(
                    [instruction >> 16 for instruction in args] == [0x2405, 0x2406, 0x2407],
                    "Unexpected melee arguments",
                )
                for position, arg in enumerate(args):
                    melee.setdefault(arg & 0xFFFF, (starts[start], position))
    return actions, melee


def player_names(game, names, table, actions, melee):
    for logical, row in enumerate(game.routes[table]):
        pair = row["pair_index"]
        if pair in REVIEWED:
            group, label, *ids = REVIEWED[pair]
            evidence = "Reviewed Conker motion"
            if logical in ids:
                evidence = "Observed Conker state"
            elif ids:
                evidence = "Same motion as a reviewed Conker state"
            elif pair not in (1, 2):
                evidence = "Weapon movement selector in func_15064B94"
            names.add(table, logical, group, label, evidence, observed=logical in ids, priority=1)
        timed = list(game.events(table, logical))
        if (90, 51) in timed and (90, 52) in timed and (160, 1) in timed:
            names.add(
                table,
                logical,
                "Weapons",
                "Fire flamethrower",
                "Flame effect 51 and control 52 shared with flamethrower action 75",
                priority=3,
            )
        if (9, 54) in timed and (11, 0) in timed:
            names.add(
                table,
                logical,
                "Weapons",
                "Fire slingshot",
                "Projectile mode 0 and slingshot sound 54 in func_1506CE6C",
            )
        if (9, 54) in timed and (11, 1) in timed:
            names.add(
                table,
                logical,
                "Weapons",
                "Fire slingshot variation",
                "Projectile mode 1 and slingshot sound 54 in func_1506CE6C",
            )
        items = actions.get(logical, set())
        if logical in melee and (160, 1) in timed and any(opcode == 7 and arg & 255 for opcode, arg in timed):
            kinds, slot = melee[logical]
            if 0x22 in kinds:
                label = "Chainsaw attack"
            elif 0x21 in kinds:
                label = ["Katana swing A", "Katana swing B", "Katana follow-up"][slot]
            else:
                require(kinds == {0x19, 0x40}, "Unexpected melee weapon")
                label = "Melee follow-up" if slot == 2 else "Melee swing"
            names.add(
                table,
                logical,
                "Weapons",
                label,
                "Melee selector func_150641D8 and timed contact damage",
                priority=4,
            )
        if 3 in items and timed.count((7, 3090)) > 1 and pair != 209:
            names.add(
                table,
                logical,
                "Actions",
                "Pee variation",
                "Item 3 and the repeated collision used in the regular pee animation",
            )
        if 0x3B in items and timed.count((9, 8193)) >= 2:
            names.add(
                table,
                logical,
                "Movement",
                "Shotgun run",
                "Story shotgun branch and two running step sounds",
                priority=2,
            )
        if (9, 688) in timed and (9 in items or 0x39 in items):
            names.add(
                table,
                logical,
                "Weapons",
                "Reload Uzis" if 9 in items else "Reload auto rifle",
                "Weapon counter reset in func_15065A5C with mechanical sound 688",
            )
        callbacks = {arg for opcode, arg in timed if opcode == 90}
        for item, callback, label in [
            (9, 19, "Fire Uzis"),
            (0x38, 82, "Fire Tommy gun"),
            (0x39, 83, "Fire auto rifle"),
            (0x16, 55, "Fire rocket launcher"),
            (0x24, 69, "Fire sniper rifle"),
            (0x23, 71, "Fire revolver"),
            (0x24, 70, "Fire sniper rifle variation"),
            (0x23, 72, "Fire revolver variation"),
        ]:
            if item in items and callback in callbacks:
                if item == 9:
                    require(20 in callbacks, "Missing second Uzi")
                if item == 0x38:
                    if timed.count((9, 8192)) >= 2:
                        label += " walking"
                    elif timed.count((9, 8193)) >= 2:
                        label += " running"
                names.add(
                    table,
                    logical,
                    "Weapons",
                    label,
                    f"Item 0x{item:02X} in func_15065A5C and timed callback {callback}",
                    priority=4,
                )
        if (105, 133) in timed or (106, 133) in timed:
            # The inspection label for 09/102 is inconclusive. Require the
            # same motion as the corresponding story shotgun attachment.
            opcode = 105 if (105, 133) in timed else 106
            same = [
                candidate
                for candidate, route in enumerate(game.routes[table])
                if route["pair_index"] == pair
            ]
            if any((opcode, 137) in game.events(table, candidate) for candidate in same):
                names.add(
                    table,
                    logical,
                    "Weapons",
                    "Draw shotgun" if opcode == 105 else "Put away shotgun",
                    "Action 133 shares this motion with story shotgun action 137",
                    priority=4,
                )

    move = game.source("77BE0").split("void func_1504C0E8(")[-1].split("\n}")[0]
    for literal, name in [("0x16", "Crouch"), ("0x21", "High-speed stop")]:
        require(f"anim = {literal};" in move, "Unexpected movement branch")
        names.add(table, int(literal, 0), "Movement", name, "Player movement selector in func_1504C0E8")
    require("vel > 1.0f" in move and "? 1 : 0;" in move, "Missing slow movement choice")
    names.add(table, 0, "Movement", "Slow walk", "Low speed branch in func_1504C0E8")
    crouch = game.source("77BE0").split("s32 func_1504C0B8(void) {")[1].split("\n}")[0]
    for value in re.findall(r"return (0x\w+);", crouch):
        names.add(table, int(value, 0), "Movement", "Crouch walk", "Moving with crouch held in func_1504C0B8")

    # Matched C is pinned. Extract IDs from the speed branches, including
    # shared-item arms. Leave an unknown item's identity unspecified.
    actor = game.source("90840").split("s32 func_15064B94(")[1].split("\n}")[0]
    pattern = r"else if \((inner\[0x78\] == [^)]+)\) \{(.*?)\n    \}"
    for condition, block in re.findall(pattern, actor, re.DOTALL):
        item = int(re.search(r"== (\w+)", condition)[1], 0)
        weapon = {0x21: "Katana", 0x19: "Melee weapon", 0x3B: "Shotgun"}.get(item)
        for phase, literal in enumerate(re.findall(r"anim = (0x\w+);", block)):
            speed = "walk" if phase == 0 else "run"
            name = (weapon or "Equipped") + " " + speed
            names.add(
                table,
                int(literal, 0),
                "Movement",
                name,
                f"Item 0x{item:02X} speed branch in func_15064B94",
                role=not weapon,
                priority=0 if weapon else 5,
            )

    # The ground-normal branch and its low-speed exit share a state byte.
    slide = game.source("79F10").split("void func_15051558(Game79F10Actor *arg0,")[1].split("\n}")[0]
    for literal in re.findall(r"anim = (0x\w+);", slide):
        names.add(
            table,
            int(literal, 0),
            "Movement",
            "Slope slide",
            "Ground normal and movement direction in func_15051558",
            role=True,
            priority=3,
        )
    end = re.search(
        r"arg0->speed < 2.0f && arg0->height == 0.0f.*?func_1505E650\(arg0, (0x\w+)", slide, re.DOTALL
    )
    names.add(
        table,
        int(end[1], 0),
        "Movement",
        "Slide stop",
        "Grounded low-speed exit in func_15051558",
        role=True,
        priority=3,
    )

    death = game.source("A9D90").split("void func_1507CD64(GameA9D90Actor *arg0, s32 arg1) {")[1]
    death = death.split("if (sound != -1)")[0].split("switch (arg1) {")[-1]
    for kind, value in re.findall(r"case (\d+):[^:]*?sound = (\w+);", death):
        if int(kind) not in (10, 14):  # model-specific overrides for 83 and 154
            names.add(
                table,
                int(value, 0),
                "Impacts",
                "Death reaction",
                f"Death selector {kind} in func_1507CD64",
                role=True,
                priority=7,
            )


def write_report(path, targets):
    """One row per physical motion, with alternate contexts kept on their own IDs."""
    model_names = json.loads((VIEWER / "src-tauri/src/native/names.json").read_text())
    motions = defaultdict(list)
    for (archive, pair, logical, group, label, level, proof), models in targets.items():
        motions[archive, pair].append((logical, group, label, level, proof, models))

    def rank(row):
        return ({"Observed": 0, "Specific": 1, "Role": 2}[row[3]], row[0])

    def category(key):
        if key[0] == 0 and key[1] in REVIEWED:
            return "Previous"
        return "New specific" if any(row[3] != "Role" for row in motions[key]) else "New role only"

    # Open exclusively so a report can never replace a user's existing file.
    with path.open("x", newline="", encoding="utf-8-sig") as output:
        writer = csv.writer(output)
        writer.writerow(
            [
                "Coverage",
                "Archive model",
                "Bank 02 archive",
                "Pair",
                "Logical ID",
                "Name",
                "Group",
                "Confidence",
                "Evidence",
                "Target model IDs for this route",
                "Other labeled routes for this motion",
            ]
        )
        for archive, pair in sorted(
            motions,
            key=lambda motion: (category(motion) != "New specific", category(motion), motion),
        ):
            best, *other = sorted(motions[archive, pair], key=rank)
            logical, group, label, level, proof, models = best
            confidence = "Confirmed on Conker only" if level == "Observed" and 0 in models else "Inferred"
            writer.writerow(
                [
                    category((archive, pair)),
                    model_names.get(f"01-{archive:04}-00", ""),
                    archive,
                    pair,
                    logical,
                    label,
                    group,
                    confidence,
                    proof,
                    ", ".join(f"01-{model:04}-00" for model in sorted(models)),
                    " | ".join(f"{route:04} {name}" for route, _, name, *_ in other),
                ]
            )


def catalog(game):
    names = Names()
    selections = list(game.selections())
    require(len(selections) == 20211, "Unexpected US route coverage")
    require(
        len({(model, archive, logical) for model, archive, _, logical, _ in selections}) == len(selections),
        "Duplicate target route",
    )
    for opcode, (handler, _) in BEHAVIORS.items():
        require(game.read(0x80086730 + 4 * opcode) == handler, f"Unexpected AI command {opcode}")
    for table in sorted({target_table for _, _, target_table, _, _ in selections}):
        behavior_names(game, names, table)
        responses(game, names, table)
    attachments, labels = prop_names(game, names)
    actions, melee = item_actions(game)
    for table in sorted({target_table for _, archive, target_table, _, _ in selections if archive == 0}):
        idle_names(game, names, table, attachments, labels)
        player_names(game, names, table, actions, melee)

    # Coalesce only identical results after checking every route. Each group
    # is a set of actual target models, never a wildcard for an archive.
    targets = defaultdict(list)
    selected = 0
    pairs = set()
    specific = set()
    direct = set()
    models = set()
    for model, archive, table, logical, pair in selections:
        if (table, logical) not in names.labels:
            continue
        _, label = names.labels[table, logical]
        targets[archive, pair, logical, *label].append(model)
        pairs.add((archive, pair))
        if label[2] != "Role":
            specific.add((archive, pair))
        if model == archive:
            direct.add((archive, pair))
        selected += 1
        models.add(model)

    groups = sorted({tuple(sorted(ids)) for ids in targets.values()})
    lines = ["{", f'  "revision": "{REVISION}",', f'  "groups": {json.dumps(groups)},', '  "labels": [']
    rows = []
    for key, ids in sorted(targets.items()):
        index = groups.index(tuple(sorted(ids)))
        rows.append("    " + json.dumps([index, *key], ensure_ascii=False))
    lines.extend([",\n".join(rows), "  ]", "}", ""])
    require({(0, pair) for pair in REVIEWED} <= specific, "Lost a reviewed pair")
    print(
        f"{len(pairs)} distinct motions ({len(specific)} specific, {len(pairs - specific)} role only), "
        f"{len(pairs) - len(REVIEWED)} new. {len(direct)} direct, {selected} selections "
        f"on {len(models)} models."
    )
    return "\n".join(lines), targets


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("decomp", type=Path)
    parser.add_argument("rom", type=Path)
    parser.add_argument("--check", action="store_true", help="fail on stale output without writing")
    parser.add_argument("--csv", type=Path, help="write a new review CSV, one row per motion")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        reference(args.decomp, Path(tmp))
        text, targets = catalog(Game(args.rom, Path(tmp)))
    if args.check:
        if CATALOG.read_text() != text:
            raise SystemExit("The animation catalog needs regeneration")
    else:
        CATALOG.write_text(text)
    if args.csv:
        write_report(args.csv, targets)


if __name__ == "__main__":
    main()
