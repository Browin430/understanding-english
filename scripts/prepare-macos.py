"""Bundle native media tools and offline models for the current Mac architecture."""
import hashlib
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
FFMPEG = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/"
WHISPER = "9386f239401074690479731c1e41683fbbeac557"
MODEL = "ggml-small.en-q5_1.bin"
CHECKSUMS = {
    "ffmpeg-darwin-arm64": "a90e3db6a3fd35f6074b013f948b1aa45b31c6375489d39e572bea3f18336584",
    "ffmpeg-darwin-x64": "ebdddc936f61e14049a2d4b549a412b8a40deeff6540e58a9f2a2da9e6b18894",
    "ffprobe-darwin-arm64": "bb2db6f5d8cef919da12fbf592119a987202a8c060a886f3cab091f9cab90b64",
    "ffprobe-darwin-x64": "fa3add0ce901f7241abe0dfc0155d958fc834aca3f8ce61f87cc712ae669c1e0",
    "yt-dlp_macos": "57654854886d0398a798895aadf5173e2749fbb5e249b9f3728022ab376e11fb",
    MODEL: "bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30",
}


def matches(file, checksum):
    if not file.is_file(): return False
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == checksum


def fetch(url, dest, checksum, executable=False):
    if not matches(dest, checksum):
        part = dest.with_suffix(".download")
        subprocess.run(["curl", "--fail", "--location", "--silent", "--show-error",
                        "--retry", "3", "--connect-timeout", "20", "--max-time", "300",
                        "--output", part, url], check=True)
        if not matches(part, checksum):
            part.unlink(missing_ok=True)
            raise RuntimeError(f"SHA-256 mismatch for {dest.name}")
        part.replace(dest)
    if executable: dest.chmod(0o755)


def run(*args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def main():
    arch = {"aarch64": "arm64", "arm64": "arm64", "x86_64": "x64"}.get(platform.machine())
    if sys.platform != "darwin" or not arch:
        raise SystemExit("Build on a supported macOS machine.")
    os.environ.setdefault("MACOSX_DEPLOYMENT_TARGET", "13.0")
    target = ROOT / "resources/bin" / f"darwin-{arch}"
    whisper = target / "whisper"
    whisper.mkdir(parents=True, exist_ok=True)
    CACHE.mkdir(exist_ok=True)
    for tool in ("ffmpeg", "ffprobe"):
        name = f"{tool}-darwin-{arch}"
        fetch(FFMPEG + name, target / tool, CHECKSUMS[name], executable=True)
    fetch("https://github.com/yt-dlp/yt-dlp/releases/download/2026.11.23/yt-dlp_macos",
          target / "yt-dlp", CHECKSUMS["yt-dlp_macos"], executable=True)
    fetch(f"https://huggingface.co/ggerganov/whisper.cpp/resolve/f281eb4/{MODEL}?download=1",
          whisper / MODEL, CHECKSUMS[MODEL])

    revision = whisper / "build-revision.txt"
    if not (whisper / "whisper-cli").is_file() or not revision.is_file() or revision.read_text() != WHISPER:
        tree = CACHE / "whisper-macos"
        if not tree.exists():
            run("git", "clone", "--depth", "1", "--branch", "v1.8.4", "https://github.com/ggml-org/whisper.cpp", tree)
        if subprocess.check_output(["git", "-C", tree, "rev-parse", "HEAD"], text=True).strip() != WHISPER:
            raise RuntimeError("Unexpected whisper.cpp revision")
        build = CACHE / f"whisper-darwin-{arch}"
        run("cmake", "-S", tree, "-B", build, "-DCMAKE_BUILD_TYPE=Release", "-DBUILD_SHARED_LIBS=OFF",
            "-DGGML_METAL=OFF", "-DGGML_OPENMP=OFF", "-DGGML_NATIVE=OFF",
            "-DWHISPER_BUILD_TESTS=OFF", "-DWHISPER_BUILD_EXAMPLES=ON")
        run("cmake", "--build", build, "--target", "whisper-cli", "--parallel", "3")
        shutil.copy2(build / "bin/whisper-cli", whisper / "whisper-cli")
        revision.write_text(WHISPER)
    run("xcrun", "swiftc", "-O", "-target", f"{platform.machine()}-apple-macosx13.0",
        ROOT / "scripts/caption-ocr.swift", "-o", target / "caption-ocr")
    run(sys.executable, ROOT / "scripts/prepare-translation.py", arch)
    generate_icon()


def generate_icon():
    icon = ROOT / "resources/icons/listen-english.png"
    output = CACHE / "listen-english.iconset"
    output.mkdir(exist_ok=True)
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            edge = str(size * scale)
            suffix = "@2x" if scale == 2 else ""
            run("sips", "-z", edge, edge, icon, "--out", output / f"icon_{size}x{size}{suffix}.png",
                stdout=subprocess.DEVNULL)
    run("iconutil", "-c", "icns", "-o", ROOT / "resources/icons/listen-english.icns", output)


if __name__ == "__main__":
    main()
