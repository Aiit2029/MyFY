"""Reconstruct the recorded North release offline and test only the redesign on top."""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile


HERE = Path(__file__).resolve().parent
GIT = HERE.parents[3]
STOREFRONT = GIT / "medusa" / "storefront"
RELEASE = GIT.parent / "MyFY-North-Release"
ROLLBACK = RELEASE / "rollback-20261130T033636Z-pre-impeccable"
BASE = "39b92a6d7553356d57e13e28c6d46aba4664d637"
PATCH = RELEASE / "north-runtime.patch"
RUNTIME = HERE / ".runtime"
INPUTS = "src public scripts/check-theme.mjs next.config.js tsconfig.json tailwind.config.js postcss.config.js package.json package-lock.json check-env-variables.js".split()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def checked(command, **kwargs):
    return subprocess.run(command, check=True, **kwargs)


def same_source(name, old, new):
    if old == new:
        return True
    if old is None or new is None or name.endswith((".jpg", ".png", ".webp")):
        return False
    return old.replace(b"\r\n", b"\n") == new.replace(b"\r\n", b"\n")


def prepare():
    assert digest(PATCH.read_bytes()) == "f8f8ba5b1f1ce60874349c725ed990239edff62a46a15376ed1b8fec391f1526"
    RUNTIME.mkdir(exist_ok=True)
    stage = Path(tempfile.mkdtemp(prefix="release-", dir=RUNTIME))
    prefix = "medusa/storefront/"
    archive = checked(["git", "-c", "core.autocrlf=false", "-C", str(GIT), "archive", "--format=zip", BASE, *[prefix + path for path in INPUTS]], capture_output=True).stdout
    with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
        for entry in zipped.infolist():
            if entry.is_dir():
                continue
            name = Path(entry.filename)
            assert not name.is_absolute() and ".." not in name.parts and entry.filename.startswith(prefix) and not name.name.startswith(".env")
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(zipped.read(entry))
    git_env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    git_env["GIT_CEILING_DIRECTORIES"] = str(RUNTIME)
    assert subprocess.run(["git", "rev-parse", "--is-inside-work-tree"], cwd=stage, env=git_env, capture_output=True).returncode != 0
    apply_cmd = ["git", "-c", "core.autocrlf=false", "apply", "--include=medusa/storefront/**", "--whitespace=error"]
    checked([*apply_cmd, "--check", str(PATCH)], cwd=stage, env=git_env)
    checked([*apply_cmd, str(PATCH)], cwd=stage, env=git_env)
    old_manifest = json.loads((RELEASE / "manifest.json").read_text(encoding="utf-8-sig"))
    old_files = [row for row in old_manifest["files"] if row["path"].startswith(prefix)]
    for row in old_files:
        assert digest((stage / row["path"]).read_bytes().replace(b"\r\n", b"\n")) == row["normalized_sha256"], row["path"]
    target = stage / prefix
    copy = subprocess.run(["robocopy", str(STOREFRONT / "node_modules"), str(target / "node_modules"), "/E", "/XJ", "/COPY:DAT", "/MT:12", "/R:1", "/W:1", "/NFL", "/NDL", "/NP", "/NJH", "/NJS", "/XD", ".cache", ".tmp"], cwd=stage, stdout=subprocess.DEVNULL)
    assert 0 <= copy.returncode < 8
    assert (target / "node_modules" / "next" / "package.json").is_file()
    (stage / "prepared.json").write_text(json.dumps({"git_base": BASE, "runtime_patch": old_manifest["patch_sha256"], "previous_runtime_files_verified": len(old_files)}, indent=2), encoding="utf-8")
    print(stage)


def build(name):
    stage = (RUNTIME / name).resolve(strict=True)
    assert stage.parent == RUNTIME and stage.name.startswith("release-")
    target = stage / "medusa" / "storefront"
    evidence = json.loads((stage / "prepared.json").read_text(encoding="utf-8"))
    result = stage / "default-build.log"
    assert not result.exists() and not (target / ".next").exists()
    sys.path.insert(0, str(RELEASE / "north-redesign-source-20261130"))
    import candidate
    data, index = candidate.create(ROLLBACK, STOREFRONT)
    _, payloads = candidate.load_bundle(data)
    for row in index["entries"]:
        relative = row["path"]
        destination = target / relative
        before = destination.read_bytes() if destination.exists() else None
        after = candidate.project(row, payloads[relative], before, False)
        assert candidate.project(row, payloads[relative], after, True) == before
        assert same_source(relative, after, (STOREFRONT / relative).read_bytes())
        destination.parent.mkdir(parents=True, exist_ok=True)
        destination.write_bytes(after)
    nudge = "src/modules/shipping/components/free-shipping-price-nudge/index.tsx"
    old_nudge = checked(["git", "-C", str(GIT), "show", BASE + ":medusa/storefront/" + nudge], capture_output=True).stdout
    assert same_source(nudge, (target / nudge).read_bytes(), old_nudge)
    assert not same_source(nudge, old_nudge, (STOREFRONT / nudge).read_bytes())
    env = {key: value for key, value in os.environ.items() if key.upper() in {"PATH", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "TEMP", "TMP", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "PROGRAMFILES", "PROGRAMFILES(X86)"}}
    profile = stage / "profile"
    profile.mkdir()
    env.update({key: str(profile) for key in ["HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "NPM_CONFIG_CACHE"]})
    env.update(NODE_ENV="production", NEXT_DIST_DIR=".next/prod", NEXT_TELEMETRY_DISABLED="1", NEXT_PUBLIC_SHOP_THEME="forlz-north", NEXT_PUBLIC_DEFAULT_REGION="us", NEXT_PUBLIC_BASE_URL="http://127.0.0.1:4818", NEXT_PUBLIC_MEDUSA_BACKEND_URL="http://127.0.0.1:4819", MEDUSA_BACKEND_URL="http://127.0.0.1:4819", NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY="pk_offline_build_fixture", NPM_CONFIG_AUDIT="false", NPM_CONFIG_FUND="false", NPM_CONFIG_UPDATE_NOTIFIER="false")
    with result.open("xb") as output:
        proc = subprocess.run([shutil.which("npm.cmd"), "run", "build"], cwd=target, env=env, stdout=output, stderr=subprocess.STDOUT)
    if proc.returncode != 0:
        print(result)
        raise SystemExit(proc.returncode)
    build_id = (target / ".next" / "prod" / "BUILD_ID").read_text(encoding="utf-8").strip()
    assert build_id
    evidence.update(command="npm run build", exit_code=0, build_id=build_id, bundler="Turbopack" if "Turbopack" in result.read_text(encoding="utf-8", errors="replace") else "see log", redesign_files=len(index["entries"]), redesign_bundle_sha256=digest(data), unpublished_shipping_nudge_excluded=True, default_build_log=str(result))
    (stage / "verified.json").write_text(json.dumps(evidence, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps(evidence, ensure_ascii=False))


if __name__ == "__main__":
    if sys.argv[1:] == ["prepare"]:
        prepare()
    elif len(sys.argv) == 3 and sys.argv[1] == "build":
        build(sys.argv[2])
    else:
        raise SystemExit("Usage: python -B verify-release-build.py prepare | build <prepared folder name>")
