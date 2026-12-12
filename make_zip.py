"""Makes Storyreel.zip, the download for Windows.

    python make_zip.py            from the newest commit
    python make_zip.py v1.0.0     from a tag, or any other commit

The ZIP holds two things. The board's files as they stand in that commit: never the files of this folder itself, so
this computer's settings and keys cannot get in. And the folder "python": python.org's small Python for Windows,
unchanged. With it start_board.bat finds a Python on a computer that has neither ComfyUI nor Python yet.

That Python is fetched from python.org once, checked against the checksum python.org gives for it, and kept in this
computer's temporary folder for the next time. Needs git, and a Python from 3.8 on.
"""
import hashlib
import os
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TOP = "Storyreel/"                           # the one folder the ZIP unpacks to
# "Windows embeddable package (64-bit)" on https://www.python.org/downloads/release/python-31411/, with the size and
# the SHA-256 checksum that page gives for it. For a newer Python change all three, then try the board with it.
PYTHON = "https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip"
PYTHON_BYTES = 12663205
PYTHON_SHA256 = "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"
# Files of this computer that a download must never hold. Git does not know them; this is the second lock.
NEVER = ("board_settings.json", "cloud_test_settings.json", "cloud.json", "cloud_usage.json", "cloud_door.py")
NEEDED = ("start_board.bat", "board_server.py", "board.html", "python/python.exe")


def stop(text):
    sys.exit("Storyreel.zip was not made. " + text)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
    return h.hexdigest()


def git(*args):
    try:
        r = subprocess.run(("git", "-C", HERE) + args, capture_output=True)
    except OSError:
        stop("git was not found.")
    if r.returncode:
        stop("git says: " + r.stderr.decode("utf-8", "replace").strip())
    return r.stdout.decode("utf-8", "replace").strip()


def python_package():
    """python.org's package, checked. From this computer's temporary folder where it is there already."""
    keep = os.path.join(tempfile.gettempdir(), "storyreel-make")
    path = os.path.join(keep, PYTHON.rsplit("/", 1)[1])
    if os.path.isfile(path) and sha256(path) == PYTHON_SHA256:
        return path
    os.makedirs(keep, exist_ok=True)
    print("Fetching " + PYTHON)
    part = path + ".part"
    try:
        with urllib.request.urlopen(PYTHON, timeout=60) as r, open(part, "wb") as f:
            for chunk in iter(lambda: r.read(1 << 20), b""):
                f.write(chunk)
    except OSError as e:                     # no connection, or python.org does not answer
        if os.path.exists(part):
            os.remove(part)
        stop("Python could not be fetched: %s" % e)
    size, found = os.path.getsize(part), sha256(part)
    if (size, found) != (PYTHON_BYTES, PYTHON_SHA256):
        os.remove(part)
        stop("The file from python.org is not the expected one: it has %d bytes and the sha256 %s." % (size, found))
    os.replace(part, path)
    return path


def add_python(z, package):
    """Puts every file of python.org's package into the folder python, as it is."""
    n = 0
    with zipfile.ZipFile(package) as src:
        for info in src.infolist():
            name = info.filename.replace("\\", "/")
            if name.startswith("/") or ":" in name or ".." in name.split("/"):
                stop("Python's package holds a file that would land outside its folder: " + info.filename)
            if info.is_dir():
                continue
            new = zipfile.ZipInfo(TOP + "python/" + name, info.date_time)
            new.external_attr = info.external_attr
            z.writestr(new, src.read(info), zipfile.ZIP_DEFLATED, 9)
            n += 1
    return n


def check(path):
    """Looks at the finished ZIP once more, before it gets its name."""
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        damaged = z.testzip()
        if damaged:
            stop("A file inside came out damaged: " + damaged)
        outside = [n for n in names if not n.startswith(TOP)]
        if outside:
            stop("It would unpack outside its folder: " + ", ".join(outside[:5]))
        missing = [n for n in NEEDED if TOP + n not in names]
        if missing:
            stop("Missing in it: " + ", ".join(missing))
        private = [n for n in names if n.rsplit("/", 1)[-1] in NEVER]
        if private:
            stop("It would hold files of this computer: " + ", ".join(private))
        for n in names:                      # a batch file with plain line ends does not run reliably
            if n.lower().endswith((".bat", ".cmd")):
                text = z.read(n)
                if text.count(b"\n") != text.count(b"\r\n"):
                    stop(n + " lost its Windows line ends.")


def make(ref="HEAD", out=None):
    out = out or os.path.join(HERE, "Storyreel.zip")
    commit = git("rev-parse", "--verify", ref + "^{commit}")
    package = python_package()
    part = out + ".part"
    try:
        git("archive", "--format=zip", "-9", "--prefix=" + TOP, "-o", part, commit)
        with zipfile.ZipFile(part, "a") as z:
            files = len([n for n in z.namelist() if not n.endswith("/")])
            pyfiles = add_python(z, package)
        check(part)
    except BaseException:
        if os.path.exists(part):
            os.remove(part)
        raise
    os.replace(part, out)
    print("%s: %.1f MB" % (out, os.path.getsize(out) / 1e6))
    print("  the board as in commit %s: %d files" % (commit[:7], files))
    print("  Python %s from python.org: %d files" % (PYTHON.rsplit("/", 2)[1], pyfiles))
    print("  sha256 " + sha256(out))
    if git("status", "--porcelain", "--untracked-files=no"):
        print("  This folder holds changes that are not committed. They are not in the ZIP.")


if __name__ == "__main__":
    make(*sys.argv[1:3])
