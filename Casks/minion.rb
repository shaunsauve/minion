cask "minion" do
  arch arm: "arm64", intel: "x64"

  version "0.4.0"
  sha256 arm:   "7c923bfe5ce69e149b79a5c56b1ebbb959b03db89f76374366fbbe868d978bfe",
         intel: "59d049dfd80e30d6cdd562f5fa86b304ac3856f0e9961511634e4e1fb4601735"

  url "https://github.com/snowcreeksoftware/minion/releases/download/v#{version}/Minion-#{version}-#{arch}.dmg"
  name "Minion"
  desc "Tracks your agentic workflow"
  homepage "https://snowcreeksoftware.com/minion"

  livecheck do
    url :url
    strategy :github_latest
  end

  depends_on macos: :ventura

  app "Minion.app"

  zap trash: [
    "~/Library/Application Support/minion-watch",
    "~/Library/Application Support/Minion",
    "~/Library/Logs/Minion",
  ]

  caveats <<~EOS
    Minion is not notarized. After install, open it from Applications, then
    System Settings → Privacy & Security → Open Anyway. Once per version.
  EOS
end
