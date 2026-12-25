#!/usr/bin/env sh
set -eu
APP_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
APP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
ICON_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/icons/hicolor/192x192/apps"
mkdir -p "$APP_DIR" "$ICON_DIR"
cp "$APP_ROOT/web/images/app-icon.png" "$ICON_DIR/ceremony-of-light.png"
cat > "$APP_DIR/ceremony-of-light.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Ceremony of Light
Comment=Virtual oil-lamp ceremony host and launcher
Exec="$APP_ROOT/linux/ceremony-of-light"
Icon=ceremony-of-light
Terminal=false
Categories=Utility;AudioVideo;
StartupWMClass=ceremony-launcher.py
EOF
chmod +x "$APP_DIR/ceremony-of-light.desktop"
echo "Installed desktop entry at $APP_DIR/ceremony-of-light.desktop"
