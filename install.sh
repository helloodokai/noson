#!/bin/sh
# Install Noson, a controller for Sonos speakers, on macOS or Linux.
#   curl -fsSL https://raw.githubusercontent.com/helloodokai/noson/main/install.sh | sh
# Safe to run again: it replaces the app and keeps your saved songs, notes and settings.
# NOSON_VERSION=v1.0.0 picks a release (default: the latest).
set -eu

# Noson is now Volyme: its installer puts Volyme in Noson's place and moves everything kept across. This is also how
# a Noson that updates itself becomes Volyme. NOSON_VERSION still installs that old Noson.
if [ -z "${NOSON_VERSION:-}" ]; then
  volyme="$(curl -fsSL --retry 2 https://raw.githubusercontent.com/helloodokai/volyme/main/install.sh)"
  printf '%s\n' "$volyme" | sh
  exit
fi

REPO="helloodokai/noson"
VERSION="${NOSON_VERSION:-latest}"
OS="$(uname -s)"
ARCH="$(uname -m)"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/noson.XXXXXX")"
trap 'rm -rf "$TMP"' EXIT

say() { printf '%s\n' "$*"; }
fail() { printf 'noson: %s\n' "$*" >&2; exit 1; }

release_url() {
  if [ "$VERSION" = latest ]; then echo "https://github.com/$REPO/releases/latest/download/$1"
  else echo "https://github.com/$REPO/releases/download/$VERSION/$1"; fi
}

fetch() { # url, file
  command -v curl >/dev/null 2>&1 || fail "curl is needed"
  curl -fsSL --retry 2 -o "$2" "$1"
}

# Noson used to keep its things in folders named vow-sonos; move them across once.
move_old_data() {
  for d in "$HOME/.config" "$HOME/.cache"; do
    if [ -d "$d/vow-sonos" ] && [ ! -e "$d/noson" ]; then mv "$d/vow-sonos" "$d/noson"; fi
  done
}

# No prebuilt app for this computer: build it here with Vow (needs a C compiler and python3).
build_here() {
  say "No prebuilt Noson for $OS $ARCH, so building it here with Vow..."
  command -v python3 >/dev/null 2>&1 || fail "building needs python3 (and a C compiler)"
  { command -v cc >/dev/null 2>&1 || command -v clang >/dev/null 2>&1 || command -v gcc >/dev/null 2>&1; } || fail "building needs a C compiler (clang or gcc)"
  ref="main"; [ "$VERSION" != latest ] && ref="$VERSION"
  fetch "https://codeload.github.com/$REPO/tar.gz/$ref" "$TMP/noson.tgz"
  mkdir -p "$TMP/src" && tar -xzf "$TMP/noson.tgz" -C "$TMP/src" --strip-components 1
  vow_ref="$(cat "$TMP/src/VOW_REF")"
  fetch "https://codeload.github.com/helloodokai/vow/tar.gz/$vow_ref" "$TMP/vow.tgz"
  mkdir -p "$TMP/vow" && tar -xzf "$TMP/vow.tgz" -C "$TMP/vow" --strip-components 1
  chmod +x "$TMP/vow/bin/vowc"
  if [ "$OS" = Darwin ]; then
    "$TMP/vow/bin/vowc" build "$TMP/src/main.vow" --app --release -o "$TMP/Noson.app" >/dev/null
  else
    mkdir -p "$TMP/Noson"
    "$TMP/vow/bin/vowc" build "$TMP/src/main.vow" --app --release -o "$TMP/Noson/Noson" >/dev/null
    cp "$TMP/src/icon.png" "$TMP/Noson/icon.png"
  fi
}

# Stops a running Noson and waits until it has gone, so the new copy opens as a fresh app (opening it while
# the old one is still closing would only bring back the old one). Asks nicely first, so the window's place is
# kept; after five seconds it insists.
stop_running() {
  quit_nicely="$1"
  pgrep -x Noson >/dev/null 2>&1 || return 1
  [ -n "$quit_nicely" ] && sh -c "$quit_nicely" >/dev/null 2>&1
  i=0
  while pgrep -x Noson >/dev/null 2>&1; do
    i=$((i + 1))
    [ "$i" -eq 25 ] && pkill -x Noson 2>/dev/null
    [ "$i" -gt 50 ] && break
    sleep 0.2
  done
  return 0
}

install_mac() {
  if [ "$ARCH" = arm64 ]; then
    say "Downloading Noson for macOS..."
    fetch "$(release_url Noson-macos-arm64.zip)" "$TMP/noson.zip"
    ditto -x -k "$TMP/noson.zip" "$TMP"
  else
    build_here
  fi
  dest="/Applications"
  [ -w "$dest" ] || { dest="$HOME/Applications"; mkdir -p "$dest"; }
  stop_running "osascript -e 'tell application \"Noson\" to quit'" || true
  rm -rf "$dest/Noson.app"
  mv "$TMP/Noson.app" "$dest/Noson.app"
  xattr -dr com.apple.quarantine "$dest/Noson.app" 2>/dev/null || true
  move_old_data
  say "Installed $dest/Noson.app"
  open "$dest/Noson.app"
}

install_linux() {
  if [ "$ARCH" = x86_64 ]; then
    say "Downloading Noson for Linux..."
    fetch "$(release_url Noson-linux-x86_64.tar.gz)" "$TMP/noson.tgz"
    tar -xzf "$TMP/noson.tgz" -C "$TMP"
  else
    build_here
  fi
  home="${XDG_DATA_HOME:-$HOME/.local/share}"
  dest="$home/noson"
  was_running=""
  stop_running "pkill -TERM -x Noson" && was_running=yes
  rm -rf "$dest"; mkdir -p "$home"
  mv "$TMP/Noson" "$dest"
  mkdir -p "$HOME/.local/bin" "$home/applications"
  # the launcher: on NVIDIA's own driver WebKitGTK's GPU drawing leaves the window frozen (no clicks, no
  # resizing), so there the page is drawn on the CPU instead
  launcher="$HOME/.local/bin/noson"
  cat > "$launcher" <<EOF
#!/bin/sh
[ -e /proc/driver/nvidia/version ] && export WEBKIT_SKIA_ENABLE_CPU_RENDERING=1
exec "$dest/Noson" "\$@"
EOF
  chmod +x "$launcher" "$dest/Noson"
  cat > "$home/applications/noson.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Noson
Comment=Play, group and turn up your Sonos speakers
Exec=$launcher
Icon=$dest/icon.png
Categories=AudioVideo;Audio;Player;
EOF
  move_old_data
  say "Installed $dest. Start it from your apps menu, or run: noson"
  [ -n "$was_running" ] && nohup "$launcher" >/dev/null 2>&1 &
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) say "(add ~/.local/bin to your PATH to run noson from a terminal)";; esac
}

case "$OS" in
  Darwin) install_mac ;;
  Linux) install_linux ;;
  *) fail "Noson installs on macOS and Linux; this is $OS. On Windows, build it with Vow (see the README)." ;;
esac
