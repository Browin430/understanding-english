"""Exercise the exact app bundle inside the generated disk image."""
import json
import subprocess
import tempfile
from pathlib import Path


def run(*args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def inspect(volume):
    app = volume / "听懂口语.app"
    contents = app / "Contents"
    bin = contents / "Resources/bin"
    course = contents / "Resources/sample-lesson"
    run("codesign", "--verify", "--deep", "--strict", app)
    run("file", contents / "MacOS/听懂口语")
    run(bin / "yt-dlp", "--version")
    run(bin / "ffmpeg", "-version", stdout=subprocess.DEVNULL)
    run(bin / "ffprobe", "-v", "error", "-show_entries", "format=duration", course / "video.mp4")
    with tempfile.TemporaryDirectory() as directory:
        scratch = Path(directory)
        sample = scratch / "sample.wav"
        run(bin / "ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", "658.57", "-i", course / "video.mp4",
            "-t", "3.16", "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", sample)
        whisper = bin / "whisper"
        run(whisper / "whisper-cli", "-m", whisper / "ggml-small.en-q5_1.bin", "-f", sample,
            "-ng", "-l", "en", "-dtw", "small.en", "-ojf", "-of", scratch / "result")
        transcribed = json.loads((scratch / "result.json").read_text())
        assert any("pool table" in row["text"].lower() for row in transcribed["transcription"]), transcribed
        run(bin / "ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", "660", "-i", course / "video.mp4",
            "-frames:v", "1", scratch / "frame.jpg")
        run(bin / "caption-ocr", scratch, scratch / "ocr.json")
        assert len(json.loads((scratch / "ocr.json").read_text())) == 1
        translation = bin / "translation"
        result = run(translation / "lingua-translate", translation / "en-zh", text=True,
                     input=json.dumps({"text": "What item are you giving up?"}), stdout=subprocess.PIPE)
        assert json.loads(result.stdout)["translation"]
        run("node", "scripts/smoke-macos.mjs", contents / "MacOS/听懂口语", scratch / "profile")


def main():
    image, = Path("release").glob("LinguaLoop-*-mac-*.dmg")
    run("hdiutil", "verify", image)
    with tempfile.TemporaryDirectory() as directory:
        volume = Path(directory) / "disk"
        run("hdiutil", "attach", "-nobrowse", "-readonly", "-mountpoint", volume, image)
        try:
            inspect(volume)
        finally:
            run("hdiutil", "detach", volume)


if __name__ == "__main__":
    main()
