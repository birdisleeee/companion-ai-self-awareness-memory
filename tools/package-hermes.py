"""Build and check a portable Hermes ZIP using the audited Node file list."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]


def package(output):
    output = Path(output).resolve()
    if output.is_relative_to(ROOT):
        raise ValueError("Choose an output directory outside the source tree")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="clean-plugin-") as temp:
        folder = Path(temp) / "companion-memory"
        subprocess.run(["node", str(ROOT / "tools/build-hermes-plugin.mjs"), "--output", str(folder)], check=True)
        manifest = json.loads((folder / "bundle-manifest.json").read_text(encoding="utf-8"))
        paths = {entry["path"]: entry["sha256"] for entry in manifest["files"]}
        paths["bundle-manifest.json"] = hashlib.sha256((folder / "bundle-manifest.json").read_bytes()).hexdigest()
        if set(paths) != {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_file()}:
            raise ValueError("Unexpected file in the distribution")
        archive = output / ("companion-memory-v" + manifest["version"] + ".zip")
        with ZipFile(archive, "x") as bundle:
            for relative in sorted(paths):
                info = ZipInfo(folder.name + "/" + relative)
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                bundle.writestr(info, (folder / relative).read_bytes(), compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as bundle:
            if len(bundle.namelist()) != len(paths) or bundle.testzip():
                raise ValueError("Invalid package")
            for relative, expected in paths.items():
                if hashlib.sha256(bundle.read(folder.name + "/" + relative)).hexdigest() != expected:
                    raise ValueError("Content mismatch")
        checksum = hashlib.sha256(archive.read_bytes()).hexdigest()
        with archive.with_suffix(".zip.sha256").open("x", encoding="ascii", newline="\n") as stream:
            stream.write(f"{checksum}  {archive.name}\n")
        print(json.dumps({"artifact": archive.name, "files": len(paths), "sha256": checksum}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True)
    package(parser.parse_args().output)
