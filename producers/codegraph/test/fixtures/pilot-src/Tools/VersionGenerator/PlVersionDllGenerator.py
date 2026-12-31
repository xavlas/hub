"""Writes the version resource of a library from a template and the build number."""
import argparse
import datetime
import os
import re
import subprocess
import sys

TEMPLATE_CPP = os.path.join(os.path.dirname(__file__), "template.cpp")
TEMPLATE_H = os.path.join(os.path.dirname(__file__), "template.h")
TOKEN = re.compile(r"@(\w+)@")


def read_template(path):
    with open(path, encoding="utf-8") as handle:
        return handle.read()


def build_number():
    result = subprocess.run(["git", "rev-list", "--count", "HEAD"], capture_output=True, text=True)
    if result.returncode != 0:
        return "0"
    return result.stdout.strip()


def settings_from_env(header, options):
    return {
        "build": os.environ.get("BUILD_NUMBER", build_number()),
        "owner": header.get("owner", ""),
        "channel": options.get("channel", "stable"),
    }


def render(template, values):
    return TOKEN.sub(lambda m: str(values.get(m.group(1), m.group(0))), template)


def main(argv):
    parser = argparse.ArgumentParser(description="generate the version files of a DLL")
    parser.add_argument("name")
    parser.add_argument("--major", type=int, default=1)
    parser.add_argument("--minor", type=int, default=0)
    parser.add_argument("--out", default=".")
    args = parser.parse_args(argv)
    values = {
        "NAME": args.name,
        "MAJOR": args.major,
        "MINOR": args.minor,
        "BUILD": build_number(),
        "DATE": datetime.date.today().isoformat(),
    }
    for source, suffix in ((TEMPLATE_CPP, "Version.cpp"), (TEMPLATE_H, "Version.h")):
        target = os.path.join(args.out, args.name + suffix)
        with open(target, "w", encoding="utf-8") as handle:
            handle.write(render(read_template(source), values))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
