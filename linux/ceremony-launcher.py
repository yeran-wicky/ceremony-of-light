#!/usr/bin/env python3
"""Native GTK3 desktop launcher for Ceremony of Light on Linux."""

from __future__ import annotations

import json
import os
import signal
import subprocess
import sys
import threading
import urllib.parse
from pathlib import Path

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import Gdk, GdkPixbuf, Gio, GLib, Gtk  # noqa: E402

from qr import encode_qr  # noqa: E402

APP_TITLE = "Ceremony of Light"
CSS = b"""
window, .launcher-root {
  background-color: #140c10;
  color: #f6ede4;
}
.card {
  background-color: #21151b;
  border: 1px solid #3c2831;
  border-radius: 12px;
  padding: 10px 12px;
}
.title-label {
  font-size: 18px;
  font-weight: 700;
  color: #fff6ea;
}
.muted-label {
  color: #c8b6ab;
  font-size: 12px;
}
.section-label {
  color: #d8c7bc;
  font-size: 12px;
  font-weight: 600;
}
.code-value {
  font-family: monospace;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 4px;
  color: #f6bd54;
}
.url-value {
  font-family: monospace;
  font-size: 12px;
  color: #f6ede4;
}
.status-ok {
  color: #7ee09b;
  font-size: 12px;
  font-weight: 600;
}
.status-warn {
  color: #f6bd54;
  font-size: 12px;
  font-weight: 600;
}
.status-err {
  color: #ff8c8c;
  font-size: 12px;
  font-weight: 600;
}
button.primary-btn {
  background-image: none;
  background-color: #e69d2c;
  color: #1a0f08;
  font-weight: 700;
  border: none;
  border-radius: 8px;
  padding: 8px 14px;
}
button.primary-btn:hover {
  background-color: #f2ae3d;
}
button.secondary-btn {
  background-image: none;
  background-color: #2c1d24;
  color: #f6ede4;
  border: 1px solid #4a333d;
  border-radius: 8px;
  padding: 8px 14px;
}
button.secondary-btn:hover {
  background-color: #39262f;
}
"""


def list_lan_ipv4() -> list[tuple[str, str]]:
    """Return [(interface, ipv4)] for non-loopback IPv4 addresses."""
    adapters: list[tuple[str, str]] = []
    try:
        out = subprocess.check_output(
            ["ip", "-j", "-4", "addr", "show", "up"],
            text=True,
            stderr=subprocess.DEVNULL,
            timeout=2,
        )
        for iface in json.loads(out):
            ifname = iface.get("ifname", "lan")
            if ifname == "lo":
                continue
            for info in iface.get("addr_info", []):
                ip = info.get("local")
                if ip and not ip.startswith("127."):
                    adapters.append((ifname, ip))
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError):
        pass
    return adapters


def resolve_data_dir(app_root: Path) -> Path:
    """Choose a writable ceremony data directory."""
    env_dir = os.environ.get("CEREMONY_DATA_DIR")
    if env_dir:
        return Path(env_dir)
    if os.access(app_root, os.W_OK) and (app_root / ".git").exists():
        return app_root / ".ceremony-data"
    xdg_data = Path(os.environ.get("XDG_DATA_HOME", Path.home() / ".local" / "share"))
    return xdg_data / "ceremony-of-light"


