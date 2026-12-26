#!/usr/bin/env python3
"""Everything a person does in a web screen gives a command of the module (openaec/GIDS.md). Standard library only.

    python openaec/check/check_buttons.py            check
    python openaec/check/check_buttons.py --write    put what is not a command yet in src/module/buttons.txt

It looks at clicks, fields (onChange, onBlur), keys (onKeyDown, keydown) and what a component is given to do (onSave={…}). Each is right when it
calls runCommand("group.name") or execute("group.name"), itself or in the functions of the same file that it calls. Any other has a line in
src/module/buttons.txt with the reason, such as "opens a menu", "gives project.update" (when a hook in another file does) or "not yet: needs report.*". A line for something that is
gone is wrong too, and so is one without a reason. One reason may be for a whole file:
"src/pages/Report.tsx # not yet: needs report.*". What only changes a useState of its own component is left out: the
document may not be in one.
"""
import argparse
import json
import re
import sys
from pathlib import Path

# Moving the mouse, focus and the like say nothing about the document by themselves.
QUIET = r"(?:Mouse|Pointer|Touch|Drag|Focus|Scroll|Wheel|Load|Error|Animation|Transition|Composition|Resize|Open|Close|Cancel|Hover|Toggle|Select\b|Copy|Paste)"
CLICK = re.compile(rf"""(?<![\w.])(?:on(?!{QUIET})[A-Z]\w*|on:(?:click|change|input)|@(?:click|change|input)|on(?:click|change|input))(?:[|.]\w+)*\s*=\s*(?=[{{"'])|addEventListener\(\s*["'](?:click|dblclick|contextmenu|keydown|keyup|change|input)["']\s*,""")
ID = r"[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*"
GIVES = re.compile(r"\b(?:runCommand|execute)\s*\(")
PASSED_ON = re.compile(r"(?:\w+\.)*on[A-Z]\w*")
CALLS = re.compile(r"(?<![\w.])([\w.]+)\??\.?\(")
# Says nothing by itself: reading what was typed, and stopping the browser.
PLAIN = re.compile(r"Number|String|Boolean|parseFloat|parseInt|Math\.\w+|.*\.(?:preventDefault|stopPropagation|trim|filter|map|includes|toLowerCase|replace)|if|Set|Map")
END = {"{": "}", "(": ")", "[": "]"}


def value(text, at):
    """What an attribute or an argument holds, from `at`."""
    while text[at].isspace():
        at += 1
    if text[at] in "\"'":
        end = text.index(text[at], at + 1)
        return text[at + 1:end]
    depth, quote, start = [], None, at
    while at < len(text):
        c = text[at]
        if quote:
            if c == "\\":
                at += 1
            elif c == quote:
                quote = None
        elif text.startswith("//", at):
            at = text.find("\n", at) if "\n" in text[at:] else len(text)
        elif text.startswith("/*", at):
            at = text.find("*/", at) + 1 or len(text)
        elif c in "\"'`":
            quote = c
        elif c in END:
            depth.append(END[c])
        elif depth and c == depth[-1]:
            depth.pop()
            if not depth and text[start] == "{":
                return text[start + 1:at]
        elif not depth and c in ",);":
            return text[start:at]
        at += 1
    return text[start:at]


def body(name, text):
    """What a function of this file does; None when it is not one."""
    if made := re.search(rf"\bfunction {name}\s*\([^)]*\)[^{{]*(?=\{{)", text):
        at = made.end()
        while True:
            block = value(text, at)
            end = at + len(block) + 2
            # In `function give(): Promise<{ answer: string }> {` the first braces are a type.
            if not (more := re.match(r"\s*[|&>\[][^{;]*(?=\{)|[ \t]*(?=\{)", text[end:])):
                return block
            at = end + more.end()
    made = re.search(rf"\b(?:const|let) {name}\s*=\s*(?:useCallback\(\s*)?(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::[^=]*)?=>\s*", text)
    return made and value(text, made.end())


def gives_command(what, text, seen=()):
    """Whether a handler gives a command, itself or in a function of the same file that it names or calls, and so on."""
    if GIVES.search(what):
        return True
    names = [what] if re.fullmatch(r"\w+", what) else re.findall(r"(?<![\w.])(\w+)\(", what)
    for name in set(names) - set(seen):
        does = body(name, text)
        if does and gives_command(does, text, (*seen, *names)):
            return True
    return False


