#!/bin/bash
# Build a signed, offline Mac Catalyst app for this Mac. No install or upload.
# Usage: scripts/build-mac.sh [--reuse-dist] [Debug|Release]
set -euo pipefail
cd "$(dirname "$0")/.."

reuse=false
if [[ ${1:-} == --reuse-dist ]]; then reuse=true; shift; fi
config=${1:-Release}
if [[ $# -gt 1 || ( $config != Release && $config != Debug ) ]]; then
  echo "Usage: $0 [--reuse-dist] [Debug|Release]" >&2
  exit 2
fi
out="$PWD/.artifacts/mac-build"
mkdir -p "$out"
if [[ $reuse == false ]]; then npm run build:ios; fi
policy="connect-src 'self' practice: blob: data:;"
grep -Fq "$policy" ipad/dist/index.html || { echo 'Expected offline ipad/dist' >&2; exit 1; }
(cd ipad && xcodegen generate --spec mac.yml)

xcodebuild -project ipad/Pianogami.xcodeproj -scheme Practice -configuration "$config" \
  -destination "platform=macOS,variant=Mac Catalyst,arch=$(uname -m)" -derivedDataPath "$out" -jobs 4 \
  CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM="${DEVELOPMENT_TEAM:?Set DEVELOPMENT_TEAM to your Apple team ID}" \
  CODE_SIGN_IDENTITY='Apple Development' build > "$out/$config.log" 2>&1 || {
  tail -40 "$out/$config.log" >&2
  exit 1
}

app="$out/Build/Products/$config-maccatalyst/Pianogami.app"
resources="$app/Contents/Resources"
plist() { plutil -extract "$1" raw "$app/Contents/Info.plist"; }
codesign --verify --deep --strict "$app"
codesign -dvv "$app" 2>&1 | grep '^Authority=Apple Development:'
codesign -d --entitlements - --xml "$app" > "$out/$config-entitlements.plist"
diff -u <(plutil -p ipad/Mac.entitlements) <(plutil -p "$out/$config-entitlements.plist")
test "$(plist CFBundleIdentifier)" = com.pianogami.mac
test "$(plist CFBundleDisplayName)" = Pianogami
test "$(plist CFBundleIconName)" = Crane
test -s "$resources/Crane.icns"
test -s "$resources/PrivacyInfo.xcprivacy"
diff -qr ipad/dist "$resources/dist"
echo "$(plist CFBundleIdentifier) $(plist CFBundleShortVersionString) ($(plist CFBundleVersion))"
echo "$app"
