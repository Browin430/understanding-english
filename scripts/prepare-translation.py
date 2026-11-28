import hashlib
import shutil
import subprocess
import sys
import urllib.request
import venv
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
DESTINATION = ROOT / "resources" / "bin" / "translation"
WORKER = Path(__file__).with_name("lingua-translate.py")
MODEL_URL = "https://argos-net.com/v1/translate-en_zh-1_9.argosmodel"
MODEL_MIRROR = ("https://huggingface.co/TiberiuCristianLeon/Argostranslate/resolve/"
                "0ef3207d6d277935db52fdb7a77334026a7b1f9c/translate-en_zh-1_9.argosmodel?download=1")
MODEL_HASH = "433e7c4f034d87fbe2353161e05f18646d7999452f801a4e1f0378522b9850ab"
DEPENDENCIES = ("ctranslate2==4.7.2", "sentencepiece==0.2.1", "pyinstaller==6.17.0")


def check_hash(file):
    if not file.is_file():
        return False
    with file.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == MODEL_HASH


def model_archive():
    archive = CACHE / "translation-model" / "en_zh.argosmodel"
    if check_hash(archive):
        return archive
    archive.parent.mkdir(parents=True, exist_ok=True)
    temporary = archive.with_suffix(".download")
    sources = (MODEL_MIRROR, MODEL_URL) if sys.platform == "darwin" else (MODEL_URL, MODEL_MIRROR)
    error = None
    for url in sources:
        try:
            with urllib.request.urlopen(url, timeout=45) as source, temporary.open("wb") as target:
                shutil.copyfileobj(source, target)
            if not check_hash(temporary):
                raise ValueError("Translation model checksum verification failed.")
            temporary.replace(archive)
            return archive
        except (OSError, ValueError) as failure:
            error = failure
        finally:
            temporary.unlink(missing_ok=True)
    raise RuntimeError("Unable to download the verified English–Chinese translation model.") from error


def main():
    windows = sys.platform == "win32"
    destination = DESTINATION if windows else ROOT / "resources" / "bin" / ("darwin-" + sys.argv[1]) / "translation"
    executable = "lingua-translate.exe" if windows else "lingua-translate"
    stamp = destination / "build.sha256"
    fingerprint = hashlib.sha256(WORKER.read_bytes() + Path(__file__).read_bytes()).hexdigest()
    if (stamp.is_file() and stamp.read_text() == fingerprint and
            (destination / executable).is_file() and
            (destination / "en-zh" / "model" / "model.bin").is_file()):
        return
    archive = model_archive()
    name = "translator" if windows else f"translator-darwin-{sys.argv[1]}"
    environment = CACHE / f"{name}-env"
    python = environment / ("Scripts/python.exe" if windows else "bin/python")
    if not python.is_file():
        venv.create(environment, with_pip=True)
    subprocess.run([python, "-m", "pip", "install", "--disable-pip-version-check",
                    "--only-binary=:all:", *DEPENDENCIES], check=True)
    build = CACHE / f"{name}-build"
    build.mkdir(parents=True, exist_ok=True)
    subprocess.run([
        python, "-m", "PyInstaller", "--noconfirm", "--onedir", "--name", "lingua-translate",
        "--collect-binaries", "ctranslate2", "--copy-metadata", "ctranslate2",
        "--copy-metadata", "sentencepiece", "--copy-metadata", "numpy",
        "--distpath", build / "dist", "--workpath", build / "work", "--specpath", build, WORKER,
    ], check=True)
    shutil.copytree(build / "dist" / "lingua-translate", destination, dirs_exist_ok=True, symlinks=True)
    with ZipFile(archive) as model:
        for name in ("model/model.bin", "model/config.json", "model/shared_vocabulary.json",
                     "sentencepiece.model", "README.md", "metadata.json"):
            item = destination / "en-zh" / name
            item.parent.mkdir(parents=True, exist_ok=True)
            with model.open("translate-en_zh-1_9/" + name) as source, item.open("wb") as target:
                shutil.copyfileobj(source, target)
    stamp.write_text(fingerprint)


if __name__ == "__main__":
    if sys.platform != "win32" and (sys.platform != "darwin" or sys.argv[1:] not in (["arm64"], ["x64"])):
        raise SystemExit("On macOS specify the target: arm64 or x64.")
    main()
