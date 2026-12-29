#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"

if [[ -z "${JAVA_HOME:-}" ]]; then
  for candidate in \
    "$HOME/Library/Java/JavaVirtualMachines/temurin-17.jdk/Contents/Home" \
    "$HOME/.homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home"; do
    if [[ -x "$candidate/bin/java" ]]; then
      export JAVA_HOME="$candidate"
      break
    fi
  done
fi

if [[ -z "${ANDROID_HOME:-}" && -d "$HOME/Library/Android/sdk" ]]; then
  export ANDROID_HOME="$HOME/Library/Android/sdk"
  export ANDROID_SDK_ROOT="$ANDROID_HOME"
fi

if [[ -z "${JAVA_HOME:-}" ]]; then
  echo "JAVA_HOME is not set and no supported JDK 17 was found." >&2
  exit 1
fi

if [[ -z "${ANDROID_HOME:-}" ]]; then
  echo "ANDROID_HOME is not set." >&2
  exit 1
fi

GRADLE_ARGS=(assembleDebug --console=plain)
if [[ ! -f "$ROOT/android/keystore.properties" ]]; then
  if [[ ! -f "$ROOT/android/app/debug.keystore" ]]; then
    echo "android/app/debug.keystore is missing; cannot run the debug verification build." >&2
    exit 1
  fi
  # Gradle evaluates the release signing config for every task. Use the checked-in
  # debug key for this debug-only build when no local release keystore is present.
  GRADLE_ARGS+=(
    -PMYAPP_UPLOAD_STORE_FILE=debug.keystore
    -PMYAPP_UPLOAD_STORE_PASSWORD=android
    -PMYAPP_UPLOAD_KEY_ALIAS=androiddebugkey
    -PMYAPP_UPLOAD_KEY_PASSWORD=android
  )
fi

cd "$ROOT/android"
./gradlew "${GRADLE_ARGS[@]}"