class CeremonyLauncher(Gtk.ApplicationWindow):
    def __init__(self, app: Gtk.Application, app_root: Path) -> None:
        super().__init__(application=app, title=APP_TITLE)
        self.app_root = app_root
        self.data_dir = resolve_data_dir(app_root)
        self.proc: subprocess.Popen[str] | None = None
        self.port: int | None = None
        self.scheme = "http"
        self.organizer_code = ""
        self.fallback_ips: list[str] = []
        self.adapters: list[tuple[str, str]] = []
        self.qr_matrix: list[list[bool]] | None = None
        self.shutting_down = False

        self.set_default_size(460, -1)
        self.set_resizable(False)
        self.set_position(Gtk.WindowPosition.CENTER)

        settings = Gtk.Settings.get_default()
        if settings is not None:
            settings.set_property("gtk-application-prefer-dark-theme", True)

        icon_path = app_root / "web" / "images" / "app-icon.png"
        if icon_path.exists():
            try:
                self.set_icon_from_file(str(icon_path))
            except GLib.Error:
                pass

        provider = Gtk.CssProvider()
        provider.load_from_data(CSS)
        Gtk.StyleContext.add_provider_for_screen(
            Gdk.Screen.get_default(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
        )

        self._build_ui(icon_path)
        self.show_all()
        self.connect("delete-event", self._on_close)
        self.start_server()

    def _build_ui(self, icon_path: Path) -> None:
        root = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
        root.get_style_context().add_class("launcher-root")
        root.set_margin_top(16)
        root.set_margin_bottom(16)
        root.set_margin_start(16)
        root.set_margin_end(16)
        self.add(root)

        # Header
        header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        if icon_path.exists():
            try:
                pixbuf = GdkPixbuf.Pixbuf.new_from_file_at_scale(str(icon_path), 44, 44, True)
                header.pack_start(Gtk.Image.new_from_pixbuf(pixbuf), False, False, 0)
            except GLib.Error:
                pass
        title_box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        title_lbl = Gtk.Label(label=APP_TITLE, xalign=0)
        title_lbl.get_style_context().add_class("title-label")
        self.status_lbl = Gtk.Label(label="Starting ceremony host…", xalign=0)
        self.status_lbl.get_style_context().add_class("status-warn")
        title_box.pack_start(title_lbl, False, False, 0)
        title_box.pack_start(self.status_lbl, False, False, 0)
        header.pack_start(title_box, True, True, 0)
        root.pack_start(header, False, False, 0)

        # Organizer code card
        code_card = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        code_card.get_style_context().add_class("card")
        code_info = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        code_title = Gtk.Label(label="ORGANIZER CODE", xalign=0)
        code_title.get_style_context().add_class("section-label")
        self.code_lbl = Gtk.Label(label="------", xalign=0)
        self.code_lbl.set_selectable(True)
        self.code_lbl.get_style_context().add_class("code-value")
        code_info.pack_start(code_title, False, False, 0)
        code_info.pack_start(self.code_lbl, False, False, 0)
        code_card.pack_start(code_info, True, True, 0)

        self.copy_code_btn = Gtk.Button(label="Copy")
        self.copy_code_btn.get_style_context().add_class("secondary-btn")
        self.copy_code_btn.set_valign(Gtk.Align.CENTER)
        self.copy_code_btn.set_sensitive(False)
        self.copy_code_btn.connect("clicked", lambda *_: self._copy_text(self.organizer_code, "Organizer code copied"))
        code_card.pack_end(self.copy_code_btn, False, False, 0)
        root.pack_start(code_card, False, False, 0)

        # QR + Phone network card
        qr_card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=10)
        qr_card.get_style_context().add_class("card")

        net_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        net_lbl = Gtk.Label(label="Phone network", xalign=0)
        net_lbl.get_style_context().add_class("section-label")
        self.net_combo = Gtk.ComboBoxText()
        self.net_combo.connect("changed", lambda *_: self._update_qr())
        refresh_net_btn = Gtk.Button(label="↻")
        refresh_net_btn.set_tooltip_text("Refresh network adapters")
        refresh_net_btn.get_style_context().add_class("secondary-btn")
        refresh_net_btn.connect("clicked", lambda *_: self._populate_networks())
        net_row.pack_start(net_lbl, False, False, 0)
        net_row.pack_start(self.net_combo, True, True, 0)
        net_row.pack_end(refresh_net_btn, False, False, 0)
        qr_card.pack_start(net_row, False, False, 0)

        self.qr_area = Gtk.DrawingArea()
        self.qr_area.set_size_request(196, 196)
        self.qr_area.set_halign(Gtk.Align.CENTER)
        self.qr_area.connect("draw", self._draw_qr)
        qr_card.pack_start(self.qr_area, False, False, 4)

        qr_hint = Gtk.Label(
            label="Scan with the Android app or open on your phone/tablet:",
            xalign=0.5,
        )
        qr_hint.get_style_context().add_class("muted-label")
        qr_card.pack_start(qr_hint, False, False, 0)

        url_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.url_lbl = Gtk.Label(label="Waiting for server…", xalign=0.5)
        self.url_lbl.set_selectable(True)
        self.url_lbl.set_ellipsize(3)  # PANGO_ELLIPSIZE_END
        self.url_lbl.get_style_context().add_class("url-value")
        self.copy_url_btn = Gtk.Button(label="Copy")
        self.copy_url_btn.get_style_context().add_class("secondary-btn")
        self.copy_url_btn.set_sensitive(False)
        self.copy_url_btn.connect("clicked", lambda *_: self._copy_text(self._selected_url() or "", "URL copied"))
        url_row.pack_start(self.url_lbl, True, True, 0)
        url_row.pack_end(self.copy_url_btn, False, False, 0)
        qr_card.pack_start(url_row, False, False, 0)
        root.pack_start(qr_card, True, True, 0)

        # Action buttons
        btn_grid = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        self.open_org_btn = Gtk.Button(label="Open organizer on this computer")
        self.open_org_btn.get_style_context().add_class("primary-btn")
        self.open_org_btn.set_sensitive(False)
        self.open_org_btn.connect("clicked", lambda *_: self._open_local("/control"))

        self.open_disp_btn = Gtk.Button(label="Open display on this computer")
        self.open_disp_btn.get_style_context().add_class("secondary-btn")
        self.open_disp_btn.set_sensitive(False)
        self.open_disp_btn.connect("clicked", lambda *_: self._open_local("/pair"))

        footer_row = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=8)
        self.restart_btn = Gtk.Button(label="Restart server")
        self.restart_btn.get_style_context().add_class("secondary-btn")
        self.restart_btn.connect("clicked", lambda *_: self.restart_server())
        quit_btn = Gtk.Button(label="Quit")
        quit_btn.get_style_context().add_class("secondary-btn")
        quit_btn.connect("clicked", lambda *_: self.close())
        footer_row.pack_start(self.restart_btn, True, True, 0)
        footer_row.pack_start(quit_btn, True, True, 0)

        btn_grid.pack_start(self.open_org_btn, False, False, 0)
        btn_grid.pack_start(self.open_disp_btn, False, False, 0)
        btn_grid.pack_start(footer_row, False, False, 0)
        root.pack_start(btn_grid, False, False, 0)

    def _set_status(self, text: str, kind: str) -> None:
        ctx = self.status_lbl.get_style_context()
        for cls in ("status-ok", "status-warn", "status-err"):
            ctx.remove_class(cls)
        ctx.add_class(kind)
        self.status_lbl.set_text(text)

    def _copy_text(self, value: str, feedback: str) -> None:
        if not value:
            return
        clipboard = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD)
        clipboard.set_text(value, -1)
        clipboard.store()
        self._set_status(feedback, "status-ok")

    def _open_local(self, path: str) -> None:
        if self.port is None:
            return
        url = f"{self.scheme}://127.0.0.1:{self.port}{path}"
        try:
            Gio.AppInfo.launch_default_for_uri(url, None)
        except GLib.Error:
            subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _populate_networks(self) -> None:
        previous_ip = self._selected_ip()
        self.net_combo.remove_all()
        detected = list_lan_ipv4()
        seen = {ip for _, ip in detected}
        for ip in self.fallback_ips:
            if ip not in seen:
                detected.append(("lan", ip))
                seen.add(ip)
        self.adapters = detected
        if not detected:
            self.net_combo.append("127.0.0.1", "This computer only (127.0.0.1)")
            self.net_combo.set_active(0)
        else:
            active_idx = 0
            for idx, (ifname, ip) in enumerate(detected):
                self.net_combo.append(ip, f"{ifname} — {ip}")
                if ip == previous_ip:
                    active_idx = idx
            self.net_combo.set_active(active_idx)
        self._update_qr()

    def _selected_ip(self) -> str | None:
        return self.net_combo.get_active_id()

    def _selected_url(self) -> str | None:
        ip = self._selected_ip()
        if self.port is None or not ip:
            return None
        return f"{self.scheme}://{ip}:{self.port}/organizer"

    def _update_qr(self) -> None:
        url = self._selected_url()
        if not url:
            self.qr_matrix = None
            self.url_lbl.set_text("Waiting for server…")
            self.copy_url_btn.set_sensitive(False)
        else:
            self.qr_matrix = encode_qr(url)
            self.url_lbl.set_text(url)
            self.copy_url_btn.set_sensitive(True)
        self.qr_area.queue_draw()

    def _draw_qr(self, widget: Gtk.DrawingArea, cr) -> bool:
        alloc = widget.get_allocation()
        w, h = alloc.width, alloc.height
        side = min(w, h)
        x0, y0 = (w - side) / 2, (h - side) / 2

        # White rounded backdrop
        cr.set_source_rgb(1, 1, 1)
        cr.rectangle(x0, y0, side, side)
        cr.fill()

        if not self.qr_matrix:
            return False

        n = len(self.qr_matrix)
        quiet = 3
        total = n + quiet * 2
        cell = max(1, int(side // total))
        qr_px = cell * total
        ox = x0 + (side - qr_px) / 2 + quiet * cell
        oy = y0 + (side - qr_px) / 2 + quiet * cell

        cr.set_source_rgb(0.08, 0.05, 0.06)
        for r, row in enumerate(self.qr_matrix):
            for c, dark in enumerate(row):
                if dark:
                    cr.rectangle(ox + c * cell, oy + r * cell, cell, cell)
        cr.fill()
        return False

    def start_server(self) -> None:
        self.port = None
        self.organizer_code = ""
        self.fallback_ips = []
        self.code_lbl.set_text("------")
        self.copy_code_btn.set_sensitive(False)
        self.open_org_btn.set_sensitive(False)
        self.open_disp_btn.set_sensitive(False)
        self._set_status("Starting ceremony host…", "status-warn")
        self._update_qr()

        self.data_dir.mkdir(parents=True, exist_ok=True)
        cmd = ["node", "scripts/local.mjs", "--lan", "--auto-port"]
        prebuilt_worker = self.app_root / "dist" / "server" / "index.js"
        if prebuilt_worker.exists() and (
            not os.access(self.app_root, os.W_OK) or not (self.app_root / "web" / "index.html").exists()
        ):
            cmd.append("--prebuilt")

        env = os.environ.copy()
        env["CEREMONY_DATA_DIR"] = str(self.data_dir)
        env["NODE_NO_WARNINGS"] = "1"

        try:
            self.proc = subprocess.Popen(
                cmd,
                cwd=str(self.app_root),
                env=env,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
        except OSError as exc:
            self._set_status(f"Failed to start Node.js: {exc}", "status-err")
            return

        threading.Thread(target=self._read_server_output, args=(self.proc,), daemon=True).start()

    def _read_server_output(self, proc: subprocess.Popen[str]) -> None:
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if line:
                GLib.idle_add(self._handle_server_line, proc, line)
        rc = proc.wait()
        GLib.idle_add(self._handle_server_exit, proc, rc)

    def _handle_server_line(self, proc: subprocess.Popen[str], line: str) -> bool:
        if proc is not self.proc:
            return False
        if line.startswith("Local: "):
            parsed = urllib.parse.urlparse(line.split(" ", 1)[1].strip())
            self.scheme = parsed.scheme or "http"
            self.port = parsed.port
            self.open_org_btn.set_sensitive(True)
            self.open_disp_btn.set_sensitive(True)
            self._set_status(f"Ceremony host running on port {self.port}", "status-ok")
            self._populate_networks()
        elif line.startswith("Organizer code: "):
            self.organizer_code = line.split(": ", 1)[1].strip()
            self.code_lbl.set_text(self.organizer_code)
            self.copy_code_btn.set_sensitive(True)
        elif line.startswith("Tablet: "):
            parsed = urllib.parse.urlparse(line.split(" ", 1)[1].strip())
            if parsed.hostname and parsed.hostname not in self.fallback_ips:
                self.fallback_ips.append(parsed.hostname)
                self._populate_networks()
        return False

    def _handle_server_exit(self, proc: subprocess.Popen[str], rc: int) -> bool:
        if proc is not self.proc or self.shutting_down:
            return False
        self.proc = None
        self.port = None
        self.open_org_btn.set_sensitive(False)
        self.open_disp_btn.set_sensitive(False)
        self._set_status(f"Server stopped (exit {rc}). Click Restart server.", "status-err")
        self._update_qr()
        return False

    def stop_server(self) -> None:
        proc = self.proc
        self.proc = None
        if not proc or proc.poll() is not None:
            return
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=2)

    def restart_server(self) -> None:
        self.stop_server()
        self.start_server()

    def _on_close(self, *_args) -> bool:
        self.shutting_down = True
        self.stop_server()
        return False


class CeremonyApp(Gtk.Application):
    def __init__(self, app_root: Path) -> None:
        super().__init__(application_id="dev.yeranwicky.ceremonyoflight")
        self.app_root = app_root
        self.window: CeremonyLauncher | None = None

    def do_activate(self) -> None:
        if self.window is None:
            self.window = CeremonyLauncher(self, self.app_root)
        self.window.present()

    def do_shutdown(self) -> None:
        if self.window is not None:
            self.window.shutting_down = True
            self.window.stop_server()
        Gtk.Application.do_shutdown(self)


def main() -> int:
    app_root = Path(__file__).resolve().parent.parent
    if "--check" in sys.argv:
        assert (app_root / "scripts" / "local.mjs").exists()
        assert len(encode_qr("http://127.0.0.1:3000/organizer")) >= 21
        print("Launcher check OK:", app_root)
        return 0

    app = CeremonyApp(app_root)
    signal.signal(signal.SIGINT, lambda *_: app.quit())
    signal.signal(signal.SIGTERM, lambda *_: app.quit())
    return app.run(None)


if __name__ == "__main__":
    raise SystemExit(main())
