# Homebrew cask for Minion. `brew uninstall` removes the app only.
# `brew uninstall --zap` is the clear-slate pass: it trashes every path below.
# Dragging Minion.app onto AppCleaner (or a tool like it) finds folders under
# ~/Library whose names contain "Minion" or com.iahp.minion.app. It does not
# scan ~/.config or other home dot-directories, so those two roots are here.
# The iahp-plan keychain items are not listed: deleting them calls `security`,
# which waits on a keychain prompt.
cask "minion" do
  version "0.4.0"
  sha256 arm:   "SEE-RELEASE",
         intel: "SEE-RELEASE"

  url "https://github.com/shaunsauve/minion/releases/download/v#{version}/Minion-#{version}-#{arch}.dmg",
      verified: "github.com/shaunsauve/minion/"
  name "Minion"
  desc "Menu-bar usage for the agent logins on this Mac"
  homepage "https://github.com/shaunsauve/minion"

  depends_on macos: ">= :ventura"

  app "Minion.app"

  uninstall quit: "com.iahp.minion.app"

  zap trash: [
    "~/Library/Application Support/minion-watch",
    "~/Library/Logs/Minion",
    "~/Library/Caches/minion-watch",
    "~/Library/Caches/com.iahp.minion.app",
    "~/Library/Preferences/com.iahp.minion.app.plist",
    "~/Library/Preferences/ByHost/com.iahp.minion.app.*.plist",
    "~/Library/Saved Application State/com.iahp.minion.app.savedState",
    "~/Library/HTTPStorages/com.iahp.minion.app",
    "~/Library/WebKit/com.iahp.minion.app",
    "~/Library/Application Support/Google/Chrome/NativeMessagingHosts/com.snowcreeksoftware.minion.json",
    "~/Library/Application Support/Arc/User Data/NativeMessagingHosts/com.snowcreeksoftware.minion.json",
    "~/Library/Application Support/BraveSoftware/Brave-Browser/NativeMessagingHosts/com.snowcreeksoftware.minion.json",
    "~/Library/Application Support/Microsoft Edge/NativeMessagingHosts/com.snowcreeksoftware.minion.json",
    "~/Library/Application Support/Mozilla/NativeMessagingHosts/com.snowcreeksoftware.minion.json",
    "~/.config/iahp-usage",
    "~/.minion",
  ]
end
