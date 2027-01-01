cask "minion" do
  arch arm: "arm64", intel: "x64"

  version "0.5.0"
  sha256 arm:   "dd407ecb730a40402e6a99b8c0f232f411a39bf0ac51869a25c6fbe64d626928",
         intel: "87bd8609af9e79df7b6cc4589db93e7a6ecaacfd660f46474ecbbbf413d84fa2"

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
    "~/.config/iahp-usage",
    "~/.minion",
    "~/Library/Application Support/Minion",
    "~/Library/Application Support/minion-watch",
    "~/Library/Logs/Minion",
  ]

  caveats <<~EOS
    Minion is not notarized. After install, open it from Applications, then
    System Settings → Privacy & Security → Open Anyway. Once per version.
  EOS
end
