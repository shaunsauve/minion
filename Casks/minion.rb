cask "minion" do
  arch arm: "arm64", intel: "x64"

  version "0.5.0"
  sha256 arm:   "20407b63a9c4a8e160d0e4cf4bd2f1fe55cfb32d693a5099c1aa949f69de4d7b",
         intel: "6c257aee33155aa6385b4631c37dffe873979a3116e9095c83da534cda5ca70a"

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
    "~/Library/Application Support/Minion",
    "~/Library/Application Support/minion-watch",
    "~/Library/Logs/Minion",
    "~/.minion",
    "~/.config/iahp-usage",
  ]

  caveats <<~EOS
    Minion is not notarized. After install, open it from Applications, then
    System Settings → Privacy & Security → Open Anyway. Once per version.
  EOS
end
