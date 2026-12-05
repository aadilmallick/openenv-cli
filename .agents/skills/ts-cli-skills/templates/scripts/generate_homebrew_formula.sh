#!/bin/sh

# Usage: generate_homebrew_formula.sh VERSION OUTPUT_DIR ASSET_DIR
# Writes <OUTPUT_DIR>/SHA256SUMS and <OUTPUT_DIR>/{{name}}.rb from the six release assets.

set -eu

version="${1:?usage: $0 VERSION OUTPUT_DIR ASSET_DIR}"
output_directory="${2:?usage: $0 VERSION OUTPUT_DIR ASSET_DIR}"
asset_directory="${3:?usage: $0 VERSION OUTPUT_DIR ASSET_DIR}"

version="${version#v}"
repository="${CLI_REPOSITORY:-{{repo}}}"
release_base="https://github.com/${repository}/releases/download/v${version}"
formula_path="${output_directory}/{{name}}.rb"
checksums_path="${output_directory}/SHA256SUMS"

mkdir -p "$output_directory"
: > "$checksums_path"

assets="{{name}}-linux-x86_64 {{name}}-linux-aarch64 {{name}}-macos-x86_64 {{name}}-macos-aarch64 {{name}}-windows-x86_64.exe {{name}}-windows-aarch64.exe"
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
class {{Pascal}} < Formula
  desc "{{description}}"
  homepage "https://github.com/${repository}"
  version "${version}"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "${release_base}/{{name}}-macos-aarch64"
      sha256 "$(checksum_for {{name}}-macos-aarch64)"
    else
      url "${release_base}/{{name}}-macos-x86_64"
      sha256 "$(checksum_for {{name}}-macos-x86_64)"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "${release_base}/{{name}}-linux-aarch64"
      sha256 "$(checksum_for {{name}}-linux-aarch64)"
    else
      url "${release_base}/{{name}}-linux-x86_64"
      sha256 "$(checksum_for {{name}}-linux-x86_64)"
    end
  end

  def install
    asset = if OS.mac?
      Hardware::CPU.arm? ? "{{name}}-macos-aarch64" : "{{name}}-macos-x86_64"
    else
      Hardware::CPU.arm? ? "{{name}}-linux-aarch64" : "{{name}}-linux-x86_64"
    end
    bin.install asset => "{{name}}"
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/{{name}} --version")
  end
end
EOF

echo "Generated ${formula_path} and ${checksums_path}"
