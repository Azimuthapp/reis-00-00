"""Build the offline game APK with Android SDK Build Tools and the Android Studio JDK."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile
import xml.etree.ElementTree as ET

android = Path(__file__).resolve().parent
root = android.parent
sdk = Path(os.environ.get("ANDROID_HOME") or Path.home() / "AppData/Local/Android/Sdk")
jdk = Path(os.environ.get("JAVA_HOME") or Path(os.environ["ProgramFiles"]) / "Android/Android Studio/jbr")
tools = sdk / "build-tools/36.0.0"
platform = next((p / "android.jar" for p in sorted((sdk / "platforms").glob("android-*"), reverse=True)
                 if (p / "android.jar").is_file()), None)
if platform is None:
    raise SystemExit("Android SDK platform missing")
os.environ["JAVA_HOME"] = str(jdk)
os.environ["PATH"] = str(jdk / "bin") + os.pathsep + os.environ["PATH"]

def run(executable, *args, cwd=None):
    subprocess.run([str(executable), *map(str, args)], check=True, cwd=cwd)

def java_tool(jar, *args):
    run(jdk / "bin/java.exe", "-jar", tools / "lib" / jar, *args)

parser = argparse.ArgumentParser()
parser.add_argument("--release", action="store_true")
release = parser.parse_args().release
manifest = ET.parse(android / "AndroidManifest.xml")
version_attr = "{http://schemas.android.com/apk/res/android}versionName"
version = manifest.getroot().attrib[version_attr]
if release:
    key = android / ".local-signing/release.p12"
    if not key.is_file() or not os.environ.get("AZIMUTH_RELEASE_PASSWORD"):
        raise SystemExit("Use android/release.ps1 with the existing release keystore.")
    signing_options = ["--ks-key-alias", "azimuth-games", "--ks-pass", "env:AZIMUTH_RELEASE_PASSWORD"]
else:
    manifest.getroot().set(version_attr, version + "-test")
    key = android / ".local-signing/debug.p12"
    signing_options = ["--ks-pass", "pass:android"]
output = root / ("Azimuth-Games-Reis-00-00-" + (version if release else "test") + ".apk")
with tempfile.TemporaryDirectory() as folder:
    work = Path(folder)
    web = work / "web"
    web.mkdir()
    for file in [root / "index.html", root / "style.css", *root.glob("*.js")]:
        shutil.copyfile(file, web / file.name)
    shutil.copytree(root / "assets", web / "assets")
    # The Windows native build tools decode command-line paths using the system code page.
    shutil.copytree(android / "res", work / "res")
    shutil.copyfile(platform, work / "android.jar")
    ET.register_namespace("android", "http://schemas.android.com/apk/res/android")
    manifest.write(work / "AndroidManifest.xml", encoding="utf-8", xml_declaration=True)
    run(tools / "aapt2.exe", "compile", "--dir", "res", "-o", "resources.zip", cwd=work)
    unsigned = work / "unsigned.apk"
    run(tools / "aapt2.exe", "link", *([] if release else ["--debug-mode"]), "-o", "resources.apk", "-I", "android.jar",
        "--manifest", "AndroidManifest.xml", "-A", "web", "resources.zip", cwd=work)
    classes = work / "classes"
    classes.mkdir()
    run(jdk / "bin/javac.exe", "--release", "8", "-encoding", "UTF-8", "-cp", platform,
        "-d", classes, *android.glob("src/**/*.java"))
    classzip = work / "classes.jar"
    with zipfile.ZipFile(classzip, "w") as jar:
        for file in classes.rglob("*.class"):
            jar.write(file, file.relative_to(classes))
    run(jdk / "bin/java.exe", "-cp", tools / "lib/d8.jar", "com.android.tools.r8.D8",
        "--min-api", "28", "--lib", platform, "--output", work, classzip)
    with zipfile.ZipFile(work / "resources.apk") as resources, zipfile.ZipFile(unsigned, "w") as apk:
        for entry in resources.infolist():
            apk.writestr(entry.filename, resources.read(entry), compress_type=entry.compress_type)
        apk.write(work / "classes.dex", "classes.dex")
    aligned = work / "aligned.apk"
    run(tools / "zipalign.exe", "-f", "4", unsigned.name, aligned.name, cwd=work)
    if not release and not key.exists():
        key.parent.mkdir(exist_ok=True)
        run(jdk / "bin/keytool.exe", "-genkeypair", "-storetype", "PKCS12", "-keystore", key,
            "-storepass", "android", "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048",
            "-validity", "10000", "-dname", "CN=Android Debug,O=Azimuth Games,C=US")
    signed = work / "game.apk"
    java_tool("apksigner.jar", "sign", "--ks", key, *signing_options,
              "--v4-signing-enabled", "false", "--out", signed, aligned)
    java_tool("apksigner.jar", "verify", "--verbose", signed)
    run(tools / "zipalign.exe", "-c", "4", signed.name, cwd=work)
    shutil.copyfile(signed, output)
print(output)
