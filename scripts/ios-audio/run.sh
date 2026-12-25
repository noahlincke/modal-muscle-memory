#!/bin/bash
# Usage after npm run build:ios: bash scripts/ios-audio/run.sh IPHONE_SIMULATOR_UDID
# Instruments a disposable copy, never the distributable bundle or a physical device.
set -eu
cd "$(dirname "$0")/../.."
simulator="${1:?Provide an iPhone simulator UDID (tested on iPhone 17)}"
test -f ipad/dist/index.html
testDir=$(mktemp -d "${TMPDIR:-/tmp}/pianogami-meter.XXXXXXXX")
trap 'rm -rf "$testDir"' EXIT
ditto ipad/Sources "$testDir/Sources"
ditto ipad/dist "$testDir/dist"
sed 's/local\.modalmusclememory\.practice/local.modalmusclememory.audiotest/g' ipad/project.yml > "$testDir/project.yml"
mkdir "$testDir/UITests"
ditto ipad/UITests/Keyboard "$testDir/UITests/Keyboard"
cp scripts/ios-audio/AudioTests.swift "$testDir/UITests/"
cp scripts/ios-audio/meter.js "$testDir/dist/"
sed -i '' 's|</head>|<script src="/meter.js"></script></head>|' "$testDir/dist/index.html"
(cd "$testDir" && xcodegen generate)
xcodebuild -project "$testDir/Practice.xcodeproj" -scheme PracticeUITests \
  -destination "platform=iOS Simulator,id=$simulator" -derivedDataPath "$testDir/build" \
  -parallel-testing-enabled NO -jobs 3 test
