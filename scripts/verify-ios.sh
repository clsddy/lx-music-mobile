#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

find_pod() {
  if command -v pod >/dev/null 2>&1; then
    command -v pod
    return
  fi

  local candidate
  shopt -s nullglob
  for candidate in \
    "$HOME"/.gem/ruby/*/bin/pod \
    "$HOME"/.local/share/gem/ruby/*/bin/pod; do
    if [[ -x "$candidate" ]]; then
      printf '%s\n' "$candidate"
      return
    fi
  done
  shopt -u nullglob
  return 1
}

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "xcodebuild is required for verify:ios." >&2
  exit 1
fi

if [[ ! -f "$ROOT/ios/Podfile" ]]; then
  echo "ios/Podfile is missing in this branch." >&2
  exit 1
fi

cd "$ROOT"
if node -e "const p=require('./package.json'); process.exit(p.scripts['lint:sound-effect-dsp'] ? 0 : 1)"; then
  npm run lint:sound-effect-dsp
fi

POD_BIN="$(find_pod)" || {
  echo "CocoaPods is required for verify:ios." >&2
  exit 1
}

export NO_FLIPPER=1
cd "$ROOT/ios"
"$POD_BIN" install

if [[ ! -f "$ROOT/ios/LxMusicMobile.xcworkspace/contents.xcworkspacedata" ]]; then
  echo "pod install did not create ios/LxMusicMobile.xcworkspace." >&2
  exit 1
fi

cd "$ROOT"
PACKAGE_VERSION="$(node -p "require('./package.json').version")"
PACKAGE_VERSION_CODE="$(node -p "require('./package.json').versionCode")"

xcodebuild \
  -workspace ios/LxMusicMobile.xcworkspace \
  -scheme LxMusicMobile \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath build/ios-derived-data \
  PRODUCT_BUNDLE_IDENTIFIER=cn.toside.music.mobile \
  MARKETING_VERSION="$PACKAGE_VERSION" \
  CURRENT_PROJECT_VERSION="$PACKAGE_VERSION_CODE" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  clean build