def about_itself(what, text, seen=()):
    """Whether it only tells the component around it (its `onSave`), or changes what one component shows (`useState`)."""
    if PASSED_ON.fullmatch(what):
        return True
    own = set(re.findall(r",\s*(set\w+)\s*\]\s*=\s*(?:React\.)?useState\b", text))
    if what in own:
        return True
    calls = [what] if re.fullmatch(r"\w+", what) else [name for name in CALLS.findall(what) if not PLAIN.fullmatch(name)]
    def fine(name):
        if name in own or PASSED_ON.fullmatch(name):
            return True
        does = name.isidentifier() and name not in seen and body(name, text)
        return bool(does) and about_itself(does, text, (*seen, name))
    return bool(calls) and all(map(fine, calls))


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    record = json.loads((Path(__file__).resolve().parents[1] / "taken-over.json").read_text(encoding="utf-8"))
    parser.add_argument("--root", default=Path(__file__).resolve().parents[2] / record["web"], type=Path, help="the folder with the src of the web screen")
    parser.add_argument("--source", default="src")
    parser.add_argument("--commands", default="src/module/commands.json")
    parser.add_argument("--write", action="store_true")
    options = parser.parse_args()
    known = {c["id"]: c for c in json.loads((options.root / options.commands).read_text(encoding="utf-8"))}
    listed = options.root / options.commands
    listed = listed.with_name("buttons.txt")
    reasons = {}
    for line in listed.read_text(encoding="utf-8").splitlines() if listed.exists() else []:
        if line.strip() and not line.startswith("#"):
            place, _, reason = line.partition(" #")
            reasons[place.strip()] = reason.strip()
    problems, others, handled, right = [], [], set(), 0
    files = [p for p in sorted((options.root / options.source).rglob("*")) if p.suffix in (".ts", ".tsx", ".js", ".jsx", ".svelte", ".vue", ".html") and not re.search(r"\.(test|spec|stories)\.|\.d\.ts$|[\\/](openaec-kit|__tests__|node_modules)[\\/]", str(p))]
    for path in files:
        text, name = path.read_text(encoding="utf-8"), path.relative_to(options.root).as_posix()
        handled |= set(re.findall(rf"""onCommand\(\s*["'`]({ID})["'`]""", text))
        for gives in re.findall(rf"""\b(?:runCommand|execute)\s*\(\s*["'`]({ID})["'`]""", text):
            if gives not in known:
                problems.append(f"{name}: {gives} is not in {options.commands}")
        for click in CLICK.finditer(text):
            what = " ".join(value(text, click.end()).split())
            if gives_command(what, text):
                right += 1
            elif not about_itself(what, text):
                others.append(f"{name}: {what[:120].strip()}")
    for command in known.values():
        if command.get("needsApp") and command["id"] not in handled | {"app.screenshot", "document.select"}:
            problems.append(f"{command['id']} needs the open app, but nothing carries it out: onCommand(\"{command['id']}\", …)")
    for file in [place for place, reason in reasons.items() if ": " not in place and reason]:
        if any(place.startswith(f"{file}: ") for place in others):
            others = [place for place in others if not place.startswith(f"{file}: ")] + [file]
    if options.write:
        head = "# What a person does that gives no command, with the reason: only what is about the screen itself, or \"not yet: …\".\n"
        listed.write_text(head + "".join(f"{place} # {reasons.get(place, '')}".rstrip() + "\n" for place in dict.fromkeys(others)), encoding="utf-8")
        print(f"{len(set(others))} lines in {listed.relative_to(options.root)}. Make a command of each, or say why not.")
        return 0
    problems += [f"{place}\n      gives no command, and has no reason in {listed.name}" for place in dict.fromkeys(others) if not reasons.get(place)]
    problems += [f"{listed.name}: {place}\n      is not there any more: take the line away" for place in reasons if place not in others]
    if not right and not others:
        problems.append(f"no button at all in {options.root / options.source}: give the right folder with --root and --source")
    # A handler out of a hook in another file: the reason names the command.
    gives = {place: m[1] for place, reason in reasons.items() if (m := re.match(rf"gives ({ID})\b", reason))}
    problems += [f"{listed.name}: {place}\n      gives {id}, which is not in {options.commands}" for place, id in gives.items() if id not in known]
    right += len(gives)
    for problem in problems:
        print("WRONG", problem)
    later = sum(r.lower().startswith("not yet") for r in reasons.values())
    print(f"{right} give a command, {len(reasons) - later - len(gives)} are about the screen itself, {later} not yet." + (f" {len(problems)} wrong." if problems else ""))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
