#!/bin/sh

set -eu

version="${1:?usage: $0 VERSION OUTPUT_DIR ASSET_DIR}"
output_directory="${2:?usage: $0 VERSION OUTPUT_DIR ASSET_DIR}"
asset_directory="${3:?usage: $0 VERSION OUTPUT_DIR ASSET_DIR}"

version="${version#v}"
repository="${OPENENV_REPOSITORY:-aadilmallick/openenv-cli}"
release_base="https://github.com/${repository}/releases/download/v${version}"
formula_path="${output_directory}/openenv.rb"
checksums_path="${output_directory}/SHA256SUMS"

mkdir -p "$output_directory"
: > "$checksums_path"

assets="openenv-linux-x86_64 openenv-linux-aarch64 openenv-macos-x86_64 openenv-macos-aarch64 openenv-windows-x86_64.exe openenv-windows-aarch64.exe"
for asset in $assets; do
  asset_path="${asset_directory}/${asset}"
  if [ ! -f "$asset_path" ]; then
    echo "Missing release asset: ${asset_path}" >&2
    exit 1
  fi

  if command -v sha256sum >/dev/null 2>&1; then
    checksum=$(sha256sum "$asset_path" | awk '{print $1}')
  else
    checksum=$(shasum -a 256 "$asset_path" | awk '{print $1}')
  fi
  printf '%s  %s\n' "$checksum" "$asset" >> "$checksums_path"
done

checksum_for() {
  awk -v asset="$1" '$2 == asset { print $1; exit }' "$checksums_path"
}

cat > "$formula_path" <<EOF
class Openenv < Formula
  desc "Safe CRUD for local .env files, built for agents"
  homepage "https://github.com/${repository}"
  version "${version}"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "${release_base}/openenv-macos-aarch64"
      sha256 "$(checksum_for openenv-macos-aarch64)"
    else
      url "${release_base}/openenv-macos-x86_64"
      sha256 "$(checksum_for openenv-macos-x86_64)"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "${release_base}/openenv-linux-aarch64"
      sha256 "$(checksum_for openenv-linux-aarch64)"
    else
      url "${release_base}/openenv-linux-x86_64"
      sha256 "$(checksum_for openenv-linux-x86_64)"
    end
  end

  def install
    asset = if OS.mac?
      Hardware::CPU.arm? ? "openenv-macos-aarch64" : "openenv-macos-x86_64"
    else
      Hardware::CPU.arm? ? "openenv-linux-aarch64" : "openenv-linux-x86_64"
    end
    bin.install asset => "openenv"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/openenv --version")
  end
end
EOF

echo "Generated ${formula_path} and ${checksums_path}"
