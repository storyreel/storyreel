"""Makes Storyreel.zip, the download for Windows.

    python make_zip.py            from the newest commit
    python make_zip.py v1.0.1     from a tag, or any other commit

The ZIP unpacks to one folder, Storyreel, with two things in it: Storyreel.exe, the program to start, and the folder
"app" with everything else.

"app" holds the board's files as they stand in that commit: never the files of this folder itself, so this computer's
settings and keys cannot get in. And the folder "python": python.org's small Python for Windows, unchanged. With it
start_board.bat finds a Python on a computer that has neither ComfyUI nor Python yet.

Storyreel.exe is built here, from the folder "start" as it stands in that commit, with the C# compiler that is part
of Windows. It runs start_board.bat in "app" without a console window (see start/Storyreel.cs).

The version is written in js/version.js. The start program has to say the same number, and so does a version tag
(v1.0.2) when the ZIP is made from one: otherwise no ZIP is made.

That Python is fetched from python.org once, checked against the checksum python.org gives for it, and kept in this
computer's temporary folder for the next time. Needs Windows, git, and a Python from 3.8 on.
"""
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
TOP = "Storyreel/"                           # the one folder the ZIP unpacks to
APP = TOP + "app/"                           # everything in it but the program to start
START = ("Storyreel.cs", "app.manifest", "storyreel.ico")   # what Storyreel.exe is built from, in the folder "start"
# "Windows embeddable package (64-bit)" on https://www.python.org/downloads/release/python-31411/, with the size and
# the SHA-256 checksum that page gives for it. For a newer Python change all three, then try the board with it.
PYTHON = "https://www.python.org/ftp/python/3.14.11/python-3.14.11-embed-amd64.zip"
PYTHON_BYTES = 12663205
PYTHON_SHA256 = "52b9775fe08eb7344068fb2ea161482cd78fdccbbe921603271cd60aaaec5964"
# Files of this computer that a download must never hold. Git does not know them; this is the second lock.
NEVER = ("board_settings.json", "cloud_test_settings.json", "cloud.json", "cloud_usage.json")
NEEDED = ("Storyreel.exe", "app/start_board.bat", "app/board_server.py", "app/board.html", "app/python/python.exe")


def stop(text):
    sys.exit("Storyreel.zip was not made. " + text)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for part in iter(lambda: f.read(1 << 20), b""):
            h.update(part)
    return h.hexdigest()


def git(*args, raw=False):
    """What git answers, as text, or with raw as the bytes it gave (a file's content)."""
    try:
        r = subprocess.run(("git", "-C", HERE) + args, capture_output=True)
    except OSError:
        stop("git was not found.")
    if r.returncode:
        stop("git says: " + r.stderr.decode("utf-8", "replace").strip())
    return r.stdout if raw else r.stdout.decode("utf-8", "replace").strip()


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


def version(commit, ref):
    """The board's version, as that commit has it in js/version.js. The start program and a version tag must say the same."""
    def has(path):
        return not subprocess.run(("git", "-C", HERE, "cat-file", "-e", "%s:%s" % (commit, path)), capture_output=True).returncode

    def read(path):
        return git("show", "%s:%s" % (commit, path), raw=True).decode("utf-8", "replace")

    if not (has("js/version.js") and has("start/Storyreel.cs") and has("start/app.manifest")):
        stop("That commit does not say its version in js/version.js yet. Make its ZIP with the make_zip.py of that commit.")
    found = re.search(r'^const VERSION = "(\d+\.\d+\.\d+)";', read("js/version.js"), re.M)
    if not found:
        stop("js/version.js does not say the version as three numbers, like 1.0.2.")
    v = found.group(1)
    said = (("AssemblyVersion in start/Storyreel.cs", re.findall(r'AssemblyVersion\("([^"]*)"\)', read("start/Storyreel.cs"))),
            ("AssemblyFileVersion in start/Storyreel.cs", re.findall(r'AssemblyFileVersion\("([^"]*)"\)', read("start/Storyreel.cs"))),
            ("assemblyIdentity in start/app.manifest", re.findall(r'<assemblyIdentity version="([^"]*)"', read("start/app.manifest"))))
    other = ["%s says %s" % (where, ", ".join(nums) or "nothing") for where, nums in said if nums != [v + ".0"]]
    if other:
        stop("The board is version %s (js/version.js), but %s. They have to say %s.0." % (v, "; ".join(other), v))
    if re.fullmatch(r"v\d+\.\d+\.\d+", ref) and ref != "v" + v:
        stop("The ZIP is asked for the tag %s, but the board in it says version %s (js/version.js)." % (ref, v))
    return v


