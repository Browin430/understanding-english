#!/usr/bin/env bash
set -euo pipefail

workspace="$(mktemp -d)"
trap 'rm -rf -- "$workspace"' EXIT
app="$workspace/image/安装听懂口语.app"
volume="$workspace/check"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" release

for arch in arm64 x86_64; do
  xcrun swiftc -O -swift-version 5 -target "$arch-apple-macosx13.0" scripts/mac-installer.swift -o "$workspace/$arch"
done
lipo -create "$workspace/arm64" "$workspace/x86_64" -output "$app/Contents/MacOS/LinguaLoopInstaller"
lipo -verify_arch arm64 x86_64 "$app/Contents/MacOS/LinguaLoopInstaller"

cp scripts/mac-install-downloads.json "$app/Contents/Resources/downloads.json"
for size in 16 32 128 256 512; do
  mkdir -p "$workspace/app.iconset"
  sips -z "$size" "$size" resources/icons/listen-english.png --out "$workspace/app.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" resources/icons/listen-english.png --out "$workspace/app.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns -o "$app/Contents/Resources/Installer.icns" "$workspace/app.iconset"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>安装听懂口语</string>
  <key>CFBundleDisplayName</key><string>安装听懂口语</string>
  <key>CFBundleIdentifier</key><string>com.lingualoop.desktop.download</string>
  <key>CFBundleExecutable</key><string>LinguaLoopInstaller</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleIconFile</key><string>Installer.icns</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>0.5.19</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST

codesign --force --sign - --timestamp=none "$app"
image=release/LinguaLoop-Setup-Gitee-mac.dmg
hdiutil create -ov -srcfolder "$workspace/image" -format UDZO -volname "听懂口语 · 安装助手" "$image"
hdiutil verify "$image"
hdiutil attach -nobrowse -readonly -mountpoint "$volume" "$image"
if ! codesign --verify --deep --strict "$volume/安装听懂口语.app"; then
  hdiutil detach "$volume"
  exit 1
fi
mkdir -p "$workspace/download"
if ! "$volume/安装听懂口语.app/Contents/MacOS/LinguaLoopInstaller" --verify-only "$workspace/download"; then
  hdiutil detach "$volume"
  exit 1
fi
hdiutil detach "$volume"
