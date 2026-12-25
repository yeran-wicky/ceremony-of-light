import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

const VERSION = "1.0.0";
const OUT_DIR = "dist-linux";
const PORTABLE_NAME = `Ceremony-of-Light-v${VERSION}-Linux-Portable`;
const PORTABLE_DIR = join(OUT_DIR, PORTABLE_NAME);
const DEB_STAGE = join(OUT_DIR, "deb-stage");

async function copyRuntimeFiles(targetRoot) {
  await mkdir(join(targetRoot, "dist/server"), { recursive: true });
  await mkdir(join(targetRoot, "scripts"), { recursive: true });
  await mkdir(join(targetRoot, "web/images"), { recursive: true });
  await mkdir(join(targetRoot, "linux"), { recursive: true });

  await cp("dist/server/index.js", join(targetRoot, "dist/server/index.js"));
  await cp("drizzle", join(targetRoot, "drizzle"), { recursive: true });
  await cp("package.json", join(targetRoot, "package.json"));
  await cp("scripts/local.mjs", join(targetRoot, "scripts/local.mjs"));
  await cp("web/images/app-icon.png", join(targetRoot, "web/images/app-icon.png"));
  for (const name of ["ceremony-launcher.py", "qr.py", "ceremony-of-light", "install-desktop.sh"]) {
    await cp(join("linux", name), join(targetRoot, "linux", name));
  }
  await chmod(join(targetRoot, "linux/ceremony-launcher.py"), 0o755);
  await chmod(join(targetRoot, "linux/ceremony-of-light"), 0o755);
  await chmod(join(targetRoot, "linux/install-desktop.sh"), 0o755);
}

execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "inherit" });

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(OUT_DIR, { recursive: true });

// 1. Portable Linux tarball
await copyRuntimeFiles(PORTABLE_DIR);
await writeFile(
  join(PORTABLE_DIR, "README-LINUX.txt"),
  [
    `Ceremony of Light v${VERSION} (Linux Portable)`,
    "",
    "Requirements: Node.js >= 22, Python 3 with GTK 3 (python3-gi, gir1.2-gtk-3.0).",
    "",
    "Run:",
    "  ./linux/ceremony-of-light",
    "",
    "Optional desktop menu entry:",
    "  ./linux/install-desktop.sh",
    "",
  ].join("\n"),
);
execFileSync("tar", ["-czf", join(OUT_DIR, `${PORTABLE_NAME}.tar.gz`), "-C", OUT_DIR, PORTABLE_NAME], {
  stdio: "inherit",
});

// 2. Debian / Ubuntu .deb package
const optDir = join(DEB_STAGE, "opt/ceremony-of-light");
await copyRuntimeFiles(optDir);
await mkdir(join(DEB_STAGE, "DEBIAN"), { recursive: true });
await mkdir(join(DEB_STAGE, "usr/bin"), { recursive: true });
await mkdir(join(DEB_STAGE, "usr/share/applications"), { recursive: true });
await mkdir(join(DEB_STAGE, "usr/share/icons/hicolor/192x192/apps"), { recursive: true });

await symlink("/opt/ceremony-of-light/linux/ceremony-of-light", join(DEB_STAGE, "usr/bin/ceremony-of-light"));
await cp("web/images/app-icon.png", join(DEB_STAGE, "usr/share/icons/hicolor/192x192/apps/ceremony-of-light.png"));
await writeFile(
  join(DEB_STAGE, "usr/share/applications/ceremony-of-light.desktop"),
  [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Ceremony of Light",
    "Comment=Virtual oil-lamp ceremony host and launcher",
    "Exec=/usr/bin/ceremony-of-light",
    "Icon=ceremony-of-light",
    "Terminal=false",
    "Categories=Utility;AudioVideo;",
    "StartupWMClass=ceremony-launcher.py",
    "",
  ].join("\n"),
);
await writeFile(
  join(DEB_STAGE, "DEBIAN/control"),
  [
    "Package: ceremony-of-light",
    `Version: ${VERSION}`,
    "Section: utils",
    "Priority: optional",
    "Architecture: all",
    "Depends: nodejs (>= 22), python3, python3-gi, gir1.2-gtk-3.0, xdg-utils",
    "Maintainer: Local Linux Build <noreply@localhost>",
    "Description: Virtual oil-lamp ceremony host and launcher",
    " Hosts the Ceremony of Light local server and shows the QR code,",
    " phone network selector, and organizer code in a native GTK3 window.",
    "",
  ].join("\n"),
);

const debPath = join(OUT_DIR, `ceremony-of-light_${VERSION}_all.deb`);
execFileSync("dpkg-deb", ["--build", "--root-owner-group", DEB_STAGE, debPath], { stdio: "inherit" });
await rm(DEB_STAGE, { recursive: true, force: true });

console.log("Built Linux packages in", OUT_DIR);