def start_program(commit):
    """Storyreel.exe, built from the folder "start" as it is in that commit. -> its bytes"""
    if subprocess.run(("git", "-C", HERE, "cat-file", "-e", "%s:start/%s" % (commit, START[0])), capture_output=True).returncode:
        stop('That commit has no folder "start" yet. Make its ZIP with the make_zip.py of that commit.')
    net = os.path.join(os.environ.get("SystemRoot") or r"C:\Windows", "Microsoft.NET")
    csc = next((p for p in (os.path.join(net, bits, "v4.0.30319", "csc.exe") for bits in ("Framework64", "Framework"))
                if os.path.isfile(p)), None)
    if not csc:
        stop("The C# compiler that is part of Windows was not found (csc.exe in %s). Storyreel.exe is built with it." % net)
    with tempfile.TemporaryDirectory(prefix="storyreel-start-") as d:
        for name in START:
            with open(os.path.join(d, name), "wb") as f:
                f.write(git("show", "%s:start/%s" % (commit, name), raw=True))
        r = subprocess.run((csc, "-nologo", "-codepage:65001", "-target:winexe", "-optimize+", "-platform:anycpu",
                            "-win32icon:storyreel.ico", "-win32manifest:app.manifest", "-r:System.Windows.Forms.dll",
                            "-r:System.Drawing.dll", "-out:Storyreel.exe", "Storyreel.cs"), cwd=d, capture_output=True)
        built = os.path.join(d, "Storyreel.exe")
        if r.returncode or not os.path.isfile(built):
            stop("Storyreel.exe could not be built. The compiler says: " + (r.stdout + r.stderr).decode("utf-8", "replace").strip())
        with open(built, "rb") as f:
            return f.read()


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
            new = zipfile.ZipInfo(APP + "python/" + name, info.date_time)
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
        top = sorted({n[len(TOP):].split("/", 1)[0] for n in names} - {""})
        if top != ["Storyreel.exe", "app"]:   # whoever unpacks it sees what to start
            stop("Its folder would hold more than Storyreel.exe and the folder app: " + ", ".join(top))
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
    ver = version(commit, ref)
    package = python_package()
    exe = start_program(commit)
    when = time.localtime(int(git("show", "-s", "--format=%ct", commit)))[:6]   # the commit's time, as the board's files get it
    part = out + ".part"
    try:
        git("archive", "--format=zip", "-9", "--prefix=" + APP, "-o", part, commit)
        with zipfile.ZipFile(part, "a") as z:
            files = len([n for n in z.namelist() if not n.endswith("/")])
            pyfiles = add_python(z, package)
            z.writestr(zipfile.ZipInfo(TOP + "Storyreel.exe", when), exe, zipfile.ZIP_DEFLATED, 9)
        check(part)
    except BaseException:
        if os.path.exists(part):
            os.remove(part)
        raise
    os.replace(part, out)
    print("%s: version %s, %.1f MB" % (out, ver, os.path.getsize(out) / 1e6))
    print("  Storyreel.exe, built from the folder start: %d bytes" % len(exe))
    print("  in app, the board as in commit %s: %d files" % (commit[:7], files))
    print("  in app, Python %s from python.org: %d files" % (PYTHON.rsplit("/", 2)[1], pyfiles))
    print("  sha256 " + sha256(out))
    if git("status", "--porcelain", "--untracked-files=no"):
        print("  This folder holds changes that are not committed. They are not in the ZIP.")


if __name__ == "__main__":
    make(*sys.argv[1:3])
